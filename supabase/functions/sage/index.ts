// Sage Business Cloud Accounting (South Africa) — "Send to Sage".
//
// The only place Savvy Works talks to Sage. Sage SA's API v2.0.0 wants the
// API key as an `apikey` query parameter, a login, and `companyid` on every
// company call. The login is either
//   - Basic Auth: SAGE_USERNAME + SAGE_PASSWORD (the Sage *Accounting*
//     password, not the Sage Account/MFA one), or
//   - OAuth 2.0: once Sage issues SAGE_CLIENT_ID (+ SAGE_CLIENT_SECRET), an
//     admin presses Connect Sage and the token lives in sage_oauth_tokens.
//     When that token exists it wins over Basic Auth.
// SAGE_API_KEY is always required; SAGE_API_BASE picks sandbox or live (see
// ../_shared/sageOAuth.ts). None of it ever reaches a browser or phone.
//
// Every call needs a signed-in, active admin of the Civils & Plumbing
// division. Actions (POST JSON { action, ... }):
//   status                         secrets present?, saved settings, recent log
//   test                           log in to Sage, list its companies
//   lists        { sageCompanyId } tax types, sales accounts and items to pick from
//   save_settings { ... }          which company / item or account / tax types
//   send_invoice { invoiceId, allowDraft?, sageCustomerId?, createNewCustomer? }
//   clear_stuck  { invoiceId }     forget a send that never finished
//   oauth_start                    Sage's sign-in URL for Connect Sage
//   oauth_disconnect               forget the saved Sage OAuth login
//
// Sage allows 100 requests a minute per company and locks the login for up to
// an hour after 20 failed logins, so nothing here retries on its own.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import {
  customerBody, invoiceBody, matchCustomer, describeSageFailure, PayloadError,
  WAITING_FOR_SAGE, isBasicAuthRefusal, friendlyLogMessage, isWaitingForSage,
  type SageSettings, type SageCustomer,
} from './payload.ts'
import {
  SAGE_API_BASE, SAGE_API_HOST, SAGE_IS_SANDBOX, SageAuthError,
  bearerToken, buildAuthorizeUrl, disconnect, oauthConfigured, oauthStatus,
} from '../_shared/sageOAuth.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const supabaseUrl    = Deno.env.get('SUPABASE_URL') ?? ''
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''

const SAGE_API_KEY  = Deno.env.get('SAGE_API_KEY') ?? ''
const SAGE_USERNAME = Deno.env.get('SAGE_USERNAME') ?? ''
const SAGE_PASSWORD = Deno.env.get('SAGE_PASSWORD') ?? ''

const STUCK_AFTER_MINUTES = 10

const db = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
})

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

class HttpError extends Error {
  status: number
  extra: Record<string, unknown>
  constructor(status: number, message: string, extra: Record<string, unknown> = {}) {
    super(message); this.status = status; this.extra = extra
  }
}

// A reply from Sage that was not 2xx. `code` marks the ones the screens treat
// differently ('sage_waiting': Sage has not switched on our login yet).
class SageError extends Error {
  status: number
  code: string | null
  constructor(status: number, message: string, code: string | null = null) {
    super(message); this.status = status; this.code = code
  }
}

// No reply at all (timeout / network): Sage may or may not have done it.
class SageUnreachable extends Error {}

type Caller = { profileId: string, companyId: string, fullName: string }

async function loadCaller(authHeader: string | null): Promise<Caller> {
  if (!authHeader) throw new HttpError(401, 'Unauthorized')
  const { data: { user }, error } = await db.auth.getUser(authHeader.replace('Bearer ', ''))
  if (error || !user) throw new HttpError(401, 'Unauthorized')
  const { data: profile } = await db
    .from('profiles')
    .select('id, company_id, role, is_active, full_name, division')
    .eq('auth_user_id', user.id)
    .maybeSingle()
  if (!profile || profile.role !== 'admin' || profile.is_active === false || !profile.company_id
      || (profile.division && profile.division !== 'plumbing')) {
    throw new HttpError(403, 'Only Civils & Plumbing admins can use the Sage link.')
  }
  return { profileId: profile.id, companyId: profile.company_id, fullName: profile.full_name || 'An admin' }
}

