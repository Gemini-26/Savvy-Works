// Leader code clock-in: who has to scan a Team Leader's code, and what each
// check result means. Statuses come from record_clock_check (migration
// 20261201100000_leader_clock_codes.sql); keep the two lists in step.

// Workers (users who used to be team members) scan their Team Leader's code
// when they clock themselves in — if General Settings › Clock-in Button has it
// switched on. Team Leaders and admins never need one.
export function needsLeaderCode(profile, techView) {
  if (!profile || profile.role === 'admin') return false
  if (techView?.leaderCodeOn === false) return false
  return !!profile.former_team_member_id
}

// Who may show a code: anyone who was never a team member.
export function canShowLeaderCode(profile, techView) {
  if (!profile || techView?.leaderCodeOn === false) return false
  return !profile.former_team_member_id
}

export const CLOCK_CHECK_STATUS = {
  ok:             { light: 'green', label: 'With leader',        text: 'Scanned the Team Leader\'s code and was close to them.' },
  leader_phone:   { light: 'green', label: 'Leader\'s phone',    text: 'Clocked on the Team Leader\'s own phone.' },
  far:            { light: 'red',   label: 'Too far',            text: 'Had a valid code but was too far from the Team Leader.' },
  bad_code:       { light: 'red',   label: 'Wrong code',         text: 'The code was wrong, expired, or their own.' },
  no_code:        { light: 'red',   label: 'No code',            text: 'Clocked in without scanning a Team Leader\'s code.' },
  late:           { light: 'red',   label: 'Late check',         text: 'The check arrived long after the clock event.' },
  missing:        { light: 'red',   label: 'No check',           text: 'No check was recorded (an old app, or another clock-in screen).' },
  no_gps:         { light: 'amber', label: 'No location',        text: 'Their phone gave no location.' },
  leader_no_gps:  { light: 'amber', label: 'Leader no location', text: 'The Team Leader\'s phone gave no location.' },
  low_accuracy:   { light: 'amber', label: 'Rough location',     text: 'A location was too rough to compare.' },
  leader_unknown: { light: 'gray',  label: 'Not compared',       text: 'No recent Team Leader location to compare with.' },
}

// Face check results that make a shift amber or red on the review page.
// (No face on file yet isn't held against them: they're asked to set one up.)
const FACE_LIGHT = { mismatch: 'red', skipped: 'amber', match: 'green', photo: 'green' }

const RANK = { gray: 0, green: 1, amber: 2, red: 3 }
const worst = (...lights) => lights.filter(Boolean).reduce((a, b) => (RANK[b] > RANK[a] ? b : a), 'green')

// The status of a review row's clock-in check, with "missing" filled in for a
// worker who has none.
export function inStatusOf(row) {
  if (row.in_status) return row.in_status
  return row.is_worker ? 'missing' : null
}

// One traffic light for a whole shift on the review page.
export function shiftLight(row) {
  const inStatus = inStatusOf(row)
  return worst(
    inStatus && CLOCK_CHECK_STATUS[inStatus]?.light,
    row.out_status && CLOCK_CHECK_STATUS[row.out_status]?.light,
    row.face_in_status && FACE_LIGHT[row.face_in_status],
    row.face_out_status === 'mismatch' ? 'red' : null,
  )
}

// What the worker is told straight after clocking in (or null to say nothing).
export function workerClockNotice(result) {
  if (!result) return null
  switch (result.status) {
    case 'ok':            return { tone: 'green', text: `Confirmed with ${result.leaderName || 'your Team Leader'}.` }
    case 'far':           return { tone: 'amber', text: `You are clocked in, but you seem far from ${result.leaderName || 'your Team Leader'}. This is flagged for the office.` }
    case 'bad_code':      return { tone: 'amber', text: 'You are clocked in, but that code was not right (it may have expired). This is flagged for the office.' }
    case 'no_code':       return { tone: 'amber', text: 'You are clocked in without a Team Leader\'s code. This is flagged for the office.' }
    case 'no_gps':        return { tone: 'amber', text: 'You are clocked in, but your phone gave no location. Switch on location next time.' }
    default:              return null
  }
}
