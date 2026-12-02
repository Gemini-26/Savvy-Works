// How a person proves it's them when they clock in or out — set per group in
// General Settings › Clock-in Button (technicianApp.clockMethod):
//   'face'  facial recognition (useFaceCheck)
//   'photo' a selfie only, recorded with record_clock_photo (migration 20261202090000)

export const CLOCK_METHOD_DEFAULTS = { admin: 'face', technician: 'face', teamMember: 'photo' }

// Which group a person is in for this setting.
export function clockMethodGroup(profile) {
  if (profile?.role === 'admin') return 'admin'
  return profile?.former_team_member_id ? 'teamMember' : 'technician'
}

export function clockMethodFor(profile, techApp) {
  const group = clockMethodGroup(profile)
  const chosen = techApp?.clockMethod?.[group]
  return chosen === 'face' || chosen === 'photo' ? chosen : CLOCK_METHOD_DEFAULTS[group]
}