async function log(caller: Caller, action: string, ok: boolean, message: string, ids: { invoiceId?: string | null, customerId?: string | null } = {}) {
  const { error } = await db.from('sage_sync_log').insert({
    company_id: caller.companyId,
    invoice_id: ids.invoiceId ?? null,
    customer_id: ids.customerId ?? null,
    action, ok,
    message: message.slice(0, 2000),
    profile_id: caller.profileId,
    actor_name: caller.fullName,
  })
  if (error) console.error('sage log failed', error.message)
}

// ── Talking to Sage ─────────────────────────────────────────────────────────

const basicReady = () => !!(SAGE_USERNAME && SAGE_PASSWORD)

function basicAuth() {
  const bytes = new TextEncoder().encode(`${SAGE_USERNAME}:${SAGE_PASSWORD}`)
  let bin = ''
  bytes.forEach(b => { bin += String.fromCharCode(b) })
  return 'Basic ' + btoa(bin)
}

// The Authorization header for one call: the OAuth token if an admin has
// connected Sage that way, otherwise the Basic Auth login.
async function authHeader(caller: Caller) {
  if (!SAGE_API_KEY) {
    throw new HttpError(412, "Sage isn't connected yet: SAGE_API_KEY still needs to be saved in Supabase (Edge Functions › Secrets).")
  }
  try {
    const token = await bearerToken(db, caller.companyId)
    if (token) return `Bearer ${token}`
  } catch (e) {
    if (e instanceof SageAuthError) throw new HttpError(412, e.message, { code: 'reconnect' })
    throw e
  }
  if (basicReady()) return basicAuth()
  if (oauthConfigured()) throw new HttpError(412, 'Sage is not connected yet: press Connect Sage in Settings › General Settings › Sage Accounting.', { code: 'reconnect' })
  const missing = [!SAGE_USERNAME && 'SAGE_USERNAME', !SAGE_PASSWORD && 'SAGE_PASSWORD'].filter(Boolean)
  throw new HttpError(412, `Sage isn't connected yet: ${missing.join(', ')} still need to be saved in Supabase (Edge Functions › Secrets).`)
}

async function sage(caller: Caller, method: 'GET' | 'POST', path: string, opts: { companyId?: number, query?: Record<string, string | number>, body?: unknown } = {}) {
  const authorization = await authHeader(caller)
  const url = new URL(`${SAGE_API_BASE}/${path}`)
  url.searchParams.set('apikey', SAGE_API_KEY)
  if (opts.companyId) url.searchParams.set('companyid', String(opts.companyId))
  for (const [k, v] of Object.entries(opts.query ?? {})) url.searchParams.set(k, String(v))

  let res: Response
  try {
    res = await fetch(url, {
      method,
      headers: { Authorization: authorization, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      signal: AbortSignal.timeout(30_000),
    })
  } catch (e) {
    throw new SageUnreachable(`Could not reach Sage (${(e as Error).name === 'TimeoutError' ? 'no answer in 30 seconds' : (e as Error).message}).`)
  }
  const text = await res.text()
  if (!res.ok) {
    if (authorization.startsWith('Basic ') && isBasicAuthRefusal(res.status, text)) {
      console.warn('sage: Sage turned Basic Auth away for this login', res.status, text.slice(0, 300))
      throw new SageError(res.status, WAITING_FOR_SAGE, 'sage_waiting')
    }
    throw new SageError(res.status, describeSageFailure(res.status, text))
  }
  if (!text) return null
  try { return JSON.parse(text) } catch { throw new SageError(res.status, 'Sage answered with something that is not JSON.') }
}

// Sage list methods return at most 100 rows: page through with $top/$skip.
async function listAll(caller: Caller, path: string, companyId: number, maxPages = 10) {
  const rows: Record<string, unknown>[] = []
  for (let page = 0; page < maxPages; page++) {
    const r = await sage(caller, 'GET', path, { companyId, query: { $top: 100, $skip: page * 100, $orderby: 'ID' } })
    const results = (r?.Results ?? []) as Record<string, unknown>[]
    rows.push(...results)
    const total = Number(r?.TotalResults ?? 0)
    if (results.length < 100 || rows.length >= total) return { rows, complete: true }
  }
  return { rows, complete: false }
}

// ── Settings ────────────────────────────────────────────────────────────────

async function loadSettings(companyId: string) {
  const { data, error } = await db.from('sage_settings').select('*').eq('company_id', companyId).maybeSingle()
  if (error) throw new Error(error.message)
  return data
}

const intOrNull = (v: unknown) => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, 'Sage IDs are whole numbers.')
  return n
}
const strOrNull = (v: unknown, max = 200) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)

