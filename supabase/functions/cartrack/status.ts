// Turns Cartrack's GET /vehicles/status answer into the few fields the Vehicle
// Tracking page needs. Kept apart from index.ts so it can be tested on its own.
// Cartrack also sends driver ID numbers, licences and phone numbers: those are
// deliberately never passed on.

// deno-lint-ignore no-explicit-any
type Raw = Record<string, any>

export type Position = {
  id: string
  registration: string
  name: string | null
  chassis: string | null
  lat: number | null
  lng: number | null
  address: string | null
  locatedAt: string | null
  seenAt: string | null
  speed: number | null
  bearing: number | null
  ignition: boolean | null
  odometerKm: number | null
  fuelPercent: number | null
  driverName: string | null
}

const num = (v: unknown) => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}
const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)

// Cartrack writes "2023-01-01 12:00:00+00:00", sometimes ending in just "+00".
export function toIso(v: unknown): string | null {
  const s = text(v)
  if (!s) return null
  let t = s.replace(' ', 'T')
  if (/T.*[+-]\d{2}$/.test(t)) t += ':00'
  if (!/(Z|[+-]\d{2}:?\d{2})$/i.test(t)) t += 'Z'
  const d = new Date(t)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

export function toPosition(v: Raw): Position {
  const loc = v.location ?? {}
  let lat = num(loc.latitude)
  let lng = num(loc.longitude)
  // 0,0 is what a tracker without a satellite fix reports, not a real place.
  if (lat === null || lng === null || (lat === 0 && lng === 0) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    lat = null
    lng = null
  }
  const metres = num(v.odometer)
  return {
    id: String(v.vehicle_id ?? v.registration ?? ''),
    registration: text(v.registration) ?? '',
    name: text(v.vehicle_name),
    chassis: text(v.chassis_number),
    lat,
    lng,
    address: text(loc.position_description),
    locatedAt: toIso(loc.updated),
    seenAt: toIso(v.event_ts),
    speed: num(v.speed),
    bearing: num(v.bearing),
    ignition: typeof v.ignition === 'boolean' ? v.ignition : null,
    odometerKm: metres === null ? null : Math.round(metres / 1000),
    // The docs say v1 of this API spells it "precentage_left".
    fuelPercent: num(v.fuel?.percentage_left ?? v.fuel?.precentage_left),
    driverName: [text(v.driver?.first_name), text(v.driver?.last_name)].filter(Boolean).join(' ') || null,
  }
}

export function toPositions(body: unknown): Position[] {
  const data = (body as Raw)?.data
  if (!Array.isArray(data)) throw new Error('Cartrack sent an answer without a vehicle list.')
  return data.map(toPosition)
}
