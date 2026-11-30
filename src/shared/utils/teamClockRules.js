// What the signed-in person may do to team members (no login) on the clock
// button, from General Settings › Technician App. The database applies the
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
