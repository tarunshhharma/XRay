import postgres from 'postgres'
import { PGLiteSocketServer } from '@electric-sql/pglite-socket'
import { mock } from '../supabase/functions/mock/handler'
import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { expect, test, beforeAll, afterAll, afterEach, vi } from 'vitest'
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

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
function request(path: string, body?: unknown) {
  return dashboard(
    new Request(
      'http://localhost/dashboard/' + path,
      body ? { method: 'POST', body: JSON.stringify(body) } : {},
    ),
    async (statement, values = []) => await sql.unsafe(statement, values),
    'http://localhost',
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
  const send = vi.fn(async () => new Response(null, { status: 204 }))
  vi.stubGlobal('fetch', send)
  expect(await (await request('replay', [healthy])).json()).toEqual([])
  expect(await (await request('replay', first.failures)).json()).toEqual([])
  expect(send).not.toHaveBeenCalled()
  const selection = first.failures.slice(1).reverse()
  const accepted = await (await request('replay', selection)).json()
  expect(accepted).toHaveLength(249)
  expect(accepted[0].id).toBe(first.failures[1].id)
  expect(send).toHaveBeenCalledTimes(1)
  expect(await (await request('replay', selection)).json()).toEqual([])
  const remaining: Log = await (await request('events?status=dead')).json()
  expect(remaining.total).toBe(1)
  expect(remaining.failures[0].id).toBe(stale.id)
  const progress = await (await request('progress', accepted)).json()
  expect(progress).toHaveLength(249)
  expect(
    progress.filter((r: { status: string }) => r.status === 'retrying'),
  ).toHaveLength(248)
  expect(
    (await db.query("select * from relay.deliveries where status='delivered'"))
      .rows,
  ).toHaveLength(251)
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
async function incident() {
  await db.exec(`
    truncate relay.events cascade;
    select relay.ingest('stripe','original','{}','payment','ORD-'||n) from generate_series(1,3) n;
    update relay.deliveries d set status=case when t.name='Orders' then 'dead' else 'delivered' end,
      next_attempt_at=null,failures_since_replay=4 from relay.destinations t where d.destination_id=t.id;
  `)
  return ((await (await request('events')).json()) as Log).failures
}

test.each([302, 429, 500, 'timeout', 'network'])(
  'verification aborts on %s without scheduling another attempt',
  async (outcome) => {
    const selection = await incident()
    const send = vi.fn(async (_url: string, init: RequestInit) => {
      if (typeof outcome === 'number')
        return new Response('rejected', { status: outcome })
      throw Error('unreachable')
    })
    if (outcome === 'timeout')
      vi.spyOn(AbortSignal, 'timeout').mockReturnValue(AbortSignal.abort())
    vi.stubGlobal('fetch', send)
    const result = await (await request('replay', selection)).json()
    expect(result.error).toBe(
      typeof outcome === 'number' ? 'HTTP ' + outcome : outcome,
    )
    expect(send).toHaveBeenCalledTimes(1)
    const [attempt] =
      await sql`select a.*,d.event_id from relay.attempts a join relay.deliveries d on d.id=a.delivery_id`
    expect(attempt).toMatchObject({
      canary: true,
      delivery_id: selection[0].id,
      endpoint: '/mock/orders',
      http_status: typeof outcome === 'number' ? outcome : null,
      error_kind: typeof outcome === 'string' ? outcome : null,
    })
    const [url, init] = send.mock.calls[0]
    expect(url).toBe('http://localhost/mock/orders')
    expect(new Headers(init.headers).get('x-event-id')).toBe(attempt.event_id)
    expect(new TextDecoder().decode(init.body as Uint8Array)).toBe('original')
    expect(await sql`select * from relay.ready_destinations`).toHaveLength(0)
    expect(
      await sql`select * from relay.deliveries where status='dead' and next_attempt_at is null`,
    ).toHaveLength(3)
    expect(
      await sql`select * from relay.deliveries where status='delivered'`,
    ).toHaveLength(3)
    expect(await (await request('replay', selection)).json()).toEqual([])
    expect(send).toHaveBeenCalledTimes(1)
  },
)

test('an abandoned verification stays dead, rejects a late success and blocks concurrent probes', async () => {
  const selection = await incident()
  const claim = (rows: unknown) =>
    sql.unsafe('select * from relay.claim_canary($1::text::jsonb)', [
      JSON.stringify(rows),
    ])
  const [probe] = await claim(selection)
  expect(probe.token).toBeTruthy()
  expect(await claim(selection.slice(1))).toHaveLength(0)
  await sql`update relay.deliveries set claimed_at=now()-interval '31 seconds' where claim_token=${probe.token}`
  expect((await sql`select relay.reap() as n`)[0].n).toBe(1)
  expect(
    await sql.unsafe(
      `select * from relay.finish_canary($1,'{"code":200,"elapsed":50}', $2::text::jsonb)`,
      [probe.token, JSON.stringify(selection)],
    ),
  ).toHaveLength(0)
  expect(
    await sql`select * from relay.deliveries where status='dead'`,
  ).toHaveLength(3)
  expect((await sql`select error_kind from relay.attempts`)[0].error_kind).toBe(
    'abandoned',
  )
})

test('mixed destinations and duplicate IDs cannot claim, and a changed sibling is skipped after 2xx', async () => {
  const rows = await incident()
  const [other] =
    await sql`update relay.deliveries set status='dead' where status='delivered' returning id,updated_at::text as version`
  const send = vi.fn(async () => {
    await sql`update relay.deliveries set updated_at=clock_timestamp() where id=${rows[1].id}`
    return new Response(null, { status: 201 })
  })
  vi.stubGlobal('fetch', send)
  for (const invalid of [[rows[0], other], [rows[0], rows[0]], rows.slice(1)]) {
    expect(await (await request('replay', invalid)).json()).toEqual([])
  }
  expect(send).not.toHaveBeenCalled()
  expect(await (await request('replay', rows)).json()).toEqual([
    { id: rows[0].id },
    { id: rows[2].id },
  ])
  expect(send).toHaveBeenCalledTimes(1)
})

test('a full destination leaves no slot for a canary', async () => {
  const selection = await incident()
  await db.exec(`
    select relay.ingest('stripe','fixture','{}',null,null) from generate_series(1,5);
    select * from relay.claim((select id from relay.destinations where name='Orders'));
  `)
  const send = vi.fn()
  vi.stubGlobal('fetch', send)
  expect(await (await request('replay', selection)).json()).toEqual([])
  expect(send).not.toHaveBeenCalled()
  expect(
    await sql`select * from relay.deliveries where status='processing'`,
  ).toHaveLength(5)
  expect(
    await sql`select * from relay.deliveries where status='dead'`,
  ).toHaveLength(3)
})
