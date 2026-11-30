import { useSyncExternalStore } from 'react'
import { THEMES } from '../constants/themes'
import { getThemeSnapshot, setTheme, subscribeTheme } from '../utils/theme'

// `themes` is only what General Settings allows; `locked` means the company
// has fixed the theme and the picker should not be shown.
export function useTheme() {
  const { theme, policy } = useSyncExternalStore(subscribeTheme, getThemeSnapshot)
  const themes = policy.allowed ? THEMES.filter(t => policy.allowed.includes(t.id)) : THEMES
  return { theme, setTheme, themes, locked: policy.locked }
}
