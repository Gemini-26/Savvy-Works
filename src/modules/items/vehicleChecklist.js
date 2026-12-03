// The weekly vehicle checklist — the old Cars.xlsx sheet, section by section.
// Every check saves a frozen copy of these items with its answers, so
// changing a label here never rewrites a past check.
//
// kind 'yes_no': Yes / No + an optional note (a "No" counts as an issue).
// kind 'number': a reading, e.g. the odometer or a tyre pressure.

const yn = (key, label) => ({ key, label, kind: 'yes_no' })
const num = (key, label, unit, step = 1) => ({ key, label, kind: 'number', unit, step })

export const VEHICLE_CHECKLIST = [
  {
    key: 'interior',
    title: 'Interior',
    items: [
      yn('bakkie_file', 'Bakkie File (replacement value: R500)'),
      yn('camera', 'Camera Connected and Working'),
      yn('vehicle_key', 'Vehicle Key'),
      yn('licence_disc', 'Licence Disc'),
      yn('gate_remote', 'Gate Remote'),
      yn('card_holders', 'Card Holders'),
      yn('credit_card', 'Credit Card'),
      yn('fleet_card', 'Fleet Card'),
      yn('shell_card', 'Shell Card'),
      yn('tag', 'Tag'),
      yn('company_phone', 'Company Phone'),
      yn('fire_extinguisher', 'Fire Extinguisher'),
      yn('dashboard', 'Dashboard'),
      yn('yoco', 'Yoco'),
      yn('gauges', 'Gauges'),
      num('odometer', 'Odometer Reading', 'km'),
      yn('seatbelts', 'Seatbelts'),
      yn('jack', 'Jack'),
      yn('bucket', 'Bucket, Lappies and Soap'),
    ],
  },
  {
    key: 'exterior',
    title: 'Exterior',
    items: [
      yn('vinyl_wrap', 'Vinyl Wrap'),
      yn('bumper_front', 'Bumper – Front'),
      yn('bumper_rear', 'Bumper – Rear'),
      yn('windscreen', 'Windscreen'),
      yn('mirrors', 'Mirrors'),
      yn('side_panels_left', 'Side Panels – Left'),
      yn('side_panels_right', 'Side Panels – Right'),
      yn('cargo_bed', 'Cargo Bed'),
      yn('canopy', 'Canopy'),
      yn('canopy_lock', 'Canopy Lock and Key'),
    ],
  },
  {
    key: 'mechanical',
    title: 'Mechanical',
    items: [
      yn('engine', 'Engine'),
      yn('brakes', 'Brakes'),
      yn('clutch', 'Clutch'),
      yn('accelerator', 'Accelerator'),
      yn('battery_lock', 'Battery Lock and Key'),
      yn('battery', 'Battery'),
      yn('motor_oil', 'Motor Oil'),
      yn('anti_freeze', 'Anti-freeze'),
      yn('water_level', 'Water Level'),
      yn('wipers', 'Windshield Wipers'),
      yn('steering', 'Steering'),
    ],
  },
  {
    key: 'wheels',
    title: 'Wheels',
    items: [
      num('pressure_fl', 'Pressure – Front Left', 'bar', 0.1),
      yn('condition_fl', 'Condition – Front Left'),
      num('pressure_fr', 'Pressure – Front Right', 'bar', 0.1),
      yn('condition_fr', 'Condition – Front Right'),
      num('pressure_rl', 'Pressure – Rear Left', 'bar', 0.1),
      yn('condition_rl', 'Condition – Rear Left'),
      num('pressure_rr', 'Pressure – Rear Right', 'bar', 0.1),
      yn('condition_rr', 'Condition – Rear Right'),
      yn('spare_lock', 'Spare Tyre Lock and Key'),
      yn('spare_tyre', 'Spare Tyre'),
    ],
  },
  {
    key: 'lights',
    title: 'Lights',
    items: [
      yn('brake_lights', 'Lights – Brakes'),
      yn('globes', 'Globes'),
      yn('cover_rear', 'Lights Cover (Rear)'),
      yn('cover_front', 'Lights Cover (Front)'),
      yn('signal_rear', 'Lights – Signal (Rear)'),
      yn('signal_front', 'Lights – Signal (Front)'),
      yn('headlights', 'Lights – Headlights'),
    ],
  },
]

// How many days a check stays current before the vehicle shows "Check due".
export const CHECK_EVERY_DAYS = 7

// The saved shape of a filled-in check: a flat, frozen list.
export function buildCheckItems(answers) {
  return VEHICLE_CHECKLIST.flatMap(section => section.items.map(item => {
    const a = answers[item.key] || {}
    return {
      key: item.key,
      section: section.title,
      label: item.label,
      kind: item.kind,
      unit: item.unit || null,
      ok: item.kind === 'yes_no' ? a.ok ?? null : null,
      value: item.kind === 'number' && a.value !== '' && a.value != null ? Number(a.value) : null,
      note: (a.note || '').trim() || null,
    }
  }))
}

export function isAnswered(item, answer) {
  if (!answer) return false
  if (item.kind === 'number') return answer.value !== '' && answer.value != null && !Number.isNaN(Number(answer.value))
  return answer.ok === true || answer.ok === false
}

// Days since a date (yyyy-mm-dd), in local time.
export function daysSince(isoDate) {
  if (!isoDate) return Infinity
  const [y, m, d] = isoDate.split('-').map(Number)
  const then = new Date(y, m - 1, d)
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  return Math.round((today - then) / 86400000)
}

// The badge on a vehicle: issues on the last check beat "due", which beats OK.
export function vehicleStatus(vehicle) {
  const last = vehicle.lastCheck
  if (last?.issues_count) return { label: `${last.issues_count} issue${last.issues_count === 1 ? '' : 's'}`, cls: 'bg-red-50 text-red-700' }
  if (!last || daysSince(last.check_date) >= CHECK_EVERY_DAYS) return { label: 'Check due', cls: 'bg-amber-50 text-amber-700' }
  return { label: 'All OK', cls: 'bg-green-50 text-green-700' }
}

export function todayIso() {
  const now = new Date()
  const p = n => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`
}

export function formatCheckDate(isoDate) {
  if (!isoDate) return '—'
  const [y, m, d] = isoDate.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('en-ZA', { day: '2-digit', month: 'short', year: 'numeric' })
}
