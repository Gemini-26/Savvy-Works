import { supabase } from '../../../lib/supabase'
import { getCurrentProfile } from '../../../services/authService'
import { logActivity } from '../../../shared/services/activityService'
import { callCreateUser } from './profileService'

// Team members are labourers/helpers a technician can bring on site.
// They have no login of their own and aren't fixed to a single
// technician — admin registers them once, any technician can pick
// from the pool.
export async function fetchTeamMember(id) {
  const { data, error } = await supabase.from('team_members').select('*').eq('id', id).maybeSingle()
  if (error) throw error
  return data
}

// `activeOnly` is a three-way filter: true = active only, false = inactive
// only, null = every team member. Passing false used to mean "don't filter",
// which made the Inactive page list active members too.
export async function fetchTeamMembers(activeOnly = true) {
  let query = supabase.from('team_members').select('*').order('full_name')
  if (activeOnly !== null) query = query.eq('is_active', activeOnly)
  const { data, error } = await query
  if (error) throw error
  return data || []
}

// Phone numbers are typed inconsistently ("082 123 4567", "0821234567"),
// so compare digits only.
function phoneDigits(phone) {
  return (phone || '').replace(/\D/g, '')
}

// A team member already on the books with the same name or the same phone
// number. Checks active and inactive alike — the usual mistake is re-adding
// someone who was deactivated instead of reactivating them.
async function findDuplicateTeamMember({ full_name, phone }, excludeId = null) {
  const name = (full_name || '').trim().toLowerCase()
  const digits = phoneDigits(phone)

  const { data, error } = await supabase.from('team_members').select('id, full_name, phone, is_active')
  if (error) throw error

  for (const member of data || []) {
    if (member.id === excludeId) continue
    if (name && member.full_name?.trim().toLowerCase() === name) return { member, reason: 'name' }
    if (digits && phoneDigits(member.phone) === digits) return { member, reason: 'phone' }
  }
  return null
}

function duplicateMessage({ member, reason }) {
  const status = member.is_active
    ? 'is already on the team'
    : 'is already on the team but deactivated — reactivate them under Inactive Team Members instead of adding a duplicate'
  return reason === 'name'
    ? `"${member.full_name}" ${status}.`
    : `That phone number already belongs to "${member.full_name}", who ${status}.`
}

export async function createTeamMember({ full_name, phone, role_title }) {
  const duplicate = await findDuplicateTeamMember({ full_name, phone })
  if (duplicate) throw new Error(duplicateMessage(duplicate))

  const profile = await getCurrentProfile().catch(() => null)
  const { data, error } = await supabase
    .from('team_members')
    .insert([{ full_name, phone: phone || null, role_title: role_title || null, created_by: profile?.id ?? null }])
    .select()
  if (error) throw error
  return data[0]
}

// A one-day labourer added on the fly from the clock-in screen instead of
// being pre-registered. Created inactive so it doesn't linger in the
// reusable Active Team Members roster, and is_casual keeps it distinguishable
// from an ordinary deactivated member in the admin UI. No duplicate-name
// check — unlike the permanent roster, it's expected that casuals reuse
// common names across different days/jobs.
export async function createCasualTeamMember(full_name) {
  const profile = await getCurrentProfile().catch(() => null)
  const { data, error } = await supabase
    .from('team_members')
    .insert([{ full_name, is_casual: true, is_active: false, created_by: profile?.id ?? null }])
    .select()
  if (error) throw error
  return data[0]
}

export async function setTeamMemberActive(id, is_active) {
  const { error } = await supabase.from('team_members').update({ is_active }).eq('id', id)
  if (error) throw error
}

export async function updateTeamMember(id, { full_name, phone, role_title }) {
  // Same guard on rename, so an edit can't create the duplicate the add blocks.
  const duplicate = await findDuplicateTeamMember({ full_name, phone }, id)
  if (duplicate) throw new Error(duplicateMessage(duplicate))

  const { data, error } = await supabase
    .from('team_members')
    .update({ full_name, phone: phone || null, role_title: role_title || null })
    .eq('id', id)
    .select()
  if (error) throw error
  return data[0]
}

