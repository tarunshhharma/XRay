import { deliver, type Job } from '../worker/delivery.ts'

// The adapter supplies serialized JSON. Bind as text first so postgres.js
// does not serialize the already encoded array a second time.
type Query = (
  sql: string,
  values?: string[],
) => Promise<Record<string, unknown>[]>
const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const reply = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { 'cache-control': 'no-store' } })

// Keep payload bytes and attempt bodies out of the polling response.
const list = `
with matching as (
 select e.id,e.event_type,e.order_id,e.received_at,s.slug
 from relay.events e join relay.sources s on s.id=e.source_id
 where (case when $5='1' then e.order_id=$1 else $1='' or strpos(lower(concat_ws(' ',e.id,e.event_type,e.order_id,s.slug)),lower($1))>0 end)
 and ($2='' or s.slug=$2)
 and ($3='' or exists(select 1 from relay.deliveries d where d.event_id=e.id and d.status=$3))
), page as (
 select * from matching order by received_at desc,id desc limit 25 offset $4::int
)
select (select count(*)::int from matching) as total,
 (select coalesce(json_agg(entry order by received_at desc,id desc),'[]') from (
   select page.*, (select json_agg(json_build_object('id',d.id,'name',t.name,'status',d.status,
     'version',d.updated_at::text,'next',d.next_attempt_at,'code',a.http_status,'error',a.error_kind)
     order by t.name desc)
     from relay.deliveries d join relay.destinations t on t.id=d.destination_id
     left join lateral (select http_status,error_kind from relay.attempts where delivery_id=d.id
       order by started_at desc limit 1) a on true where d.event_id=page.id) as routes
   from page) entry) as events,
 (select coalesce(json_agg(i order by i.updated_at,i.id),'[]') from (
   select d.id,d.updated_at,d.updated_at::text as version,t.name,e.order_id
   from relay.deliveries d join relay.destinations t on d.destination_id=t.id
   join relay.events e on e.id=d.event_id where d.status='dead'
   order by d.updated_at,d.id limit 1000) i) as failures`

const detail = `
select e.id,e.event_type,e.received_at,e.headers,e.order_id,s.slug,
 (select json_agg(json_build_object('id',d.id,'name',t.name,'endpoint',t.endpoint,
   'status',d.status,'version',d.updated_at::text,'next',d.next_attempt_at,
   'attempts',(select coalesce(json_agg(a order by started_at desc),'[]')
     from relay.attempts a where a.delivery_id=d.id)) order by t.name desc)
 from relay.deliveries d join relay.destinations t on t.id=d.destination_id where d.event_id=e.id) as routes
from relay.events e join relay.sources s on s.id=e.source_id where e.id=$1`

// Compare the failure timestamp too. A stale tab cannot retry a new failure
// cycle, even if the same delivery is dead again.
const replay = `
update relay.deliveries d set status='retrying',next_attempt_at=now(),
  failures_since_replay=0,updated_at=clock_timestamp()
from jsonb_to_recordset($1::text::jsonb) as selected(id uuid,version timestamptz)
where d.id=selected.id and d.status='dead' and d.updated_at=selected.version
returning d.id`

export async function dashboard(req: Request, query: Query, mockBase: string) {
  const url = new URL(req.url)
  const path = url.pathname.replace(/^\/functions\/v1/, '')
  const get = (key: string) => url.searchParams.get(key) ?? ''
  if (req.method === 'GET' && path === '/dashboard/events') {
    const page = Number(get('page'))
    if (
      !Number.isSafeInteger(page) ||
      page < 0 ||
      page > 1000000 ||
      get('q').length > 200
    )
      return reply({ error: 'Invalid search' }, 400)
    return reply(
      (
        await query(list, [
          get('q'),
          get('source'),
          get('status'),
          String(page * 25),
          get('exact'),
        ])
      )[0],
    )
  }
  if (req.method === 'GET' && path.startsWith('/dashboard/payload/')) {
    const id = path.slice('/dashboard/payload/'.length)
    if (!uuid.test(id)) return reply({ error: 'Invalid event ID' }, 400)
    const [payload] = await query(
      "select encode(raw_body,'base64') as body from relay.events where id=$1",
      [id],
    )
    return payload ? reply(payload) : reply({ error: 'Event not found' }, 404)
  }
  if (req.method === 'GET' && path.startsWith('/dashboard/events/')) {
    const id = path.slice('/dashboard/events/'.length)
    if (!uuid.test(id)) return reply({ error: 'Invalid event ID' }, 400)
    const [event] = await query(detail, [id])
    return event ? reply(event) : reply({ error: 'Event not found' }, 404)
  }
  if (
    req.method === 'POST' &&
    (path === '/dashboard/replay' || path === '/dashboard/progress')
  ) {
    const rows = await req.json().catch(() => null)
    if (
      !Array.isArray(rows) ||
      !rows.length ||
      rows.length > 1000 ||
      rows.some((r) => typeof r?.id !== 'string' || !uuid.test(r.id))
    )
      return reply({ error: 'Invalid selection' }, 400)
    if (path === '/dashboard/progress')
      return reply(
        await query(
          'select id,status from relay.deliveries where id in (select id from jsonb_to_recordset($1::text::jsonb) as selected(id uuid))',
          [JSON.stringify(rows)],
        ),
      )
    if (
      rows.some(
        (r) =>
          typeof r.version !== 'string' ||
          !Number.isFinite(Date.parse(r.version)),
      )
    )
      return reply({ error: 'Invalid version' }, 400)
    const selection = JSON.stringify(rows)
    if (rows.length === 1) return reply(await query(replay, [selection]))

    // The DB selects the endpoint and original bytes. Never forward client URLs.
    const [job] = await query(
      'select * from relay.claim_canary($1::text::jsonb)',
      [selection],
    )
    if (!job) return reply([])
    const result = await deliver(job as Job, mockBase)
    const accepted = await query(
      'select * from relay.finish_canary($1,$2::text::jsonb,$3::text::jsonb)',
      [String(job.token), JSON.stringify(result), selection],
    )
    if (result.code === null || result.code < 200 || result.code > 299)
      return reply({ error: result.failure ?? 'HTTP ' + result.code })
    return reply(accepted)
  }
  return reply({ error: 'Unknown dashboard route' }, 404)
}
