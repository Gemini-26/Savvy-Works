// Plain rules for the Vehicle Tracking page: which Cartrack vehicle is which of
// ours, and what a vehicle is doing right now.

const plain = v => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '')

const STALE_MS = 24 * 60 * 60 * 1000

export const STATES = {
  driving: { label: 'Driving',             color: '#16A34A', cls: 'bg-green-50 text-green-700' },
  idling:  { label: 'Engine on, standing', color: '#F59E0B', cls: 'bg-amber-50 text-amber-700' },
  parked:  { label: 'Parked',              color: '#3B82F6', cls: 'bg-blue-50 text-blue-700' },
  stale:   { label: 'No signal for a day', color: '#6B7280', cls: 'bg-gray-100 text-gray-600' },
  none:    { label: 'No position',         color: '#6B7280', cls: 'bg-gray-100 text-gray-600' },
}

// When the tracker last told Cartrack anything.
export const lastSeen = p => p?.seenAt || p?.locatedAt || null

export function vehicleState(p, now = Date.now()) {
  if (!p || p.lat == null) return 'none'
  const seen = lastSeen(p)
  if (!seen || now - new Date(seen).getTime() > STALE_MS) return 'stale'
  if ((p.speed ?? 0) > 0 && p.ignition !== false) return 'driving'
  return p.ignition ? 'idling' : 'parked'
}

// One row per vehicle: ours (matched on registration, else on the VIN), then
// whatever Cartrack has that Savvy Works doesn't.
export function matchVehicles(ours, positions) {
  const left = new Set(positions)
  const take = test => {
    for (const p of left) if (test(p)) { left.delete(p); return p }
    return null
  }
  const byReg = ours.map(v => {
    const reg = plain(v.registration)
    return reg ? take(p => plain(p.registration) === reg) : null
  })
  const rows = ours.map((v, i) => {
    const vin = plain(v.vehicle_code)
    return {
      key: `ours-${v.id}`,
      known: true,
      registration: v.registration || v.name,
      name: v.name !== v.registration ? v.name : null,
      driver: v.driver?.full_name || null,
      position: byReg[i] || (vin.length >= 11 ? take(p => plain(p.chassis) === vin) : null),
    }
  })
  const extra = [...left].map(p => ({
    key: `cartrack-${p.id}`,
    known: false,
    registration: p.registration || p.name || 'Unnamed vehicle',
    name: p.name !== p.registration ? p.name : null,
    driver: p.driverName,
    position: p,
  }))
  return [...rows, ...extra]
}

export function timeAgo(iso, now = Date.now()) {
  if (!iso) return 'never'
  const mins = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000))
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins} min ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.floor(hours / 24)
  return `${days} day${days === 1 ? '' : 's'} ago`
}
