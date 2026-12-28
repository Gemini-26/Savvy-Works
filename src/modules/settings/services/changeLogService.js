import { supabase } from '../../../lib/supabase'
import { getSettings } from '../settingsStore'
import { rangeBounds } from '../../../shared/utils/dateRange'

// Reads record_change_log, which a database trigger fills whenever a signed-in
// person edits or deletes one of these records. Admins only (RLS).
export const LOGGED_RECORDS = {
  customers:       { label: 'Customer',       path: id => `/contacts/customers/${id}` },
  leads:           { label: 'Lead',           path: id => `/leads/${id}` },
  suppliers:       { label: 'Supplier',       path: null },
  quotes:          { label: 'Quote',          path: id => `/quotes/${id}` },
  invoices:        { label: 'Invoice',        path: id => `/finance/invoices/${id}` },
  jobs:            { label: 'Job',            path: id => `/jobs/${id}` },
  purchase_orders: { label: 'Purchase order', path: id => `/finance/po/${id}` },
}

const pageSize = () => getSettings().lists.pageSize

// Fields that hold another record's id, and where to find its name.
const LINKED = {
  customer_id: ['customers', 'customer_name'],
  supplier_id: ['suppliers', 'name'],
  assigned_to: ['profiles', 'full_name'],
}

// { id: name } for every linked id in these entries. A record that no longer
// exists simply has no name here.
async function linkedNames(entries) {
  const ids = {}
  for (const c of entries.flatMap(e => e.changes)) {
    if (!LINKED[c.field]) continue
    for (const id of [c.from, c.to]) if (id) (ids[c.field] ??= new Set()).add(id)
  }
  const names = {}
  await Promise.all(Object.entries(ids).map(async ([field, set]) => {
    const [table, column] = LINKED[field]
    const { data } = await supabase.from(table).select(`id, ${column}`).in('id', [...set])
    for (const row of data ?? []) names[row.id] = row[column]
  }))
  return names
}

export async function fetchChangeLog({ table, action, search, range } = {}, page = 0) {
  let query = supabase
    .from('record_change_log')
    .select('*', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range(page * pageSize(), (page + 1) * pageSize() - 1)

  if (table)  query = query.eq('table_name', table)
  if (action) query = query.eq('action', action)
  if (range) {
    const { fromIso, toIso } = rangeBounds(range)
    query = query.gte('created_at', fromIso).lt('created_at', toIso)
  }
  // PostgREST filter syntax uses , ( ) and * — keep them out of the search.
  const text = (search || '').replace(/[,()*%\\:"]/g, ' ').trim()
  if (text) query = query.or(`record_name.ilike.*${text}*,done_by_name.ilike.*${text}*`)

  const { data, error, count } = await query
  if (error) {
    if (error.code === '42P01' || error.code === 'PGRST205') {
      throw new Error('The change log has not been switched on in the database yet.')
    }
    throw error
  }
  const entries = data ?? []
  return { entries, count: count ?? 0, names: await linkedNames(entries) }
}
