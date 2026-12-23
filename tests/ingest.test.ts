import { spawn, type ChildProcess } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { once } from 'node:events'
import { PGlite } from '@electric-sql/pglite'
import { PGLiteSocketServer } from '@electric-sql/pglite-socket'
import { afterAll, beforeAll, expect, test } from 'vitest'

const db = new PGlite()
const socket = new PGLiteSocketServer({
  db,
  port: 0,
  host: '127.0.0.1',
  maxConnections: 2,
})
let edge: ChildProcess
let base: string
beforeAll(async () => {
  await db.exec('create role anon; create role authenticated')
  for (const file of readdirSync('supabase/migrations')
    .filter((f) => f.endsWith('.sql'))
    .sort()) {
    await db.exec(readFileSync('supabase/migrations/' + file, 'utf8'))
  }
  await db.exec(readFileSync('supabase/seed.sql', 'utf8'))
  await socket.start()
  const child = spawn(
    process.execPath,
    [
      'node_modules/deno/bin.cjs',
      'eval',
      `
    import {ingest} from './supabase/functions/ingest/app.ts'
    const server=Deno.serve({hostname:'127.0.0.1',port:0,onListen:({port})=>console.log(port)},ingest)
    await Deno.stdin.read(new Uint8Array(1))
    await server.shutdown()
  `,
    ],
    {
      env: {
        ...process.env,
        SUPABASE_DB_URL:
          'postgres://postgres@' + socket.getServerConn() + '/postgres',
      },
    },
  )
  edge = child
  child.stderr.pipe(process.stderr)
  const port = await Promise.race([
    once(child.stdout, 'data').then(([buf]) => Number(buf)),
    once(child, 'exit').then(() => {
      throw Error('Edge startup failed')
    }),
  ])
  base = 'http://127.0.0.1:' + port + '/ingest/'
}, 30000)
afterAll(async () => {
  edge?.stdin?.end()
  await socket.stop()
  await db.close()
})
function send(slug: string, body: BodyInit = '{}') {
  return fetch(base + slug, {
    method: 'POST',
    body,
    headers: {
      'content-type': 'application/json',
      authorization: 'Bearer fictional',
      cookie: 'demo=fictional',
    },
  })
}
test('preserves raw bytes and excludes credentials', async () => {
  const res = await send('stripe', new Uint8Array([0, 255, 123]))
  expect(res.status).toBe(202)
  const receipt = await res.json()
  expect(receipt.delivery_count).toBe(2)
  expect(
    (
      await db.query(
        "select encode(raw_body,'hex') as bytes,headers from relay.events where id=$1",
        [receipt.event_id],
      )
    ).rows,
  ).toEqual([
    { bytes: '00ff7b', headers: { 'content-type': 'application/json' } },
  ])
})
test('rejects unknown sources, unsupported methods and oversized bodies', async () => {
  expect((await send('unknown')).status).toBe(404)
  expect((await fetch(base + 'stripe')).status).toBe(405)
  expect((await send('stripe', 'x'.repeat(1048577))).status).toBe(413)
})
test('disabled routes and sources cannot produce stranded events', async () => {
  const source = "(select id from relay.sources where slug='github')"
  await db.exec("update relay.sources set enabled=false where slug='github'")
  expect((await send('github')).status).toBe(404)
  await db.exec(
    'update relay.sources set enabled=true; update relay.routes set enabled=false where source_id=' +
      source,
  )
  expect((await send('github')).status).toBe(503)
  expect(
    (await db.query('select * from relay.events where source_id=' + source))
      .rows,
  ).toHaveLength(0)
  await db.exec(
    "update relay.routes set enabled=true where destination_id=(select id from relay.destinations where name='Orders')",
  )
  expect((await (await send('github')).json()).delivery_count).toBe(1)
  await db.exec('update relay.routes set enabled=true')
})
test('a failed delivery insert rolls back the event', async () => {
  await db.exec(
    'alter table relay.deliveries add constraint simulate_failure check(false) not valid',
  )
  try {
    expect((await send('stripe', '{"order_id":"rollback"}')).status).toBe(503)
    expect(
      (await db.query("select * from relay.events where order_id='rollback'"))
        .rows,
    ).toHaveLength(0)
  } finally {
    await db.exec(
      'alter table relay.deliveries drop constraint simulate_failure',
    )
  }
})
test('100 concurrent requests produce 100 unique receipts and 200 queued deliveries', async () => {
  const start = performance.now()
  const responses = await Promise.all(
    Array.from({ length: 100 }, (_, i) =>
      send(
        'stripe',
        JSON.stringify({ type: 'payment', order_id: 'burst-' + i }),
      ),
    ),
  )
  expect(responses.filter((r) => r.status === 202)).toHaveLength(100)
  const ids = await Promise.all(
    responses.map(async (r) => (await r.json()).event_id),
  )
  expect(new Set(ids).size).toBe(100)
  const rows = await db.query<{ id: string }>(
    "select e.id from relay.events e join relay.deliveries d on d.event_id=e.id where e.order_id like 'burst-%' and d.status='pending' group by e.id having count(*)=2",
  )
  expect(rows.rows.map((r) => r.id).sort()).toEqual(ids.sort())
  console.log(
    'Local burst and reconciliation (ms)',
    Math.round(performance.now() - start),
  )
}, 10000)
