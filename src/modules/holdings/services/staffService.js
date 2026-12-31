import { supabase } from '../../../lib/supabase'

// The Holdings manager's "My staff": everyone whose login is in Savvy Holdings
// (profiles.division = 'holdings'), with who is clocked in now, their hours
// this week, the weekly trailer checks they did and how many trailers they
// moved. Clocking someone out goes through workShiftService. Logins are added and moved by the Plumbing admins
// (Users › New User / Department & Login). fetchMyStaffSummary gives one
// person the same figures about themselves (their own card on Home/Dashboard).

const STAFF_COLUMNS = 'id, full_name, role, phone, email, avatar_url, color, is_active, created_at, former_team_member_id, staff_role_id, staff_role:staff_role_id (id, name, access)'

function check(error) {
  if (error) throw error
}

// Monday 00:00 of this week, local time.
export function startOfWeek(now = new Date()) {
  const d = new Date(now)
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
  return d
}

// Hours worked from a list of shifts, counting only the part inside [from, now].
export function hoursFrom(shifts, from, now = new Date()) {
  let ms = 0
  for (const s of shifts) {
    const start = Math.max(new Date(s.clock_in).getTime(), from.getTime())
    const end = s.clock_out ? new Date(s.clock_out).getTime() : now.getTime()
    if (end > start) ms += end - start
  }
  return ms / 3600000
}

// 6.5 h, 12 h
export const hours = h => (h >= 10 ? `${Math.round(h)} h` : `${h.toFixed(1)} h`)

export async function fetchHoldingsStaff() {
  const { data: people, error } = await supabase
    .from('profiles')
    .select(STAFF_COLUMNS)
    .eq('division', 'holdings')
    .order('full_name')
  check(error)
  return withWorkFigures(people || [])
}

// One person's own card: the same figures as on "My staff".
export async function fetchMyStaffSummary(profileId) {
  if (!profileId) return null
  const { data, error } = await supabase
    .from('profiles')
    .select(STAFF_COLUMNS)
    .eq('id', profileId)
    .maybeSingle()
  check(error)
  if (!data) return null
  const [me] = await withWorkFigures([data])
  return me
}

async function withWorkFigures(list) {
  if (!list.length) return []
  const ids = list.map(p => p.id)
  const weekStart = startOfWeek()
  const monthAgo = new Date(Date.now() - 30 * 86400000)

  const [shiftsRes, checksRes, movesRes] = await Promise.all([
    // Open shifts (any age) and every shift that touches this week.
    supabase
      .from('work_shifts')
      .select('id, technician_id, clock_in, clock_out')
      .in('technician_id', ids)
      .or(`clock_out.is.null,clock_out.gte.${weekStart.toISOString()}`)
      .order('clock_in', { ascending: false }),
    supabase
      .from('holdings_trailer_inspections')
      .select('id, trailer_id, inspector_id, inspected_on, created_at, issues_count, label_at_check')
      .in('inspector_id', ids)
      .eq('imported', false)
      .gte('created_at', monthAgo.toISOString())
      .order('created_at', { ascending: false }),
    // Moves this week: a new site, client or status, logged by the database.
    supabase
      .from('holdings_trailer_events')
      .select('id, trailer_id, done_by, created_at')
      .in('done_by', ids)
      .neq('kind', 'created')
      .gte('created_at', weekStart.toISOString()),
  ])
  check(shiftsRes.error)
  check(checksRes.error)
  check(movesRes.error)

  const shifts = shiftsRes.data || []
  const checks = checksRes.data || []
  const moves = movesRes.data || []
  return list.map(p => {
    const mine = shifts.filter(s => s.technician_id === p.id)
    const myChecks = checks.filter(c => c.inspector_id === p.id)
    return {
      ...p,
      openShift: mine.find(s => !s.clock_out) || null,
      hoursThisWeek: hoursFrom(mine, weekStart),
      checksThisWeek: myChecks.filter(c => new Date(c.created_at) >= weekStart).length,
      // Trailers moved this week (a trailer moved twice counts once).
      movedThisWeek: new Set(moves.filter(m => m.done_by === p.id).map(m => m.trailer_id)).size,
      recentChecks: myChecks.slice(0, 10),
      lastCheck: myChecks[0] || null,
    }
  })
}

// ── Clock times ─────────────────────────────────────────────
// Every clock-in of the Holdings staff for the "Clock times" screen: all the
// open ones, plus the finished ones that started between two instants (`to`
// exclusive), newest first. Like the Plumbing timesheets it includes the ones
// a Team Leader tapped on someone's old team member record (kind 'team').
export async function fetchHoldingsClockTimes({ from, to }) {
  const { data: staff, error } = await supabase
    .from('profiles')
    .select(STAFF_COLUMNS)
    .eq('division', 'holdings')
    .order('full_name')
  check(error)
  const people = staff || []
  const byProfile = new Map(people.map(p => [p.id, p]))
  const byTeamMember = new Map(people.filter(p => p.former_team_member_id).map(p => [p.former_team_member_id, p]))

  const range = `clock_out.is.null,and(clock_in.gte.${from},clock_in.lt.${to})`
  const [own, team] = await Promise.all([
    fetchAllRows(() => supabase
      .from('work_shifts')
      .select('*, clocked_out_by_profile:clocked_out_by (full_name)')
      .in('technician_id', [...byProfile.keys()])
      .or(range)),
    byTeamMember.size === 0 ? [] : fetchAllRows(() => supabase
      .from('team_member_shifts')
      .select('*, clocked_in_by_profile:clocked_in_by (full_name), clocked_out_by_profile:clocked_out_by (full_name)')
      .in('team_member_id', [...byTeamMember.keys()])
      .or(range)),
  ])
  const shifts = [
    ...own.map(s => ({ ...s, kind: 'own', person: byProfile.get(s.technician_id) })),
    ...team.map(s => ({ ...s, kind: 'team', person: byTeamMember.get(s.team_member_id) })),
  ].sort((a, b) => new Date(b.clock_in) - new Date(a.clock_in))
  return { people, shifts }
}

// Supabase returns at most 1000 rows a request.
async function fetchAllRows(query) {
  const rows = []
  const PAGE = 1000
  for (let start = 0; ; start += PAGE) {
    const { data, error } = await query()
      .order('clock_in', { ascending: false })
      .order('id')
      .range(start, start + PAGE - 1)
    check(error)
    rows.push(...(data || []))
    if (!data || data.length < PAGE) return rows
  }
}

// ── Trailer moves for the manager's graphs ──────────────────
// Every move a person made between two days (inclusive, local dates
// "YYYY-MM-DD"): a new site, client or status, as logged by the database
// trigger on holdings_trailers. Oldest first.
export async function fetchTrailerMoves(fromDay, toDay) {
  const from = new Date(`${fromDay}T00:00:00`)
  const to = new Date(`${toDay}T00:00:00`)
  to.setDate(to.getDate() + 1)
  const rows = []
  const PAGE = 1000
  for (let start = 0; ; start += PAGE) {
    const { data, error } = await supabase
      .from('holdings_trailer_events')
      .select('id, trailer_id, kind, from_label, to_label, from_location, to_location, from_status, to_status, done_by, done_by_name, created_at, trailer:holdings_trailers(serial_no, label, status)')
      .not('done_by', 'is', null)
      .neq('kind', 'created')
      .gte('created_at', from.toISOString())
      .lt('created_at', to.toISOString())
      .order('created_at', { ascending: true })
      .range(start, start + PAGE - 1)
    check(error)
    rows.push(...(data || []))
    if (!data || data.length < PAGE) break
  }
  return rows
}

