// What the signed-in person may do to team members (no login) on the clock
// button, from General Settings › Clock-in Button. The database applies the
// same rules (my_team_clock_permission, migration 20261130110000), so this
// only decides which buttons to show.
//
//   Team Leaders — users who were never team members
//   Former team members — users converted from a team member
//     (profiles.former_team_member_id); they can never clock out someone
//     another person clocked in.
//
// Returns { canClockIn, clockOut: 'all' | 'own' | 'none' }.
export function teamClockRules(profile, isAdmin, techApp = {}) {
  if (isAdmin) return { canClockIn: true, clockOut: 'all' }
  if (!profile?.id) return { canClockIn: false, clockOut: 'none' }

  if (profile.former_team_member_id) {
    return {
      canClockIn: techApp.teamClockInFormer !== false,
      clockOut: techApp.teamClockOutFormer === 'own' ? 'own' : 'none',
    }
  }
  const out = techApp.teamClockOutLeaders
  return {
    canClockIn: techApp.teamClockInLeaders !== false,
    clockOut: out === 'all' || out === 'none' ? out : 'own',
  }
}

// Can this person clock out this open team member shift?
export function canClockOutTeamShift(rules, shift, profileId) {
  if (rules.clockOut === 'all') return true
  if (rules.clockOut === 'own') return !!profileId && shift?.clocked_in_by === profileId
  return false
}

// What the signed-in person may do to OTHER users (people with a login) on
// the clock button — clocking them in or out on their behalf. Only Team
// Leaders (and admins) can; former team members never can. The database
// applies the same rules (my_user_clock_permission, migration 20261201090000).
//
// Returns { clockIn: 'all' | 'former' | 'none', clockOut: 'all' | 'own' | 'none' }.
export function userClockRules(profile, isAdmin, techApp = {}) {
  if (isAdmin) return { clockIn: 'all', clockOut: 'all' }
  if (!profile?.id || profile.former_team_member_id) return { clockIn: 'none', clockOut: 'none' }
  const inn = techApp.userClockInLeaders
  const out = techApp.userClockOutLeaders
  return {
    clockIn: inn === 'former' || inn === 'none' ? inn : 'all',
    clockOut: out === 'all' || out === 'none' ? out : 'own',
  }
}

// Can this person clock this other user in? (`user` is a profile row.)
export function canClockInUser(rules, user, profileId) {
  if (!user?.id || user.id === profileId) return false
  if (rules.clockIn === 'all') return true
  if (rules.clockIn === 'former') return !!user.former_team_member_id
  return false
}

// Can this person clock out this other user's open work shift?
export function canClockOutUserShift(rules, shift, profileId) {
  if (!shift || !profileId || shift.technician_id === profileId) return false
  if (rules.clockOut === 'all') return true
  if (rules.clockOut === 'own') return shift.clocked_in_by === profileId
  return false
}
