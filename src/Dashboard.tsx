import { useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  Clock3,
  RotateCcw,
  Search,
  Send,
  X,
  Package,
  ChartNoAxesColumn,
  ScanLine,
  Radio,
} from 'lucide-react'
import { api } from './simulator'
import { Inspector } from './Inspector'
import {
  brands,
  states,
  time,
  date,
  useLive,
  type Route,
  type Failure,
  type Log,
  type Target,
  type Replay,
} from './log'

function Incident({
  items,
  replay,
  search,
  busy,
  verifying,
  failure,
}: {
  items: Failure[]
  replay: Replay
  search: (id: string) => void
  busy: boolean
  verifying: boolean
  failure?: string
}) {
  const ids = new Map<string, number>()
  let unknown = 0
  for (const item of items) {
    if (item.order_id) ids.set(item.order_id, (ids.get(item.order_id) ?? 0) + 1)
    else unknown++
  }
  const first = items[0]
  return (
    <section className="incident">
      <div>
        <AlertCircle size={22} />
        <div>
          <h2>{first.name} needs attention</h2>
          <p>
            {items.length}{' '}
            {items.length === 1 ? 'delivery has' : 'deliveries have'} exhausted
            retries since{' '}
            <code>
              {date(first.updated_at)} {time(first.updated_at)}
            </code>
            .
          </p>
          {items.length > 1 && (
            <p>
              We’ll send the oldest failure first. Only a 2xx response releases
              the rest.
            </p>
          )}
          {failure && (
            <p className="probe-error" role="alert">
              {failure}
            </p>
          )}
          <details>
            <summary>
              {ids.size} distinct order {ids.size === 1 ? 'ID' : 'IDs'}
              {unknown > 0 ? ' · ' + unknown + ' without an order ID' : ''}
            </summary>
            {ids.size === 0 ? (
              <p>No order IDs in these payloads.</p>
            ) : (
              <div className="orders">
                {Array.from(ids, ([id, count]) => (
                  <button key={id} onClick={() => search(id)}>
                    <Search size={12} />
                    {id}
                    {count > 1 ? ' × ' + count : ''}
                  </button>
                ))}
              </div>
            )}
          </details>
        </div>
      </div>
      <button className="retry" disabled={busy} onClick={() => replay(items)}>
        <RotateCcw size={15} />
        {verifying
          ? 'Verifying oldest…'
          : items.length > 1
            ? 'Verify 1, then retry ' + (items.length - 1)
            : 'Retry 1 to ' + first.name}
      </button>
    </section>
  )
}

function Outcome({ route: r }: { route: Route }) {
  const Icon =
    r.status === 'delivered'
      ? CheckCircle2
      : r.status === 'dead'
        ? AlertCircle
        : Clock3
  return (
    <span className={'outcome ' + r.status}>
      <Icon size={15} />
      {states[r.status]}
      <small>
        {r.status === 'retrying' && r.next
          ? 'Due ' + time(r.next)
          : r.code
            ? 'HTTP ' + r.code
            : r.error}
      </small>
    </span>
  )
}

function Empty() {
  return (
    <div className="first">
      <div className="diagram" aria-hidden="true">
        <div>
          <Send size={17} />
        </div>
        <i />
        <div>
          <ScanLine size={25} />
        </div>
        <svg width="54" height="72" viewBox="0 0 54 72" fill="none">
          <path
            d="M0 36H18Q27 36 27 27V24Q27 14 37 14H54 M18 36Q27 36 27 45V48Q27 58 37 58H54"
            stroke="currentColor"
          />
        </svg>
        <section>
          <div>
            <Package size={16} />
            Orders
          </div>
          <div>
            <ChartNoAxesColumn size={16} />
            Analytics
          </div>
        </section>
      </div>
      <h2>Waiting for the first event</h2>
      <p>Send a sample to see how each app responds.</p>
      <a href="#simulator" className="primary">
        Open simulator <ArrowRight size={15} />
      </a>
    </div>
  )
}

