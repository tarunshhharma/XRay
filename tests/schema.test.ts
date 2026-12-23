import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, expect, test } from 'vitest'

const db = new PGlite()
const seed = readFileSync('supabase/seed.sql', 'utf8')
const event =
  "insert into events(source_id,raw_body) select id,decode('00ff','hex') from sources where slug='stripe'"
const fanout =
  'insert into deliveries(event_id,destination_id) select e.id,r.destination_id from events e join routes r using(source_id)'

beforeAll(async () => {
  await db.exec('create role anon; create role authenticated;')
  await db.exec(
    readFileSync('supabase/migrations/20261223000100_foundation.sql', 'utf8'),
  )
  await db.exec(seed)
  await db.exec('set search_path = relay;')
}, 30000)
afterAll(async () => {
  await db.close()
})

test('seeding twice preserves six routes and five slots per receiver', async () => {
  await db.exec(seed)
  expect((await db.query('select * from routes')).rows).toHaveLength(6)
  expect(
    (await db.query('select * from destinations where max_concurrency=5')).rows,
  ).toHaveLength(2)
})

test.each(['anon', 'authenticated'])(
  '%s cannot read payloads',
  async (role) => {
    await db.exec('set role ' + role)
    try {
      await expect(
        db.query('select * from relay.events'),
      ).rejects.toMatchObject({ code: '42501' })
    } finally {
      await db.exec('reset role')
    }
  },
)

test('duplicate destination rolls back the entire fan-out', async () => {
  await expect(
    db.transaction(async (tx) => {
      await tx.exec(event)
      await tx.exec(fanout)
      expect((await tx.query('select * from deliveries')).rows).toHaveLength(2)
      await tx.exec(fanout)
    }),
  ).rejects.toMatchObject({ code: '23505' })
  for (const table of ['events', 'deliveries']) {
    expect((await db.query('select * from ' + table)).rows).toHaveLength(0)
  }
})

test('rejects incomplete claims, concurrent attempts and oversized response logs', async () => {
  await db.transaction(async (tx) => {
    await tx.exec(event)
    await tx.exec(fanout)
    expect(
      (await tx.query("select encode(raw_body,'hex') as body from events"))
        .rows,
    ).toEqual([{ body: '00ff' }])
    const invalid = async (sql: string, code = '23514') => {
      await tx.exec('savepoint invalid')
      await expect(tx.exec(sql)).rejects.toMatchObject({ code })
      await tx.exec('rollback to invalid')
    }
    await invalid(
      "update deliveries set status='processing',next_attempt_at=null",
    )
    const start =
      "insert into attempts(delivery_id,endpoint) select id,'/mock/orders' from deliveries order by id limit 1"
    await tx.exec(start)
    await invalid(start, '23505')
    await invalid(
      "update attempts set finished_at=clock_timestamp(),http_status=500,latency_ms=20,response_excerpt=repeat('a',4097)",
    )
    await tx.exec(
      "update attempts set finished_at=clock_timestamp(),error_kind='abandoned'",
    )
    await tx.exec(start)
    await tx.rollback()
  })
})
