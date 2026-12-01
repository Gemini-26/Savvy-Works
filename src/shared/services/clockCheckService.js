import { supabase } from '../../lib/supabase'
import { getCurrentProfile } from '../../services/authService'

// Leader code clock-in (see the leader_clock_codes migration): a Team Leader's
// phone shows a code that changes every minute; a worker scans it at clock-in,
// and the database compares where the two phones were. Flag only — nothing
// here ever stops anyone clocking in or out.

// A fresh code for the Team Leader to show: { code, token, expiresAt }.
// `fix` = { lat, lng, accuracy } | null — where the leader's phone is.
export async function issueLeaderCode(fix) {
  const { data, error } = await supabase.rpc('leader_issue_clock_code', {
    p_lat: fix?.lat ?? null,
    p_lng: fix?.lng ?? null,
    p_accuracy: fix?.accuracy ?? null,
  })
  if (error) throw error
  const row = Array.isArray(data) ? data[0] : data
  return { code: row.o_code, token: row.o_token, expiresAt: row.o_expires_at }
}

// Record the check for a clock-in ('in') or clock-out ('out') that has already
// happened. Resolves to { status, distance, leaderName } or null; never throws.
//   proof = { method: 'qr' | 'typed' | 'none', code, reason }
//   fix   = { lat, lng, accuracy } | null
export async function recordClockCheck(shiftId, kind, proof, fix) {
  try {
    const { data, error } = await supabase.rpc('record_clock_check', {
      p_shift_id: shiftId,
      p_kind: kind,
      p_method: proof?.method || 'none',
      p_code: proof?.code ?? null,
      p_lat: fix?.lat ?? null,
      p_lng: fix?.lng ?? null,
      p_accuracy: fix?.accuracy ?? null,
      p_skip_reason: proof?.reason ?? null,
    })
    if (error) throw error
    const row = Array.isArray(data) ? data[0] : data
    return row ? { status: row.o_status, distance: row.o_distance, leaderName: row.o_leader_name } : null
  } catch (err) {
    console.warn('Clock check could not be recorded', err)
    return null
  }
}

const BUCKET = 'face-checks'

// The selfie a Team Leader takes on their own phone of someone they just
// clocked in or out. Same shape as recordFaceCheck; never throws.
export async function recordFaceCheckForUser(kind, face, shiftId) {
  try {
    const skipped = !face || face.skipped
    let photoPath = null
    if (!skipped && face.photo) {
      const profile = await getCurrentProfile()
      if (profile?.company_id) {
        const path = `${profile.company_id}/${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}.jpg`
        const { error } = await supabase.storage.from(BUCKET).upload(path, face.photo, { contentType: 'image/jpeg' })
        if (!error) photoPath = path
      }
    }
    const { data, error } = await supabase.rpc('face_record_check_for_user', {
      p_kind: kind,
      p_shift_id: shiftId,
      p_descriptor: skipped ? null : face.descriptors[0],
      p_photo_path: photoPath,
      p_liveness: skipped ? null : face.liveness,
      p_skip_reason: skipped ? (face?.reason || 'user_skipped') : null,
    })
    if (error) throw error
    const row = Array.isArray(data) ? data[0] : data
    return row ? { id: row.o_check_id, status: row.o_status, distance: row.o_distance } : null
  } catch (err) {
    console.warn('Face check could not be recorded', err)
    return null
  }
}

// ── Admin: Clock-in Review ─────────────────────────────────────

// Every day shift that started in [from, to) (ISO instants), newest first.
export async function fetchClockReview(from, to) {
  const { data, error } = await supabase.rpc('clock_review', { p_from: from, p_to: to })
  if (error) throw error
  return data || []
}

// Every clock-in a Team Leader did for someone ("Clock-in Team member" /
// "Drop-off") that started in [from, to), with the photos taken.
export async function fetchTeamClockReview(from, to) {
  const { data, error } = await supabase.rpc('team_clock_review', { p_from: from, p_to: to })
  if (error) {
    // Not set up in the database yet (migration 20261201140000): show nothing.
    if (error.code === 'PGRST202' || /team_clock_review/i.test(error.message || '')) return []
    throw error
  }
  return data || []
}

export async function markClockReviewed(shiftId, note) {
  const { error } = await supabase.rpc('clock_review_mark', { p_shift_id: shiftId, p_note: note?.trim() || null })
  if (error) throw error
}
