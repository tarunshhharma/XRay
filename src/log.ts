import { useState, useEffect } from 'react'
import { api } from './simulator'

export const states = {
  delivered: 'Delivered',
  dead: 'Needs action',
  retrying: 'Retrying',
  pending: 'Queued',
  processing: 'Sending',
}
export type Status = keyof typeof states
export type Target = { id: string; version: string; name: string }
export type Failure = Target & { updated_at: string; order_id: string | null }
type Attempt = {
  canary: boolean
  id: string
  endpoint: string
  started_at: string
  http_status: number | null
  latency_ms: number | null
  error_kind: string | null
  response_excerpt: string | null
}
export type Route = Target & {
  status: Status
  code: number | null
  next: string | null
  error: string | null
}
export type Entry = {
  id: string
  slug: string
  received_at: string
  order_id: string | null
  event_type: string | null
  routes: Route[]
}
export type Detail = Omit<Entry, 'routes'> & {
  headers: Record<string, string>
  routes: (Route & { endpoint: string; attempts: Attempt[] })[]
}
export type Log = { events: Entry[]; failures: Failure[]; total: number }
export const brands: Record<string, string> = {
  stripe: 'Stripe',
  shopify: 'Shopify',
  github: 'GitHub',
}
export const time = (value: string) =>
  new Date(value).toLocaleTimeString('en-GB', { hour12: false })
export const date = (value: string) =>
  new Date(value).toLocaleDateString('en-GB', {
    month: 'short',
    day: '2-digit',
  })
export type Replay = (items: Target[]) => void

// Poll only the open view. Ignore late responses after a filter or event change.
export function useLive<T>(url: string, revision: number, once = false) {
  const [snapshot, setSnapshot] = useState<{ url: string; data: T; at: Date }>()
  const [error, setError] = useState(false)
  useEffect(() => {
    let cancelled = false,
      timer: number
    async function read() {
      try {
        const data = await api<T>(url)
        if (cancelled) return
        setSnapshot({ data, url, at: new Date() })
        setError(false)
        if (once) return
      } catch {
        if (!cancelled) setError(true)
      }
      if (!cancelled)
        timer = window.setTimeout(read, document.hidden ? 15000 : 2500)
    }
    void read()
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [url, revision, once])
  return {
    data: snapshot?.url === url ? snapshot.data : undefined,
    at: snapshot?.at,
    error,
  }
}
