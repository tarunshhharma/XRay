import { dashboard } from '../supabase/functions/dashboard/handler.ts'
import type { Plugin } from 'vite'
import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { Readable } from 'node:stream'
import { handle, type Receipt } from '../supabase/functions/ingest/handler.ts'
import { mock } from '../supabase/functions/mock/handler.ts'
import { deliver, type Job } from '../supabase/functions/worker/delivery.ts'

// Disposable local database. Same migrations, request handlers and HTTP sender as the hosted app.
export function simulator(): Plugin {
  return {
    name: 'local-simulator',
    apply: 'serve',
    async configureServer(server) {
      if (!server.httpServer) return
      const db = new PGlite()
      await db.exec('create role anon; create role authenticated')
      for (const file of readdirSync('supabase/migrations')
        .filter((f) => f.endsWith('.sql'))
        .sort()) {
        await db.exec(readFileSync('supabase/migrations/' + file, 'utf8'))
      }
      await db.exec(readFileSync('supabase/seed.sql', 'utf8'))
      const query = async (statement: string, values: string[] = []) =>
        (await db.query<Record<string, unknown>>(statement, values)).rows
      server.middlewares.use(async (req, res, next) => {
        if (!/^\/(dashboard|mock|ingest)\//.test(req.url ?? '')) return next()
        try {
          const request = new Request('http://localhost' + req.url, {
            method: req.method,
            headers: req.headers as Record<string, string>,
            ...(['GET', 'HEAD'].includes(req.method!)
              ? {}
              : {
                  body: Readable.toWeb(req) as ReadableStream<Uint8Array>,
                  duplex: 'half',
                }),
          })
          const response = req.url!.startsWith('/dashboard/')
            ? await dashboard(
                request,
                query,
                'http://' +
                  (req.socket.localAddress === '::1' ? '[::1]' : '127.0.0.1') +
                  ':' +
                  req.socket.localPort,
              )
            : req.url!.startsWith('/mock/')
              ? await mock(request, query)
              : await handle(
                  request,
                  async (input) =>
                    (
                      await db.query<Receipt>(
                        'select * from relay.ingest($1,$2,$3,$4,$5)',
                        [
                          input.slug,
                          input.body,
                          JSON.stringify(input.headers),
                          input.kind,
                          input.order,
                        ],
                      )
                    ).rows[0],
                )
          res.writeHead(response.status, Object.fromEntries(response.headers))
          res.end(new Uint8Array(await response.arrayBuffer()))
        } catch {
          res.writeHead(500)
          res.end()
        }
      })
      const tick = async () => {
        const address = server.httpServer?.address()
        if (!address || typeof address === 'string') return
        const host = address.address === '::1' ? '[::1]' : '127.0.0.1'
        await db.query('select relay.reap()')
        const { rows } = await db.query<{ id: string }>(
          'select id from relay.ready_destinations',
        )
        for (const { id } of rows) {
          const jobs = await db.query<Job>('select * from relay.claim($1)', [
            id,
          ])
          for (const job of jobs.rows) {
            void deliver(job, 'http://' + host + ':' + address.port)
              .then((r) =>
                db.query('select relay.finish($1,$2,$3,$4,$5)', [
                  job.token,
                  r.code,
                  r.elapsed,
                  r.excerpt,
                  r.failure,
                ]),
              )
              .catch(console.error)
          }
        }
      }
      const timer = setInterval(() => void tick().catch(console.error), 500)
      server.httpServer.once('close', () => {
        clearInterval(timer)
        void db.close()
      })
    },
  }
}
