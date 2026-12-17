// The Savvy Holdings trailer checklist. Since 2026-12-17 the Holdings Admin
// edits it (table holdings_checklist_items, Checklist screen); the lists
// below are the original spreadsheet questions, used only if that table
// can't be read. Keys are stored in holdings_trailer_inspections.present /
// .condition, so an item's key never changes.

// "Is it there?" — Yes / No
export const PRESENT_ITEMS = [
  { key: 'plate',       label: 'Licence plate' },
  { key: 'disk',        label: 'Licence disc' },
  { key: 'weights',     label: 'Weights' },
  { key: 'hook',        label: 'Hook' },
  { key: 'arrow_frame', label: 'Arrow frame' },
  { key: 'tyres',       label: 'Tyres' },
  { key: 'axle',        label: 'Axle' },
  { key: 'tracker',     label: 'Tracker' },
]

// "What condition is it in?" — Good / Fair / Poor / N/A
export const CONDITION_ITEMS = [
  { key: 'frame',       label: 'Trailer frame' },
  { key: 'plate',       label: 'Licence plate' },
  { key: 'disk',        label: 'Licence disc' },
  { key: 'weights',     label: 'Weights' },
  { key: 'hook',        label: 'Hook' },
  { key: 'arrow_frame', label: 'Arrow frame' },
  { key: 'tyres',       label: 'Tyres' },
  { key: 'rims',        label: 'Rims' },
  { key: 'axle',        label: 'Axle' },
  { key: 'paint',       label: 'Paint' },
]

export const RATINGS = [
  { value: 'good', label: 'Good' },
  { value: 'fair', label: 'Fair' },
  { value: 'poor', label: 'Poor' },
  { value: 'na',   label: 'N/A' },
]

export const TRAILER_TYPES = ['Eyelid', 'Stretch', 'Chromadek']
export const TRAILER_SIZES = ['2m x 4m', '3m x 6m', '4m x 8m']

export const STATUSES = {
  deployed: { label: 'At client',  dot: '#14a3e6' },
  vacant:   { label: 'Vacant',     dot: '#737373' },
  impound:  { label: 'Impounded',  dot: '#dc2626' },
  workshop: { label: 'Workshop',   dot: '#0b0b0b' },
}

// Every trailer should be checked once a week.
export const CHECK_EVERY_DAYS = 7

export function daysSince(dateStr) {
  if (!dateStr) return null
  const then = new Date(`${dateStr}T00:00:00`)
  const now = new Date()
  now.setHours(0, 0, 0, 0)
  return Math.round((now - then) / 86400000)
}

// { due: boolean, text } for a trailer row from holdings_trailer_overview.
export function checkStatus(trailer) {
  const days = daysSince(trailer?.last_inspected_on)
  if (days == null) return { due: true, days: null, text: 'Never checked' }
  if (days >= CHECK_EVERY_DAYS) return { due: true, days, text: days === 1 ? 'Checked yesterday' : `Last checked ${days} days ago` }
  if (days === 0) return { due: false, days, text: 'Checked today' }
  return { due: false, days, text: days === 1 ? 'Checked yesterday' : `Checked ${days} days ago` }
}

// "40" on the sheet is a property the company owns.
export function describeLocation(location) {
  const s = (location || '').trim()
  if (!s) return 'No location'
  if (/^40(\s|$)/.test(s)) return s === '40' ? '40 · Savvy property' : `${s} · Savvy property`
  return s
}

// What a trailer is called on screen: its name, or "Vacant" + serial.
export function trailerName(t) {
  if (t?.label) return t.label
  return t?.status === 'vacant' ? 'Vacant trailer' : 'Unnamed trailer'
}

// The numbers that tell trailers apart (licence numbers are shared).
export function trailerIds(t) {
  return [
    t?.serial_no && `#${t.serial_no}`,
    t?.tracker_ref,
    t?.tracker_serial,
  ].filter(Boolean).join(' · ')
}

// ── Checklist items (holdings_checklist_items) ──────────────
// Labels and order of every item ever on the checklist (hidden ones too, so
// old checks still read properly). Filled from the defaults, then from the
// database whenever the checklist is loaded (rememberChecklist).
const known = new Map()
;[...CONDITION_ITEMS, ...PRESENT_ITEMS].forEach((i, n) => { if (!known.has(i.key)) known.set(i.key, { label: i.label, order: n * 10 }) })

export function rememberChecklist(items = []) {
  for (const i of items) known.set(i.key, { label: i.label, order: i.sort_order ?? 0 })
}

const humanize = key => String(key).replace(/_\d+$/, '').replace(/_/g, ' ').replace(/^./, c => c.toUpperCase())

export function checklistLabel(key) {
  return known.get(key)?.label || humanize(key)
}

// Keys in checklist order (unknown ones last).
export function sortKeys(keys) {
  const order = k => known.get(k)?.order ?? 1e9
  return [...keys].sort((a, b) => order(a) - order(b))
}