// ── Sending an invoice ──────────────────────────────────────────────────────

async function findOrCreateCustomer(caller: Caller, sageCompanyId: number, customerId: string, customer: Record<string, unknown>,
                                    opts: { sageCustomerId?: number | null, createNew?: boolean }) {
  const { data: link } = await db.from('sage_customer_links').select('*').eq('customer_id', customerId).maybeSingle()
  if (link) return link.sage_customer_id as number

  const save = async (sageId: number, sageName: string | null, how: 'created' | 'matched' | 'manual') => {
    const { error } = await db.from('sage_customer_links').upsert({
      customer_id: customerId, company_id: caller.companyId, sage_customer_id: sageId,
      sage_name: sageName, how, linked_by: caller.profileId,
    }, { onConflict: 'customer_id' })
    if (error) throw new Error(error.message)
  }

  // A person picked one of several Sage customers with the same name/email.
  if (opts.sageCustomerId) {
    const c = await sage(caller, 'GET', `Customer/Get/${opts.sageCustomerId}`, { companyId: sageCompanyId })
    if (!c?.ID) throw new HttpError(404, 'That Sage customer was not found.')
    await save(c.ID, c.Name ?? null, 'manual')
    await log(caller, 'match_customer', true, `Linked ${customer.customer_name} to Sage customer ${c.Name} (ID ${c.ID}), chosen by hand.`, { customerId })
    return c.ID as number
  }

  if (!opts.createNew) {
    const { rows, complete } = await listAll(caller, 'Customer/Get', sageCompanyId, 20)
    const found = matchCustomer(customer as never, rows as unknown as SageCustomer[])
    if (found.kind === 'one') {
      await save(found.customer.ID, found.customer.Name ?? null, 'matched')
      await log(caller, 'match_customer', true, `Matched ${customer.customer_name} to Sage customer ${found.customer.Name} (ID ${found.customer.ID}).`, { customerId })
      return found.customer.ID
    }
    if (found.kind === 'many') {
      throw new HttpError(409, `Sage has more than one customer that looks like ${customer.customer_name}. Pick the right one, or create a new one.`, {
        code: 'pick_customer',
        candidates: found.candidates.slice(0, 10).map(c => ({
          id: c.ID, name: c.Name ?? '', email: c.Email ?? '', phone: c.Mobile || c.Telephone || '', active: c.Active !== false,
        })),
      })
    }
    if (!complete) {
      throw new HttpError(409, `Sage has more than 2,000 customers, so ${customer.customer_name} could not be looked up safely. Ask for help linking this customer.`)
    }
  }

  const created = await sage(caller, 'POST', 'Customer/Save', { companyId: sageCompanyId, body: customerBody(customer as never) })
  if (!created?.ID) throw new Error('Sage saved the customer but did not say its ID.')
  await save(created.ID, created.Name ?? null, 'created')
  await log(caller, 'create_customer', true, `Created ${created.Name} in Sage (ID ${created.ID}).`, { customerId })
  return created.ID as number
}

