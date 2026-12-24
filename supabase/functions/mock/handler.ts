// The adapter supplies serialized JSON. Bind as text first so postgres.js
// does not serialize the already encoded array a second time.
type Query = (
  statement: string,
  values?: string[],
) => Promise<Record<string, unknown>[]>
const receivers = ['/mock/orders', '/mock/analytics']
const modes = ['healthy', 'down', 'slow']

// Restrict the public simulator to seeded receivers and a single run of at most 100 IDs.
export async function mock(request: Request, query: Query) {
  const path = new URL(request.url).pathname.replace(/^\/functions\/v1/, '')
  const reply = (data: unknown, status = 200) =>
    Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } })
  if (path === '/mock/settings' && request.method === 'GET') {
    return reply(
      await query(
        "select name,endpoint,mock_mode from relay.destinations where endpoint in ('/mock/orders','/mock/analytics') order by endpoint desc",
      ),
    )
  }
  if (path === '/mock/settings' && request.method === 'PUT') {
    const data = await request.json().catch(() => null)
    if (!receivers.includes(data?.endpoint) || !modes.includes(data?.mode))
      return reply({ error: 'Invalid receiver or mode' }, 400)
    const [receiver] = await query(
      'update relay.destinations set mock_mode=$2 where endpoint=$1 and mock_mode is not null returning name,endpoint,mock_mode',
      [data.endpoint, data.mode],
    )
    return receiver
      ? reply(receiver)
      : reply({ error: 'Receiver missing' }, 404)
  }
  if (path === '/mock/results' && request.method === 'POST') {
    const ids = await request.json().catch(() => null)
    if (
      !Array.isArray(ids) ||
      ids.length < 1 ||
      ids.length > 100 ||
      ids.some(
        (id) =>
          typeof id !== 'string' ||
          !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id),
      )
    )
      return reply({ error: 'Invalid event IDs' }, 400)
    return reply(
      await query(
        `
      select t.name,d.status,count(*)::int as total,
        max(a.http_status) as code,max(a.latency_ms) as latency,
        sum(a.attempts)::int as attempts
      from relay.deliveries d join relay.destinations t on t.id=d.destination_id
      left join lateral (
        select http_status,latency_ms,count(*) over () as attempts from relay.attempts
        where delivery_id=d.id order by started_at desc limit 1
      ) a on true
      where d.event_id in (select jsonb_array_elements_text($1::text::jsonb)::uuid)
        and t.mock_mode is not null
      group by t.name,d.status order by t.name desc,d.status`,
        [JSON.stringify(ids)],
      ),
    )
  }
  if (!receivers.includes(path))
    return reply({ error: 'Unknown receiver' }, 404)
  if (request.method !== 'POST') return reply({ error: 'POST required' }, 405)
  await request.arrayBuffer()
  const [row] = await query(
    'select mock_mode from relay.destinations where endpoint=$1',
    [path],
  )
  if (!row?.mock_mode) return reply({ error: 'Receiver missing' }, 404)
  if (row.mock_mode === 'slow')
    await new Promise((resolve) => setTimeout(resolve, 4000))
  const failed = row.mock_mode === 'down'
  return reply(
    {
      receiver: path,
      event_id: request.headers.get('x-event-id'),
      received: !failed,
    },
    failed ? 500 : 200,
  )
}
