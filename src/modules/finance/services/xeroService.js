import { supabase } from '../../../lib/supabase'

// Everything Xero goes through the `xero` edge function, which holds the keys
// and the sign-in. Errors carry the function's own reason plus any extra
// fields it sent (code, candidates) so screens can react to them.
async function call(action, payload = {}) {
  const { data, error } = await supabase.functions.invoke('xero', { body: { action, ...payload } })
  if (error) {
    const body = await error.context?.json?.().catch(() => null)
    const err = new Error(body?.error || 'The Xero link did not answer. Check your internet connection and try again.')
    throw Object.assign(err, body ?? {})
  }
  return data
}

export const xeroStatus        = () => call('status')
export const xeroConnectStart  = () => call('connect_start')
export const xeroDisconnect    = () => call('disconnect')
export const xeroTenants       = () => call('tenants')
export const xeroLists         = tenantId => call('lists', { tenantId })
export const saveXeroSettings  = settings => call('save_settings', settings)
export const sendInvoiceToXero = (invoiceId, opts = {}) => call('send_invoice', { invoiceId, ...opts })
export const syncXeroPayments = () => call('sync_payments')
export const settleXeroPayment = (linkId, retry = false) => call('payment_action', { linkId, retry })
export const checkInvoiceInXero = invoiceId => call('check_invoice', { invoiceId })

// What the invoice page shows. null until Xero has been set up (or when the
// person may not see it: these tables are admin-only).
export async function fetchInvoiceXeroState(invoiceId) {
  const { data: settings, error } = await supabase.from('xero_settings').select('tenant_id, tenant_name, is_demo').maybeSingle()
  if (error || !settings) return null
  const [link, log, payments] = await Promise.all([
    supabase.from('xero_invoice_links').select('*').eq('invoice_id', invoiceId).eq('tenant_id', settings.tenant_id).maybeSingle(),
    supabase.from('xero_sync_log').select('ok, action, message, actor_name, created_at')
      .eq('invoice_id', invoiceId).eq('action', 'send_invoice').order('created_at', { ascending: false }).limit(1),
    supabase.from('xero_payment_links').select('id, direction, status, amount, message')
      .eq('invoice_id', invoiceId).eq('tenant_id', settings.tenant_id).in('status', ['waiting', 'sending', 'attention']).order('created_at'),
  ])
  if (link.error) throw link.error
  return { settings, link: link.data, lastSend: log.data?.[0] ?? null, payments: payments.data ?? [] }
}
