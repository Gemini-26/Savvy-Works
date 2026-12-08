import { supabase } from '../../../lib/supabase'
import { notifyUser } from '../../../shared/services/notificationService'
import { fetchAssetLists } from './assetService'
import { formatCheckDate } from '../vehicleChecklist'

// A tool check belongs to a PERSON: it counts the tools in their own Tools
// list(s) under Tools & Inventory. The vehicle they drive is noted on it.

// The list columns of a tool check — signatures and items left out.
const LIST_SELECT = 'id, vehicle_id, check_date, items_count, missing_count, missing_units, vehicle_registration, vehicle_code, technician_id, technician_name, checked_by_name, admin_signed_at, technician_signed_at, technician_signed_where, created_at'

// Where the technician signs. /profile/tool-checks sends people with the
// Tools & Vehicle page to its Tool check tab.
export const TOOL_CHECK_LINK = '/profile/tool-checks'

// Every tool in the person's Tools lists, ready to count:
// [{ key, asset_id, list, name, expected_qty, serial_number }]
export async function fetchPersonTools(profileId) {
  const lists = await fetchAssetLists('tools', profileId)
  const multiple = lists.length > 1
  const tools = []
  for (const list of lists) {
    const items = [...(list.items || [])]
      .filter(i => i.asset)
      .sort((a, b) => (a.asset.name || '').localeCompare(b.asset.name || ''))
    for (const i of items) {
      tools.push({
        key: i.id,
        asset_id: i.asset.id,
        list: multiple ? list.name : null,
        name: i.asset.name,
        expected_qty: i.quantity || 1,
        serial_number: i.asset.serial_number || null,
      })
    }
  }
  return tools
}

// The vehicles a person drives (normally one).
export async function fetchPersonVehicles(profileId) {
  const { data, error } = await supabase
    .from('assets')
    .select('id, name, registration, vehicle_code')
    .eq('asset_group', 'vehicle').eq('active', true).eq('driver_id', profileId)
    .order('registration')
  if (error) throw error
  return data || []
}

// ── Checks ──────────────────────────────────────────────────────

// All tool checks on one person (admins see anyone's; a person sees their own).
export async function fetchToolChecksFor(profileId) {
  const { data, error } = await supabase
    .from('tool_checks')
    .select(LIST_SELECT)
    .eq('technician_id', profileId)
    .order('check_date', { ascending: false })
    .order('created_at', { ascending: false })
  if (error) throw error
  return data || []
}

export async function fetchToolCheck(id) {
  const { data, error } = await supabase.from('tool_checks').select('*').eq('id', id).maybeSingle()
  if (error) throw error
  if (!data) throw new Error('Check not found.')
  return data
}

// The serial numbers written down on the person's last check, to start the next one with.
export async function fetchLastSerials(profileId) {
  const { data, error } = await supabase
    .from('tool_checks')
    .select('items')
    .eq('technician_id', profileId)
    .order('check_date', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(1)
  if (error) throw error
  const serials = {}
  for (const i of data?.[0]?.items || []) {
    if (!i.serial) continue
    serials[i.key] = i.serial
    if (i.asset_id) serials[`asset:${i.asset_id}`] = i.serial
  }
  return serials
}

export async function createToolCheck({ person, vehicle, checkDate, items, adminSignature, annexureText, notify }) {
  const { data, error } = await supabase
    .from('tool_checks')
    .insert([{
      vehicle_id: vehicle?.id || null,
      check_date: checkDate,
      items,
      technician_id: person.id,
      admin_signature: adminSignature,
      annexure_text: annexureText,
    }])
    .select(LIST_SELECT)
    .maybeSingle()
  if (error) throw error

  // The technician wasn't there — ask them to sign on their phone.
  if (notify) {
    await notifyUser(person.id, {
      title: 'Tool check to sign',
      body: `Your tools were checked on ${formatCheckDate(checkDate)}${data?.missing_count ? ` (${data.missing_count} short)` : ''}. Please look it over, add any comments and sign the annexure.`,
      link: TOOL_CHECK_LINK,
    }).catch(() => {})
  }
  return data
}

export async function signToolCheck(checkId, signature, comments) {
  const { error } = await supabase.rpc('sign_tool_check', { p_check_id: checkId, p_signature: signature, p_comments: comments || null })
  if (error) throw error
}

export async function deleteToolCheck(checkId) {
  const { data, error } = await supabase.from('tool_checks').delete().eq('id', checkId).select('id')
  if (error) throw error
  if (!data?.length) throw new Error('This check can no longer be deleted — the technician has signed it.')
}
