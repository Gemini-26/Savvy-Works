import { useCallback, useState } from 'react'
import ClockOutSelfieModal from '../components/ClockOutSelfieModal'

// Team members' clock-out selfie (no face matching):
//   const { askClockOutSelfie, clockOutSelfieDialog } = useClockOutSelfie()
//   const path = await askClockOutSelfie()      // null if they cancelled
//   …clock out…, then setClockOutSelfie(shiftId, path)
export function useClockOutSelfie() {
  const [pending, setPending] = useState(null)   // { resolve }
  const askClockOutSelfie = useCallback(() => new Promise(resolve => setPending({ resolve })), [])
  const settle = path => { pending?.resolve(path); setPending(null) }
  const clockOutSelfieDialog = pending ? <ClockOutSelfieModal onDone={settle} onCancel={() => settle(null)} /> : null
  return { askClockOutSelfie, clockOutSelfieDialog }
}