async function sendInvoice(caller: Caller, body: Record<string, unknown>) {
  const invoiceId = strOrNull(body.invoiceId, 60)
  if (!invoiceId) throw new HttpError(400, 'Which invoice?')

  const settings = await loadSettings(caller.companyId)
  if (!settings?.sage_company_id) throw new HttpError(412, 'Choose the Sage company first, in Settings › General Settings › Sage Accounting.')

  const { data: inv, error } = await db
    .from('invoices')
    .select('*, invoice_items(*), customers(*)')
    .eq('id', invoiceId)
    .eq('company_id', caller.companyId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!inv) throw new HttpError(404, 'Invoice not found.')
  if (inv.status === 'cancelled') throw new HttpError(400, 'This invoice is cancelled, so it is not sent to Sage.')
  if (inv.status === 'draft' && !body.allowDraft) throw new HttpError(400, 'This invoice is still a draft.', { code: 'draft' })
  if (!inv.customer_id || !inv.customers) throw new HttpError(400, 'This invoice has no customer.')

  const items = [...(inv.invoice_items ?? [])].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
  const s = settings as unknown as SageSettings

  // Check everything we can before touching Sage (missing settings, odd VAT).
  try { invoiceBody(inv, items, 1, inv.customers, s) } catch (e) {
    if (e instanceof PayloadError) throw new HttpError(400, e.message)
    throw e
  }

  // Claim the invoice: one row per invoice, so two clicks can't send it twice.
  const { error: claimError } = await db.from('sage_invoice_links').insert({
    invoice_id: inv.id, company_id: caller.companyId, status: 'sending',
    our_total: inv.total, sent_by: caller.profileId, sent_by_name: caller.fullName,
  })
  if (claimError) {
    if (claimError.code !== '23505') throw new Error(claimError.message)
    const { data: existing } = await db.from('sage_invoice_links').select('*').eq('invoice_id', inv.id).maybeSingle()
    if (existing?.status === 'sent') {
      throw new HttpError(409, `Already in Sage as ${existing.sage_document_number || `ID ${existing.sage_invoice_id}`}.`, { code: 'already_sent', link: existing })
    }
    const ageMin = existing ? (Date.now() - new Date(existing.started_at).getTime()) / 60000 : 0
    if (ageMin < STUCK_AFTER_MINUTES) throw new HttpError(409, 'This invoice is being sent to Sage right now.', { code: 'in_progress' })
    throw new HttpError(409, 'An earlier send to Sage never finished. Look in Sage for this invoice first: if it is not there, clear the stuck send and try again.', { code: 'stuck', link: existing })
  }

  const release = () => db.from('sage_invoice_links').delete().eq('invoice_id', inv.id).eq('status', 'sending')

  let sageCustomerId: number
  try {
    sageCustomerId = await findOrCreateCustomer(caller, settings.sage_company_id, inv.customer_id, inv.customers, {
      sageCustomerId: intOrNull(body.sageCustomerId),
      createNew: !!body.createNewCustomer,
    })
  } catch (e) {
    await release()
    if (!(e instanceof HttpError && e.extra.code === 'pick_customer')) {
      await log(caller, 'send_invoice', false, `Customer step failed: ${(e as Error).message}`, { invoiceId: inv.id, customerId: inv.customer_id })
    }
    throw e
  }

  let saved: Record<string, unknown>
  try {
    saved = await sage(caller, 'POST', 'TaxInvoice/Save', {
      companyId: settings.sage_company_id,
      body: invoiceBody(inv, items, sageCustomerId, inv.customers, s),
    })
  } catch (e) {
    if (e instanceof SageUnreachable) {
      // Sage might have saved it: keep the claim so nobody sends it again blind.
      await log(caller, 'send_invoice', false, `${e.message} The invoice may or may not be in Sage — check before trying again.`, { invoiceId: inv.id })
      throw new HttpError(504, `${e.message} It may or may not have reached Sage: look for it in Sage before trying again.`, { code: 'stuck' })
    }
    await release()
    await log(caller, 'send_invoice', false, (e as Error).message, { invoiceId: inv.id })
    throw e
  }

  const sageTotal = saved?.Total === undefined || saved?.Total === null ? null : Number(saved.Total)
  const ourTotal = Number(inv.total) || 0
  const { data: link, error: linkError } = await db.from('sage_invoice_links').update({
    status: 'sent',
    sage_invoice_id: saved?.ID ?? null,
    sage_document_number: (saved?.DocumentNumber as string) ?? null,
    sage_total: sageTotal,
    sent_at: new Date().toISOString(),
  }).eq('invoice_id', inv.id).select('*').single()
  if (linkError) console.error('sage link update failed', linkError.message)

  const diff = sageTotal === null ? 0 : Math.round((sageTotal - ourTotal) * 100) / 100
  const warning = diff !== 0
    ? `Sage's total is R${sageTotal!.toFixed(2)} but this invoice says R${ourTotal.toFixed(2)} (R${Math.abs(diff).toFixed(2)} ${diff > 0 ? 'more' : 'less'}). Check the VAT rounding in Sage.`
    : null
  await log(caller, 'send_invoice', true,
    `Sent ${inv.invoice_ref || inv.invoice_number} to Sage as ${saved?.DocumentNumber || `ID ${saved?.ID}`}.${warning ? ' ' + warning : ''}`,
    { invoiceId: inv.id, customerId: inv.customer_id })
  return { ok: true, link, warning }
}

