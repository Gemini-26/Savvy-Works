import { useCallback, useEffect, useState } from 'react'
import LeaderCodeScanModal from '../components/LeaderCodeScanModal'
import FaceCaptureModal from '../components/FaceCaptureModal'
import { recordClockCheck } from '../services/clockCheckService'
import { workerClockNotice } from '../utils/clockCheck'

const NOTICE_TONE = {
  green: 'bg-emerald-50 border-emerald-200 text-emerald-800',
  amber: 'bg-amber-50 border-amber-200 text-amber-800',
}

// The leader code step of a clock-in (flag only — see clockCheckService):
//
//   const { askLeaderCode, recordLeaderCheck, askFaceOf, leaderDialog } = useLeaderCheck()
//   const fix = getCurrentFix()                 // start the GPS early
//   const proof = await askLeaderCode()         // null = they backed out
//   if (!proof) return
//   const shift = await clockInForWork(profile.id)
//   recordLeaderCheck(shift.id, 'in', proof, fix)
//   …
//   return <>{…}{leaderDialog}</>
//
// askLeaderCode resolves to { method: 'qr' | 'typed', code },
// { method: 'none', reason } when they clock in without one, or null.
// askFaceOf(name) is the selfie a Team Leader takes of someone they clock in
// on their own phone: the capture, or { skipped, reason } (never null — the
// clock-in has already happened by then).
export function useLeaderCheck() {
  const [pending, setPending] = useState(null)       // { resolve }
  const [facePending, setFacePending] = useState(null) // { name, resolve }
  const [notice, setNotice] = useState(null)

  // Good news goes away by itself; a warning stays until dismissed.
  useEffect(() => {
    if (notice?.tone !== 'green') return
    const id = setTimeout(() => setNotice(null), 6000)
    return () => clearTimeout(id)
  }, [notice])

  const askLeaderCode = useCallback(() => new Promise(resolve => setPending({ resolve })), [])
  const askFaceOf = useCallback(name => new Promise(resolve => setFacePending({ name, resolve })), [])

  // `fix` may be a promise of the fix. `quiet` = don't tell the person anything.
  const recordLeaderCheck = useCallback(async (shiftId, kind, proof, fix, { quiet = false } = {}) => {
    const result = await recordClockCheck(shiftId, kind, proof, await fix)
    if (!quiet) setNotice(workerClockNotice(result))
    return result
  }, [])

  function settle(result) {
    pending.resolve(result)
    setPending(null)
  }

  function settleFace(result) {
    facePending.resolve(result)
    setFacePending(null)
  }

  const leaderDialog = (
    <>
      {pending && (
        <LeaderCodeScanModal
          onResult={proof => settle(proof)}
          onSkip={reason => settle({ method: 'none', reason })}
          onClose={() => settle(null)}
        />
      )}
      {facePending && (
        <FaceCaptureModal
          mode="verify"
          title={`Selfie: ${facePending.name}`}
          subtitle={`Point your phone at ${facePending.name}. They look at the camera and blink once.`}
          allowSkip
          onResult={captured => settleFace(captured)}
          onSkip={reason => settleFace({ skipped: true, reason })}
          onClose={() => settleFace({ skipped: true, reason: 'leader_cancelled' })}
        />
      )}
      {notice && (
        <div className={`fixed bottom-24 left-4 right-4 z-[10001] mx-auto max-w-md rounded-lg border px-3 py-2.5 text-sm flex items-start gap-3 shadow-lg ${NOTICE_TONE[notice.tone] || NOTICE_TONE.amber}`}>
          <p className="flex-1">{notice.text}</p>
          <button type="button" onClick={() => setNotice(null)} className="text-xs font-semibold shrink-0">Dismiss</button>
        </div>
      )}
    </>
  )

  return { askLeaderCode, recordLeaderCheck, askFaceOf, leaderDialog }
}
