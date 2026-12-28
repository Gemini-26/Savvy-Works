// Payments between Savvy Works and Xero, for invoices already sent to Xero.
//
//   PayFast payment here -> payment on the Xero invoice, in the payment
//                           account chosen in Settings › Xero.
//   payment in Xero      -> SavvySage payment here (database function
//                           xero_import_payment decides, and never twice).
//
// Only PayFast payments go out. EFTs reach Xero through its own bank feed.

import { xeroCall, XeroError, XeroUnreachable } from './xeroApi.ts'
import { XeroAuthError } from './xeroOAuth.ts'

// deno-lint-ignore no-explicit-any
type Db = any
type Row = Record<string, unknown>

type XeroPayment = { PaymentID: string, Date?: string, Amount?: number, Reference?: string, Status?: string }
type XeroInvoice = {
  InvoiceID: string, InvoiceNumber?: string, Type?: string, Status?: string, Total?: number, AmountDue?: number, AmountPaid?: number,
  UpdatedDateUTC?: string, Payments?: XeroPayment[],
}
export type PaymentSettings = { company_id: string, tenant_id: string, payment_account_id: string | null, payments_cursor: string | null }
export type Result = { sent: number, received: number, attention: number, checked: number, problems: string[] }

export const PAYMENTS_SCOPE = 'accounting.payments'
const ROUNDING = 0.10                 // cents of VAT rounding between the two
const LOCK_MS = 3 * 60_000            // longer than an edge function can live
const RESEND_AFTER_MS = 5 * 60_000
const RUN_MS = 90_000
const PAGE = 100
const MAX_PAGES = 10

const cents = (n: unknown) => Math.round((Number(n) || 0) * 100)
const must = <T>(r: { data: T, error: { message: string } | null }) => {
  if (r.error) throw new Error(r.error.message)
  return r.data
}