// Team members brought along for a specific on-site clock-in (one
// appointment_assignments row = one technician's clock-in for that job).
export async function fetchAssignmentTeamMembers(assignmentId) {
  const { data, error } = await supabase
    .from('assignment_team_members')
    .select('team_member_id, team_members(id, full_name, phone, role_title, is_casual)')
    .eq('assignment_id', assignmentId)
  if (error) throw error
  return (data || []).map(r => r.team_members).filter(Boolean)
}

export async function setAssignmentTeamMembers(assignmentId, teamMemberIds) {
  const { error: delErr } = await supabase
    .from('assignment_team_members')
    .delete()
    .eq('assignment_id', assignmentId)
  if (delErr) throw delErr

  if (teamMemberIds.length === 0) return

  const { error } = await supabase
    .from('assignment_team_members')
    .insert(teamMemberIds.map(team_member_id => ({ assignment_id: assignmentId, team_member_id })))
  if (error) throw error
}

// Technicians' on-site sessions (clock-ins with a start time) from the last
// `days` days, newest first, with the team members already on each. This is
// the pool an admin picks from to give a helper on-site hours the technician
// never logged them onto.
export async function fetchRecentOnSiteAssignments(days = 14, limit = 300) {
  const since = new Date(Date.now() - days * 86_400_000).toISOString()
  const { data, error } = await supabase
    .from('appointment_assignments')
    .select(`
      id, actual_start, actual_end,
      profiles(id, full_name),
      appointments(job_id, jobs(id, job_ref, title, site_address, site_city, customers(customer_name))),
      assignment_team_members(team_member_id)
    `)
    .not('actual_start', 'is', null)
    .gte('actual_start', since)
    .order('actual_start', { ascending: false })
    .limit(limit)
  if (error) throw error

  return (data || []).map(a => {
    const job = a.appointments?.jobs
    return {
      id: a.id,
      actual_start: a.actual_start,
      actual_end: a.actual_end,
      technician_name: a.profiles?.full_name || 'Unknown',
      job_id: a.appointments?.job_id ?? null,
      job_ref: job?.job_ref ?? null,
      job_title: job?.title ?? null,
      customer_name: job?.customers?.customer_name ?? null,
      site: [job?.site_address, job?.site_city].filter(Boolean).join(', '),
      team_member_ids: (a.assignment_team_members || []).map(t => t.team_member_id),
    }
  })
}

// Admin puts a team member on technicians' on-site sessions (the technician
// forgot to log them on), so they are credited the technician's window for
// each one. Already-linked sessions are left alone. Each job's activity log
// records who added them, as the rows themselves don't.
export async function addTeamMemberToAssignments(member, assignments) {
  if (!assignments.length) return
  const { error } = await supabase
    .from('assignment_team_members')
    .upsert(
      assignments.map(a => ({ assignment_id: a.id, team_member_id: member.id })),
      { onConflict: 'assignment_id,team_member_id', ignoreDuplicates: true },
    )
  if (error) throw error

  const clock = iso => new Date(iso).toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit' })
  const day = iso => new Date(iso).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric' })
  await Promise.all(assignments.filter(a => a.job_id).map(a =>
    logActivity(
      a.job_id,
      'team_member_added_to_session',
      `${member.full_name} added to ${a.technician_name}'s on-site time (${day(a.actual_start)}, ${clock(a.actual_start)} – ${a.actual_end ? clock(a.actual_end) : 'on site'})`,
    ).catch(() => {}),
  ))
}

// Every on-site session this team member was logged onto, newest first.
// A team member has no login of their own, so their hours come from the
// technician's clock-in window on each appointment they were selected for.
export async function fetchTeamMemberOnSiteSessions(teamMemberId, limit = 200) {
  const { data, error } = await supabase
    .from('assignment_team_members')
    .select(`
      id,
      appointment_assignments!inner(
        id, actual_start, actual_end,
        profiles(id, full_name, color),
        appointments(job_id, jobs(job_ref, title, site_address, site_city))
      )
    `)
    .eq('team_member_id', teamMemberId)
    .not('appointment_assignments.actual_start', 'is', null)
    .limit(limit)
  if (error) throw error

  return (data || [])
    .map(row => {
      const a = row.appointment_assignments
      return {
        id: row.id,
        assignment_id: a.id,
        actual_start: a.actual_start,
        actual_end: a.actual_end,
        technician_name: a.profiles?.full_name || 'Unknown',
        technician_color: a.profiles?.color,
        job_id: a.appointments?.job_id,
        job_ref: a.appointments?.jobs?.job_ref,
        job_title: a.appointments?.jobs?.title,
        site: [a.appointments?.jobs?.site_address, a.appointments?.jobs?.site_city].filter(Boolean).join(', '),
      }
    })
    .sort((x, y) => new Date(y.actual_start) - new Date(x.actual_start))
}

