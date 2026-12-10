import { supabase } from '../../../lib/supabase'

// The Holdings manager's "My staff": everyone whose login is in Savvy Holdings
// (profiles.division = 'holdings'), with who is clocked in now, their hours
// this week, the weekly trailer checks they did and how many trailers they
// moved. Read-only: logins are added and moved by the Plumbing admins
// (Users › New User / Department & Login). fetchMyStaffSummary gives one
// person the same figures about themselves (their own card on Home/Dashboard).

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
    .select('id, full_name, role, phone, email, avatar_url, color, is_active, created_at')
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
    .select('id, full_name, role, phone, email, avatar_url, color, is_active, created_at')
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
