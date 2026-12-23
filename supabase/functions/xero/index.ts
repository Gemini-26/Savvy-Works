// "Send to Xero": the only place Savvy Works talks to Xero's Accounting API.
// Sign-in lives in ../_shared/xeroOAuth.ts, request bodies in ./payload.ts.
//
// Every call needs a signed-in, active admin of the Civils & Plumbing
// division. Actions (POST JSON { action, ... }):
//   status                       keys present?, connected?, settings, recent log
//   connect_start                Xero's sign-in URL for Connect Xero
//   disconnect                   cancel and forget the Xero sign-in
//   tenants                      Xero organisations this sign-in can reach
//   lists        { tenantId }    its sales accounts and tax rates
//   save_settings { ... }        organisation, sales account, tax rates
//   send_invoice { invoiceId, allowDraft?, contactId?, createNewContact? }
//   check_invoice { invoiceId }  look the invoice up in Xero and correct our
//                                record (also frees a send that never finished)
//
// Invoices are created with PUT (create only), never POST: POST would silently
// overwrite a Xero invoice that already has the same number.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import {
  contactBody, describeXeroFailure, firstEmail, invoiceBody, matchContact, ourNumber, PayloadError, searchName,
  type XeroContact, type XeroSettings,
} from './payload.ts'
import {
  bearerToken, buildAuthorizeUrl, connectionStatus, disconnect, XERO_APP_URL, XeroAuthError, xeroSecrets,
} from '../_shared/xeroOAuth.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const db = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', {
  auth: { autoRefreshToken: false, persistSession: false },
})

const API = 'https://api.xero.com/api.xro/2.0/'
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
// A send still marked 'sending' after this long has certainly stopped running.
const UNFINISHED_AFTER_MS = 5 * 60_000

type Row = Record<string, unknown>
type XeroInvoice = {
  InvoiceID: string, InvoiceNumber?: string, Type?: string, Status?: string, Total?: number, Contact?: { Name?: string },
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
}

class HttpError extends Error {
  status: number
  extra: Row
  constructor(status: number, message: string, extra: Row = {}) {
    super(message); this.status = status; this.extra = extra
  }
}

// Xero answered, but not with a 2xx.
class XeroError extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

// No usable answer: Xero may or may not have done it.
class XeroUnreachable extends Error {}

type Caller = { profileId: string, companyId: string, fullName: string }

async function loadCaller(authHeader: string | null): Promise<Caller> {
  if (!authHeader) throw new HttpError(401, 'Unauthorized')
  const { data: { user }, error } = await db.auth.getUser(authHeader.replace('Bearer ', ''))
  if (error || !user) throw new HttpError(401, 'Unauthorized')
  const { data: profile } = await db.from('profiles')
    .select('id, company_id, role, is_active, full_name, division').eq('auth_user_id', user.id).maybeSingle()
  if (!profile || profile.role !== 'admin' || profile.is_active === false || !profile.company_id
      || (profile.division && profile.division !== 'plumbing')) {
    throw new HttpError(403, 'Only Civils & Plumbing admins can use the Xero link.')
  }
  return { profileId: profile.id, companyId: profile.company_id, fullName: profile.full_name || 'An admin' }
}

async function log(caller: Caller, action: string, ok: boolean, message: string, ids: { invoiceId?: string, customerId?: string } = {}) {
  const { error } = await db.from('xero_sync_log').insert({
    company_id: caller.companyId, invoice_id: ids.invoiceId ?? null, customer_id: ids.customerId ?? null,
    action, ok, message: message.slice(0, 2000), profile_id: caller.profileId, actor_name: caller.fullName,
  })
  if (error) console.error('xero log failed', error.message)
}

// ── Talking to Xero ─────────────────────────────────────────────────────────

