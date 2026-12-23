export const sources = {
  Stripe: 'payment_intent.succeeded',
  Shopify: 'orders/updated',
  GitHub: 'push',
}
export type Source = keyof typeof sources
export type Mode = 'healthy' | 'down' | 'slow'
export type Receiver = { name: string; endpoint: string; mock_mode: Mode }
export type Result = {
  name: string
  status: string
  total: number
  code: number | null
  latency: number | null
  attempts: number | null
}
export type Run = {
  source: Source
  at: number
  count: number
  ids: string[]
  ms: number
  error?: string
}

export async function api<T>(
  url: string,
  method = 'GET',
  data?: unknown,
): Promise<T> {
  const res = await fetch(url, {
    method,
    signal: AbortSignal.timeout(15000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  })
  if (!res.ok) throw new Error('HTTP ' + res.status)
  return res.json()
}

export function sample(source: Source, id: string) {
  const order = 'ORD-' + id
  const type = sources[source]
  switch (source) {
    case 'Stripe':
      return {
        id: 'evt_' + id,
        type,
        data: {
          object: {
            amount: 4900,
            currency: 'usd',
            metadata: { order_id: order },
          },
        },
      }
    case 'Shopify':
      return { type, order_id: order, fulfillment_status: 'fulfilled' }
    case 'GitHub':
      return {
        type,
        ref: 'refs/heads/main',
        repository: { full_name: 'example/store' },
        delivery_id: id,
      }
  }
}

export async function send(
  source: Source,
  count: number,
  progress: (done: number) => void,
): Promise<Run> {
  const at = Date.now()
  const ids: string[] = []
  let done = 0,
    next = 0,
    error
  const batch = crypto.randomUUID().slice(0, 8)
  // Each sample must reach the normal ingestion route and return an independent receipt.
  async function lane() {
    while (next < count) {
      const n = ++next
      try {
        const receipt = await api<{ event_id: string }>(
          '/ingest/' + source.toLowerCase(),
          'POST',
          sample(source, batch + '-' + n),
        )
        if (!receipt.event_id) throw new Error('Missing receipt')
        ids.push(receipt.event_id)
      } catch (e) {
        error = e instanceof Error ? e.message : 'Request failed'
      }
      progress(++done)
    }
  }
  await Promise.all(Array.from({ length: Math.min(count, 12) }, lane))
  return { source, at, count, ids, error, ms: Date.now() - at }
}
