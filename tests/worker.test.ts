import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'

const db = new PGlite()
beforeAll(async () => {
  await db.exec('create role anon; create role authenticated;')
  for (const file of readdirSync('supabase/migrations').sort()) {
    await db.exec(readFileSync('supabase/migrations/' + file, 'utf8'))
  }
  await db.exec(readFileSync('supabase/seed.sql', 'utf8'))
  await db.exec('set search_path=relay;')
}, 30000)
beforeEach(async () => {
  await db.exec(
    "truncate events cascade; select * from ingest('stripe','abc','{}',null,null)",
  )
})
afterAll(async () => {
  await db.close()
})

async function claim(name = 'Orders') {
  return (
    await db.query<{ token: string; event_id: string }>(
      'select * from claim((select id from destinations where name=$1))',
      [name],
    )
  ).rows
}
async function finish(token: string, status: number) {
  return (
    await db.query("select finish($1,$2,40,'ok',null) as accepted", [
      token,
      status,
    ])
  ).rows[0]
}

test('concurrent slots count outstanding work and are independent per app', async () => {
  await db.exec(
    "select ingest('stripe','abc','{}',null,null) from generate_series(1,8)",
  )
  const orders = await claim()
  expect(orders).toHaveLength(5)
  expect(await claim()).toHaveLength(0)
  expect(await claim('Analytics')).toHaveLength(5)
  await finish(orders[0].token, 200)
  expect(await claim()).toHaveLength(1)
})

test('stale claims are abandoned and late completions cannot overwrite a new claim', async () => {
  const [first] = await claim()
  expect((await db.query('select reap()')).rows).toEqual([{ reap: 0 }])
  await db.exec(
    "update deliveries set claimed_at=now()-interval '31 seconds' where status='processing'",
  )
  expect((await db.query('select reap()')).rows).toEqual([{ reap: 1 }])
  const [next] = await claim()
  expect(next.event_id).toBe(first.event_id)
  expect(next.token).not.toBe(first.token)
  expect(await finish(first.token, 500)).toEqual({ accepted: false })
  expect(await finish(next.token, 204)).toEqual({ accepted: true })
  expect(await finish(next.token, 500)).toEqual({ accepted: false })
  expect(
    (
      await db.query(
        'select error_kind,http_status from attempts order by started_at',
      )
    ).rows,
  ).toEqual([
    { error_kind: 'abandoned', http_status: null },
    { error_kind: null, http_status: 204 },
  ])
})

test('mock failures back off and stop after four attempts', async () => {
  for (const delay of [5, 10, 20, null]) {
    const [job] = await claim()
    await finish(job.token, 500)
    expect(
      (
        await db.query(
          'select status,round(extract(epoch from next_attempt_at-updated_at))::int as delay from deliveries where failures_since_replay>0',
        )
      ).rows,
    ).toEqual([{ status: delay ? 'retrying' : 'dead', delay }])
    expect(await claim()).toHaveLength(0)
    await db.exec(
      "update deliveries set next_attempt_at=now() where status='retrying'",
    )
  }
  expect((await db.query('select * from attempts')).rows).toHaveLength(4)
})

test('scheduler invokes one worker per ready destination and skips idle queues', async () => {
  // Simulate the hosted extension interfaces without sending any network requests.
  await db.exec(`
    create schema vault; create schema net; create schema cron;
    create table vault.decrypted_secrets(name text,decrypted_secret text);
    insert into vault.decrypted_secrets values ('xray_worker_url','https://example.invalid'),('xray_worker_secret','test');
    create table net.calls(body jsonb);
    create function net.http_post(url text,headers jsonb,body jsonb,timeout_milliseconds integer)
      returns void language sql as 'insert into net.calls values ($3)';
    create function cron.schedule(text,text,text) returns int language sql as 'select 1';
  `)
  await db.exec(readFileSync('supabase/schedule.sql', 'utf8'))
  await db.exec('select tick()')
  expect(
    (await db.query('select distinct body from net.calls')).rows,
  ).toHaveLength(2)
  await claim()
  await claim('Analytics')
  await db.exec('truncate net.calls; select tick()')
  expect((await db.query('select * from net.calls')).rows).toHaveLength(0)
})
