export type Receipt = { event_id: string | null; delivery_count: number }
type Input = {
  slug: string
  body: Uint8Array
  headers: Record<string, string>
  kind: string | null
  order: string | null
}
type Store = (input: Input) => Promise<Receipt | undefined>
const limit = 1024 * 1024

// Bound the stream even for requests with no Content-Length.
async function readBody(request: Request) {
  const reader = request.body?.getReader()
  if (!reader) return new Uint8Array()
  const chunks: Uint8Array[] = []
  let size = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > limit) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.length
  }
  return bytes
}

function label(value: unknown) {
  if (typeof value === 'number' && Number.isSafeInteger(value))
    return String(value)
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    value.length > 200 ||
    value.includes('\0') ||
    /[\uD800-\uDFFF]/u.test(value)
  )
    return null
  return value
}

// Metadata is optional. Invalid JSON and binary bodies are still deliverable.
function describe(body: Uint8Array, headers: Record<string, string>) {
  let data
  try {
    data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body))
  } catch {
    data = null
  }
  return {
    kind: label(
      headers['x-github-event'] ?? headers['x-shopify-topic'] ?? data?.type,
    ),
    order: label(data?.order_id ?? data?.data?.object?.metadata?.order_id),
  }
}

export async function handle(
  request: Request,
  store: Store,
): Promise<Response> {
  const reply = (status: number, error: string) =>
    Response.json({ error }, { status })
  const match =
    /^\/(?:functions\/v1\/)?ingest\/([a-z0-9][a-z0-9_-]{0,63})$/.exec(
      new URL(request.url).pathname,
    )
  if (!match) return reply(404, 'Unknown source')
  if (request.method !== 'POST')
    return new Response(null, { status: 405, headers: { Allow: 'POST' } })
  const body = await readBody(request).catch(() => undefined)
  if (body === undefined) return reply(400, 'Could not read request body')
  if (body === null) return reply(413, 'Payload exceeds 1 MiB')
  const headers: Record<string, string> = {}
  for (const key of ['content-type', 'x-github-event', 'x-shopify-topic']) {
    const value = request.headers.get(key)
    if (value) headers[key] = value
  }
  try {
    const receipt = await store({
      slug: match[1],
      body,
      headers,
      ...describe(body, headers),
    })
    if (!receipt) return reply(404, 'Unknown or disabled source')
    if (!receipt.event_id || receipt.delivery_count < 1)
      return reply(503, 'No active destinations')
    return Response.json(receipt, { status: 202 })
  } catch {
    return reply(503, 'Could not confirm storage. Retry later.')
  }
}
