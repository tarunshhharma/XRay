// Run against a disposable, freshly initialized local Postgres cluster only.
import postgres from 'npm:postgres@4.3.0'
import assert from 'node:assert/strict'

const port = Number(Deno.env.get('TEST_PG_PORT'))
if (!port)
  throw new Error('Set TEST_PG_PORT for a disposable local Postgres cluster')
const url = 'postgres://postgres@127.0.0.1:' + port + '/postgres'
const admin = postgres(url, { max: 1 })
const database = 'worker_' + crypto.randomUUID().replaceAll('-', '')
await admin.unsafe('create database ' + database)
await admin.end()
const testUrl = url.slice(0, url.lastIndexOf('/') + 1) + database
const sql = postgres(testUrl, { prepare: false, max: 4 })
const seen: string[] = []
const secret = crypto.randomUUID()
let mode = 'slow'
let active = 0,
  peak = 0
const server = Deno.serve({ hostname: '127.0.0.1', port: 0 }, async (req) => {
  const body = await req.text()
  assert.equal(body, 'fixture')
  if (req.url.endsWith('/analytics')) return new Response('ok', { status: 201 })
  seen.push(req.headers.get('X-Event-Id')!)
  if (mode === 'slow') {
    peak = Math.max(++active, peak)
    await new Promise((resolve) => setTimeout(resolve, 4000))
    active--
    return new Response('好'.repeat(3000), { status: 500 })
  }
  if (mode === 'timeout') {
    await new Promise((resolve) => setTimeout(resolve, 5600))
  }
  return new Response('recovered')
})
try {
  for (const role of ['anon', 'authenticated']) {
    if (
      !(await sql.unsafe('select 1 from pg_roles where rolname=$1', [role]))
        .length
    )
      await sql.unsafe('create role ' + role)
  }
  const files = []
  for await (const entry of Deno.readDir('supabase/migrations'))
    files.push(entry.name)
  for (const file of files.sort())
    await sql.unsafe(await Deno.readTextFile('supabase/migrations/' + file))
  await sql.unsafe(await Deno.readTextFile('supabase/seed.sql'))
  Deno.env.set('SUPABASE_DB_URL', testUrl)
  Deno.env.set('SUPABASE_URL', 'http://127.0.0.1:' + server.addr.port)
  Deno.env.set('WORKER_SECRET', secret)
  const { worker } = await import('../supabase/functions/worker/app.ts')
  const targets = await sql`select id,name from relay.destinations`
  const run = (name: string, key: string = secret) =>
    worker(
      new Request('http://localhost/worker', {
        method: 'POST',
        headers: { 'x-worker-secret': key },
        body: JSON.stringify({
          destination_id: targets.find((t) => t.name === name)!.id,
        }),
      }),
    )
  assert.equal((await run('Orders', 'invalid')).status, 401)
  await sql`select relay.ingest('stripe','fixture','{}',null,null) from generate_series(1,6)`
  // Hold the destination lock in a separate session to verify SKIP LOCKED.
  await sql.begin(async (tx) => {
    await tx`select id from relay.destinations where name='Orders' for update`
    assert.deepEqual(await (await run('Orders')).json(), { claimed: 0 })
  })
  const orders = Promise.all([run('Orders'), run('Orders')])
  const analytics = await run('Analytics')
  assert.deepEqual(await analytics.json(), { claimed: 5 })
  assert.equal(
    (
      await sql`select count(*)::int as n from relay.deliveries where status='delivered'`
    )[0].n,
    5,
  )
  assert.equal(
    (await sql.unsafe('select * from relay.attempts where http_status=500'))
      .length,
    0,
  )
  const batches = await orders
  assert.equal(peak, 5)
  assert.deepEqual(
    (await Promise.all(batches.map((r) => r.json())))
      .map((b) => b.claimed)
      .sort(),
    [0, 5],
  )
  const logs = await sql`select * from relay.attempts where http_status=500`
  assert.equal(logs.length, 5)
  assert(
    logs.every(
      (l) =>
        l.latency_ms >= 3900 &&
        new TextEncoder().encode(l.response_excerpt).length <= 4096,
    ),
  )
  console.log(
    'PASS authentication, locking, five slots, isolation, response truncation',
  )
  mode = 'healthy'
  await sql`update relay.deliveries set next_attempt_at=now()-interval '1 minute' where status='retrying'`
  const initial = seen.slice().sort()
  await run('Orders')
  assert.deepEqual(seen.slice(5).sort(), initial)
  assert.equal(
    (
      await sql`select count(*)::int as n from relay.deliveries where status='delivered'`
    )[0].n,
    10,
  )
  mode = 'timeout'
  await run('Orders')
  const [timeout] =
    await sql`select latency_ms from relay.attempts where error_kind='timeout'`
  assert(timeout.latency_ms >= 4900 && timeout.latency_ms < 5600)
  console.log(
    'PASS stable event IDs, retry recovery and timeout',
    timeout.latency_ms,
    'ms',
  )
  // Exercise the dashboard and worker against the same real destination lock.
  await sql`truncate relay.events cascade`
  await sql`select relay.ingest('stripe','fixture','{}',null,null) from generate_series(1,3)`
  await run('Analytics')
  await sql`update relay.deliveries set status='dead',next_attempt_at=null,failures_since_replay=4
    where status='pending'`
  const { dashboard } =
    await import('../supabase/functions/dashboard/handler.ts')
  const selection =
    await sql`select id,updated_at::text as version from relay.deliveries where status='dead' order by updated_at,id`
  const verify = async () =>
    (
      await dashboard(
        new Request('http://localhost/dashboard/replay', {
          method: 'POST',
          body: JSON.stringify(selection),
        }),
        async (statement, values = []) => await sql.unsafe(statement, values),
        'http://127.0.0.1:' + server.addr.port,
      )
    ).json()
  mode = 'healthy'
  const before = seen.length
  await sql.begin(async (tx) => {
    await tx`select id from relay.destinations where name='Orders' for update`
    assert.deepEqual(await verify(), [])
  })
  assert.equal(seen.length, before)
  const responses = await Promise.all([verify(), verify()])
  assert.deepEqual(responses.map((r) => r.length).sort(), [0, 3])
  assert.equal(seen.length, before + 1)
  assert.equal(
    (await sql`select * from relay.attempts where canary`)[0].delivery_id,
    selection[0].id,
  )
  assert.deepEqual(await (await run('Orders')).json(), { claimed: 2 })
  assert.equal(
    (await sql`select * from relay.deliveries where status='delivered'`).length,
    6,
  )
  assert.equal((await sql`select * from relay.attempts`).length, 6)
  console.log(
    'PASS concurrent canary, single winner, gated drain and receiver isolation',
  )
} finally {
  await server.shutdown()
  await sql.end()
}
