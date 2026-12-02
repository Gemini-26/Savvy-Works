import { useCallback, useState } from 'react'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { useSettings } from '../../modules/settings/settingsStore'
import { useFaceCheck } from './useFaceCheck'
import ClockOutSelfieModal from '../components/ClockOutSelfieModal'
import { recordClockPhoto } from '../services/faceService'
import { fetchMyOpenRequest } from '../services/clockRequestService'
import { clockMethodFor } from '../utils/clockMethod'

const PHOTO_WORDING = {
  shift_in:  { title: 'Clock in — take a selfie',          confirmLabel: 'Clock In',  tone: 'blue' },
  shift_out: { title: 'Clock out — take a selfie',         confirmLabel: 'Clock Out', tone: 'red' },
  site_in:   { title: 'Clock in on site — take a selfie',  confirmLabel: 'Clock In',  tone: 'blue' },
  site_out:  { title: 'Clock out on site — take a selfie', confirmLabel: 'Clock Out', tone: 'red' },
}

// The person's proof that it's really them at a clock event, done the way
// General Settings › Clock-in Button says for their group — facial
// recognition or a photo:
//
//   const { askProof, recordProof, proofDialog } = useClockProof()
//   const proof = await askProof('shift_in')   // null = they backed out
//   if (!proof) return
//   const shift = await clockInForWork(profile.id)
//   recordProof('shift_in', proof, { shiftId: shift.id })
//   …
//   return <>{…}{proofDialog}</>
//
// It also hands back askFace / recordFace for checks that are always by face
// (a helper's face on the technician's phone).
export function useClockProof() {
  const { profile } = useCurrentUser()
  const techApp = useSettings().technicianApp
  const method = clockMethodFor(profile, techApp)
  const { askFace, recordFace, faceDialog } = useFaceCheck()
  const [photoAsk, setPhotoAsk] = useState(null)   // { kind, resolve }

  const askProof = useCallback(async kind => {
    if (method === 'photo') return new Promise(resolve => setPhotoAsk({ kind, resolve }))
    const face = await askFace(kind)
    return face ? { method: 'face', face } : null
  }, [method, askFace])

  // Soft, like the face check: a failure here never undoes the clock event.
  const recordProof = useCallback(async (kind, proof, links = {}) => {
    if (!proof) return null
    if (proof.method === 'face') return recordFace(kind, proof.face, links)
    return recordClockPhoto(kind, proof.path, links)
  }, [recordFace])

  // A team member's clock-in goes through their Team Leader's approval, which
  // takes its own selfie. With facial recognition the face check comes first
  // and its picture is used as that selfie. Resuming a request already sent
  // doesn't ask again.
  //   → null (backed out) | { face } (record it once clocked in) | {} (nothing to record)
  const askApprovedClockInProof = useCallback(async () => {
    if (method !== 'face') return {}
    const open = await fetchMyOpenRequest(profile?.id).catch(() => null)
    if (open && (open.status === 'pending' || open.status === 'approved')) return {}
    const face = await askFace('shift_in')
    return face ? { face } : null
  }, [method, askFace, profile?.id])

  function settlePhoto(path) {
    photoAsk?.resolve(path ? { method: 'photo', path } : null)
    setPhotoAsk(null)
  }

  const wording = photoAsk ? (PHOTO_WORDING[photoAsk.kind] || PHOTO_WORDING.shift_in) : null
  const proofDialog = (
    <>
      {faceDialog}
      {photoAsk && (
        <ClockOutSelfieModal
          title={wording.title}
          intro="Take a clear photo of your face. It is kept with your clock times for the office."
          confirmLabel={wording.confirmLabel}
          tone={wording.tone}
          folder="clock-photos"
          onDone={settlePhoto}
          onCancel={() => settlePhoto(null)}
        />
      )}
    </>
  )

  return { method, askProof, recordProof, askApprovedClockInProof, proofDialog, askFace, recordFace }
}
