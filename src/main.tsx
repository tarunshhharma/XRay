import { createRoot } from 'react-dom/client'
import { ScanLine } from 'lucide-react'
import '@fontsource-variable/inter/index.css'
import '@fontsource-variable/jetbrains-mono/index.css'
import './styles.css'

function App() {
  return (
    <main className="mx-auto max-w-6xl px-6 sm:px-12">
      <header className="flex items-center gap-2 border-b py-5 text-xl font-semibold tracking-tight">
        <ScanLine aria-hidden /> XRay
      </header>
      <h1 className="mt-14 mb-6 text-3xl font-semibold tracking-tight">
        Event log
      </h1>
      <section className="border-y py-12">
        <p className="font-mono text-xs uppercase tracking-widest text-slate-600">
          Local preview
        </p>
        <h2 className="mt-3 text-xl font-medium">
          Event storage is disconnected
        </h2>
        <p className="mt-2 text-slate-600">
          This preview cannot receive or display webhooks yet.
        </p>
      </section>
    </main>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
