import { useEffect } from 'react'
import { setThemePolicy } from '../../shared/utils/theme'
import { loadCompanySettings, setSessionProfile, useSettingsState } from './settingsStore'

// Called once from AppRoutes: hands the signed-in profile to the settings
// store, loads the company settings, and applies the theme policy for this
// person's role whenever either changes.
export function useSettingsBootstrap(session, profile) {
  const { settings, loaded } = useSettingsState()

  useEffect(() => {
    setSessionProfile(session ? profile : null)
  }, [session, profile])

  // Keyed on the person and company, so it reloads on an account switch but not
  // on every profile refresh. (No company → RLS returns nothing → defaults.)
  const loadKey = session && profile ? `${profile.id}:${profile.company_id}` : null
  useEffect(() => {
    if (loadKey) loadCompanySettings()
  }, [loadKey])

  const role = profile?.role
  const themes = settings.themes
  useEffect(() => {
    if (!loaded || !role) return
    setThemePolicy({ allowed: themes.allowed, roleDefault: themes.defaults[role], locked: themes.lockChoice })
  }, [loaded, role, themes])

  // Signed out: no company policy, back to plain per-device themes.
  useEffect(() => {
    if (!session) setThemePolicy(null)
  }, [session])
}
