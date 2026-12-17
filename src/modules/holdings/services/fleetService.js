import { supabase } from '../../../lib/supabase'
import { rememberChecklist, DEFAULT_CHECKLIST } from '../fleet'

// Savvy Holdings trailers, clients and inspections
// (migration 20261207100000_holdings_fleet.sql). Who may do what is enforced
// by the database: drivers inspect and move trailers, managers do the rest.

function check(error) {
  if (error) throw error
}

// ── Trailers ────────────────────────────────────────────────

// Every active trailer with its client and latest inspection.
export async function fetchTrailers({ includeInactive = false } = {}) {
  let query = supabase.from('holdings_trailer_overview').select('*')
  if (!includeInactive) query = query.eq('is_active', true)
  const { data, error } = await query.order('label', { ascending: true, nullsFirst: false })
  check(error)
  return data || []
}

export async function fetchTrailer(id) {
  const { data, error } = await supabase.from('holdings_trailer_overview').select('*').eq('id', id).maybeSingle()
  check(error)
  return data
}

const TRAILER_FIELDS = ['serial_no', 'tracker_serial', 'tracker_ref', 'license_reg', 'label', 'client_id', 'status', 'location', 'trailer_type', 'trailer_size', 'notes', 'is_active']
const pick = (obj, keys) => Object.fromEntries(keys.filter(k => k in obj).map(k => [k, obj[k] === '' ? null : obj[k]]))

export async function createTrailer(fields) {
  const { data, error } = await supabase.from('holdings_trailers').insert(pick(fields, TRAILER_FIELDS)).select('id').single()
  check(error)
  return data
}

export async function updateTrailer(id, fields) {
  const { data, error } = await supabase.from('holdings_trailers').update(pick(fields, TRAILER_FIELDS)).eq('id', id).select('id')
  check(error)
  if (!data?.length) throw new Error('Nothing was saved. You may not be allowed to change this trailer.')
}

// Moving a trailer: client / name / status, and where it was moved FROM and
// TO. The move history keeps the "from" the driver typed (and notes when the
// register had it somewhere else).
export async function moveTrailer(id, { label, client_id, status, moved_from, moved_to }) {
  const { error } = await supabase.rpc('holdings_move_trailer', {
    p_trailer_id: id,
    p_status: status,
    p_client_id: client_id || null,
    p_label: label || null,
    p_from: moved_from || null,
    p_to: moved_to,
  })
  check(error)
}

export async function fetchTrailerEvents(trailerId) {
  const { data, error } = await supabase
    .from('holdings_trailer_events')
    .select('*')
    .eq('trailer_id', trailerId)
    .order('created_at', { ascending: false })
    .limit(50)
  check(error)
  return data || []
}

// ── Inspections ─────────────────────────────────────────────

export async function fetchInspections(trailerId) {
  const { data, error } = await supabase
    .from('holdings_trailer_inspections')
    .select('*')
    .eq('trailer_id', trailerId)
    .order('inspected_on', { ascending: false, nullsFirst: false })
    .order('created_at', { ascending: false })
    .limit(100)
  check(error)
  return data || []
}

export async function fetchInspection(id) {
  const { data, error } = await supabase.from('holdings_trailer_inspections').select('*').eq('id', id).maybeSingle()
  check(error)
  return data
}

// The database stamps who, when, the trailer's site and the issue count.
export async function createInspection({ trailer_id, present, condition, comment, latitude, longitude }) {
  const { data, error } = await supabase
    .from('holdings_trailer_inspections')
    .insert({ trailer_id, present, condition, comment: comment?.trim() || null, latitude, longitude })
    .select('id')
    .single()
  check(error)
  return data
}

export async function deleteInspection(id) {
  const { error } = await supabase.from('holdings_trailer_inspections').delete().eq('id', id)
  check(error)
}

// Inspections between two dates (inclusive), newest first, for reports.
export async function fetchRecentInspections(days = 7) {
  const since = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10)
  const { data, error } = await supabase
    .from('holdings_trailer_inspections')
    .select('id, trailer_id, inspected_on, inspector_name, issues_count, label_at_check, imported')
    .gte('inspected_on', since)
    .order('inspected_on', { ascending: false })
  check(error)
  return data || []
}

// ── Clients ─────────────────────────────────────────────────

