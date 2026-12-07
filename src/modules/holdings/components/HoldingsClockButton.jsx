import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Clock, X, MapPin, MapPinOff } from 'lucide-react'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { useLocationTracking } from '../../../hooks/useLocationTracking'
import { fetchActiveShift, clockInForWork, clockOutForWork, onWorkShiftChange } from '../../../shared/services/workShiftService'
import { HOLDINGS } from '../../../shared/division'

// A plain clock-in button for the Savvy Holdings app: the signed-in person
// clocks their own work hours in and out. It writes to the same work_shifts
// table the Plumbing app uses, so the hours show up in the same reports, and
// it shares live location while clocked in (useful for drivers moving
// trailers). It deliberately shows only the person's OWN shift — no team
// clock-ins, leader codes or a company-wide list — because Holdings and
// Plumbing share one company and that list would mix the two divisions.
function formatElapsed(ms) {
  const total = Math.max(0, Math.floor(ms / 1000))
  const pad = n => String(n).padStart(2, '0')
  return `${pad(Math.floor(total / 3600))}:${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`
}

export default function HoldingsClockButton() {
  const { profile } = useCurrentUser()
  const [shift, setShift] = useState(null)
  const [loaded, setLoaded] = useState(false)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (!profile?.id) return
    fetchActiveShift(profile.id).then(setShift).catch(() => {}).finally(() => setLoaded(true))
  }, [profile?.id])

  useEffect(() => {
    if (!profile?.id) return
    return onWorkShiftChange(() => { fetchActiveShift(profile.id).then(setShift).catch(() => {}) })
  }, [profile?.id])

  // The database can close a shift behind the app's back (an admin, the 17:00
  // auto clock-out) — re-check whenever the app comes back to the front.
  useEffect(() => {
    if (!profile?.id) return
    const onVisible = () => { if (!document.hidden) fetchActiveShift(profile.id).then(setShift).catch(() => {}) }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [profile?.id])

  useEffect(() => {
    if (!shift) return
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [shift])

  const location = useLocationTracking(shift?.id ?? null)

  async function handleClockIn() {
    setBusy(true)
    try {
      const s = await clockInForWork(profile.id)
      setShift(s)
      setNow(Date.now())
    } finally { setBusy(false) }
  }

  async function handleClockOut() {
    setBusy(true)
    try {
      await clockOutForWork(shift.id)
      setShift(null)
      setOpen(false)
    } finally { setBusy(false) }
  }

  if (!profile?.id || !loaded) return null

  const elapsed = shift ? formatElapsed(now - new Date(shift.clock_in).getTime()) : null

  return (
    // Sits above the Holdings bottom bar (--holdings-bottom) on a phone.
    <div className="fixed right-4 z-[9997] select-none" style={{ bottom: 'calc(var(--holdings-bottom, 68px) + env(safe-area-inset-bottom, 0px) + 12px)' }}>
      <div className="relative">
        {open && (
          <div className="absolute bottom-full right-0 mb-2 w-72 bg-white border border-gray-200 rounded-xl shadow-xl p-4">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold uppercase tracking-wide" style={{ color: HOLDINGS.black }}>Work shift</span>
              <button onClick={() => setOpen(false)} className="text-gray-400 hover:text-gray-600" aria-label="Close"><X size={14} /></button>
            </div>

            {shift ? (
              <>
                <p className="text-2xl font-mono font-bold text-gray-900 tabular-nums mb-1">{elapsed}</p>
                <p className="text-xs text-gray-500 mb-3">
                  Clocked in at {new Date(shift.clock_in).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </p>

                <div className="flex items-center justify-between py-1.5 border-t border-b border-gray-100">
                  <span className="flex items-center gap-1.5 text-xs font-medium text-gray-700">
                    {location.enabled ? <MapPin size={13} className="text-emerald-600" /> : <MapPinOff size={13} className="text-gray-400" />}
                    Share my location
                  </span>
                  <button
                    role="switch"
                    aria-checked={location.enabled}
                    onClick={() => location.toggle(!location.enabled)}
                    className={`relative w-9 h-5 rounded-full transition-colors flex-shrink-0 ${location.enabled ? 'bg-emerald-500' : 'bg-gray-300'}`}
                  >
                    <span className={`absolute top-0.5 left-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${location.enabled ? 'translate-x-4' : ''}`} />
                  </button>
                </div>
                {location.enabled && (
                  <p className={`text-[11px] mt-1.5 ${location.status === 'denied' ? 'text-red-600' : location.status === 'granted' ? 'text-emerald-600' : 'text-gray-400'}`}>
                    {location.status === 'requesting' && (location.isNative ? 'Waiting for permission…' : 'Waiting for browser permission…')}
                    {location.status === 'granted' && 'Sharing your live location.'}
                    {location.status === 'reconnecting' && 'Reconnecting GPS…'}
                    {location.status === 'denied' && (location.isNative
                      ? 'Blocked — allow Location for the app in your phone’s settings, then toggle off/on.'
                      : "Blocked — allow location in your browser's site settings, then toggle off/on.")}
                    {location.status === 'unsupported' && 'Location isn’t available on this device.'}
                  </p>
                )}
                {location.enabled && location.isNative && location.status === 'granted' && !location.backgroundReady && (
                  <Link to="/profile" onClick={() => setOpen(false)} className="block text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1.5 mt-2">
                    Stops when your screen locks — finish setup under Profile → Background Access.
                  </Link>
                )}

                <button disabled={busy} onClick={handleClockOut}
                  className="mt-3 w-full bg-red-600 text-white text-sm font-semibold py-2 rounded-lg disabled:opacity-50">
                  Clock out
                </button>
              </>
            ) : (
              <>
                <p className="text-xs text-gray-500 mb-3">Not clocked in.</p>
                <button disabled={busy} onClick={handleClockIn}
                  className="w-full text-white text-sm font-semibold py-2 rounded-lg disabled:opacity-50"
                  style={{ background: HOLDINGS.blue }}>
                  Clock in
                </button>
              </>
            )}
          </div>
        )}

        <button
          onClick={() => setOpen(o => !o)}
          title="Clock in / out"
          className="flex items-center gap-2 rounded-full shadow-lg px-3.5 py-2.5 font-mono text-sm font-semibold transition-colors"
          style={shift
            ? { background: '#059669', color: '#ffffff' }
            : { background: HOLDINGS.black, color: '#ffffff', border: `2px solid ${HOLDINGS.blue}` }}
        >
          <Clock size={16} className={shift ? 'animate-pulse' : ''} />
          {shift ? elapsed : 'Clock in'}
        </button>
      </div>
    </div>
  )
}
