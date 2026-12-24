import postgres from 'postgres'
import { PGLiteSocketServer } from '@electric-sql/pglite-socket'
import { mock } from '../supabase/functions/mock/handler'
import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { expect, test, beforeAll, afterAll } from 'vitest'
import { dashboard } from '../supabase/functions/dashboard/handler'
import type { Log, Detail } from '../src/log'

const db = new PGlite()
const socket = new PGLiteSocketServer({ db, host: '127.0.0.1', port: 0 })
let sql: ReturnType<typeof postgres>
beforeAll(async () => {
  await db.exec('create role anon;create role authenticated;')
  for (const file of readdirSync('supabase/migrations')
    .filter((f) => f.endsWith('.sql'))
    .sort()) {
    await db.exec(readFileSync('supabase/migrations/' + file, 'utf8'))
  }
  await db.exec(readFileSync('supabase/seed.sql', 'utf8'))
  await socket.start()
  sql = postgres(
    'postgres://postgres@' + socket.getServerConn() + '/postgres',
    { max: 1, prepare: false },
  )
}, 30000)
afterAll(async () => {
  await sql.end()
  await socket.stop()
  await db.close()
})

function request(path: string, body?: unknown) {
  return dashboard(
    new Request(
      'http://localhost/dashboard/' + path,
      body ? { method: 'POST', body: JSON.stringify(body) } : {},
    ),
    async (statement, values = []) => await sql.unsafe(statement, values),
  )
}

test('paging and filters do not hide incidents. Only the exact failed versions replay once', async () => {
  await db.exec(`
   select relay.ingest('stripe','{}','{}','payment','ORD-'||n) from generate_series(1,250) n;
   update relay.deliveries d set status=case when t.name='Orders' then 'dead' else 'delivered' end,
    next_attempt_at=null,failures_since_replay=4 from relay.destinations t where d.destination_id=t.id;
 `)
  const first: Log = await (
    await request('events?source=stripe&status=dead')
  ).json()
  expect(first.total).toBe(250)
  expect((await (await request('events?q=ORD-1&exact=1')).json()).total).toBe(1)
  expect(first.events).toHaveLength(25)
  const last: Log = await (await request('events?page=9')).json()
  expect(new Set([...first.events, ...last.events].map((r) => r.id)).size).toBe(
    50,
  )
  const filtered: Log = await (await request('events?q=ORD-250')).json()
  expect(filtered.total).toBe(1)
  expect(filtered.failures).toHaveLength(250)
  const event: Detail = await (
    await request('events/' + filtered.events[0].id)
  ).json()
  const healthy = event.routes.find((r) => r.status === 'delivered')!
  const stale = first.failures[0]
  await db.query(
    "update relay.deliveries set updated_at=updated_at+interval '1 second' where id=$1",
    [stale.id],
  )
  const selection = [...first.failures, healthy]
  const accepted = await (await request('replay', selection)).json()
  expect(accepted).toHaveLength(249)
  expect(await (await request('replay', selection)).json()).toEqual([])
  const remaining: Log = await (await request('events?status=dead')).json()
  expect(remaining.total).toBe(1)
  expect(remaining.failures[0].id).toBe(stale.id)
  const progress = await (await request('progress', accepted)).json()
  expect(progress).toHaveLength(249)
  expect(
    progress.every((r: { status: string }) => r.status === 'retrying'),
  ).toBe(true)
  expect(
    (await db.query("select * from relay.deliveries where status='delivered'"))
      .rows,
  ).toHaveLength(250)
}, 15000)

test('invalid selections, paths and page inputs cannot issue replay commands', async () => {
  expect((await request('replay', [])).status).toBe(400)
  expect((await request('replay', [{ id: 'not-a-uuid' }])).status).toBe(400)
  expect((await request('replay')).status).toBe(404)
  expect((await request('events?page=-1')).status).toBe(400)
  expect((await request('events/invalid')).status).toBe(400)
})

test('postgres.js binds the results list as an array, not a JSON string', async () => {
  const [receipt] =
    await sql`select * from relay.ingest('shopify','{}','{}','orders/updated','ORD-mock')`
  const res = await mock(
    new Request('http://localhost/mock/results', {
      method: 'POST',
      body: JSON.stringify([receipt.event_id]),
    }),
    async (statement, values = []) => await sql.unsafe(statement, values),
  )
  expect((await res.json()).map((r: { total: number }) => r.total)).toEqual([
    1, 1,
  ])
})
