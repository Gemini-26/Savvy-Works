// The Savvy Holdings trailer checklist, as on the drivers' old spreadsheet
// ("SAVVY FLEET QUALITY CHECKLIST AND REGISTER 2025.xlsx"). Keys are stored
// in holdings_trailer_inspections.present / .condition.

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

// The problems found in an inspection, for repair lists:
// [{ key, label, kind: 'missing' | 'poor' | 'fair' }]
export function inspectionProblems(present = {}, condition = {}, { includeFair = false } = {}) {
  const out = []
  for (const item of PRESENT_ITEMS) {
    if (present?.[item.key] === false) out.push({ key: `p-${item.key}`, label: `${item.label} missing`, kind: 'missing' })
  }
  for (const item of CONDITION_ITEMS) {
    const v = condition?.[item.key]
    if (v === 'poor') out.push({ key: `c-${item.key}`, label: `${item.label} poor`, kind: 'poor' })
    else if (includeFair && v === 'fair') out.push({ key: `c-${item.key}`, label: `${item.label} fair`, kind: 'fair' })
  }
  return out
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
