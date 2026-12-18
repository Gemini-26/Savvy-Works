import { supabase } from '../../../lib/supabase'

// Everything Sage goes through the `sage` edge function, which holds the Sage
// login and API key. Errors carry the function's own reason plus any extra
// fields it sent (code, candidates, link) so screens can react to them.
async function call(action, payload = {}) {
  const { data, error } = await supabase.functions.invoke('sage', { body: { action, ...payload } })
  if (error) {
    const body = await error.context?.json?.().catch(() => null)
    const err = new Error(body?.error || error.message || 'The Sage link failed.')
    Object.assign(err, body ?? {})
    if (!body && /Failed to send a request|not found/i.test(error.message || '')) {
      err.message = 'The Sage link is not installed on the server yet (edge function "sage").'
      err.code = 'not_deployed'
    }
    throw err
  }
  return data
}

export const sageStatus       = () => call('status')
export const sageTest         = () => call('test')
export const sageLists        = sageCompanyId => call('lists', { sageCompanyId })
export const saveSageSettings = settings => call('save_settings', settings)
export const sendInvoiceToSage = (invoiceId, opts = {}) => call('send_invoice', { invoiceId, ...opts })
export const clearStuckSageSend = invoiceId => call('clear_stuck', { invoiceId })
export const sageOAuthStart     = () => call('oauth_start')
export const sageOAuthDisconnect = () => call('oauth_disconnect')

// What the invoice page shows: the Sage copy (if any) and the last attempts.
// Admin-only tables (RLS): anyone else just gets nothing back.
export async function fetchInvoiceSageState(invoiceId) {
  const [link, log, settings] = await Promise.all([
    supabase.from('sage_invoice_links').select('*').eq('invoice_id', invoiceId).maybeSingle(),
    supabase.from('sage_sync_log').select('id, action, ok, message, actor_name, created_at')
      .eq('invoice_id', invoiceId).order('created_at', { ascending: false }).limit(5),
    supabase.from('sage_settings').select('sage_company_id, sage_company_name').maybeSingle(),
  ])
  const missing = [link, log, settings].some(r => r.error && (r.error.code === '42P01' || r.error.code === 'PGRST205'))
  return {
    available: !missing,
    link: link.data ?? null,
    log: log.data ?? [],
    configured: !!settings.data?.sage_company_id,
    companyName: settings.data?.sage_company_name ?? null,
  }
}
