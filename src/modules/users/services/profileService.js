import { supabase } from '../../../lib/supabase'
import { getCurrentProfile } from '../../../services/authService'
import { notifyAdmins, notifyUser } from '../../../shared/services/notificationService'
import { getSettings } from '../../settings/settingsStore'

// Rows per page come from Settings › General Settings › Lists & Tables.
const pageSize = () => getSettings().lists.pageSize

// `former_team_member_id` + `vault_password` are only sent by "Make user":
// the server then links the profile to the team member and saves the login in
// the Credential Vault (the password only when vault_password is true).
export async function callCreateUser({ email, password, full_name, role, phone, color, former_team_member_id, vault_password, division }) {
  const { data: { session } } = await supabase.auth.getSession()
  const token = session?.access_token
  if (!token) throw new Error('Not logged in')

  const res = await fetch(
    `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/create-user`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
        'apikey': import.meta.env.VITE_SUPABASE_ANON_KEY,
      },
      body: JSON.stringify({ email, password, full_name, role, phone, color, former_team_member_id, vault_password, division }),
    }
  )
  let json = {}
  try { json = await res.json() } catch (_) { /* non-JSON body */ }
  if (!res.ok) {
    const msg = json.error || json.message || `Server error ${res.status}`
    throw new Error(msg)
  }
  return json
}

// Move someone to the other division and/or change their role and login
// email in one step (change-login function). signOut ends their current
// sign-ins so they must sign in again on the new division's tab.
export async function callChangeLogin({ profileId, division, role, newEmail, signOut = true }) {
  const { data: { session } } = await supabase.auth.getSession()
  const token = session?.access_token
  if (!token) throw new Error('Not logged in')

  const res = await fetch(
    `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/change-login`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
        'apikey': import.meta.env.VITE_SUPABASE_ANON_KEY,
      },
      body: JSON.stringify({ profileId, division, role, newEmail, signOut }),
    }
  )
  let json = {}
  try { json = await res.json() } catch (_) { /* non-JSON body */ }
  if (!res.ok) throw new Error(json.error || json.message || `Server error ${res.status}`)
  return json
}

export async function callChangePassword({ profileId, newPassword }) {
  const { data: { session } } = await supabase.auth.getSession()
  const token = session?.access_token
  if (!token) throw new Error('Not logged in')

  const res = await fetch(
    `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/change-password`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
        'apikey': import.meta.env.VITE_SUPABASE_ANON_KEY,
      },
      body: JSON.stringify({ profileId, newPassword }),
    }
  )
  let json = {}
  try { json = await res.json() } catch (_) { /* non-JSON body */ }
  if (!res.ok) {
    const msg = json.error || json.message || `Server error ${res.status}`
    throw new Error(msg)
  }
  return json
}

export async function requestPasswordChange(profileId) {
  const { error } = await supabase
    .from('password_change_requests')
    .insert({ profile_id: profileId })
  if (error) throw error

  const profile = await getCurrentProfile().catch(() => null)
  await notifyAdmins({
    title: 'Password change requested',
    body: `${profile?.full_name || 'A user'} requested a password change.`,
    link: `/users/${profileId}`,
  }).catch(() => {})
}

export async function fetchPendingPasswordRequest(profileId) {
  const { data, error } = await supabase
    .from('password_change_requests')
    .select('*')
    .eq('profile_id', profileId)
    .eq('status', 'pending')
    .order('requested_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) throw error
  return data
}

// Admin declines a pending request without changing the password.
export async function denyPasswordRequest(requestId, profileId) {
  const admin = await getCurrentProfile().catch(() => null)
  const { error } = await supabase
    .from('password_change_requests')
    .update({ status: 'dismissed', resolved_by: admin?.id || null, resolved_at: new Date().toISOString() })
    .eq('id', requestId)
  if (error) throw error

  await notifyUser(profileId, {
    title: 'Password change request denied',
    body: `${admin?.full_name || 'An admin'} denied your password change request.`,
    link: '/profile',
  }).catch(() => {})
}

// `activeOnly` is a three-way filter: true = active only, false = inactive
// only, null = every user. Passing false used to mean "don't filter", which
// made the Inactive Users page list active users too.
// `leadersOnly` leaves out users who used to be team members — the Users
// pages list those under Team Members instead.
export async function fetchProfiles(activeOnly = true, page = 0, search = '', { leadersOnly = false } = {}) {
  let q = supabase
    .from('profiles')
    .select('*, staff_role:staff_role_id (name)', { count: 'exact' })
    .order('full_name')
    .range(page * pageSize(), (page + 1) * pageSize() - 1)

  if (search) {
    q = q.or(`full_name.ilike.%${search}%,email.ilike.%${search}%`)
  }

  if (activeOnly !== null) q = q.eq('is_active', activeOnly)
  if (leadersOnly) q = q.is('former_team_member_id', null)

  const { data, error, count } = await q
  if (error) throw error
  return { data, count, page, pageSize: pageSize() }
}

// Every login, no paging (User Logs lists everyone). Fetched 1000 at a time,
// the most Supabase returns per request.
export async function fetchAllProfiles() {
  const all = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .order('full_name')
      .range(from, from + 999)
    if (error) throw error
    all.push(...(data || []))
    if (!data || data.length < 1000) return all
  }
}

export async function fetchProfile(id) {
  const { data, error } = await supabase
    .from('profiles')
    .select('*, staff_role:staff_role_id (id, name, access, division)')
    .eq('id', id)
    .maybeSingle()

  if (error) throw error
  if (!data) throw new Error('Profile not found.')
  return data
}

export async function createProfile(profile) {
  const { error } = await supabase.from('profiles').insert([profile])
  if (error) throw error
}

// The profile id behind a just-created login (create-user returns the login id).
export async function fetchProfileIdForLogin(authUserId) {
  if (!authUserId) return null
  const { data, error } = await supabase.from('profiles').select('id').eq('auth_user_id', authUserId).maybeSingle()
  if (error) throw error
  return data?.id ?? null
}

// Puts a just-created login in a division (create-user always makes Plumbing).
export async function setDivisionForLogin(authUserId, division) {
  if (!authUserId) throw new Error('No login id came back')
  const { data, error } = await supabase
    .from('profiles')
    .update({ division })
    .eq('auth_user_id', authUserId)
    .select('id')
  if (error) throw error
  if (!data || data.length === 0) throw new Error('Profile not found')
}

export async function updateProfile(id, updates) {
  const { data, error } = await supabase
    .from('profiles')
    .update(updates)
    .eq('id', id)
    .select()

  if (error) throw error
  if (!data || data.length === 0) throw new Error('Update failed — no rows changed.')
}

