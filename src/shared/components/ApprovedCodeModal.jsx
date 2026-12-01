import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { qrPath, qrPayload } from '../utils/qr'

const timeOf = iso => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

// After approving: the code + QR the team member types or scans.
export default function ApprovedCodeModal({ shown, name, onClose }) {
  const [qr, setQr] = useState(null)
  useEffect(() => {
    let live = true
    if (shown.token) qrPath(qrPayload(shown.token)).then(q => { if (live) setQr(q) }).catch(() => {})
    let wakeLock = null
    navigator.wakeLock?.request?.('screen').then(l => { wakeLock = l }).catch(() => {})
    return () => { live = false; wakeLock?.release?.().catch(() => {}) }
  }, [shown.token])

  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-labelledby="approved-code-title">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm max-h-[94vh] overflow-y-auto">
        <div className="flex items-center justify-between px-5 py-3 border-b border-gray-100">
          <h2 id="approved-code-title" className="text-base font-bold text-gray-900">Approved — show {name} this code</h2>
          <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-600" aria-label="Close"><X size={18} /></button>
        </div>
        <div className="px-5 py-4 text-center">
          <p className="text-sm text-gray-600 mb-3">{name} scans this QR code or types the numbers on their phone to finish clocking in.</p>
          <div className="mx-auto w-full max-w-[240px] aspect-square rounded-xl p-3" style={{ background: '#ffffff', border: '1px solid #e5e7eb' }}>
            {qr ? (
              <svg viewBox={`-2 -2 ${qr.size + 4} ${qr.size + 4}`} className="w-full h-full" shapeRendering="crispEdges" role="img" aria-label="Clock-in QR code">
                <rect x="-2" y="-2" width={qr.size + 4} height={qr.size + 4} fill="#ffffff" />
                <path d={qr.d} fill="#000000" />
              </svg>
            ) : (
              <div className="w-full h-full flex items-center justify-center text-sm" style={{ color: '#6b7280' }}>Loading…</div>
            )}
          </div>
          <p className="mt-3 text-xs text-gray-500">Or type this code</p>
          <p className="text-4xl font-mono font-black tracking-[0.35em] text-gray-900 tabular-nums pl-[0.35em]">{shown.code}</p>
          {shown.expiresAt && <p className="mt-1 text-xs text-gray-400">Works until {timeOf(shown.expiresAt)}</p>}
          <button type="button" onClick={onClose} className="mt-4 w-full bg-gray-900 text-white text-sm font-semibold py-2.5 rounded-lg">Done</button>
        </div>
      </div>
    </div>
  )
}
