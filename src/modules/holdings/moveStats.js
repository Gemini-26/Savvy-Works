// Statistics for the Holdings manager's "Trailer moves" graphs (My staff).
// A move is one row of holdings_trailer_events made by a person: a trailer
// went to a new site ('moved'), a new client ('client') or a new status
// ('status'). Pure functions, so they can be checked without a database.

import { STATUSES } from './fleet.js'

const pad = n => String(n).padStart(2, '0')

// Local "YYYY-MM-DD" for a Date.
export function dayKey(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function parseDay(key) {
  return new Date(`${key}T00:00:00`)
}

function addDays(d, n) {
  const x = new Date(d)
  x.setDate(x.getDate() + n)
  return x
}

function monday(d) {
  const x = new Date(d)
  x.setHours(0, 0, 0, 0)
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7))
  return x
}

// The quick date choices above the graphs.
export const RANGE_PRESETS = [
  { id: 'today', label: 'Today' },
  { id: 'week',  label: 'This week' },
  { id: 'month', label: 'This month' },
  { id: '30d',   label: 'Last 30 days' },
  { id: 'year',  label: 'This year' },
  { id: 'custom', label: 'Custom' },
]

// { from, to } local day keys for a preset.
export function presetRange(id, now = new Date()) {
  const today = new Date(now)
  today.setHours(0, 0, 0, 0)
  switch (id) {
    case 'today': return { from: dayKey(today), to: dayKey(today) }
    case 'week':  return { from: dayKey(monday(today)), to: dayKey(today) }
    case 'month': return { from: dayKey(new Date(today.getFullYear(), today.getMonth(), 1)), to: dayKey(today) }
    case 'year':  return { from: dayKey(new Date(today.getFullYear(), 0, 1)), to: dayKey(today) }
    case '30d':
    default:      return { from: dayKey(addDays(today, -29)), to: dayKey(today) }
  }
}

export const GROUPS = [
  { id: 'day',   label: 'Day' },
  { id: 'week',  label: 'Week' },
  { id: 'month', label: 'Month' },
]

// A sensible bar size for a range: days up to ~5 weeks, then weeks, then months.
export function defaultGroup(from, to) {
  const days = daysBetween(from, to)
  if (days <= 35) return 'day'
  if (days <= 120) return 'week'
  return 'month'
}

// Number of days in an inclusive range.
export function daysBetween(from, to) {
  return Math.round((parseDay(to) - parseDay(from)) / 86400000) + 1
}

// The bucket a moment falls in, and that bucket's start day.
function bucketStart(d, group) {
  if (group === 'month') return new Date(d.getFullYear(), d.getMonth(), 1)
  if (group === 'week') return monday(d)
  const x = new Date(d)
  x.setHours(0, 0, 0, 0)
  return x
}

function bucketLabel(start, group, spansYears) {
  if (group === 'month') return start.toLocaleDateString('en-ZA', { month: 'short', year: 'numeric' })
  const opts = { day: 'numeric', month: 'short' }
  if (spansYears) opts.year = '2-digit'
  const text = start.toLocaleDateString('en-ZA', opts)
  return group === 'week' ? `w/c ${text}` : text
}

function nextBucket(start, group) {
  if (group === 'month') return new Date(start.getFullYear(), start.getMonth() + 1, 1)
  return addDays(start, group === 'week' ? 7 : 1)
}

// One bar per day / week / month across the whole range (empty ones too):
// [{ key, label, moves, trailers }]
export function movesOverTime(moves, from, to, group) {
  const spansYears = from.slice(0, 4) !== to.slice(0, 4)
  const end = parseDay(to)
  const buckets = []
  const byKey = new Map()
  for (let s = bucketStart(parseDay(from), group); s <= end; s = nextBucket(s, group)) {
    const b = { key: dayKey(s), label: bucketLabel(s, group, spansYears), moves: 0, trailerIds: new Set() }
    buckets.push(b)
    byKey.set(b.key, b)
  }
  for (const m of moves) {
    const b = byKey.get(dayKey(bucketStart(new Date(m.created_at), group)))
    if (!b) continue
    b.moves += 1
    b.trailerIds.add(m.trailer_id)
  }
  return buckets.map(({ trailerIds, ...b }) => ({ ...b, trailers: trailerIds.size }))
}

// Moves per person, most first. `people` (the staff list) adds those with
// none, so everyone shows. [{ id, name, moves, trailers }]
export function movesPerPerson(moves, people = []) {
  const map = new Map()
  for (const p of people) map.set(p.id, { id: p.id, name: p.full_name, moves: 0, trailerIds: new Set() })
  for (const m of moves) {
    if (!map.has(m.done_by)) map.set(m.done_by, { id: m.done_by, name: m.done_by_name || 'Unknown', moves: 0, trailerIds: new Set() })
    const row = map.get(m.done_by)
    row.moves += 1
    row.trailerIds.add(m.trailer_id)
  }
  return [...map.values()]
    .map(({ trailerIds, ...r }) => ({ ...r, trailers: trailerIds.size }))
    .sort((a, b) => b.moves - a.moves || a.name.localeCompare(b.name))
}

export const KIND_LABELS = {
  moved:  'New site',
  client: 'New client',
  status: 'Status change',
}

// Headline figures for the range.
export function moveSummary(moves, from, to) {
  const days = daysBetween(from, to)
  const perDay = new Map()
  const kinds = { moved: 0, client: 0, status: 0 }
  for (const m of moves) {
    const k = dayKey(new Date(m.created_at))
    perDay.set(k, (perDay.get(k) || 0) + 1)
    if (kinds[m.kind] != null) kinds[m.kind] += 1
  }
  let busiest = null
  for (const [day, n] of perDay) if (!busiest || n > busiest.moves) busiest = { day, moves: n }
  return {
    moves: moves.length,
    trailers: new Set(moves.map(m => m.trailer_id)).size,
    people: new Set(moves.map(m => m.done_by)).size,
    days,
    perDay: days ? moves.length / days : 0,
    busiest,
    kinds,
  }
}

// "Pitts Avenue → Main Rd" for a move, in words.
export function describeMove(m) {
  const status = s => STATUSES[s]?.label || s || '—'
  if (m.kind === 'moved') return `${m.from_location || '—'} → ${m.to_location || '—'}`
  if (m.kind === 'status') return `${status(m.from_status)} → ${status(m.to_status)}`
  return `${m.from_label || 'No client'} → ${m.to_label || 'No client'}`
}
