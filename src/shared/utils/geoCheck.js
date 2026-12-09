import { formatDistance, distanceMeters } from './geo'

// The verdicts the database gives a clock-in / clock-out position (see
// geo_fence_check in the site_geofence migration), in plain words. `tone`
// drives the colour; only 'amber' is an actual flag.
export const GEO_STATUS = {
  inside:        { tone: 'green' },
  outside:       { tone: 'amber' },
  unverified:    { tone: 'gray' },
  low_accuracy:  { tone: 'gray' },
  no_gps:        { tone: 'gray' },
  no_site_pin:   { tone: 'gray' },
  admin_entered: { tone: 'gray' },
}

// Admin-facing wording.
export function describeGeoCheck(status, distanceM, fenceM) {
  switch (status) {
    case 'inside':
      return distanceM != null ? `At the site (${formatDistance(distanceM)} from the pin)` : 'At the site'
    case 'outside':
      return `${formatDistance(distanceM)} from the site (fence is ${fenceM} m)`
    case 'unverified':
      return `${formatDistance(distanceM)} from the site, but the site pin isn't confirmed, so not flagged`
    case 'low_accuracy':
      return "Phone's location was too vague to check"
    case 'no_gps':
      return 'Location was not shared'
    case 'no_site_pin':
      return 'The job has no site location to check against'
    case 'admin_entered':
      return 'Entered by an admin, so not checked'
    default:
      return null
  }
}

// Technician-facing wording for right after they clock in / out. `pinConfirmed`
// is whether the job's map pin is an address match or one an admin confirmed —
// "confirmed at the site" is only claimed against a pin that can be trusted.
export function technicianGeoNotice(geo, verb, pinConfirmed = true) {
  if (!geo) return null
  switch (geo.status) {
    case 'inside': {
      const away = geo.distance != null ? ` (about ${formatDistance(geo.distance)} from the pin)` : ''
      return pinConfirmed
        ? { tone: 'green', text: `Location confirmed — you ${verb} at the job site${away}.` }
        : { tone: 'gray', text: `Your location was recorded near the job site${away}. The site’s map pin hasn’t been confirmed by your admin yet.` }
    }
    case 'outside':
      return {
        tone: 'amber',
        text: `You ${verb} about ${formatDistance(geo.distance)} from the job site. It has been recorded and marked for your admin to review. If you're at the right place, you don't need to do anything.`,
      }
    case 'no_gps':
      return {
        tone: 'gray',
        text: `Your location wasn't shared, so we couldn't confirm you ${verb} at the site. Turn on location for this app so it can.`,
      }
    default:
      return null
  }
}

// A visit needs an admin's attention: either end was outside the fence and
// nobody has looked at it yet.
export function isGeoFlagged(assignment) {
  return (assignment.start_geo_status === 'outside' || assignment.end_geo_status === 'outside') && !assignment.geo_reviewed_at
}

// ── Hard fence on clock-in ──────────────────────────────────────
// A technician clocking themselves in on a visit is refused for these
// verdicts (database: 20261209100000_geofence_block_clock_in.sql). Clock-out
// and admins are not blocked.
export const CLOCK_IN_BLOCKED = ['outside', 'no_gps', 'low_accuracy']

// The same verdict geo_fence_check gives, worked out on the phone first so the
// technician hears "you're not there yet" before the selfie and team steps.
// The database still makes the final call when the clock-in is saved.
export function clockInFenceCheck(job, fix) {
  const fence = job?.site_radius_m ?? 150
  if (!fix) return { status: 'no_gps', distance: null, fence }
  if (job?.site_lat == null || job?.site_lng == null) return { status: 'no_site_pin', distance: null, fence }
  const d = distanceMeters(fix, { lat: job.site_lat, lng: job.site_lng })
  const distance = Math.round(d)
  if (fix.accuracy != null && fix.accuracy > 250) return { status: 'low_accuracy', distance, fence }
  if (d <= fence + (fix.accuracy || 0)) return { status: 'inside', distance, fence }
  if (job.site_geo_source === 'approx') return { status: 'unverified', distance, fence }
  return { status: 'outside', distance, fence }
}

export const isClockInBlocked = check => !!check && CLOCK_IN_BLOCKED.includes(check.status)

// The database's refusal ("CLOCK_IN_OUTSIDE_FENCE|status|distance|fence") as a
// check result, or null for any other error.
export function parseFenceError(err) {
  const m = /CLOCK_IN_OUTSIDE_FENCE\|(\w+)\|(\d*)\|(\d*)/.exec(err?.message || '')
  if (!m) return null
  return { status: m[1], distance: m[2] ? Number(m[2]) : null, fence: m[3] ? Number(m[3]) : null }
}

// What the technician's pop-up says when a clock-in is refused.
export function fenceBlockMessage({ status, distance, fence }) {
  const within = fence ? `within ${fence} m of the job site` : 'at the job site'
  switch (status) {
    case 'no_gps':
      return {
        title: 'Turn on your location',
        text: `Your phone did not share its location, so we can't tell if you are at the site. You need to be ${within} to clock in. Switch on location (GPS) for this app and try again.`,
      }
    case 'low_accuracy':
      return {
        title: 'Location signal too weak',
        text: `Your phone's location is too vague to confirm you are at the site. You need to be ${within} to clock in. Step outside or wait a moment for a better GPS signal, then try again.`,
      }
    default:
      return {
        title: "You're not at the job site yet",
        text: `You are about ${formatDistance(distance)} from the job site. You need to be ${within} to clock in. Move closer to the site and try again.`,
      }
  }
}
