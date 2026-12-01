import { useEffect, useRef, useState } from 'react'
import { X, MapPin, MapPinOff, RefreshCw } from 'lucide-react'
import { issueLeaderCode } from '../services/clockCheckService'
import { getCurrentFix } from '../utils/geo'
import { qrPath, qrPayload } from '../utils/qr'

const REFRESH_MS = 60_000

// The Team Leader's "My clock-in code": a QR code (and the same code as four
// digits) that their workers scan when they clock in. A new code every
// minute, issued by the database together with where this phone is.
export default function LeaderCodeModal({ onClose }) {
  const [code, setCode] = useState(null)          // { code, token, expiresAt }
  const [qr, setQr] = useState(null)              // { size, d }
  const [fix, setFix] = useState(undefined)       // undefined = still looking
  const [error, setError] = useState(null)
  const [now, setNow] = useState(() => Date.now())
  const [issuedAt, setIssuedAt] = useState(null)
  const fixRef = useRef(undefined)

  useEffect(() => {
    let stopped = false
    let timer = null
    let wakeLock = null

    // Keep the screen on while the code is up.
    navigator.wakeLock?.request?.('screen').then(l => { wakeLock = l }).catch(() => {})

    async function refresh() {
      clearTimeout(timer)
      // A fresh location each round, but never hold the code up waiting on it.
      const fresh = getCurrentFix({ timeout: 6000 }).then(f => {
        if (f) fixRef.current = f
        else if (fixRef.current === undefined) fixRef.current = null
        if (!stopped) setFix(fixRef.current)
        return fixRef.current
      })
      const where = fixRef.current === undefined ? await fresh : fixRef.current
      try {
        const next = await issueLeaderCode(where)
        if (stopped) return
        setCode(next)
        setIssuedAt(Date.now())
        setQr(await qrPath(qrPayload(next.token)))
        setError(null)
      } catch (err) {
        if (!stopped) {
          setError(/leader_issue_clock_code|schema cache|PGRST202/i.test(err.message || '')
            ? 'Clock-in codes are not set up in the database yet. Ask the office.'
            : err.message || 'Could not get a code')
        }
      }
      if (!stopped) timer = setTimeout(refresh, REFRESH_MS)
    }
    refresh()

    const tick = setInterval(() => setNow(Date.now()), 1000)
    return () => {
      stopped = true
      clearTimeout(timer)
      clearInterval(tick)
      wakeLock?.release?.().catch(() => {})
    }
  }, [])

  const secondsLeft = issuedAt ? Math.max(0, Math.ceil((issuedAt + REFRESH_MS - now) / 1000)) : null

  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-labelledby="leader-code-title">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm max-h-[94vh] overflow-y-auto">
        <div className="flex items-center justify-between px-5 py-3 border-b border-gray-100">
          <h2 id="leader-code-title" className="text-base font-bold text-gray-900">My clock-in code</h2>
          <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-600" aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="px-5 py-4 text-center">
          <p className="text-sm text-gray-600 mb-3">
            Your team scans this when they clock in on their own phone. It changes every minute.
          </p>

          {/* Plain black on white whatever the colour theme, so any camera reads it. */}
          <div className="mx-auto w-full max-w-[260px] aspect-square rounded-xl p-3" style={{ background: '#ffffff', border: '1px solid #e5e7eb' }}>
            {qr ? (
              <svg viewBox={`-2 -2 ${qr.size + 4} ${qr.size + 4}`} className="w-full h-full" shapeRendering="crispEdges" role="img" aria-label="Clock-in QR code">
                <rect x="-2" y="-2" width={qr.size + 4} height={qr.size + 4} fill="#ffffff" />
                <path d={qr.d} fill="#000000" />
              </svg>
            ) : (
              <div className="w-full h-full flex items-center justify-center text-sm" style={{ color: '#6b7280' }}>
                {error ? 'No code' : 'Getting a code…'}
              </div>
            )}
          </div>

          <p className="mt-3 text-xs text-gray-500">Or type this code</p>
          <p className="text-4xl font-mono font-black tracking-[0.35em] text-gray-900 tabular-nums pl-[0.35em]">
            {code?.code || '····'}
          </p>
          {secondsLeft != null && (
            <p className="mt-1 text-xs text-gray-400 flex items-center justify-center gap-1">
              <RefreshCw size={11} /> New code in {secondsLeft}s
            </p>
          )}

          {error && (
            <div className="mt-3 bg-red-50 border border-red-200 text-red-700 text-sm px-3 py-2 rounded">{error}</div>
          )}

          <p className={`mt-3 text-xs flex items-center justify-center gap-1.5 ${fix ? 'text-emerald-700' : fix === null ? 'text-amber-700' : 'text-gray-400'}`}>
            {fix ? <MapPin size={13} /> : <MapPinOff size={13} />}
            {fix === undefined && 'Finding your location…'}
            {fix && 'Your location is sent with the code.'}
            {fix === null && 'No location from this phone — your team\'s clock-ins will show amber. Switch on location.'}
          </p>
        </div>
      </div>
    </div>
  )
}
