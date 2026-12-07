import { THEMES, DEFAULT_THEME, THEME_STORAGE_KEY, FORCED_THEMES } from '../constants/themes'

// The chosen theme is remembered per device (localStorage) and applied as
// <html data-theme="…">. index.html sets the attribute before the first paint
// so a returning visitor never sees a flash of the wrong theme; initTheme()
// then keeps the rest of the page (status-bar colour, other tabs) in step.
//
// On top of that, Settings › General Settings › Themes sets a company policy
// (setThemePolicy, called once the settings have loaded):
//   - roleDefault: used when this person never picked a theme on this device
//   - allowed:     the themes the picker offers (a saved pick outside it falls
//                  back to roleDefault)
//   - locked:      everyone gets roleDefault and the picker is hidden
//
// A division can also force its own theme (setForcedTheme): Savvy Holdings is
// always blue, black and white, whatever was picked on the device or set by
// the company policy. While forced, the picker shows as locked.

const listeners = new Set()

let policy = { allowed: null, roleDefault: null, locked: false }
let forced = null
let snapshot = { theme: DEFAULT_THEME, policy }

const isTheme = id => THEMES.some(t => t.id === id)
const isAllowed = id => isTheme(id) && (!policy.allowed || policy.allowed.includes(id))

const themeInfo = id => THEMES.find(t => t.id === id) ?? FORCED_THEMES.find(t => t.id === id)

function currentTheme() {
  const current = document.documentElement.dataset.theme
  if (forced && current === forced) return forced
  return isTheme(current) ? current : DEFAULT_THEME
}

export function getTheme() {
  return currentTheme()
}

// { theme, policy } — changes identity whenever either changes.
export function getThemeSnapshot() {
  return snapshot
}

export function subscribeTheme(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function notify() {
  snapshot = { theme: currentTheme(), policy: forced ? { ...policy, locked: true } : policy }
  listeners.forEach(fn => fn())
}

function applyTheme(id) {
  document.documentElement.dataset.theme = id
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', themeInfo(id).metaColor)
  notify()
}

export function setTheme(id) {
  if (forced || policy.locked || !isAllowed(id)) return
  applyTheme(id)
  try {
    localStorage.setItem(THEME_STORAGE_KEY, id)
  } catch {
    // Storage blocked (private mode etc.) — the theme still applies until the page closes.
  }
}

function readStoredTheme() {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY)
    return isTheme(stored) ? stored : null
  } catch {
    return null
  }
}

function fallbackTheme() {
  if (isAllowed(policy.roleDefault)) return policy.roleDefault
  return policy.allowed?.find(isTheme) ?? DEFAULT_THEME
}

// The theme this device should show under the current policy.
function resolveTheme() {
  if (forced) return forced
  if (policy.locked) return fallbackTheme()
  const stored = readStoredTheme()
  return stored && isAllowed(stored) ? stored : fallbackTheme()
}

export function setThemePolicy(next) {
  const allowed = Array.isArray(next?.allowed) && next.allowed.some(isTheme) ? next.allowed.filter(isTheme) : null
  policy = { allowed, roleDefault: isTheme(next?.roleDefault) ? next.roleDefault : null, locked: !!next?.locked }
  applyTheme(resolveTheme())
}

// null puts the person's own / company theme back.
export function setForcedTheme(id) {
  const next = FORCED_THEMES.some(t => t.id === id) ? id : null
  if (next === forced) return
  forced = next
  applyTheme(resolveTheme())
}

export function initTheme() {
  // Until the profile loads, go by the login tab last used on this device, so
  // a Holdings person never sees a flash of Plumbing colours. AppRoutes sets
  // the real value (setForcedTheme) as soon as it knows the division.
  try {
    if (localStorage.getItem('savvy-login-division') === 'holdings') forced = 'holdings'
  } catch { /* storage unavailable */ }

  applyTheme(resolveTheme())
  // A change made in another open tab of the app.
  window.addEventListener('storage', e => {
    if (e.key === THEME_STORAGE_KEY) applyTheme(resolveTheme())
  })
}