// A password nobody knows, for "set it later": the login exists but can't
// be used until an admin sets a real one (User page › Change Password).
function unguessablePassword() {
  const bytes = new Uint8Array(24)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('') + 'Aa1!'
}

// The three log-in types "Create Log-in" offers:
//   team_member -> role technician, linked by former_team_member_id: the Team
//                  Member view and the assistant clock rules
//   technician  -> role technician, linked by past_team_member_id: a full
//                  technician (the link only carries their old log)
//   admin       -> role admin, linked by former_team_member_id
export const LOGIN_TYPES = ['team_member', 'technician', 'admin']
export const LOGIN_TYPE_LABELS = { team_member: 'Team Member', technician: 'Technician', admin: 'Admin' }

// Promote a team member (no login) to an app user (login + profile) as a
// Team Member, Technician or Admin (`role` is one of LOGIN_TYPES). The team
// member row is deactivated rather than deleted so their clock-ins, on-site
// hours and documents are kept.
// Returns the new user's profile id (null if it can't be looked up).
export async function convertTeamMemberToUser(member, { email, phone, role, password }) {
  if (!LOGIN_TYPES.includes(role)) throw new Error('Pick Team Member, Technician or Admin.')
  const loginType = role

  const { id: authUserId } = await callCreateUser({
    email,
    password: password || unguessablePassword(),
    full_name: member.full_name,
    role: loginType === 'admin' ? 'admin' : 'technician',
    phone: phone || null,
    former_team_member_id: member.id,
    // A "set it later" password is a throwaway; only a real one is kept.
    vault_password: !!password,
  })

  // The login exists now; a failure below must not hide that from the admin.
  try {
    await setTeamMemberActive(member.id, false)
  } catch (err) {
    throw new Error(`${member.full_name} is now a user, but their team member record could not be deactivated (${err.message}). Deactivate it by hand.`, { cause: err })
  }

  const { data } = await supabase.from('profiles').select('id').eq('auth_user_id', authUserId).maybeSingle()

  // Remember which team member they were, so their On-Site Log follows them to
  // their user page and the clock button lists them as an assistant. Best
  // effort: the user is already made, and older databases lack the column.
  if (data?.id) {
    await supabase.from('profiles').update({ former_team_member_id: member.id }).eq('id', data.id)
    if (loginType === 'technician') {
      try {
        await setLoginType(data.id, member.id, 'technician')
      } catch (err) {
        throw new Error(`${member.full_name}'s log-in was made, but could not be switched to Technician (${err.message}). Change it on their user page.`, { cause: err })
      }
    }
  }
  return { profileId: data?.id ?? null }
}

// Switch someone who used to be a team member between the Team Member view
// (former_team_member_id) and a full technician (past_team_member_id). Their
// old clock-ins and on-site hours stay linked either way.
export async function setLoginType(profileId, teamMemberId, type) {
  const updates = type === 'technician'
    ? { former_team_member_id: null, past_team_member_id: teamMemberId }
    : { past_team_member_id: null, former_team_member_id: teamMemberId }
  const { data, error } = await supabase.from('profiles').update(updates).eq('id', profileId).select('id')
  if (error) throw error
  if (!data?.length) throw new Error('No change was saved. Check you are signed in as an admin.')
}

// Other casual records with the same name: a new one is made each time a
// casual is clocked in by name, so one person can have many. With how many
// clock-ins and on-site visits each holds.
export async function fetchSameNameCasuals(member) {
  const name = (member.full_name || '').trim()
  if (!name) return []
  const { data, error } = await supabase
    .from('team_members')
    .select('id, full_name, created_at, team_member_shifts(count), assignment_team_members(count)')
    .eq('is_casual', true)
    .ilike('full_name', name.replace(/[%_]/g, m => `\\${m}`))
    .neq('id', member.id)
    .order('created_at')
  if (error) throw error
  return (data || []).map(r => ({
    id: r.id,
    full_name: r.full_name,
    created_at: r.created_at,
    clockIns: r.team_member_shifts?.[0]?.count ?? 0,
    onSite: r.assignment_team_members?.[0]?.count ?? 0,
  }))
}

