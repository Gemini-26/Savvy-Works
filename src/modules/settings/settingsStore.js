import { useSyncExternalStore } from 'react'
import { supabase } from '../../lib/supabase'
import { DEFAULT_SETTINGS, mergeSettings } from './settingsDefaults'

// One in-memory copy of the company settings for the whole app, loaded once
// after sign-in (AppRoutes). Plain functions (getSettings) let services and PDF
// builders read it without React; components use useSettings().
//
// The store also remembers the signed-in profile, so access checks and edit
// locks don't each have to fetch it again.

let state = {
  settings: mergeSettings(null),
  saved: {},          // the raw saved object, exactly as stored
  loaded: false,
  missingTable: false, // migration not applied yet: everything runs on defaults
  updatedAt: null,
  updatedBy: null,
  profile: null,
  unfinished: new Set(), // menu paths whose page is still "Coming soon"
}

const listeners = new Set()

function emit(patch) {
  state = { ...state, ...patch }
  listeners.forEach(fn => fn())
}

export function subscribeSettings(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export const getSettingsState = () => state
export const getSettings = () => state.settings

export function useSettingsState() {
  return useSyncExternalStore(subscribeSettings, getSettingsState)
}

export function useSettings() {
  return useSettingsState().settings
}

export function setSessionProfile(profile) {
  if (state.profile === profile) return
  emit({ profile })
}

export function registerUnfinishedPaths(paths) {
  emit({ unfinished: new Set(paths) })
}

// Postgres "relation does not exist" / PostgREST "table not in schema cache".
function isMissingTable(error) {
  const msg = error?.message || ''
  return error?.code === '42P01' || error?.code === 'PGRST205'
    || (/company_settings/.test(msg) && /not find|does not exist/.test(msg))
}

export async function loadCompanySettings() {
  const { data, error } = await supabase
    .from('company_settings')
    .select('settings, updated_at, updated_by, profiles:updated_by(full_name)')
    .maybeSingle()

  if (error) {
    if (isMissingTable(error)) {
      emit({ loaded: true, missingTable: true })
      return
    }
    // Don't block the app on a settings hiccup: carry on with defaults.
    console.warn('Could not load company settings', error)
    emit({ loaded: true })
    return
  }

  emit({
    loaded: true,
    missingTable: false,
    saved: data?.settings ?? {},
    settings: mergeSettings(data?.settings ?? null),
    updatedAt: data?.updated_at ?? null,
    updatedBy: data?.profiles?.full_name ?? null,
  })
}

export async function saveCompanySettings(next) {
  const companyId = state.profile?.company_id
  if (!companyId) throw new Error('No company found for your profile.')
  if (state.missingTable) {
    throw new Error('Settings can’t be saved yet — the company_settings table hasn’t been added to the database (migration 20261119090000).')
  }

  const { data, error } = await supabase
    .from('company_settings')
    .upsert({ company_id: companyId, settings: next }, { onConflict: 'company_id' })
    .select('settings, updated_at, profiles:updated_by(full_name)')
    .single()

  if (error) {
    if (error.code === '42501') throw new Error('Only admins can change General Settings.')
    throw error
  }

  emit({
    saved: data.settings,
    settings: mergeSettings(data.settings),
    updatedAt: data.updated_at,
    updatedBy: data.profiles?.full_name ?? null,
  })
  return data
}

export async function fetchSettingsHistory(limit = 25) {
  const { data, error } = await supabase
    .from('company_settings_history')
    .select('id, settings, changed_at, profiles:changed_by(full_name)')
    .order('changed_at', { ascending: false })
    .limit(limit)
  if (error) {
    if (isMissingTable(error)) return []
    throw error
  }
  return data ?? []
}

export { DEFAULT_SETTINGS }
