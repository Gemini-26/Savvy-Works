import { supabase } from '../../lib/supabase'

// Roles admins name themselves ("+" on New User and on Holdings › My staff).
// Each role belongs to a division and carries one ACCESS level, which is what
// profiles.role holds and what every permission reads — so a new role never
// needs new permissions. See migration 20261214100000_staff_roles.
export const ACCESS_OPTIONS = {
  plumbing: [
    { value: 'technician', label: 'Technician app', hint: 'Jobs, clock-in, tools' },
    { value: 'admin',      label: 'Admin (office)', hint: 'Everything, incl. users and money' },
    { value: 'viewer',     label: 'Viewer',         hint: 'Read only' },
  ],
  holdings: [
    { value: 'driver', label: 'Driver app',         hint: 'Clock-in and weekly trailer checks' },
    { value: 'admin',  label: 'Holdings Admin app', hint: 'Fleet, clients, staff and repairs' },
  ],
}

export function accessLabel(division, access) {
  return ACCESS_OPTIONS[division]?.find(o => o.value === access)?.label || access
}

function check(error) {
  if (error) throw error
}

export async function fetchStaffRoles(division) {
  const { data, error } = await supabase
    .from('staff_roles')
    .select('id, division, name, access, created_at')
    .eq('division', division)
    .order('created_at')
    .order('name')
  check(error)
  return data || []
}

// Returns the new role (or the existing one with that name and access).
export async function addStaffRole(division, name, access) {
  const { data, error } = await supabase.rpc('add_staff_role', { p_division: division, p_name: name, p_access: access })
  check(error)
  return data
}

// Gives the person the role and its access level (admins only; the database
// refuses an admin taking away their own admin access).
export async function setStaffRole(profileId, roleId) {
  const { error } = await supabase.rpc('set_staff_role', { p_profile: profileId, p_role: roleId })
  check(error)
}
