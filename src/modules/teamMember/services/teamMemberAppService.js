import { supabase } from '../../../lib/supabase'
import { fetchTeamMemberOnSiteSessions } from '../../users/services/teamMembersService'

// Data for the Team Member view (people with a log-in who used to be team
// members, profiles.former_team_member_id). Their time comes from two places:
//   work_shifts         — clock-ins on their own phone (their log-in)
//   team_member_shifts  — clock-ins a Team Leader did for them (on their old
//                         team member record)

const TEAM_SELECT = `
  id, clock_in, clock_out, mode, site_label, job_id, auto_clocked_out, clocked_in_by, clocked_out_by,
  jobs:job_id (id, job_ref, title, site_address, site_city),
  clocked_in_by_profile:clocked_in_by (full_name),
  clocked_out_by_profile:clocked_out_by (full_name)
`

// A Team Leader's clock-in for them that is still open, if any.
export async function fetchMyOpenTeamShift(teamMemberId) {
  if (!teamMemberId) return null
  const { data, error } = await supabase
    .from('team_member_shifts')
    .select(TEAM_SELECT)
    .eq('team_member_id', teamMemberId)
    .is('clock_out', null)
    .order('clock_in', { ascending: false })
    .limit(1)
  if (error) throw error
  return data?.[0] || null
}

// Every clock-in since `sinceIso`, both kinds, newest first, as
// { id, kind: 'own' | 'team', clockIn, clockOut, by, outBy, place, auto }.
export async function fetchMyClockIns(profile, sinceIso) {
  const [own, team] = await Promise.all([
    supabase
      .from('work_shifts')
      // work_shifts.clocked_in_by has no link to profiles in the database, so
      // that name is looked up separately below.
      .select('id, clock_in, clock_out, auto_clocked_out, clocked_in_by, clocked_out_by, clocked_out_by_profile:clocked_out_by (full_name)')
      .eq('technician_id', profile.id)
      .gte('clock_in', sinceIso)
      .order('clock_in', { ascending: false }),
    profile.former_team_member_id
      ? supabase
          .from('team_member_shifts')
          .select(TEAM_SELECT)
          .eq('team_member_id', profile.former_team_member_id)
          .gte('clock_in', sinceIso)
          .order('clock_in', { ascending: false })
      : Promise.resolve({ data: [] }),
  ])
  if (own.error) throw own.error
  if (team.error) throw team.error

  // Names of anyone else who clocked them in on their own log-in.
  const otherIds = [...new Set((own.data || []).map(s => s.clocked_in_by).filter(id => id && id !== profile.id))]
  const names = {}
  if (otherIds.length) {
    const { data } = await supabase.from('profiles').select('id, full_name').in('id', otherIds)
    for (const p of data || []) names[p.id] = p.full_name
  }

  const rows = [
    ...(own.data || []).map(s => ({
      id: `own-${s.id}`, kind: 'own', clockIn: s.clock_in, clockOut: s.clock_out, auto: s.auto_clocked_out,
      by: s.clocked_in_by && s.clocked_in_by !== profile.id ? (names[s.clocked_in_by] || 'someone else') : null,
      outBy: s.clocked_out_by && s.clocked_out_by !== profile.id ? s.clocked_out_by_profile?.full_name : null,
      place: null,
    })),
    ...(team.data || []).map(s => ({
      id: `team-${s.id}`, kind: 'team', clockIn: s.clock_in, clockOut: s.clock_out, auto: s.auto_clocked_out,
      by: s.clocked_in_by_profile?.full_name || 'a Team Leader',
      outBy: s.clocked_out_by && s.clocked_out_by !== profile.id ? s.clocked_out_by_profile?.full_name : null,
      place: teamPlace(s),
    })),
  ]
  return rows.sort((a, b) => new Date(b.clockIn) - new Date(a.clockIn))
}

export function teamPlace(s) {
  const job = s.jobs
  const where = job ? [job.job_ref, job.title].filter(Boolean).join(' · ') : s.site_label
  if (!where) return null
  return s.mode === 'drop_off' ? `Dropped off: ${where}` : where
}

// Jobs they've worked on: from Team Leader clock-ins with a job, and from
// on-site sessions technicians logged them onto.
export async function fetchMyJobs(profile) {
  const ids = new Set()
  const lastSeen = {}
  const note = (id, when) => {
    if (!id) return
    ids.add(id)
    if (!lastSeen[id] || when > lastSeen[id]) lastSeen[id] = when
  }
  if (profile.former_team_member_id) {
    const { data, error } = await supabase
      .from('team_member_shifts')
      .select('job_id, clock_in')
      .eq('team_member_id', profile.former_team_member_id)
      .not('job_id', 'is', null)
      .order('clock_in', { ascending: false })
      .limit(500)
    if (error) throw error
    for (const s of data || []) note(s.job_id, s.clock_in)
    const sessions = await fetchTeamMemberOnSiteSessions(profile.former_team_member_id).catch(() => [])
    for (const s of sessions) note(s.job_id, s.actual_start || '')
  }
  if (ids.size === 0) return []
  const { data, error } = await supabase
    .from('jobs')
    .select('id, job_ref, title, status, job_type, site_address, site_city, start_date, scheduled_for, customers (customer_name)')
    .in('id', [...ids])
  if (error) throw error
  return (data || [])
    .map(j => ({ ...j, lastSeen: lastSeen[j.id] || null }))
    .sort((a, b) => String(b.lastSeen || '').localeCompare(String(a.lastSeen || '')))
}
