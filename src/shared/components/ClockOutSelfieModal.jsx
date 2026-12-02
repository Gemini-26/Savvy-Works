import { useState } from 'react'
import { X, Loader2 } from 'lucide-react'
import SelfieCapture from './SelfieCapture'
import { uploadClockSelfie } from '../services/clockRequestService'

// A selfie before a clock event (team members' clock-out, and anyone set to
// "Photo only" in General Settings › Clock-in Button). The picture is uploaded
// here (so a bad signal can be retried), then handed back as its storage path.
export default function ClockOutSelfieModal({
  onDone, onCancel,
  title = 'Clock out — take a selfie',
  intro = 'Take a clear photo of your face to clock out.',
  confirmLabel = 'Clock Out',
  tone = 'red',
  folder = 'clock-outs',
}) {
  const [selfie, setSelfie] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  async function confirm() {
    setBusy(true)
    setError(null)
    try {
      onDone(await uploadClockSelfie(selfie, folder))
    } catch (err) {
      setError(err.message || 'The selfie could not be saved. Try again.')
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-labelledby="clock-out-selfie-title">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm max-h-[94vh] overflow-y-auto">
        <div className="flex items-center justify-between px-5 py-3 border-b border-gray-100">
          <h2 id="clock-out-selfie-title" className="text-base font-bold text-gray-900">{title}</h2>
          <button type="button" onClick={onCancel} className="text-gray-400 hover:text-gray-600" aria-label="Cancel"><X size={18} /></button>
        </div>
        <div className="px-5 py-4 space-y-3">
          <p className="text-sm text-gray-600">{intro}</p>
          <SelfieCapture onChange={setSelfie} />
          {error && <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-3 py-2 rounded">{error}</div>}
          <button type="button" disabled={!selfie || busy} onClick={confirm}
            className={`w-full flex items-center justify-center gap-2 ${tone === 'red' ? 'bg-red-600' : 'bg-blue-600'} text-white text-sm font-semibold py-2.5 rounded-lg disabled:opacity-40`}>
            {busy && <Loader2 size={15} className="animate-spin" />} {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