// The original list as checklist items, for when the table can't be read.
export const DEFAULT_CHECKLIST = (() => {
  const keys = []
  for (const i of [...CONDITION_ITEMS, ...PRESENT_ITEMS]) if (!keys.includes(i.key)) keys.push(i.key)
  return sortKeys(keys).map(key => ({
    id: key, key, label: checklistLabel(key), is_active: true, sort_order: known.get(key).order,
    asks_present: PRESENT_ITEMS.some(i => i.key === key),
    asks_condition: CONDITION_ITEMS.some(i => i.key === key),
  }))
})()

// The two parts of the form, from a list of checklist items.
export function checklistParts(items) {
  const active = items.filter(i => i.is_active !== false)
  return {
    present: active.filter(i => i.asks_present),
    condition: active.filter(i => i.asks_condition),
  }
}

// The problems found in an inspection, for repair lists:
// [{ key, label, kind: 'missing' | 'poor' | 'fair' }]
// Reads every answer in the check, so items added later (or hidden since)
// count too.
export function inspectionProblems(present = {}, condition = {}, { includeFair = false } = {}) {
  const out = []
  for (const key of sortKeys(Object.keys(present || {}))) {
    if (present[key] === false) out.push({ key: `p-${key}`, label: `${checklistLabel(key)} missing`, kind: 'missing' })
  }
  for (const key of sortKeys(Object.keys(condition || {}))) {
    const v = condition[key]
    if (v === 'poor') out.push({ key: `c-${key}`, label: `${checklistLabel(key)} poor`, kind: 'poor' })
    else if (includeFair && v === 'fair') out.push({ key: `c-${key}`, label: `${checklistLabel(key)} fair`, kind: 'fair' })
  }
  return out
}

// ── Client from the trailer name ───────────────────────────
// The rule the Holdings team uses: the client is the trailer's name without
// its number ("EFF 4" → EFF, "SPUR 5 TAWNY CREEK" → SPUR). When a name has
// a "/" or "\" in it, the part after it is the client
// ("MATTRESS COMPANY 27\ MATTRESS OUTLET" → MATTRESS OUTLET).
const tidy = s => (s || '').toUpperCase().replace(/\s+/g, ' ').trim()
const wordsOf = s => tidy(s).split(/[^A-Z0-9&]+/).filter(Boolean)

export function clientNameFromLabel(label) {
  let s = tidy(label)
  const parts = s.split(/[/\\]/).map(p => p.trim()).filter(Boolean)
  if (parts.length > 1) s = parts[parts.length - 1]
  // Cut at the first number, attached ("SPUR1") or not ("SPUR 5 ...").
  const cut = s.search(/\d/)
  if (cut > 0) s = s.slice(0, cut)
  return s.replace(/[\s\-–,.#:]+$/, '').trim()
}

// A client of its own for one trailer: its full name without the number
// ("SPUR 5 TAWNY CREEK" → SPUR TAWNY CREEK).
export function ownClientNameFromLabel(label) {
  return tidy(label).replace(/\d+/g, ' ').replace(/\s+/g, ' ').replace(/^[\s\-–,.#:]+|[\s\-–,.#:]+$/g, '').trim()
}

// Which client a trailer name belongs to:
//   { kind: 'existing', client }   one client fits
//   { kind: 'new', name }          no client has this name yet
//   { kind: 'unsure', options }    more than one could fit: someone must pick
//   { kind: 'none' }               no name typed
export function clientForLabel(label, clients = []) {
  const name = clientNameFromLabel(label)
  if (!name) return { kind: 'none' }
  const active = clients.filter(c => c.is_active !== false)
  const exact = active.find(c => tidy(c.name) === name)
  if (exact) return { kind: 'existing', client: exact, name }
  // "PIZZA BABY" fits "PIZZA BABY / ANDREAS"; "BERGVALLEI" fits
  // "CENTRAL DEV MAIN - BERGVALLEI": every word of the name is in the client's.
  const want = wordsOf(name)
  const fits = active.filter(c => {
    const have = new Set(wordsOf(c.name))
    return want.every(w => have.has(w))
  })
  if (fits.length === 1) return { kind: 'existing', client: fits[0], name }
  if (fits.length > 1) return { kind: 'unsure', options: fits, name }
  return { kind: 'new', name }
}

// Search box: every word must appear in the trailer's names or numbers.
export function matchesSearch(t, term) {
  if (!term) return true
  const hay = [t.label, t.client_name, t.location, t.serial_no, t.tracker_ref, t.tracker_serial, t.license_reg]
    .filter(Boolean).join(' ').toLowerCase()
  return term.toLowerCase().split(/\s+/).every(w => hay.includes(w))
}

export function formatDay(dateStr) {
  if (!dateStr) return 'No date'
  return new Date(`${dateStr}T00:00:00`).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric' })
}
