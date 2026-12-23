export type Job = {
  token: string
  event_id: string
  endpoint: string
  raw_body: Uint8Array<ArrayBuffer>
  headers: Record<string, string>
}

// Bound the stream before decoding. Invalid UTF-8 can expand when re-encoded.
async function preview(response: Response) {
  const reader = response.body?.getReader()
  if (!reader) return ''
  const bytes = new Uint8Array(4096)
  let used = 0
  try {
    while (used < bytes.length) {
      const { value, done } = await reader.read()
      if (done) break
      const part = value.subarray(0, bytes.length - used)
      bytes.set(part, used)
      used += part.length
    }
  } finally {
    void reader.cancel().catch(() => {})
  }
  const decoder = new TextDecoder()
  const text = decoder.decode(bytes.subarray(0, used)).replaceAll('\0', '')
  const { written } = new TextEncoder().encodeInto(text, bytes)
  return decoder.decode(bytes.subarray(0, written))
}

export async function deliver(job: Job, mockBase: string) {
  const started = performance.now()
  const elapsed = () => Math.round(performance.now() - started)
  const signal = AbortSignal.timeout(5000)
  try {
    const url = job.endpoint.startsWith('/mock/')
      ? mockBase + job.endpoint
      : job.endpoint
    const response = await fetch(url, {
      method: 'POST',
      body: job.raw_body,
      signal,
      redirect: 'manual',
      headers: { ...job.headers, 'X-Event-Id': job.event_id },
    })
    const excerpt = await preview(response)
    return { code: response.status, elapsed: elapsed(), excerpt, failure: null }
  } catch {
    return {
      code: null,
      elapsed: elapsed(),
      excerpt: null,
      failure: signal.aborted ? 'timeout' : 'network',
    }
  }
}
