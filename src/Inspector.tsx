import { useEffect, useMemo, useRef, useState } from 'react'
import { X, Copy, Check, Download, RotateCcw } from 'lucide-react'
import {
  date,
  time,
  useLive,
  states,
  brands,
  type Detail,
  type Replay,
} from './log'

function Payload({ body }: { body: string }) {
  const [raw, setRaw] = useState(false)
  const content = useMemo(() => {
    const bytes = Uint8Array.from(atob(body), (c) => c.charCodeAt(0))
    let text = '',
      pretty = ''
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
      if (text.includes('\0')) throw Error()
    } catch {
      return { text: body, pretty: '', binary: true, size: bytes.length }
    }
    if (bytes.length < 65536) {
      try {
        pretty = JSON.stringify(JSON.parse(text), null, 2)
      } catch {
        /* Non-JSON payload */
      }
    }
    return {
      text,
      pretty: pretty.length < 131072 ? pretty : '',
      binary: false,
      size: bytes.length,
    }
  }, [body])
  const shown = raw || !content.pretty ? content.text : content.pretty
  return (
    <>
      <div className="line">
        <h3>Payload</h3>
        <code>{content.size.toLocaleString()} B</code>
        {content.pretty && (
          <button onClick={() => setRaw(!raw)}>
            {raw ? 'Format JSON' : 'Show raw'}
          </button>
        )}
        <a
          download="event.bin"
          href={
            'data:application/octet-stream;base64,' + body.replace(/\s/g, '')
          }
        >
          <Download size={14} /> Original
        </a>
      </div>
      {content.binary && <p>Binary payload shown as Base64.</p>}
      <pre tabIndex={0}>{shown.slice(0, 16384) || '(empty body)'}</pre>
      {shown.length > 16384 && (
        <p>
          Preview limited to 16,384 characters. Download the original for the
          full body.
        </p>
      )}
    </>
  )
}

export function Inspector({
  id,
  close,
  replay,
  revision,
  busy,
  message,
}: {
  id: string
  close: () => void
  replay: Replay
  revision: number
  busy: boolean
  message: string
}) {
  const payload = useLive<{ body: string }>('/dashboard/payload/' + id, 0, true)
  const ref = useRef<HTMLDialogElement>(null)
  const [copied, setCopied] = useState('')
  const { data: event, error } = useLive<Detail>(
    '/dashboard/events/' + id,
    revision,
  )
  useEffect(() => {
    const box = ref.current!
    box.showModal()
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      box.close()
      document.body.style.overflow = previous
    }
  }, [])
  const failed = event?.routes.filter((r) => r.status === 'dead') ?? []
  return (
    <dialog
      ref={ref}
      aria-label="Event details"
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
      onKeyDown={(e) => {
        if (
          e.key === 'r' &&
          !e.repeat &&
          !busy &&
          failed.length === 1 &&
          !e.ctrlKey &&
          !e.altKey &&
          !e.metaKey
        )
          replay(failed)
      }}
    >
      <article className="inspect">
        <div className="line">
          <strong>Event details</strong>
          <button className="close" aria-label="Close details" onClick={close}>
            <X size={18} />
          </button>
        </div>
        {error && <p role="alert">Could not refresh this event. Retrying…</p>}
        {!event && !error && <p>Loading event…</p>}
        {message && <p role="status">{message}</p>}
        {event && (
          <>
            <p>
              {brands[event.slug] ?? event.slug} ·{' '}
              {new Date(event.received_at).toLocaleDateString()}{' '}
              <code>{time(event.received_at)}</code>
            </p>
            <h2>{event.event_type ?? 'Untyped event'}</h2>
            <div className="line">
              <code>{id}</code>
              <button
                aria-label="Copy event ID"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(id)
                    setCopied('Copied')
                  } catch {
                    setCopied('Select the ID to copy')
                  }
                }}
              >
                {copied === 'Copied' ? <Check size={14} /> : <Copy size={14} />}
                {copied}
              </button>
            </div>
            {event.order_id && (
              <p>
                Order <code>{event.order_id}</code>
              </p>
            )}
            {event.routes.map((route) => (
              <section key={route.id}>
                <div className="line">
                  <h3>{route.name}</h3>
                  <span className={route.status}>{states[route.status]}</span>
                  {route.status === 'dead' && (
                    <button
                      className="primary"
                      disabled={busy || error}
                      onClick={() => replay([route])}
                    >
                      <RotateCcw size={14} />
                      Retry {route.name}
                    </button>
                  )}
                </div>
                <code>POST {route.endpoint}</code>
                {route.next && (
                  <p>
                    Next attempt due <code>{time(route.next)}</code>
                  </p>
                )}
                {!route.attempts.length && (
                  <p>Waiting for the first attempt.</p>
                )}
                {route.attempts.map((a, i) => (
                  <details key={a.id}>
                    <summary>
                      <span>#{route.attempts.length - i}</span>{' '}
                      {a.canary && 'Verification · '}
                      {date(a.started_at)} {time(a.started_at)} ·{' '}
                      {a.http_status
                        ? 'HTTP ' + a.http_status
                        : (a.error_kind ?? 'Sending')}{' '}
                      {a.latency_ms !== null
                        ? ' · ' + a.latency_ms + ' ms'
                        : ''}
                    </summary>
                    <code>POST {a.endpoint}</code>
                    <pre>
                      {a.response_excerpt || a.error_kind || 'No response body'}
                    </pre>
                  </details>
                ))}
              </section>
            ))}
            <section>
              {payload.data ? (
                <Payload body={payload.data.body} />
              ) : (
                <p>
                  {payload.error
                    ? 'Payload unavailable. Retrying…'
                    : 'Loading payload…'}
                </p>
              )}
              <details>
                <summary>Stored request headers</summary>
                <pre>{JSON.stringify(event.headers, null, 2)}</pre>
              </details>
            </section>
          </>
        )}
      </article>
    </dialog>
  )
}