// Xero writes dates as /Date(1573755038314+0000)/ or plain ISO text.
export function xeroTime(v?: string): Date | null {
  if (!v) return null
  const ms = /\/Date\((-?\d+)/.exec(v)
  const d = ms ? new Date(Number(ms[1])) : new Date(/Z|[+-]\d\d:\d\d$/.test(v) ? v : v.length > 10 ? `${v}Z` : v)
  return isNaN(d.getTime()) ? null : d
}

const ourReference = (number: string) => `Savvy Works ${number}`
const livePayments = (x: XeroInvoice) => (x.Payments ?? []).filter(p => p.PaymentID && p.Status !== 'DELETED')

// Problems that would hit every other invoice too: stop the whole run.
const stopsRun = (e: unknown) => e instanceof XeroAuthError || e instanceof XeroUnreachable
  || (e instanceof XeroError && (e.status === 401 || e.status === 403 || e.status === 429 || e.status >= 500))

export async function log(db: Db, companyId: string, ok: boolean, message: string, invoiceId: string | null = null) {
  const { error } = await db.from('xero_sync_log').insert({
    company_id: companyId, invoice_id: invoiceId, action: 'payment', ok, message: message.slice(0, 2000), actor_name: 'Automatic',
  })
  if (error) console.error('xero log failed', error.message)
}

async function tellAdmins(db: Db, companyId: string, title: string, body: string, invoiceId: string) {
  const { data } = await db.from('profiles').select('id')
    .eq('company_id', companyId).eq('role', 'admin').eq('division', 'plumbing').eq('is_active', true)
  if (!data?.length) return
  const { error } = await db.from('notifications')
    .insert(data.map((a: { id: string }) => ({ user_id: a.id, title, body, link: `/finance/invoices/${invoiceId}` })))
  if (error) console.error('xero notification failed', error.message)
}

// ── One invoice ─────────────────────────────────────────────────────────────

type Unsent = { payment_id: string, number: string, amount: number, date: string, link_status: string | null }

async function sendPayments(db: Db, s: PaymentSettings, invoiceId: string, x: XeroInvoice, r: Result) {
  const unsent = must(await db.rpc('xero_unsent_payments', {
    p_company: s.company_id, p_tenant: s.tenant_id, p_invoice: invoiceId,
  })) as Unsent[]
  if (!unsent.length) return true
  const name = x.InvoiceNumber ?? 'the invoice'
  let due = cents(x.AmountDue)
  let finished = true

  const links = must(await db.from('xero_payment_links').select('xero_payment_id, payment_id, started_at')
    .eq('invoice_id', invoiceId).eq('tenant_id', s.tenant_id)) as Row[]
  const taken = new Set(links.map(l => l.xero_payment_id).filter(Boolean))

  for (const p of unsent) {
    const save = async (fields: Row) => must(await db.from('xero_payment_links').upsert({
      company_id: s.company_id, tenant_id: s.tenant_id, invoice_id: invoiceId, direction: 'to_xero',
      payment_id: p.payment_id, amount: p.amount, date: p.date, message: null, updated_at: new Date().toISOString(), ...fields,
    }, { onConflict: 'tenant_id,invoice_id,payment_id' }))
    const rands = `R${Number(p.amount).toFixed(2)}`
    const attention = async (message: string, xeroPaymentId: string | null = null) => {
      await save({ status: 'attention', message, xero_payment_id: xeroPaymentId })
      if (xeroPaymentId) taken.add(xeroPaymentId)
      r.attention++
      await log(db, s.company_id, false, `${name}: ${message}`, invoiceId)
      await tellAdmins(db, s.company_id, 'Xero payment needs a look', `${name}: ${message}`, invoiceId)
    }
    const done = async (xeroPaymentId: string) => {
      await save({ status: 'done', xero_payment_id: xeroPaymentId })
      taken.add(xeroPaymentId)
      r.sent++
      await log(db, s.company_id, true, `Recorded the PayFast payment of ${rands} (${p.number}) on ${name} in Xero.`, invoiceId)
    }

    // An earlier try whose answer got lost may have worked.
    const ours = livePayments(x).find(q => q.Reference === ourReference(p.number))
    if (ours) { await done(ours.PaymentID); continue }
    if (p.link_status === 'sending') {
      const started = links.find(l => l.payment_id === p.payment_id)?.started_at as string | undefined
      if (started && Date.now() - new Date(started).getTime() < RESEND_AFTER_MS) { finished = false; continue }
    }

    if (x.Status === 'DRAFT' || x.Status === 'SUBMITTED') {
      // Approving it changes the invoice in Xero, which brings us back here.
      if (p.link_status !== 'waiting') await save({ status: 'waiting', message: 'Waiting for the invoice to be approved in Xero.' })
      continue
    }
    if (x.Status !== 'AUTHORISED' && x.Status !== 'PAID') {
      await attention(`PayFast paid ${rands}, but the invoice is ${String(x.Status ?? 'missing').toLowerCase()} in Xero.`)
      continue
    }
    const same = livePayments(x).find(q => !taken.has(q.PaymentID) && cents(q.Amount) === cents(p.amount))
    if (same) {
      await attention(`Xero already has a payment of ${rands}. It may be this PayFast payment typed in by hand, or the customer may have paid twice.`, same.PaymentID)
      continue
    }
    const over = cents(p.amount) - due
    if (due <= 0 || over > cents(ROUNDING)) {
      await attention(`PayFast paid ${rands}, but only R${(Math.max(due, 0) / 100).toFixed(2)} is still owed in Xero. The customer may have paid twice.`)
      continue
    }

    const amount = Math.min(cents(p.amount), due) / 100
    await save({ status: 'sending', started_at: new Date().toISOString() })
    try {
      const reply = await xeroCall(db, s.company_id, 'PUT', 'Payments', {
        tenantId: s.tenant_id,
        headers: { 'Idempotency-Key': `${p.payment_id}-${invoiceId}` },
        body: { Payments: [{
          Invoice: { InvoiceID: x.InvoiceID }, Account: { AccountID: s.payment_account_id },
          Date: p.date, Amount: amount, Reference: ourReference(p.number),
        }] },
      })
      const id = reply.Payments?.[0]?.PaymentID
      if (!id) throw new XeroUnreachable('Xero answered without a payment ID.')
      await done(id)
      due -= cents(amount)
    } catch (e) {
      // No clear answer: stays 'sending', and the next check looks for it first.
      if (e instanceof XeroUnreachable || (e instanceof XeroError && e.status >= 500)) throw e
      if (stopsRun(e)) { await save({ status: 'waiting', message: (e as Error).message }); throw e }
      if (!(e instanceof XeroError)) throw e
      await attention(`The PayFast payment of ${rands} could not be recorded. ${e.message}`)
    }
  }
  return finished
}

async function receivePayments(db: Db, s: PaymentSettings, invoiceId: string, x: XeroInvoice, r: Result) {
  const live = livePayments(x)
  const name = x.InvoiceNumber ?? 'Invoice'
  for (const p of live) {
    if (p.Reference?.startsWith('Savvy Works RCT-')) continue   // one of ours
    const amount = Number(p.Amount) || 0
    if (amount <= 0) continue
    const day = (xeroTime(p.Date) ?? new Date()).toISOString().slice(0, 10)
    const what = must(await db.rpc('xero_import_payment', {
      p_company: s.company_id, p_tenant: s.tenant_id, p_invoice: invoiceId,
      p_xero_payment: p.PaymentID, p_amount: amount, p_date: day, p_reference: p.Reference ?? null,
    })) as string
    const rands = `R${amount.toFixed(2)}`
    if (what === 'imported') {
      r.received++
      await log(db, s.company_id, true, `${name}: a payment of ${rands} in Xero was recorded here.`, invoiceId)
      await tellAdmins(db, s.company_id, 'Payment received', `${name}: ${rands} was recorded in Xero.`, invoiceId)
    } else if (what === 'attention') {
      r.attention++
      const message = `${name}: a payment of ${rands} in Xero does not fit what is owed here. The customer may have paid twice.`
      await log(db, s.company_id, false, message, invoiceId)
      await tellAdmins(db, s.company_id, 'Xero payment needs a look', message, invoiceId)
    }
  }
}

async function removeGone(db: Db, s: PaymentSettings, invoiceId: string, x: XeroInvoice, before: Row[], r: Result) {
  const live = new Set(livePayments(x).map(p => p.PaymentID))
  for (const l of before) {
    if (live.has(l.xero_payment_id as string)) continue
    const what = must(await db.rpc('xero_remove_payment', { p_company: s.company_id, p_link: l.id })) as string
    if (what === 'known') continue
    if (what === 'attention') r.attention++
    const message = `${x.InvoiceNumber ?? 'Invoice'}: a payment of R${Number(l.amount).toFixed(2)} was removed in Xero${what === 'voided' ? ', so it was voided here too' : ''}.`
    await log(db, s.company_id, what !== 'attention', message, invoiceId)
    await tellAdmins(db, s.company_id, 'Payment removed in Xero', message, invoiceId)
  }
}

// Brings one invoice's payments in line. Returns false when another check of
// the same invoice is running.
export async function syncInvoice(db: Db, s: PaymentSettings, invoiceId: string, r: Result): Promise<boolean> {
  const mine = <T extends { eq: (c: string, v: unknown) => T }>(q: T) => q.eq('invoice_id', invoiceId).eq('tenant_id', s.tenant_id)
  const lock = new Date().toISOString()
  const stale = new Date(Date.now() - LOCK_MS).toISOString()
  const claimed = must(await mine(db.from('xero_invoice_links').update({ checking_at: lock }))
    .eq('status', 'sent').or(`checking_at.is.null,checking_at.lt."${stale}"`).select('xero_invoice_id, needs_check_at')) as Row[]
  if (!claimed.length) return false
  const link = claimed[0]
  try {
    let x: XeroInvoice
    let missing = false
    try {
      const reply = await xeroCall(db, s.company_id, 'GET', `Invoices/${link.xero_invoice_id}`, { tenantId: s.tenant_id })
      x = reply.Invoices?.[0]
      if (!x?.InvoiceID || (!x.Payments && Number(x.AmountPaid) > 0)) throw new XeroUnreachable('Xero answered without the whole invoice.')
    } catch (e) {
      if (!(e instanceof XeroError && e.status === 404)) throw e
      missing = true
      x = { InvoiceID: String(link.xero_invoice_id), Status: 'DELETED' }
    }
    must(await mine(db.from('xero_invoice_links').update({
      xero_status: x.Status ?? null, ...(x.Total === undefined ? {} : { xero_total: x.Total }),
    })))
    // An invoice Xero cannot find proves nothing about its payments.
    const before = missing ? [] : must(await mine(db.from('xero_payment_links').select('id, xero_payment_id, amount'))
      .in('status', ['done', 'attention', 'dismissed']).not('xero_payment_id', 'is', null)) as Row[]
    await removeGone(db, s, invoiceId, x, before, r)
    const finished = await sendPayments(db, s, invoiceId, x, r)
    await receivePayments(db, s, invoiceId, x, r)
    r.checked++
    // Only if nothing new was flagged while we were busy.
    if (finished && link.needs_check_at) {
      must(await mine(db.from('xero_invoice_links').update({ needs_check_at: null })).eq('needs_check_at', link.needs_check_at))
    }
    return true
  } finally {
    await mine(db.from('xero_invoice_links').update({ checking_at: null })).eq('checking_at', lock)
  }
}

// ── A whole company ─────────────────────────────────────────────────────────

// Flags our invoices that changed in Xero since last time.
async function flagChanged(db: Db, s: PaymentSettings) {
  let cursor = s.payments_cursor ? new Date(s.payments_cursor) : new Date()
  // Overlap a little: Xero's clock is not ours. Looking twice does no harm.
  const since = new Date(cursor.getTime() - 2 * 60_000).toISOString().slice(0, 19)
  const started = new Date()
  let more = true
  for (let page = 1; more && page <= MAX_PAGES; page++) {
    const reply = await xeroCall(db, s.company_id, 'GET', 'Invoices', {
      tenantId: s.tenant_id, headers: { 'If-Modified-Since': since },
      query: { page: String(page), pageSize: String(PAGE), order: 'UpdatedDateUTC ASC' },
    })
    const rows = (reply.Invoices ?? []) as XeroInvoice[]
    const ids = rows.filter(i => i.Type === 'ACCREC').map(i => i.InvoiceID)
    if (ids.length) {
      must(await db.from('xero_invoice_links').update({ needs_check_at: new Date().toISOString() })
        .eq('company_id', s.company_id).eq('tenant_id', s.tenant_id).eq('status', 'sent').in('xero_invoice_id', ids))
    }
    const last = xeroTime(rows.at(-1)?.UpdatedDateUTC)
    if (last && last > cursor) cursor = last
    more = rows.length === PAGE
  }
  // Read everything: up to now. Stopped early: carry on from there next time.
  const next = more ? cursor : started
  must(await db.from('xero_settings').update({ payments_cursor: next.toISOString() })
    .eq('company_id', s.company_id).eq('tenant_id', s.tenant_id))
}

export async function syncCompany(db: Db, s: PaymentSettings): Promise<Result> {
  const r: Result = { sent: 0, received: 0, attention: 0, checked: 0, problems: [] }
  if (!s.payment_account_id) return r
  const until = Date.now() + RUN_MS
  try {
    await flagChanged(db, s)
    const due = must(await db.from('xero_invoice_links').select('invoice_id').eq('company_id', s.company_id)
      .eq('tenant_id', s.tenant_id).eq('status', 'sent').not('needs_check_at', 'is', null)
      .order('needs_check_at').limit(40)) as { invoice_id: string }[]
    for (const { invoice_id } of due) {
      if (Date.now() > until) break
      try {
        await syncInvoice(db, s, invoice_id, r)
      } catch (e) {
        if (stopsRun(e)) throw e
        // Back of the queue, so one bad invoice cannot hold up the rest.
        await db.from('xero_invoice_links').update({ needs_check_at: new Date().toISOString() })
          .eq('invoice_id', invoice_id).eq('tenant_id', s.tenant_id)
        r.problems.push((e as Error).message)
        console.error('xero payment sync', invoice_id, (e as Error).message)
      }
    }
  } catch (e) {
    r.problems.push((e as Error).message)
    console.error('xero payment sync stopped', (e as Error).message)
  }
  const { error } = await db.from('xero_settings').update({
    payments_problem: r.problems[0]?.slice(0, 500) ?? null,
    ...(r.problems.length ? {} : { payments_checked_at: new Date().toISOString() }),
  }).eq('company_id', s.company_id)
  if (error) console.error('xero payment sync: could not save the outcome', error.message)
  return r
}

// ── Before making a PayFast link ────────────────────────────────────────────

// A reason not to charge the customer, or null. If Xero cannot be asked, the
// link is allowed: Xero being down must not stop customers from paying.
export async function xeroSaysPaid(db: Db, companyId: string, invoiceId: string, amount: number): Promise<string | null> {
  try {
    const { data: s } = await db.from('xero_settings').select('tenant_id, payment_account_id').eq('company_id', companyId).maybeSingle()
    if (!s?.payment_account_id) return null
    const { data: link } = await db.from('xero_invoice_links').select('xero_invoice_id')
      .eq('invoice_id', invoiceId).eq('tenant_id', s.tenant_id).eq('status', 'sent').maybeSingle()
    if (!link?.xero_invoice_id) return null
    const reply = await xeroCall(db, companyId, 'GET', `Invoices/${link.xero_invoice_id}`, { tenantId: s.tenant_id, timeoutMs: 8_000 })
    const x = reply.Invoices?.[0] as XeroInvoice | undefined
    if (!x || (x.Status !== 'AUTHORISED' && x.Status !== 'PAID')) return null
    const due = cents(x.AmountDue)
    if (due <= 0) return 'Xero shows this invoice as already paid, so no payment link was made. Open the invoice and press Check in Xero to bring the payment in.'
    if (cents(amount) - due > cents(ROUNDING)) {
      return `Xero shows only R${(due / 100).toFixed(2)} still owed on this invoice, not R${amount.toFixed(2)}, so no payment link was made. Open the invoice and press Check in Xero first.`
    }
    return null
  } catch (e) {
    console.error('payfast link: could not ask Xero', (e as Error).message)
    return null
  }
}