// ── Request handler ─────────────────────────────────────────────────────────

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  try {
    const caller = await loadCaller(req.headers.get('Authorization'))
    const body = await req.json().catch(() => ({})) as Record<string, unknown>
    const action = body.action

    if (action === 'status') {
      const settings = await loadSettings(caller.companyId)
      const { data: recent } = await db.from('sage_sync_log')
        .select('id, action, ok, message, actor_name, created_at, invoice_id')
        .eq('company_id', caller.companyId)
        .order('created_at', { ascending: false })
        .limit(20)
      const oauth = await oauthStatus(db, caller.companyId)
      const recentRows = (recent ?? []).map(r => ({ ...r, message: friendlyLogMessage(String(r.message ?? '')) }))
      const lastTest = recentRows.find(r => r.action === 'test')
      return json({
        secrets: { apiKey: !!SAGE_API_KEY, username: !!SAGE_USERNAME, password: !!SAGE_PASSWORD },
        oauth,
        // Can we make a Sage call at all? (OAuth login wins when there is one.)
        ready: !!SAGE_API_KEY && (oauth.connected || basicReady()),
        authMethod: oauth.connected ? 'oauth' : basicReady() ? 'basic' : null,
        // The last Test connection found Sage hasn't switched our login on yet.
        waitingForSage: !oauth.connected && !!lastTest && !lastTest.ok && isWaitingForSage(lastTest.message),
        apiHost: SAGE_API_HOST,
        sandbox: SAGE_IS_SANDBOX,
        settings,
        recent: recentRows,
      })
    }

    if (action === 'test') {
      try {
        const r = await sage(caller, 'GET', 'Company/Get')
        const companies = ((r?.Results ?? (Array.isArray(r) ? r : [])) as Record<string, unknown>[])
          .map(c => ({ id: c.ID, name: c.Name ?? c.CompanyName ?? `Company ${c.ID}` }))
        await log(caller, 'test', true, `Connected to Sage. ${companies.length} compan${companies.length === 1 ? 'y' : 'ies'} found.`)
        return json({ ok: true, companies })
      } catch (e) {
        if (e instanceof SageError || e instanceof SageUnreachable) await log(caller, 'test', false, e.message)
        throw e
      }
    }

    if (action === 'lists') {
      const sageCompanyId = intOrNull(body.sageCompanyId)
      if (!sageCompanyId) throw new HttpError(400, 'Choose the Sage company first.')
      const tax = await listAll(caller, 'TaxType/Get', sageCompanyId, 3)
      const accounts = await listAll(caller, 'Account/Get', sageCompanyId, 10)
      const items = await listAll(caller, 'Item/Get', sageCompanyId, 10)
      return json({
        taxTypes: tax.rows.map(t => ({ id: t.ID, name: t.Name, percentage: t.Percentage, isDefault: !!t.IsDefault, active: t.Active !== false })),
        accounts: accounts.rows.map(a => ({
          id: a.ID, name: a.Name, active: a.Active !== false,
          category: (a.Category as Record<string, unknown> | null)?.Description ?? null,
        })),
        items: items.rows.map(i => ({ id: i.ID, code: i.Code, name: i.Description, active: i.Active !== false })),
        partial: !accounts.complete || !items.complete,
      })
    }

    if (action === 'save_settings') {
      const mode = body.line_mode === 'account' ? 'account' : 'item'
      const row = {
        company_id: caller.companyId,
        sage_company_id: intOrNull(body.sage_company_id),
        sage_company_name: strOrNull(body.sage_company_name),
        line_mode: mode,
        line_selection_id: intOrNull(body.line_selection_id),
        line_selection_name: strOrNull(body.line_selection_name),
        tax_type_standard_id: intOrNull(body.tax_type_standard_id),
        tax_type_standard_name: strOrNull(body.tax_type_standard_name),
        tax_type_zero_id: intOrNull(body.tax_type_zero_id),
        tax_type_zero_name: strOrNull(body.tax_type_zero_name),
        use_our_number: !!body.use_our_number,
        updated_at: new Date().toISOString(),
        updated_by: caller.profileId,
      }
      const before = await loadSettings(caller.companyId)
      if (before?.sage_company_id && row.sage_company_id !== before.sage_company_id) {
        // Customer IDs belong to one Sage company: links to the old one are useless.
        await db.from('sage_customer_links').delete().eq('company_id', caller.companyId)
      }
      const { data, error } = await db.from('sage_settings').upsert(row, { onConflict: 'company_id' }).select('*').single()
      if (error) throw new Error(error.message)
      await log(caller, 'settings', true,
        `Settings saved: company ${row.sage_company_name ?? row.sage_company_id ?? '—'}, lines to ${mode} ${row.line_selection_name ?? row.line_selection_id ?? '—'}, 15% → ${row.tax_type_standard_name ?? '—'}, 0% → ${row.tax_type_zero_name ?? '—'}.`)
      return json({ settings: data })
    }

    if (action === 'oauth_start') {
      try {
        return json({ url: await buildAuthorizeUrl(db, caller.companyId, caller.profileId) })
      } catch (e) {
        if (e instanceof SageAuthError) throw new HttpError(412, e.message)
        throw e
      }
    }

    if (action === 'oauth_disconnect') {
      await disconnect(db, caller.companyId)
      await log(caller, 'disconnect', true, 'Forgot the saved Sage Account login. Press Connect Sage to sign in again.')
      return json({ ok: true })
    }

    if (action === 'send_invoice') {
      return json(await sendInvoice(caller, body))
    }

    if (action === 'clear_stuck') {
      const invoiceId = strOrNull(body.invoiceId, 60)
      if (!invoiceId) throw new HttpError(400, 'Which invoice?')
      const { data, error } = await db.from('sage_invoice_links').delete()
        .eq('invoice_id', invoiceId).eq('company_id', caller.companyId).eq('status', 'sending').select('invoice_id')
      if (error) throw new Error(error.message)
      if (!data?.length) throw new HttpError(404, 'There is no unfinished send for this invoice.')
      await log(caller, 'clear_stuck', true, 'Cleared an unfinished send after checking Sage.', { invoiceId })
      return json({ ok: true })
    }

    return json({ error: 'Unknown action' }, 400)
  } catch (err) {
    if (err instanceof HttpError) return json({ error: err.message, ...err.extra }, err.status)
    if (err instanceof SageError) {
      return err.code
        ? json({ error: err.message, code: err.code, sageStatus: err.status }, 412)
        : json({ error: err.message, sageStatus: err.status }, 502)
    }
    if (err instanceof SageUnreachable) return json({ error: err.message }, 504)
    if (err instanceof PayloadError) return json({ error: err.message }, 400)
    console.error('sage error', (err as Error).message)
    return json({ error: (err as Error).message ?? 'Unexpected error' }, 500)
  }
})
