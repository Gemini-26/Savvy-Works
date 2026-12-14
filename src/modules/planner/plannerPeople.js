// Who gets a row on the Time Planner (and can be booked from it): active
// users only — the same people as the Active Users page, so team members who
// were given a login (former_team_member_id set) stay off — and only
// technicians, admins and drivers.
const PLANNER_ROLES = ['technician', 'admin', 'driver']

export function isPlannerPerson(p) {
  return !!p && p.is_active !== false && !p.former_team_member_id && PLANNER_ROLES.includes(p.role)
}

export function plannerPeople(profiles) {
  return (profiles || []).filter(isPlannerPerson)
}
