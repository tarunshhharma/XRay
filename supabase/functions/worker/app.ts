import postgres from 'npm:postgres@4.3.0'
import { deliver, type Job } from './delivery.ts'

const url = Deno.env.get('SUPABASE_DB_URL')
const secret = Deno.env.get('WORKER_SECRET')
const base = Deno.env.get('SUPABASE_URL')
if (!url || !base) throw new Error('Worker configuration missing')
const sql = postgres(url, {
  prepare: false,
  max: 2,
  idle_timeout: 20,
  connect_timeout: 5,
})

async function dispatch(job: Job) {
  const r = await deliver(job, base + '/functions/v1')
  await sql`select relay.finish(${job.token},${r.code},${r.elapsed},${r.excerpt},${r.failure})`
}

export async function worker(request: Request) {
  if (request.method !== 'POST') return new Response(null, { status: 405 })
  const supplied = request.headers.get('x-worker-secret')
  if (!supplied || supplied.length > 256)
    return new Response(null, { status: 401 })
  // Hosted deployments share one secret in Vault with pg_cron. Only the
  // comparison result leaves the database. Local tests use an environment key.
  const valid = secret
    ? secret === supplied
    : (
        await sql`select exists (select 1 from vault.decrypted_secrets
      where name='xray_worker_secret' and decrypted_secret=${supplied}) as valid`
      )[0].valid
  if (!valid) return new Response(null, { status: 401 })
  const target = (await request.json().catch(() => null))?.destination_id
  if (
    typeof target !== 'string' ||
    !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(target)
  )
    return new Response(null, { status: 400 })
  try {
    const jobs = await sql<Job[]>`select * from relay.claim(${target})`
    // Wait for all siblings even if one database write fails. The reaper
    // recovers any claim whose result could not be persisted.
    const results = await Promise.allSettled(jobs.map(dispatch))
    if (results.some((r) => r.status === 'rejected'))
      throw new Error('Incomplete batch')
    return Response.json({ claimed: jobs.length })
  } catch {
    return Response.json(
      { error: 'Worker database operation failed' },
      { status: 503 },
    )
  }
}
