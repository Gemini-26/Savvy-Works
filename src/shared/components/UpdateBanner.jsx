import { useEffect, useState } from 'react'
import { RotateCw } from 'lucide-react'
import { refreshApp } from '../utils/refreshApp'

const CHECK_EVERY_MS = 15 * 60 * 1000

// A tab or phone that keeps the app open never fully reloads, so it carried on
// with the version it opened with (e.g. the Dashboard still counting the old
// way after a fix went live). This asks for a newer version every 15 minutes
// and whenever the app comes back to the front, and once one has arrived shows
// a bar with a Refresh button. It never reloads by itself, so nothing typed
// into a form is lost.
export default function UpdateBanner() {
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    const sw = navigator.serviceWorker
    // The very first install also "changes controller" — that isn't an update.
    const hadController = !!sw.controller

    const check = () => sw.getRegistration().then(reg => reg?.update()).catch(() => {})
    const onVisible = () => { if (document.visibilityState === 'visible') check() }
    const onControllerChange = () => { if (hadController) setReady(true) }

    const timer = setInterval(check, CHECK_EVERY_MS)
    document.addEventListener('visibilitychange', onVisible)
    sw.addEventListener('controllerchange', onControllerChange)

    // A new version that is already downloaded and waiting counts too.
    sw.getRegistration().then(reg => {
      if (!reg) return
      if (reg.waiting && hadController) setReady(true)
      reg.addEventListener('updatefound', () => {
        const incoming = reg.installing
        incoming?.addEventListener('statechange', () => {
          if (incoming.state === 'installed' && hadController) setReady(true)
        })
      })
    }).catch(() => {})

    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
      sw.removeEventListener('controllerchange', onControllerChange)
    }
  }, [])

  if (!ready) return null

  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[70] flex items-center gap-3 bg-gray-900 text-white text-sm px-4 py-2.5 rounded-full shadow-xl" role="status">
      <span>A new version of the app is ready.</span>
      <button type="button" disabled={busy} onClick={() => { setBusy(true); refreshApp() }}
        className="flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 px-3 py-1 rounded-full font-semibold disabled:opacity-60">
        <RotateCw size={14} className={busy ? 'animate-spin' : ''} /> {busy ? 'Refreshing…' : 'Refresh'}
      </button>
    </div>
  )
}
