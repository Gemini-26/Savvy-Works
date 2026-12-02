import { useCallback, useState } from 'react'
import ApprovedClockInFlow from '../components/ApprovedClockInFlow'

// Clocking in as a team member (someone with a log-in who used to be a team
// member): selfie -> pick your Team Leader -> they approve -> type the code on
// their phone or scan its QR. Only then are you clocked in (from when you
// first tapped Clock In). Closing it while waiting keeps the request; tapping
// Clock In again picks up where it left off.
//
//   const { startApprovedClockIn, approvalDialog } = useApprovedClockIn()
//   const shiftId = await startApprovedClockIn()   // null if they backed out
//   …
//   return <>{…}{approvalDialog}</>
export function useApprovedClockIn() {
  const [pending, setPending] = useState(null)     // { resolve }
  // { selfie }: a photo already taken (e.g. by the face check), so the flow
  // doesn't ask for another one.
  const startApprovedClockIn = useCallback((opts = {}) => new Promise(resolve => setPending({ resolve, selfie: opts.selfie || null })), [])
  const finish = shiftId => { pending?.resolve(shiftId); setPending(null) }
  const approvalDialog = pending ? <ApprovedClockInFlow initialSelfie={pending.selfie} onDone={finish} onClose={() => finish(null)} /> : null
  return { startApprovedClockIn, approvalDialog }
}
