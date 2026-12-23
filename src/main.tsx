import { createRoot } from 'react-dom/client'
import { useEffect, useState } from 'react'
import {
  ScanLine,
  Send,
  Layers,
  Package,
  ChartNoAxesColumn,
  ChevronDown,
  ArrowRight,
  FlaskConical,
  RotateCw,
} from 'lucide-react'
import {
  api,
  send,
  sample,
  sources,
  type Mode,
  type Source,
  type Receiver,
  type Result,
  type Run,
} from './simulator'
import '@fontsource-variable/inter/index.css'
import '@fontsource-variable/jetbrains-mono/index.css'
import './styles.css'

const modes = {
  healthy: ['Healthy', '200'],
  down: ['Down', '500'],
  slow: ['Slow', '4 s'],
}
const labels: Record<string, string> = {
  pending: 'Queued',
  processing: 'Sending',
  retrying: 'Retrying',
  dead: 'Needs action',
  delivered: 'Delivered',
}

function Results({ run }: { run: Run }) {
  const [rows, setRows] = useState<Result[]>([])
  const [missing, setMissing] = useState(false)
  const [offline, setOffline] = useState(false)
  useEffect(() => {
    if (!run.ids.length) return
    let stopped = false,
      timer: number
    const poll = async () => {
      try {
        const data = await api<Result[]>('/mock/results', 'POST', run.ids)
        if (stopped) return
        setRows(data)
        setOffline(false)
        if (!data.length) {
          setMissing(true)
          return
        }
        if (data.every((row) => ['delivered', 'dead'].includes(row.status)))
          return
      } catch {
        if (!stopped) setOffline(true)
      }
      if (!stopped) timer = window.setTimeout(poll, 1000)
    }
    void poll()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [run])
  return (
    <div>
      <div className="summary">
        <strong>
          {run.ids.length} of {run.count} accepted
        </strong>
        <span>
          {run.source} · {run.ms} ms
        </span>
      </div>
      {run.error && (
        <p role="alert">
          {run.count - run.ids.length} unconfirmed. {run.error}. Some requests
          may have reached XRay.
        </p>
      )}
      {missing && (
        <p role="status">
          This run is no longer in the database. Send another sample to start a
          new run.
        </p>
      )}
      {offline && (
        <p role="alert">Delivery updates unavailable. Reconnecting…</p>
      )}
      {!!run.ids.length && !rows.length && !offline && !missing && (
        <p role="status">Checking deliveries…</p>
      )}
      <div aria-live="polite">
        {rows.map((r) => (
          <div className="result" key={r.name + r.status}>
            <b>{r.name}</b>
            <span className={r.status}>
              {r.total} {labels[r.status]}
            </span>
            <span>
              {r.attempts ?? 0} {r.attempts === 1 ? 'attempt' : 'attempts'}
            </span>
            <span>
              {r.code ? 'HTTP ' + r.code : '—'}
              {r.latency !== null
                ? ' · ' + r.latency + ' ms' + (r.total > 1 ? ' max' : '')
                : ''}
            </span>
          </div>
        ))}
      </div>
      {rows.some((r) => r.status === 'retrying') && (
        <p>
          Switch the failing receiver to Healthy. XRay retries automatically.
        </p>
      )}
      {rows.some((r) => r.status === 'dead') && (
        <p role="alert">
          Automatic retries ended. Changing the receiver won’t replay these
          deliveries.
        </p>
      )}
      {!!run.ids.length && (
        <details>
          <summary>Accepted event IDs ({run.ids.length})</summary>
          <pre>{run.ids.join('\n')}</pre>
        </details>
      )}
    </div>
  )
}

function App() {
  const [receivers, setReceivers] = useState<Receiver[]>([])
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [source, setSource] = useState<Source>('Stripe')
  const [progress, setProgress] = useState('')
  const [runs, setRuns] = useState<Run[]>(() =>
    JSON.parse(sessionStorage.getItem('xray-runs') ?? '[]'),
  )
  const [index, setIndex] = useState(0)
  async function load() {
    try {
      const data = await api<Receiver[]>('/mock/settings')
      if (data.length !== 2) throw Error()
      setReceivers(data)
      setError('')
    } catch {
      setError('Cannot load receivers. Check that the simulator is running.')
    }
  }
  useEffect(() => {
    void load()
    window.addEventListener('focus', load)
    return () => window.removeEventListener('focus', load)
  }, [])
  async function change(endpoint: string, mode: Mode) {
    setSaving(true)
    try {
      const updated = await api<Receiver>('/mock/settings', 'PUT', {
        endpoint,
        mode,
      })
      setReceivers((prev) =>
        prev.map((r) => (r.endpoint === endpoint ? updated : r)),
      )
      setError('')
    } catch {
      setError('Could not confirm the receiver mode. Reload its settings.')
    } finally {
      setSaving(false)
    }
  }
  async function start(count: number) {
    setProgress('0 / ' + count)
    try {
      const run = await send(source, count, (n) =>
        setProgress(n + ' / ' + count),
      )
      const history = [run, ...runs].slice(0, 10)
      setRuns(history)
      setIndex(0)
      sessionStorage.setItem('xray-runs', JSON.stringify(history))
    } finally {
      setProgress('')
    }
  }
  const disabled = !!progress || saving || !!error || !receivers.length
  return (
    <main>
      <header>
        <strong>
          <ScanLine size={25} />
          XRay
        </strong>
        <span>
          <FlaskConical size={16} />{' '}
          {import.meta.env.DEV ? 'Local simulator' : 'Simulator'}
        </span>
      </header>
      <h1>Test delivery</h1>
      <p>
        Send a sample to both apps. Change either response to test how XRay
        handles an outage.
      </p>
      {error && (
        <div role="alert">
          {error}{' '}
          <button onClick={load}>
            <RotateCw size={14} /> Reload
          </button>
        </div>
      )}
      <section className="setup">
        <div className="source">
          <label htmlFor="source">Event source</label>
          <div className="select">
            <select
              id="source"
              value={source}
              disabled={!!progress}
              onChange={(e) => setSource(e.target.value as Source)}
            >
              {Object.keys(sources).map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
            <ChevronDown size={17} />
          </div>
          <code>{sources[source]}</code>
          <details>
            <summary>Sample payload</summary>
            <pre>{JSON.stringify(sample(source, 'example-1'), null, 2)}</pre>
          </details>
        </div>
        <div className="fork" aria-hidden="true">
          <ArrowRight size={21} />
        </div>
        <div className="receivers">
          <h2>Receiver responses</h2>
          {!receivers.length && !error && <p>Loading receivers…</p>}
          {receivers.map((r) => (
            <fieldset key={r.endpoint} disabled={saving}>
              <legend>{r.name}</legend>
              <div className="name" aria-hidden="true">
                {r.name === 'Orders' ? (
                  <Package size={18} />
                ) : (
                  <ChartNoAxesColumn size={18} />
                )}
                {r.name}
              </div>
              <div className="switch">
                {Object.entries(modes).map(([key, [text, code]]) => (
                  <button
                    key={key}
                    className={key}
                    aria-pressed={r.mock_mode === key}
                    onClick={() => change(r.endpoint, key as Mode)}
                  >
                    {text} <small>{code}</small>
                  </button>
                ))}
              </div>
            </fieldset>
          ))}
        </div>
      </section>
      <div className="actions">
        <button
          className="primary"
          disabled={disabled}
          onClick={() => start(1)}
        >
          <Send size={16} /> Send 1 event
        </button>
        <button disabled={disabled} onClick={() => start(100)}>
          <Layers size={16} /> Send 100 events
        </button>
        <span role="status">
          {progress
            ? 'Sending ' + progress
            : 'Slow returns 200 after 4 seconds.'}
        </span>
      </div>
      <section className="results">
        <div className="title">
          <h2>Delivery results</h2>
          {runs.length > 0 && (
            <select
              aria-label="Test run"
              value={index}
              onChange={(e) => setIndex(Number(e.target.value))}
            >
              {runs.map((r, i) => (
                <option key={r.at} value={i}>
                  {i === 0 ? 'Latest · ' : ''}
                  {new Date(r.at).toLocaleTimeString()} · {r.source} × {r.count}
                </option>
              ))}
            </select>
          )}
        </div>
        {runs[index] ? (
          <Results key={runs[index].at} run={runs[index]} />
        ) : (
          <div className="empty">
            Send an event to see each app’s response and retry attempts.
          </div>
        )}
      </section>
    </main>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