type Batch = { items: { id: string }[]; skipped: number }
function Feedback({ batch, clear }: { batch: Batch; clear: () => void }) {
  const [status, setStatus] = useState('Checking delivery progress…')
  useEffect(() => {
    if (!batch.items.length) {
      setStatus('No deliveries were still eligible.')
      return
    }
    let timer: number,
      stopped = false
    async function check() {
      try {
        const rows = await api<{ status: string }[]>(
          '/dashboard/progress',
          'POST',
          batch.items,
        )
        if (stopped) return
        const delivered = rows.filter((r) => r.status === 'delivered').length
        const failed = rows.filter((r) => r.status === 'dead').length
        const pending = batch.items.length - delivered - failed
        setStatus(
          'Replay · ' +
            delivered +
            ' of ' +
            batch.items.length +
            ' delivered' +
            (pending ? ' · ' + pending + ' in progress' : '') +
            (failed ? ' · ' + failed + ' need attention' : ''),
        )
        if (!pending) return
      } catch {
        if (!stopped) setStatus('Refreshing replay progress…')
      }
      if (!stopped) timer = window.setTimeout(check, 1500)
    }
    void check()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [batch])
  return (
    <div className="feedback" role="status">
      {status}
      {batch.skipped > 0 ? ' · ' + batch.skipped + ' skipped' : ''}
      <button onClick={clear} aria-label="Dismiss replay progress">
        <X size={15} />
      </button>
    </div>
  )
}

export function Dashboard() {
  const [exact, setExact] = useState(false)
  const [q, setQ] = useState(''),
    [source, setSource] = useState(''),
    [status, setStatus] = useState('')
  const [page, setPage] = useState(0),
    [open, setOpen] = useState('')
  const [revision, refresh] = useState(0),
    [busy, setBusy] = useState(false)
  const [message, setMessage] = useState(''),
    [batch, setBatch] = useState<Batch>()
  const [probe, setProbe] = useState<{
    name: string
    snapshot?: Failure[]
    error?: string
  }>()
  const search = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const params = new URLSearchParams({
    q: exact ? q : q.trim(),
    exact: exact ? '1' : '',
    source,
    status,
    page: String(page),
  })
  const { data, error, at } = useLive<Log>(
    '/dashboard/events?' + params,
    revision,
  )
  const events = data?.events ?? []
  const failures = new Map<string, Failure[]>()
  for (const item of data?.failures ?? []) {
    if (!failures.has(item.name)) failures.set(item.name, [])
    failures.get(item.name)!.push(item)
  }
  // Polling temporarily removes the in-flight delivery from the dead list.
  // Keep this action's original count and order IDs until verification finishes.
  if (probe?.snapshot) failures.set(probe.name, probe.snapshot)
  const destinations = Array.from(
    new Set(events.flatMap((e) => e.routes.map((r) => r.name))),
  )
  const filtered = !!(q || source || status)
  const reset = (value = '') => {
    setPage(0)
    setSource('')
    setStatus('')
    setQ(value)
    setExact(!!value)
  }

  function changePage(value: number) {
    setPage(value)
    list.current?.scrollIntoView({ block: 'start' })
  }
  const replay: Replay = async (targets) => {
    if (busy || error || !targets.length) return
    setBusy(true)
    setBatch(undefined)
    setMessage('')
    const name = targets[0].name
    const bulk = targets.length > 1
    setProbe(bulk ? { name, snapshot: failures.get(name) } : undefined)
    try {
      const items = await api<{ id: string }[] | { error: string }>(
        '/dashboard/replay',
        'POST',
        targets.map(({ id, version }) => ({ id, version })),
      )
      if (!Array.isArray(items)) {
        setProbe({
          name,
          error:
            'Verification failed · ' +
            items.error +
            '. No other deliveries queued.',
        })
        return
      }
      if (bulk && !items.length) {
        setProbe({
          name,
          error:
            'Verification stopped. The incident changed or all slots are busy. Check the latest deliveries.',
        })
        return
      }
      setProbe(undefined)
      setBatch({ items, skipped: targets.length - items.length })
      setMessage(
        items.length
          ? 'Queued for retry.'
          : 'Already handled. Nothing was sent again.',
      )
    } catch {
      if (bulk) {
        setProbe({
          name,
          error:
            'Could not confirm verification. Check the attempt history before trying again.',
        })
        return
      }
      setMessage(
        'Could not confirm replay. Check the delivery status before retrying.',
      )
    } finally {
      setBusy(false)
      refresh((n) => n + 1)
    }
  }
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (
        open ||
        e.altKey ||
        e.metaKey ||
        e.ctrlKey ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement
      )
        return
      if (e.key === '/') {
        e.preventDefault()
        search.current?.focus()
        return
      }
      const rows = Array.from(
        list.current?.querySelectorAll<HTMLButtonElement>('.entry') ?? [],
      )
      const index = rows.findIndex((row) => row === document.activeElement)
      if (e.key === 'j' || e.key === 'k') {
        e.preventDefault()
        const next = index < 0 ? 0 : index + (e.key === 'j' ? 1 : -1)
        rows[Math.max(0, Math.min(rows.length - 1, next))]?.focus()
      }
      if (e.key === 'r' && !e.repeat && index >= 0) {
        const event = events[index]
        const failed = event.routes.filter((r) => r.status === 'dead')
        if (failed.length === 1) replay(failed)
        else {
          setMessage(
            failed.length
              ? 'Choose a destination to retry.'
              : 'Only exhausted deliveries can be replayed.',
          )
          setOpen(event.id)
        }
      }
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  })
  return (
    <main className="dashboard">
      <div className="heading">
        <h1>Event log</h1>
        <span className="sync">
          {!error && at && (
            <>
              <Radio size={15} /> Updated{' '}
              <code>{at.toLocaleTimeString('en-GB')}</code>
            </>
          )}
        </span>
      </div>
      {error && (
        <div role="alert">
          Updates unavailable. Showing the last response while reconnecting.
        </div>
      )}
      {Array.from(failures, ([name, items]) => (
        <Incident
          key={name}
          items={items}
          verifying={busy && probe?.name === name}
          failure={probe?.name === name ? probe.error : undefined}
          busy={busy || error}
          replay={replay}
          search={(id) => reset(id)}
        />
      ))}
      {filtered && failures.size > 0 && (
        <p className="scope">
          Recovery applies to the incident above. Filters only change the event
          list.
        </p>
      )}
      {data?.failures.length === 1000 && (
        <p>Showing the oldest 1,000 failed deliveries. More may be waiting.</p>
      )}
      {message.startsWith('Could') && <p role="alert">{message}</p>}
      {batch && <Feedback batch={batch} clear={() => setBatch(undefined)} />}
      <div className="filters">
        <div className="search">
          <Search size={17} />
          <input
            type="search"
            ref={search}
            aria-label="Search events"
            maxLength={200}
            placeholder="Search order ID, event ID or type"
            value={q}
            onChange={(e) => {
              setExact(false)
              setQ(e.target.value)
              setPage(0)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') search.current?.blur()
            }}
          />
          <kbd>/</kbd>
        </div>
        <select
          aria-label="Source filter"
          value={source}
          onChange={(e) => {
            setSource(e.target.value)
            setPage(0)
          }}
        >
          <option value="">All sources</option>
          {Object.entries(brands).map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        <select
          aria-label="Delivery status"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value)
            setPage(0)
          }}
        >
          <option value="">All statuses</option>
          {Object.entries(states).map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        {filtered && <button onClick={() => reset()}>Clear</button>}
      </div>
      <div ref={list} className="ledger" aria-label="Events">
        {!!events.length && (
          <div className="columns">
            <span>Received</span>
            <span>Source</span>
            <span>Event / order</span>
            {destinations.map((name) => (
              <span key={name}>{name}</span>
            ))}
            <span />
          </div>
        )}
        {!data && !error && <div className="waiting">Loading events…</div>}
        {data &&
          !events.length &&
          (filtered || page ? (
            <div className="waiting">
              No events match this view.{' '}
              <button onClick={() => reset()}>Show all events</button>
            </div>
          ) : (
            <Empty />
          ))}
        {events.map((event) => (
          <button
            key={event.id}
            className="entry"
            onClick={() => {
              setMessage('')
              setOpen(event.id)
            }}
          >
            <span className="when">
              {time(event.received_at)}
              <small>{date(event.received_at)}</small>
            </span>
            <span className="provider">{brands[event.slug] ?? event.slug}</span>
            <span className="kind" title={event.event_type ?? event.id}>
              {event.event_type || 'Untyped event'}
              <small>{event.order_id ?? event.id.slice(0, 12)}</small>
            </span>
            {destinations.map((name) => {
              const r = event.routes.find((r) => r.name === name)
              return (
                <span className="route" key={name} aria-label={name}>
                  <span>{name}</span>
                  {r ? <Outcome route={r} /> : '—'}
                </span>
              )
            })}
            <ChevronRight size={16} aria-hidden />
          </button>
        ))}
      </div>
      {!!data?.total && !!events.length && (
        <footer>
          <span>
            {page * 25 + 1}–{page * 25 + events.length} of {data.total} events
          </span>
          <span className="keys">
            <kbd>j</kbd>
            <kbd>k</kbd> Navigate <kbd>↵</kbd> Inspect <kbd>r</kbd> Retry
            failure
          </span>
          <div>
            <button
              aria-label="Previous page"
              disabled={!page}
              onClick={() => changePage(page - 1)}
            >
              <ChevronLeft size={16} />
            </button>
            <button
              aria-label="Next page"
              disabled={(page + 1) * 25 >= data.total}
              onClick={() => changePage(page + 1)}
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </footer>
      )}
      {open && (
        <Inspector
          id={open}
          close={() => setOpen('')}
          replay={replay}
          revision={revision}
          busy={busy || error}
          message={message}
        />
      )}
    </main>
  )
}
