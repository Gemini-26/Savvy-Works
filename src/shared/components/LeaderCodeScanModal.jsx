import { useEffect, useRef, useState } from 'react'
import { X, Keyboard, Camera } from 'lucide-react'
import { createQrReader, tokenFromQr } from '../utils/qr'
import CameraBlockedHelp from './CameraBlockedHelp'
import { isCameraBlocked } from '../utils/camera'

const SCAN_EVERY_MS = 250

// A worker's clock-in step: scan the Team Leader's QR code with the back
// camera, or type the 4-digit code under it. Hands back
//   onResult({ method: 'qr', code: token } | { method: 'typed', code: '1234' })
//   onSkip('no_leader')  — clock in anyway (flagged for the office); leave it
//                          out where skipping isn't allowed
//   onClose()            — back out of clocking in altogether
// Optional: title, hint (the text above the camera), error, busy.
export default function LeaderCodeScanModal({ onResult, onSkip, onClose, title, hint, error, busy = false }) {
  const videoRef = useRef(null)
  const callbacks = useRef({ onResult })
  const [mode, setMode] = useState('scan')         // scan | type
  const [cameraProblem, setCameraProblem] = useState(null)
  const [cameraBlocked, setCameraBlocked] = useState(false)
  const [attempt, setAttempt] = useState(0)        // bumped to reopen the camera

  function retryCamera() {
    setCameraProblem(null)
    setCameraBlocked(false)
    setWrongQr(false)
    setAttempt(n => n + 1)
  }
  const [typed, setTyped] = useState('')
  const [wrongQr, setWrongQr] = useState(false)

  useEffect(() => {
    callbacks.current = { onResult }
  })

  useEffect(() => {
    if (mode !== 'scan') return
    const video = videoRef.current
    let stopped = false
    let stream = null
    let timer = null

    async function start() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraProblem('This phone can\'t open the camera here. Type the code instead.')
        return
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        })
      } catch (err) {
        if (stopped) return
        const blocked = isCameraBlocked(err)
        setCameraBlocked(blocked)
        setCameraProblem(blocked
          ? 'The camera is blocked. Allow the camera for Savvy Works, or type the code instead.'
          : 'The camera could not be opened. Close other camera apps and try again, or type the code instead.')
        return
      }
      if (stopped) { stream.getTracks().forEach(t => t.stop()); return }
      video.srcObject = stream
      await video.play().catch(() => {})
      const read = await createQrReader().catch(() => null)
      if (!read) {
        setCameraProblem('Scanning isn\'t available on this phone. Type the code instead.')
        return
      }

      async function loop() {
        if (stopped) return
        try {
          const text = await read(video)
          if (text) {
            const token = tokenFromQr(text)
            if (token) {
              stopped = true
              callbacks.current.onResult({ method: 'qr', code: token })
              return
            }
            setWrongQr(true)
          }
        } catch {
          // a bad frame — try the next one
        }
        timer = setTimeout(loop, SCAN_EVERY_MS)
      }
      loop()
    }
    start()

    return () => {
      stopped = true
      clearTimeout(timer)
      stream?.getTracks().forEach(t => t.stop())
    }
  }, [mode, attempt])

  const digits = typed.replace(/\D/g, '').slice(0, 4)

  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-labelledby="leader-scan-title">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm max-h-[94vh] overflow-y-auto">
        <div className="flex items-center justify-between px-5 py-3 border-b border-gray-100">
          <h2 id="leader-scan-title" className="text-base font-bold text-gray-900">{title || "Scan your Team Leader's code"}</h2>
          <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-600" aria-label="Cancel clock-in">
            <X size={18} />
          </button>
        </div>

        <div className="px-5 py-4 space-y-3">
          {mode === 'scan' ? (
            <>
              <p className="text-sm text-gray-600">
                {hint || <>Ask your Team Leader to open <b>My clock-in code</b> on their clock button, then point your camera at it.</>}
              </p>
              {cameraBlocked ? (
                <CameraBlockedHelp onRetry={retryCamera} compact />
              ) : cameraProblem ? (
                <div className="bg-amber-50 border border-amber-200 text-amber-800 text-sm px-3 py-2 rounded">{cameraProblem}</div>
              ) : (
                <div className="relative w-full aspect-square rounded-xl overflow-hidden" style={{ background: '#000' }}>
                  <video ref={videoRef} playsInline muted className="w-full h-full object-cover" />
                  <div className="absolute inset-[14%] rounded-xl border-4 border-white/80 pointer-events-none" />
                </div>
              )}
              {wrongQr && !cameraProblem && (
                <p className="text-xs text-amber-700">That's a different QR code. Scan the one on your Team Leader's clock button.</p>
              )}
              <button
                type="button"
                onClick={() => setMode('type')}
                className="w-full flex items-center justify-center gap-2 border border-gray-300 text-gray-700 text-sm font-semibold py-2 rounded-lg"
              >
                <Keyboard size={15} /> Type the code instead
              </button>
            </>
          ) : (
            <>
              <p className="text-sm text-gray-600">Type the 4 numbers under your Team Leader's QR code.</p>
              <input
                autoFocus
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="one-time-code"
                value={digits}
                onChange={e => setTyped(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter' && digits.length === 4) onResult({ method: 'typed', code: digits }) }}
                placeholder="0000"
                aria-label="Team Leader's 4-digit code"
                className="w-full text-center text-3xl font-mono font-bold tracking-[0.4em] py-3 rounded-lg border border-gray-300 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <button
                type="button"
                disabled={digits.length !== 4 || busy}
                onClick={() => onResult({ method: 'typed', code: digits })}
                className="w-full bg-blue-600 text-white text-sm font-semibold py-2.5 rounded-lg disabled:opacity-50"
              >
                {busy ? 'Clocking in…' : 'Clock in'}
              </button>
              <button
                type="button"
                onClick={() => { setCameraProblem(null); setWrongQr(false); setMode('scan') }}
                className="w-full flex items-center justify-center gap-2 border border-gray-300 text-gray-700 text-sm font-semibold py-2 rounded-lg"
              >
                <Camera size={15} /> Scan instead
              </button>
            </>
          )}

          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-3 py-2 rounded">{error}</div>
          )}

          {onSkip && (
            <button
              type="button"
              onClick={() => onSkip('no_leader')}
              className="w-full text-xs text-gray-500 underline pt-1"
            >
              My Team Leader isn't here — clock in anyway (the office will be told)
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
