import '@fontsource-variable/inter/index.css'
import '@fontsource-variable/jetbrains-mono/index.css'
import { createRoot } from 'react-dom/client'
import { useEffect, useState } from 'react'
import { Layers, ScanLine, FlaskConical, Rows3 } from 'lucide-react'
import { Simulator } from './SimulatorView'
import { Dashboard } from './Dashboard'
import './styles.css'
import './dashboard.css'
import './film.css'

function initialFilm() {
  try {
    return localStorage.getItem('xray.appearance') !== 'paper'
  } catch {
    return true
  }
}

function App() {
  const [film, setFilm] = useState(initialFilm)
  function toggleFilm() {
    setFilm(!film)
    try {
      localStorage.setItem('xray.appearance', film ? 'paper' : 'film')
    } catch {
      // Keep switching available when browser storage is blocked.
    }
  }
  const [sim, setSim] = useState(location.hash === '#simulator')
  useEffect(() => {
    const route = () => {
      setSim(location.hash === '#simulator')
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', route)
    return () => window.removeEventListener('hashchange', route)
  }, [])
  useEffect(() => {
    document.title = 'XRay · ' + (sim ? 'Simulator' : 'Event log')
  }, [sim])
  return (
    <div className={film ? 'film' : undefined}>
      <nav className="bar" aria-label="Workspace">
        <div>
          <a className="brand" href="#events">
            <ScanLine size={26} strokeWidth={2.4} />
            XRay
          </a>
          <a href="#events" aria-current={!sim ? 'page' : undefined}>
            <Rows3 size={16} />
            Event log
          </a>
          <a href="#simulator" aria-current={sim ? 'page' : undefined}>
            <FlaskConical size={16} />
            Simulator
          </a>
          <span>{import.meta.env.DEV ? 'Local' : 'Demo'} workspace</span>
          <button
            className="appearance"
            onClick={toggleFilm}
            aria-label={
              film ? 'Switch to original design' : 'Switch to X-ray film'
            }
            title={film ? 'Switch to original design' : 'Switch to X-ray film'}
          >
            <Layers size={16} />
            <b>{film ? 'Original' : 'X-ray film'}</b>
          </button>
        </div>
      </nav>
      {sim ? <Simulator /> : <Dashboard />}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