// Make a casual a regular team member (active, no "Casual" tag), folding the
// other casual records in `mergeIds` into it. Admins only (checked by the
// database function).
export async function makeCasualTeamMember(member, { full_name, role_title, phone, mergeIds = [] }) {
  // Same name or phone as a regular (non-casual) team member: that is
  // probably them already, so don't make a second one.
  const name = (full_name || member.full_name || '').trim().toLowerCase()
  const digits = phoneDigits(phone)
  const { data: regulars, error: dupErr } = await supabase
    .from('team_members').select('id, full_name, phone, is_active').eq('is_casual', false)
  if (dupErr) throw dupErr
  const clash = (regulars || []).find(m => m.id !== member.id && (
    (name && m.full_name?.trim().toLowerCase() === name) || (digits && phoneDigits(m.phone) === digits)))
  if (clash) {
    throw new Error(`"${clash.full_name}" is already a team member${clash.is_active ? '' : ' (deactivated — reactivate them under Inactive Team Members)'}. Use a different name, or keep them as a casual.`)
  }
  const { data, error } = await supabase.rpc('make_casual_team_member', {
    p_keep: member.id,
    p_merge: mergeIds,
    p_full_name: full_name?.trim() || null,
    p_role_title: role_title?.trim() || null,
    p_phone: phone?.trim() || null,
  })
  if (error) throw error
  return data
}

// "Column doesn't exist" — the former_team_member_id migration
// (20261130090000) isn't applied yet. Callers then behave as before.
const isMissingColumn = err => err?.code === '42703' || /former_team_member_id/.test(err?.message || '')

// The user a team member was turned into, if any.
export async function fetchConvertedProfile(teamMemberId) {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, full_name, role, is_active, former_team_member_id')
    .or(`former_team_member_id.eq.${teamMemberId},past_team_member_id.eq.${teamMemberId}`)
    .limit(1)
    .maybeSingle()
  if (error) {
    if (isMissingColumn(error) || /past_team_member_id/.test(error.message || '')) return null
    throw error
  }
  return data
}

// Team member ids that have become users (for "Now a user" badges).
export async function fetchConvertedTeamMemberIds() {
  const { data, error } = await supabase
    .from('profiles')
    .select('former_team_member_id, past_team_member_id')
    .or('former_team_member_id.not.is.null,past_team_member_id.not.is.null')
  if (error) {
    if (isMissingColumn(error) || /past_team_member_id/.test(error.message || '')) return new Set()
    throw error
  }
  return new Set((data || []).map(r => r.former_team_member_id || r.past_team_member_id))
}

// Every user login in the company, for spotting team members who already have
// one (so the bulk screen links them instead of making a second login).
export async function fetchExistingLogins() {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
  if (error) throw error
  return data || []
}

// A team member who already has a login (made separately): link the two so
// their On-Site Log follows them, then switch the team member record off —
// the same end state as "Make user", without creating a second login.
export async function linkTeamMemberToExistingUser(member, profileId) {
  const { data, error } = await supabase
    .from('profiles')
    .update({ former_team_member_id: member.id })
    .eq('id', profileId)
    .select('id')
  if (error) throw error
  if (!data?.length) throw new Error('That login could not be updated.')
  await setTeamMemberActive(member.id, false)
  return { profileId }
}

// Users who used to be team members (they have a login now). The Team Members
// pages list them alongside the team members without a login; the Users
// pages leave them out. `activeOnly`: true = active logins, false = inactive.
export async function fetchConvertedUsers(activeOnly = true) {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, full_name, phone, email, role, is_active, avatar_url, color, former_team_member_id, former_team_member:former_team_member_id (role_title)')
    .not('former_team_member_id', 'is', null)
    .eq('is_active', activeOnly)
    .order('full_name')
  if (error) {
    if (isMissingColumn(error) || error.code === 'PGRST200') return []
    throw error
  }
  return data || []
}
