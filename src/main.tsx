import '@fontsource-variable/inter/index.css'
import '@fontsource-variable/jetbrains-mono/index.css'
import { createRoot } from 'react-dom/client'
import { useEffect, useState } from 'react'
import { ScanLine, FlaskConical, Rows3 } from 'lucide-react'
import { Simulator } from './SimulatorView'
import { Dashboard } from './Dashboard'
import './styles.css'
import './dashboard.css'

function App() {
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
    <>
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
        </div>
      </nav>
      {sim ? <Simulator /> : <Dashboard />}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
