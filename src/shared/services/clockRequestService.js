import { supabase } from '../../lib/supabase'
import { getCurrentProfile } from '../../services/authService'
import { notifyUser } from './notificationService'

// Approved clock-in for team members (migration 20261201120000):
//   team member: selfie + pick Team Leader  -> requestClockIn()
//   Team Leader / admin: Approve or Reject  -> decideClockIn() (approve = a code on their screen)
//   team member: types the code / scans QR  -> completeClockIn() (only now clocked in)

const WORKER_SELECT = `
  id, status, requested_at, leader_id, worker_id, decided_by_name, decided_at, shift_id, selfie_path,
  worker:profiles!clock_in_requests_worker_id_fkey (id, full_name, avatar_url, color, former_team_member:former_team_member_id (role_title)),
  leader:profiles!clock_in_requests_leader_id_fkey (id, full_name)
`

// Selfies sit with the other clock-in selfies (private bucket; admins view them).
export async function uploadClockSelfie(blob, folder = 'clock-requests') {
  if (!blob) return null
  const profile = await getCurrentProfile()
  if (!profile?.company_id) return null
  const path = `${profile.company_id}/${folder}/${crypto.randomUUID()}.jpg`
  const { error } = await supabase.storage.from('face-checks').upload(path, blob, { contentType: 'image/jpeg' })
  if (error) throw new Error(`The selfie could not be saved (${error.message}). Check your signal and try again.`)
  return path
}

// Who a team member can pick: active users who were never team members
// (Team Leaders), plus admins.
export async function fetchTeamLeaders(excludeId) {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, full_name, role, avatar_url, color, former_team_member_id')
    .eq('is_active', true)
    .order('full_name')
  if (error) throw error
  return (data || []).filter(p => p.id !== excludeId && (!p.former_team_member_id || p.role === 'admin'))
}

export async function requestClockIn({ leader, me, fix, selfiePath }) {
  const { data, error } = await supabase.rpc('request_clock_in', {
    p_leader_id: leader.id,
    p_lat: fix?.lat ?? null,
    p_lng: fix?.lng ?? null,
    p_accuracy: fix?.accuracy ?? null,
    p_selfie_path: selfiePath,
  })
  if (error) throw error
  notifyUser(leader.id, {
    title: 'Clock-in request',
    body: `${(me?.full_name || 'A team member').trim()} has just clocked in with you. Approve or reject?`,
    link: '/',
  }).catch(() => {})
  return data
}

export async function cancelClockInRequest(id) {
  const { error } = await supabase.rpc('cancel_clock_in_request', { p_request_id: id })
  if (error) throw error
}

// The team member's latest request from the last 12 hours that still matters
// (waiting, approved, or just rejected).
export async function fetchMyOpenRequest(profileId) {
  const since = new Date(Date.now() - 12 * 3600 * 1000).toISOString()
  const { data, error } = await supabase
    .from('clock_in_requests')
    .select(WORKER_SELECT)
    .eq('worker_id', profileId)
    .in('status', ['pending', 'approved', 'rejected'])
    .gte('requested_at', since)
    .order('requested_at', { ascending: false })
    .limit(1)
  if (error) throw error
  return data?.[0] || null
}

export async function fetchClockInRequest(id) {
  const { data, error } = await supabase.from('clock_in_requests').select(WORKER_SELECT).eq('id', id).maybeSingle()
  if (error) throw error
  return data
}

// Requests waiting on this person: sent to them, or (admins) anyone's.
// Approved ones stay listed until the team member punches the code in, so the
// code can be shown again.
export async function fetchRequestsToAnswer(profileId, isAdmin) {
  let q = supabase
    .from('clock_in_requests')
    .select(WORKER_SELECT)
    .in('status', ['pending', 'approved'])
    .gte('requested_at', new Date(Date.now() - 12 * 3600 * 1000).toISOString())
    .order('requested_at', { ascending: true })
  if (!isAdmin) q = q.eq('leader_id', profileId)
  const { data, error } = await q
  if (error) {
    // Not set up in the database yet: nothing to answer.
    if (error.code === '42P01' || /clock_in_requests|schema cache/i.test(error.message || '')) return []
    throw error
  }
  return data || []
}

// The shifts of people who clocked in with this Team Leader's approval in the
// last 24 hours: { [shift_id]: decided_by_name }. The clock button lists them
// under "Clocked in now" even when the leader only sees "their own" people.
export async function fetchMyApprovedShifts(profileId) {
  const { data, error } = await supabase
    .from('clock_in_requests')
    .select('shift_id, decided_by_name')
    .eq('leader_id', profileId)
    .eq('status', 'completed')
    .not('shift_id', 'is', null)
    .gte('requested_at', new Date(Date.now() - 24 * 3600 * 1000).toISOString())
  if (error) {
    if (error.code === '42P01' || /clock_in_requests|schema cache/i.test(error.message || '')) return {}
    throw error
  }
  return Object.fromEntries((data || []).map(r => [r.shift_id, r.decided_by_name || '']))
}

// Approve (returns { code, token, expiresAt } to show) or reject.
export async function decideClockIn(request, approve, fix, me) {
  const { data, error } = await supabase.rpc('decide_clock_in', {
    p_request_id: request.id,
    p_approve: approve,
    p_lat: fix?.lat ?? null,
    p_lng: fix?.lng ?? null,
    p_accuracy: fix?.accuracy ?? null,
  })
  if (error) throw error
  const row = Array.isArray(data) ? data[0] : data
  const who = (me?.full_name || 'Your Team Leader').trim()
  notifyUser(request.worker_id, approve
    ? { title: 'Clock-in approved', body: `${who} approved your clock-in. Enter the code on their phone (or scan it) to finish.`, link: '/' }
    : { title: 'Clock-in rejected', body: `${who} rejected your clock-in request.`, link: '/' },
  ).catch(() => {})
  return approve ? { code: row?.o_code, token: row?.o_token, expiresAt: row?.o_expires_at } : null
}

// Finish clocking in with the code from the approver's screen.
export async function completeClockIn(requestId, proof, fix) {
  const { data, error } = await supabase.rpc('complete_clock_in', {
    p_request_id: requestId,
    p_method: proof.method,
    p_code: proof.code,
    p_lat: fix?.lat ?? null,
    p_lng: fix?.lng ?? null,
    p_accuracy: fix?.accuracy ?? null,
  })
  if (error) throw error
  const row = Array.isArray(data) ? data[0] : data
  return { shiftId: row?.o_shift_id, status: row?.o_status, distance: row?.o_distance }
}

// A photo on a Team Leader clock-in (team_member_shifts): 'in' = the leader's
// photo of the person, 'out' = the person's own clock-out selfie.
export async function setTeamShiftSelfie(shiftId, kind, path) {
  if (!shiftId || !path) return
  const { error } = await supabase.rpc('set_team_shift_selfie', { p_shift_id: shiftId, p_kind: kind, p_path: path })
  if (error) throw error
}

// The clock-out selfie, attached to the shift right after clocking out.
export async function setClockOutSelfie(shiftId, path) {
  if (!shiftId || !path) return
  const { error } = await supabase.rpc('set_clock_out_selfie', { p_shift_id: shiftId, p_path: path })
  if (error) throw error
}