async function xeroFetch(caller: Caller, method: 'GET' | 'PUT', url: URL, tenantId?: string, body?: unknown) {
  const token = await bearerToken(db, caller.companyId)
  let res: Response, text: string
  try {
    res = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`, Accept: 'application/json',
        ...(tenantId ? { 'Xero-tenant-id': tenantId } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    })
    text = await res.text()
  } catch (e) {
    throw new XeroUnreachable(`Could not reach Xero (${(e as Error).name === 'TimeoutError' ? 'no answer in 30 seconds' : (e as Error).message}).`)
  }
  if (!res.ok) throw new XeroError(res.status, describeXeroFailure(res.status, text, res.headers.get('X-Rate-Limit-Problem')))
  try { return JSON.parse(text) } catch { throw new XeroUnreachable('Xero sent an answer that could not be read.') }
}

function api(caller: Caller, tenantId: string, method: 'GET' | 'PUT', path: string, query: Record<string, string> = {}, body?: unknown) {
  const url = new URL(path, API)
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v)
  return xeroFetch(caller, method, url, tenantId, body)
}

async function listTenants(caller: Caller) {
  const rows = await xeroFetch(caller, 'GET', new URL('https://api.xero.com/connections')) as Row[]
  return rows.filter(t => t.tenantType === 'ORGANISATION').map(t => ({ id: String(t.tenantId), name: String(t.tenantName ?? 'Unnamed') }))
}

async function findInvoiceByNumber(caller: Caller, tenantId: string, number: string): Promise<XeroInvoice | null> {
  const r = await api(caller, tenantId, 'GET', 'Invoices', { InvoiceNumbers: number })
  return ((r.Invoices ?? []) as XeroInvoice[]).find(i =>
    i.Type === 'ACCREC' && i.InvoiceNumber?.toLowerCase() === number.toLowerCase() && !['DELETED', 'VOIDED'].includes(i.Status ?? '')) ?? null
}

// ── Our side ────────────────────────────────────────────────────────────────

const str = (v: unknown, max = 200) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
const uuid = (v: unknown, what: string) => {
  if (typeof v !== 'string' || !UUID.test(v)) throw new HttpError(400, what)
  return v
}

async function loadSettings(caller: Caller) {
  const { data, error } = await db.from('xero_settings').select('*').eq('company_id', caller.companyId).maybeSingle()
  if (error) throw new Error(error.message)
  return data
}

async function requireSettings(caller: Caller) {
  const s = await loadSettings(caller)
  if (!s) throw new HttpError(412, 'Finish the Xero setup first, in Settings › General Settings › Xero.')
  return s
}

async function loadInvoice(caller: Caller, id: unknown) {
  const { data, error } = await db.from('invoices').select('*, invoice_items(*), customers(*)')
    .eq('id', uuid(id, 'Which invoice?')).eq('company_id', caller.companyId).maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) throw new HttpError(404, 'Invoice not found.')
  return data
}

const sentFields = (x: XeroInvoice) => ({
  status: 'sent', xero_invoice_id: x.InvoiceID, xero_number: x.InvoiceNumber ?? null,
  xero_status: x.Status ?? null, xero_total: x.Total ?? null,
})

// ── Sending an invoice ──────────────────────────────────────────────────────

async function findOrCreateContact(caller: Caller, tenantId: string, customer: Row & { id: string, customer_name: string },
                                   opts: { contactId: string | null, createNew: boolean }): Promise<string> {
  const ids = { customerId: customer.id }
  const { data: link, error } = await db.from('xero_customer_links').select('xero_contact_id')
    .eq('customer_id', customer.id).eq('tenant_id', tenantId).maybeSingle()
  if (error) throw new Error(error.message)
  if (link) return link.xero_contact_id

  const save = async (c: XeroContact, how: 'created' | 'matched' | 'manual', message: string) => {
    const { error } = await db.from('xero_customer_links').upsert({
      customer_id: customer.id, tenant_id: tenantId, company_id: caller.companyId,
      xero_contact_id: c.ContactID, xero_name: c.Name ?? null, how, linked_by: caller.profileId,
    }, { onConflict: 'customer_id,tenant_id' })
    if (error) throw new Error(error.message)
    await log(caller, how === 'created' ? 'create_contact' : 'match_contact', true, message, ids)
    return c.ContactID
  }

  if (opts.contactId) {
    const r = await api(caller, tenantId, 'GET', `Contacts/${opts.contactId}`)
    const c = r.Contacts?.[0] as XeroContact | undefined
    if (!c) throw new HttpError(404, 'That Xero contact was not found.')
    return save(c, 'manual', `Linked ${customer.customer_name} to Xero contact ${c.Name}, chosen by hand.`)
  }

  if (!opts.createNew) {
    const contacts = new Map<string, XeroContact>()
    const terms = new Set([searchName(customer.customer_name), firstEmail(customer.email as string)].filter(Boolean) as string[])
    for (const searchTerm of terms) {
      const r = await api(caller, tenantId, 'GET', 'Contacts', { searchTerm, page: '1', pageSize: '100' })
      for (const c of (r.Contacts ?? []) as XeroContact[]) contacts.set(c.ContactID, c)
    }
    const found = matchContact(customer as never, [...contacts.values()])
    if (found.kind === 'one') {
      return save(found.contact, 'matched', `Matched ${customer.customer_name} to Xero contact ${found.contact.Name}.`)
    }
    if (found.kind === 'many') {
      throw new HttpError(409, `Xero has contacts that could be ${customer.customer_name}. Pick the right one, or create a new one.`, {
        code: 'pick_contact',
        candidates: found.contacts.slice(0, 10).map(c => ({
          id: c.ContactID, name: c.Name ?? '', email: c.EmailAddress ?? '',
          phone: c.Phones?.find(p => p.PhoneNumber)?.PhoneNumber ?? '',
        })),
      })
    }
  }

  const r = await api(caller, tenantId, 'PUT', 'Contacts', {}, { Contacts: [contactBody(customer as never, customer.id)] })
  const c = r.Contacts?.[0] as XeroContact | undefined
  if (!c?.ContactID) throw new Error('Xero saved the contact but did not say its ID.')
  return save(c, 'created', `Created contact ${c.Name} in Xero.`)
}

async function sendInvoice(caller: Caller, body: Row) {
  const settings = await requireSettings(caller)
  const tenantId = settings.tenant_id as string
  const inv = await loadInvoice(caller, body.invoiceId)
  if (inv.status === 'cancelled') throw new HttpError(400, 'This invoice is cancelled, so it is not sent to Xero.')
  if (inv.status === 'draft' && !body.allowDraft) throw new HttpError(400, 'This invoice is still a draft.', { code: 'draft' })
  if (!inv.customers) throw new HttpError(400, 'This invoice has no customer.')
  const contactId = body.contactId ? uuid(body.contactId, 'That is not a Xero contact.') : null

  const items = [...(inv.invoice_items ?? [])].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
  const build = (contact: string) => invoiceBody(inv, items, contact, settings as XeroSettings, `${XERO_APP_URL}/finance/invoices/${inv.id}`)
  build('check')   // refuse missing settings or odd VAT before touching Xero

  // Claim it: one row per invoice, so two clicks can't send it twice.
  const { error: claimError } = await db.from('xero_invoice_links').insert({
    invoice_id: inv.id, tenant_id: tenantId, company_id: caller.companyId,
    our_total: inv.total, sent_by: caller.profileId, sent_by_name: caller.fullName,
  })
  if (claimError?.code === '23505') {
    throw new HttpError(409, 'This invoice is already in Xero, or is being sent right now. Press Check in Xero.', { code: 'already' })
  }
  if (claimError) throw new Error(claimError.message)

  const ids = { invoiceId: inv.id, customerId: inv.customer_id }
  const mine = <T extends { eq: (c: string, v: unknown) => T }>(q: T) => q.eq('invoice_id', inv.id).eq('tenant_id', tenantId)
  const number = ourNumber(inv)!

  let created: XeroInvoice
  let creating = false
  try {
    const taken = await findInvoiceByNumber(caller, tenantId, number)
    if (taken) {
      throw new HttpError(409, `Xero already has an invoice numbered ${number} (${taken.Contact?.Name ?? 'no name'}, R${Number(taken.Total ?? 0).toFixed(2)}). Nothing was sent. Check it in Xero first.`, { code: 'number_taken' })
    }
    const contact = await findOrCreateContact(caller, tenantId, inv.customers, { contactId, createNew: !!body.createNewContact })
    creating = true
    const r = await api(caller, tenantId, 'PUT', 'Invoices', { unitdp: '4' }, { Invoices: [build(contact)] })
    created = r.Invoices?.[0]
    if (!created?.InvoiceID) throw new XeroUnreachable('Xero answered without an invoice ID.')
  } catch (e) {
    const err = e as Error
    // A lost answer or a Xero crash while creating: it may be there. Keep the
    // claim, so nobody sends it again before checking.
    if (creating && (e instanceof XeroUnreachable || (e instanceof XeroError && e.status >= 500))) {
      const message = `${err.message} The invoice may or may not have arrived. Press Check in Xero.`
      await log(caller, 'send_invoice', false, message, ids)
      throw new HttpError(504, message, { code: 'unsure' })
    }
    const { error } = await mine(db.from('xero_invoice_links').delete()).eq('status', 'sending')
    if (error) console.error('xero claim release failed', error.message)
    if (!(e instanceof HttpError && e.extra.code === 'pick_contact')) await log(caller, 'send_invoice', false, err.message, ids)
    throw e
  }

  const { error: saveError } = await mine(db.from('xero_invoice_links')
    .update({ ...sentFields(created), sent_at: new Date().toISOString() }))
  // The claim stays, so it can't go twice; Check in Xero repairs the record.
  if (saveError) throw new Error(`The invoice is in Xero, but that could not be saved here (${saveError.message}). Press Check in Xero.`)
  await log(caller, 'send_invoice', true, `Sent ${number} to Xero as a draft (${settings.tenant_name}).`, ids)
  return { ok: true }
}

async function checkInvoice(caller: Caller, body: Row) {
  const settings = await requireSettings(caller)
  const tenantId = settings.tenant_id as string
  const inv = await loadInvoice(caller, body.invoiceId)
  const { data: link, error } = await db.from('xero_invoice_links').select('*')
    .eq('invoice_id', inv.id).eq('tenant_id', tenantId).maybeSingle()
  if (error) throw new Error(error.message)
  if (!link) return { ok: true, message: 'This invoice has not been sent to Xero.' }
  if (link.status === 'sending' && Date.now() - new Date(link.started_at).getTime() < UNFINISHED_AFTER_MS) {
    throw new HttpError(409, 'This invoice was sent only a moment ago. Wait 5 minutes, then check again.', { code: 'wait' })
  }

  let found: XeroInvoice | null
  if (link.xero_invoice_id) {
    try {
      const r = await api(caller, tenantId, 'GET', `Invoices/${link.xero_invoice_id}`)
      found = r.Invoices?.[0] ?? null
    } catch (e) {
      if (!(e instanceof XeroError && e.status === 404)) throw e
      found = null
    }
    if (found && ['DELETED', 'VOIDED'].includes(found.Status ?? '')) found = null
  } else {
    found = await findInvoiceByNumber(caller, tenantId, ourNumber(inv)!)
  }

  const mine = db.from('xero_invoice_links')
  if (found) {
    const { error } = await mine.update({ ...sentFields(found), sent_at: link.sent_at ?? link.started_at })
      .eq('invoice_id', inv.id).eq('tenant_id', tenantId)
    if (error) throw new Error(error.message)
    return { ok: true, message: `It is in Xero (${String(found.Status ?? '').toLowerCase()}).` }
  }
  // Only remove the exact row we looked at.
  const { error: delError } = await mine.delete().eq('invoice_id', inv.id).eq('tenant_id', tenantId).eq('started_at', link.started_at)
  if (delError) throw new Error(delError.message)
  const message = 'It is not in Xero (never arrived, or was deleted there), so it can be sent again.'
  await log(caller, 'check_invoice', true, message, { invoiceId: inv.id })
  return { ok: true, message }
}

// ── Settings ────────────────────────────────────────────────────────────────

async function lists(caller: Caller, tenantId: string) {
  const [org, accounts, taxes] = await Promise.all([
    api(caller, tenantId, 'GET', 'Organisation'),
    api(caller, tenantId, 'GET', 'Accounts'),
    api(caller, tenantId, 'GET', 'TaxRates'),
  ])
  const o = org.Organisations?.[0] ?? {}
  return {
    organisation: { name: o.Name ?? null, isDemo: !!o.IsDemoCompany, currency: o.BaseCurrency ?? null, country: o.CountryCode ?? null },
    accounts: ((accounts.Accounts ?? []) as Row[])
      .filter(a => a.Class === 'REVENUE' && a.Status === 'ACTIVE' && a.Code).map(a => ({ code: a.Code, name: a.Name })),
    taxRates: ((taxes.TaxRates ?? []) as Row[])
      .filter(t => t.Status === 'ACTIVE' && t.CanApplyToRevenue).map(t => ({ type: t.TaxType, name: t.Name, rate: Number(t.EffectiveRate) })),
  }
}

async function saveSettings(caller: Caller, body: Row) {
  const tenantId = uuid(body.tenant_id, 'Choose the Xero organisation first.')
  const tenant = (await listTenants(caller)).find(t => t.id === tenantId)
  if (!tenant) throw new HttpError(400, 'This Xero sign-in cannot reach that organisation. Press Connect Xero again.')
  // Names and rates come from Xero, not from the browser.
  const l = await lists(caller, tenantId)
  const account = l.accounts.find(a => a.code === body.account_code)
  if (!account) throw new HttpError(400, 'Choose the sales account.')
  const rate = (type: unknown, pct: number) => {
    if (!type) return null
    const t = l.taxRates.find(x => x.type === type)
    if (!t || Math.abs(t.rate - pct) > 0.001) throw new HttpError(400, `Choose a Xero tax rate that is ${pct}%.`)
    return t
  }
  const standard = rate(body.tax_standard_type, 15)
  if (!standard) throw new HttpError(400, 'Choose the tax rate for 15% VAT.')
  const zero = rate(body.tax_zero_type, 0)
  const { data, error } = await db.from('xero_settings').upsert({
    company_id: caller.companyId, tenant_id: tenantId, tenant_name: tenant.name, is_demo: l.organisation.isDemo,
    account_code: account.code, account_name: account.name,
    tax_standard_type: standard.type, tax_standard_name: standard.name,
    tax_zero_type: zero?.type ?? null, tax_zero_name: zero?.name ?? null,
    updated_at: new Date().toISOString(), updated_by: caller.profileId,
  }, { onConflict: 'company_id' }).select('*').single()
  if (error) throw new Error(error.message)
  await log(caller, 'settings', true, `Settings saved: ${tenant.name}, sales account ${account.code} ${account.name}, 15% → ${standard.name}, 0% → ${zero?.name ?? 'not set'}.`)
  return { settings: data }
}

async function status(caller: Caller) {
  const [settings, connection, { data: recent }] = await Promise.all([
    loadSettings(caller),
    connectionStatus(db, caller.companyId),
    db.from('xero_sync_log').select('id, action, ok, message, actor_name, created_at')
      .eq('company_id', caller.companyId).order('created_at', { ascending: false }).limit(20),
  ])
  return { secrets: xeroSecrets(), ...connection, settings, recent: recent ?? [] }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)
  try {
    const caller = await loadCaller(req.headers.get('Authorization'))
    const body = await req.json().catch(() => ({})) as Row
    switch (body.action) {
      case 'status':        return json(await status(caller))
      case 'connect_start': return json({ url: await buildAuthorizeUrl(db, caller.companyId, caller.profileId) })
      case 'disconnect': {
        const confirmed = await disconnect(db, caller.companyId)
        await log(caller, 'disconnect', true, `Disconnected Xero.${confirmed ? '' : ' Xero did not confirm, so also remove Savvy Works under Connected apps in Xero.'}`)
        return json({ ok: true, confirmed })
      }
      case 'tenants':       return json({ tenants: await listTenants(caller) })
      case 'lists':         return json(await lists(caller, uuid(body.tenantId, 'Choose the Xero organisation first.')))
      case 'save_settings': return json(await saveSettings(caller, body))
      case 'send_invoice':  return json(await sendInvoice(caller, body))
      case 'check_invoice': return json(await checkInvoice(caller, body))
      default:              return json({ error: 'Unknown action' }, 400)
    }
  } catch (err) {
    const message = (err as Error).message
    if (err instanceof HttpError) return json({ error: message, ...err.extra }, err.status)
    if (err instanceof XeroAuthError) return json({ error: message, code: 'reconnect' }, 412)
    if (err instanceof PayloadError) return json({ error: message }, 400)
    if (err instanceof XeroError) return json({ error: message }, 502)
    if (err instanceof XeroUnreachable) return json({ error: message }, 504)
    console.error('xero error', message)
    return json({ error: message ?? 'Unexpected error' }, 500)
  }
})
