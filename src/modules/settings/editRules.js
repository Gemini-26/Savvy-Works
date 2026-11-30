import { useSettingsState } from './settingsStore'
import { ROLE_LABELS } from './settingsDefaults'

// Edit locks for quotes, jobs and invoices, from General Settings. Used to hide
// the Edit button on a detail page (with a note saying why). Like page access
// this is a screen rule, not a database rule.

const KIND_LABEL = { quotes: 'quotes', jobs: 'jobs', invoices: 'invoices' }

export function editDecision(settings, profile, kind, status) {
  const rules = settings[kind]
  if (!rules || !profile) return { canEdit: true }
  if (!rules.editRoles.includes(profile.role)) {
    return { canEdit: false, reason: `Only ${rules.editRoles.map(r => ROLE_LABELS[r] ?? r).join(' and ') || 'nobody'} can edit ${KIND_LABEL[kind]} (General Settings).` }
  }
  if (status && rules.lockStatuses.includes(status)) {
    return { canEdit: false, reason: `Editing is locked once ${KIND_LABEL[kind]} reach this status (General Settings).` }
  }
  return { canEdit: true }
}

export function useEditRule(kind, status) {
  const { settings, profile } = useSettingsState()
  return editDecision(settings, profile, kind, status)
}
