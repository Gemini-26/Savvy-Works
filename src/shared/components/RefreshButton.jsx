import { useState } from 'react'
import { RotateCw } from 'lucide-react'
import { refreshApp } from '../utils/refreshApp'

// Reloads the app with the newest version (see refreshApp). `label` shows
// text next to the icon; without it the button is an icon for top bars.
export default function RefreshButton({ label, className }) {
  const [busy, setBusy] = useState(false)
  function go() {
    if (busy) return
    setBusy(true)
    refreshApp()
  }
  return (
    <button
      type="button"
      onClick={go}
      disabled={busy}
      title="Refresh — load the newest version of the app"
      aria-label="Refresh"
      className={className || 'p-2 rounded-full text-gray-400 hover:bg-gray-100 hover:text-gray-600 disabled:opacity-60'}
    >
      <span className="flex items-center gap-1">
        <RotateCw size={label ? 13 : 18} className={busy ? 'animate-spin' : ''} />
        {label && <span>{busy ? 'Refreshing…' : label}</span>}
      </span>
    </button>
  )
}
