import { supabase } from '../../../lib/supabase'

// What each person has: tools and inventory on the lists assigned to them
// (the same lists as Tools & Inventory › {person}, and the same ones the
// technician sees), and the vehicles they drive.
// Returns { [profileId]: { tools, inventory, vehicles: [{ id, registration, name }] } }
export async function fetchKitSummaries(profileIds) {
  const ids = [...new Set((profileIds || []).filter(Boolean))]
  if (ids.length === 0) return {}

  const [listsRes, vehiclesRes] = await Promise.all([
    supabase.from('asset_lists')
      .select('assigned_to, list_type, items:asset_list_items(id, asset:asset_id(active))')
      .in('assigned_to', ids),
    supabase.from('assets')
      .select('id, registration, name, driver_id')
      .eq('asset_group', 'vehicle').eq('active', true)
      .in('driver_id', ids)
      .order('registration'),
  ])
  if (listsRes.error) throw listsRes.error
  if (vehiclesRes.error) throw vehiclesRes.error

  const out = {}
  const entry = id => (out[id] ||= { tools: 0, inventory: 0, vehicles: [] })
  for (const list of listsRes.data || []) {
    // Deactivated (deleted) assets are left out, like everywhere else.
    const count = (list.items || []).filter(i => i.asset && i.asset.active !== false).length
    if (list.list_type === 'tools') entry(list.assigned_to).tools += count
    else if (list.list_type === 'inventory') entry(list.assigned_to).inventory += count
  }
  for (const v of vehiclesRes.data || []) entry(v.driver_id).vehicles.push(v)
  return out
}

// The link into Active Assets › Tools & Inventory › {person}.
export const kitLink = (profileId, sub = 'tools') =>
  `/items/assets/active?tab=tools_inventory&tech=${profileId}&sub=${sub}`
