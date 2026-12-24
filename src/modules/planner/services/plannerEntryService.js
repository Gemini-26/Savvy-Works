import { supabase } from '../../../lib/supabase'
import { getCurrentProfile } from '../../../services/authService'
import { notifyUser } from '../../../shared/services/notificationService'
import { formatDate, formatDateTime } from '../../../shared/utils/formatDate'

// Tasks and time off on the Time Planner (table planner_entries).

// The table arrives with a database migration. Until that has run, the planner
// must keep working with appointments only.
const isMissingTable = err => err?.code === 'PGRST205' || err?.code === '42P01'

function friendly(err) {
  return isMissingTable(err)
    ? new Error('Tasks and time off are not switched on yet: the database update still has to be run.')
    : err
}

const p2 = n => String(n).padStart(2, '0')
const hhmm = d => `${p2(d.getHours())}:${p2(d.getMinutes())}`

// Whole-day time off is stored as 00:00 on the first day to 23:59 on the last.
export function isAllDay(entry) {
  return entry.kind === 'time_off'
    && hhmm(new Date(entry.start_at)) === '00:00'
    && hhmm(new Date(entry.end_at)) === '23:59'
}

// "24 Dec 2026", "24 Dec 2026 – 02 Jan 2027" or with times.
export function entryWhen(entry) {
  const start = new Date(entry.start_at)
  const end   = new Date(entry.end_at)
  const sameDay = start.toDateString() === end.toDateString()
  if (isAllDay(entry)) return sameDay ? formatDate(start) : `${formatDate(start)} – ${formatDate(end)}`
  return `${formatDateTime(start)} – ${sameDay ? hhmm(end) : formatDateTime(end)}`
}

// Everything that touches the day, including time off that began earlier.
export async function fetchPlannerEntriesForDay(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number)
  const { data, error } = await supabase
    .from('planner_entries')
    .select('*')
    .lt('start_at', new Date(y, m - 1, d + 1).toISOString())
    .gt('end_at', new Date(y, m - 1, d).toISOString())
    .order('start_at')
  if (error) {
    if (isMissingTable(error)) return []
    throw error
  }
  return data || []
}

// One person's own tasks and time off, from the last 30 days onwards.
export async function fetchMyPlannerEntries(profileId) {
  const { data, error } = await supabase
    .from('planner_entries')
    .select('*')
    .eq('profile_id', profileId)
    .gte('end_at', new Date(Date.now() - 30 * 86_400_000).toISOString())
    .order('start_at')
  if (error) {
    if (isMissingTable(error)) return []
    throw error
  }
  return data || []
}

// One person's own tasks: everything still to do, however old, plus done ones
// until their day has passed (so a wrong tap on Done can be undone).
export async function fetchMyTasks(profileId) {
  const midnight = new Date()
  midnight.setHours(0, 0, 0, 0)
  const { data, error } = await supabase
    .from('planner_entries')
    .select('*')
    .eq('profile_id', profileId)
    .eq('kind', 'task')
    .or(`is_done.eq.false,end_at.gte.${midnight.toISOString()}`)
    .order('start_at')
  if (error) {
    if (isMissingTable(error)) return []
    throw error
  }
  return data || []
}

export async function setMyTaskDone(id, done) {
  const { error } = await supabase.rpc('set_my_task_done', { p_id: id, p_done: done })
  if (error) throw error
}

async function notifyPerson(entry, person, verb) {
  const me = await getCurrentProfile().catch(() => null)
  if (me?.id === entry.profile_id) return
  const isTask = entry.kind === 'task'
  const isAdmin = person?.role === 'admin'
  await notifyUser(entry.profile_id, {
    title: `${isTask ? 'Task' : 'Time off'} ${verb}`,
    body: `${entry.title}: ${entryWhen(entry)}`,
    // Tasks are on My Jobs, which is a technician's home page.
    link: isTask ? (isAdmin ? '/my-jobs' : '/') : (isAdmin ? '/planner/time' : '/schedule'),
  }).catch(() => {})
}

export async function createPlannerEntry(entry, person) {
  const { data, error } = await supabase.from('planner_entries').insert([entry]).select().single()
  if (error) throw friendly(error)
  await notifyPerson(data, person, 'added')
  return data
}

export async function updatePlannerEntry(before, updates, person) {
  const { data, error } = await supabase
    .from('planner_entries').update(updates).eq('id', before.id).select()
  if (error) throw friendly(error)
  if (!data?.length) throw new Error('Update failed. It may have been deleted by someone else.')
  const moved = before.profile_id !== data[0].profile_id
    || new Date(before.start_at).getTime() !== new Date(data[0].start_at).getTime()
    || new Date(before.end_at).getTime() !== new Date(data[0].end_at).getTime()
  if (moved) await notifyPerson(data[0], person, before.profile_id !== data[0].profile_id ? 'added' : 'changed')
  return data[0]
}

export async function deletePlannerEntry(id) {
  const { data, error } = await supabase.from('planner_entries').delete().eq('id', id).select('id')
  if (error) throw friendly(error)
  if (!data?.length) throw new Error('Delete failed. It may already have been deleted.')
}