export async function fetchClients({ includeInactive = false } = {}) {
  let query = supabase.from('holdings_clients').select('*')
  if (!includeInactive) query = query.eq('is_active', true)
  const { data, error } = await query.order('name')
  check(error)
  return data || []
}

export async function fetchClient(id) {
  const { data, error } = await supabase.from('holdings_clients').select('*').eq('id', id).maybeSingle()
  check(error)
  return data
}

// A client's trailers (active ones), for the client page.
export async function fetchClientTrailers(clientId) {
  const { data, error } = await supabase
    .from('holdings_trailer_overview')
    .select('*')
    .eq('client_id', clientId)
    .eq('is_active', true)
  check(error)
  return data || []
}

const CLIENT_FIELDS =['name', 'insured', 'contact_name', 'phone', 'email', 'notes', 'is_active']

export async function saveClient(client) {
  const fields = pick(client, CLIENT_FIELDS)
  if (client.id) {
    const { data, error } = await supabase.from('holdings_clients').update(fields).eq('id', client.id).select('id')
    check(error)
    if (!data?.length) throw new Error('Nothing was saved. You may not be allowed to change this client.')
    return client.id
  }
  const { data, error } = await supabase.from('holdings_clients').insert(fields).select('id').single()
  check(error)
  return data.id
}

// Find the client with this name, or add it (anyone in Holdings may; the
// database only lets this set a name). Returns the client's id.
export async function clientIdForName(name) {
  const { data, error } = await supabase.rpc('holdings_client_for_name', { p_name: name })
  check(error)
  return data
}

// The client fields of a trailer form → the client_id to save.
// client_id 'new' means "add the client typed in new_client_name".
export async function resolveClientChoice({ client_id, new_client_name }) {
  if (client_id === 'new') return new_client_name?.trim() ? clientIdForName(new_client_name) : null
  return client_id || null
}

// ── Checklist (migration 20261217100000) ────────────────────
// The weekly check's questions, edited by the Holdings Admin. Hidden items
// are returned too (is_active false) so old checks keep their labels.

export async function fetchChecklist() {
  const { data, error } = await supabase
    .from('holdings_checklist_items')
    .select('*')
    .order('sort_order')
    .order('created_at')
  check(error)
  if (!data?.length) return DEFAULT_CHECKLIST
  rememberChecklist(data)
  return data
}

const CHECKLIST_FIELDS = ['label', 'asks_present', 'asks_condition', 'is_active', 'sort_order']

export async function saveChecklistItem(item) {
  const fields = pick(item, CHECKLIST_FIELDS)
  if (item.id) {
    const { data, error } = await supabase.from('holdings_checklist_items').update(fields).eq('id', item.id).select('id')
    check(error)
    if (!data?.length) throw new Error('Nothing was saved. Only the Holdings Admin can change the checklist.')
    return item.id
  }
  const { data, error } = await supabase.from('holdings_checklist_items').insert(fields).select('id').single()
  check(error)
  return data.id
}

// Swap two items' places in the list.
export async function swapChecklistItems(a, b) {
  await saveChecklistItem({ id: a.id, sort_order: b.sort_order })
  await saveChecklistItem({ id: b.id, sort_order: a.sort_order })
}

// ── Change log (migration 20261217090000) ───────────────────
// Every change to a trailer's or client's details: who, when, old -> new.
// Changes by drivers wait (needs_review) until a manager marks them seen.

export async function fetchChangeLog({ trailerId, clientId, toReview = false, limit = 50 } = {}) {
  let query = supabase.from('holdings_change_log').select('*')
  if (trailerId) query = query.eq('trailer_id', trailerId)
  if (clientId) query = query.eq('client_id', clientId)
  if (toReview) query = query.eq('needs_review', true).is('reviewed_at', null)
  const { data, error } = await query.order('created_at', { ascending: false }).limit(limit)
  check(error)
  return data || []
}

// ids: the entries to mark, or nothing for every change still waiting.
export async function markChangesSeen(ids) {
  const { data, error } = await supabase.rpc('holdings_mark_changes_seen', { p_ids: ids?.length ? ids : null })
  check(error)
  return data
}

// ── Location (best effort, never blocks a check) ────────────

export function currentPosition(timeoutMs = 8000) {
  return new Promise(resolve => {
    if (!navigator.geolocation) return resolve(null)
    navigator.geolocation.getCurrentPosition(
      pos => resolve({ latitude: pos.coords.latitude, longitude: pos.coords.longitude }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 60000 }
    )
  })
}
