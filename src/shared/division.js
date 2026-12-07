import { supabase } from '../lib/supabase'

// Savvy Works serves two divisions. Every profile belongs to one
// (profiles.division, admin-only). The login page has a tab per division and
// only lets a person in through their own tab; once signed in, Holdings people
// get the Holdings app and everyone else the Plumbing one.
export const DIVISIONS = {
  plumbing: { id: 'plumbing', label: 'Plumbing', name: 'Savvy Civils and Plumbing', short: 'Civils & Plumbing' },
  holdings: { id: 'holdings', label: 'Holdings', name: 'Savvy Holdings Group',      short: 'Holdings' },
}

// Holdings is blue, black and white throughout. The blue is the logo's.
export const HOLDINGS = {
  blue:     '#14a3e6',
  blueDark: '#0b86c2',
  black:    '#000000',
  ink:      '#0b0f14',
  logo:     '/branding/holdings-logo.jpg',
}

export function divisionOf(profile) {
  return profile?.division === 'holdings' ? 'holdings' : 'plumbing'
}

// The login tab last used on this device (localStorage), so a Holdings person
// lands on the Holdings tab next time. index.html reads it too, to paint the
// start-up screen in the right colours.
export const LOGIN_TAB_KEY = 'savvy-login-division'

export function readLoginTab() {
  try {
    const saved = localStorage.getItem(LOGIN_TAB_KEY)
    if (DIVISIONS[saved]) return saved
  } catch { /* storage unavailable */ }
  return 'plumbing'
}

export function saveLoginTab(id) {
  try { localStorage.setItem(LOGIN_TAB_KEY, id) } catch { /* storage unavailable */ }
}

// Set just before signing in: which tab the person used. Checked once, as soon
// as their profile loads (AppRoutes), then cleared. Sessions already open
// when this shipped never carry it, so nobody already signed in is thrown out.
const ATTEMPT_KEY = 'savvy-login-attempt'
const WRONG_TAB_KEY = 'savvy-login-wrong-tab'

export function markLoginAttempt(id) {
  try { sessionStorage.setItem(ATTEMPT_KEY, id) } catch { /* storage unavailable */ }
}

export function readLoginAttempt() {
  try { return sessionStorage.getItem(ATTEMPT_KEY) } catch { return null }
}

export function clearLoginAttempt() {
  try { sessionStorage.removeItem(ATTEMPT_KEY) } catch { /* storage unavailable */ }
}

// Signed in through the other division's tab: sign out again, switch the login
// page to the person's own tab and tell them why.
export async function endWrongDivisionSession(ownDivision) {
  clearLoginAttempt()
  saveLoginTab(ownDivision)
  try { sessionStorage.setItem(WRONG_TAB_KEY, ownDivision) } catch { /* storage unavailable */ }
  await supabase.auth.signOut()
}

// The message for the login page (null if there is none). Reading doesn't
// clear it, so it's safe in a useState initialiser; the login page calls
// clearWrongTabMessage once it has shown it.
export function readWrongTabMessage() {
  try {
    const own = sessionStorage.getItem(WRONG_TAB_KEY)
    if (!own || !DIVISIONS[own]) return null
    return `That login belongs to ${DIVISIONS[own].name}, so we've switched you to the ${DIVISIONS[own].short} tab. Please sign in again here.`
  } catch {
    return null
  }
}

export function clearWrongTabMessage() {
  try { sessionStorage.removeItem(WRONG_TAB_KEY) } catch { /* storage unavailable */ }
}
