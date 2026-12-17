// Reading holdings_change_log entries (migration 20261217090000): each entry
// is one save, with changes = [{ field, from, to }].

export const FIELD_LABELS = {
  // Trailers
  serial_no: 'Serial no.',
  tracker_ref: 'Tracker ref',
  tracker_serial: 'Tracker serial',
  license_reg: 'Licence reg',
  trailer_type: 'Type',
  trailer_size: 'Size',
  notes: 'Notes',
  is_active: 'In use',
  // Clients
  name: 'Client name',
  insured: 'Insurance',
  contact_name: 'Contact person',
  phone: 'Phone',
  email: 'Email',
}

export function fieldLabel(field) {
  return FIELD_LABELS[field] || field
}

export function formatValue(field, value) {
  if (value === null || value === undefined || value === '') return 'blank'
  if (field === 'insured') return value ? 'Insured' : 'Not insured'
  if (field === 'is_active') return value ? 'Yes' : 'No (retired / hidden)'
  return String(value)
}

// Waiting for the manager to look at it.
export function isPending(entry) {
  return !!entry?.needs_review && !entry?.reviewed_at
}

export function entryLink(entry) {
  if (entry.entity === 'trailer' && entry.trailer_id) return `/trailers/${entry.trailer_id}`
  if (entry.entity === 'client' && entry.client_id) return `/clients/${entry.client_id}`
  return null
}

export function formatWhen(iso) {
  return new Date(iso).toLocaleString('en-ZA', { dateStyle: 'medium', timeStyle: 'short' })
}
