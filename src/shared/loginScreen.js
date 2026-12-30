import { supabase } from '../lib/supabase'
import { DEFAULT_SETTINGS, mergeSettings } from '../modules/settings/settingsDefaults'

// The pictures around the login card (Settings › General Settings › Login
// Screen). The login page is shown before sign-in, so it can't read the company
// settings; the login_screen() database function hands out just this part.

export const LOGIN_BUCKET = 'login-pictures'
const CACHE_KEY = 'savvy-login-screen'

const normalise = saved => mergeSettings(saved, DEFAULT_SETTINGS.loginScreen)

// What this device saw last, so the page opens on the right picture at once
// (and still has one when offline).
export function readCachedLoginScreen() {
  try {
    return normalise(JSON.parse(localStorage.getItem(CACHE_KEY)))
  } catch {
    return normalise(null)
  }
}

export async function fetchLoginScreen() {
  const { data, error } = await supabase.rpc('login_screen')
  if (error) throw error
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(data ?? {})) } catch { /* storage unavailable */ }
  return normalise(data)
}

export function loginPictureUrl(path) {
  return path ? supabase.storage.from(LOGIN_BUCKET).getPublicUrl(path).data.publicUrl : null
}
