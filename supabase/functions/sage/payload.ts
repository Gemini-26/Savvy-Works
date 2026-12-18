// Pure helpers for the `sage` edge function: turning our invoice and customer
// rows into Sage Business Cloud Accounting (South Africa, API v2.0.0) bodies,
// matching customers, and reading Sage's error replies. No Deno or network
// code here, so it can be tested with plain Node.
//
// Field names follow Sage's own model pages:
//   TaxInvoice:             /api/2.0.0/Help/ResourceModel?modelName=TaxInvoice
//   CommercialDocumentLine: /api/2.0.0/Help/ResourceModel?modelName=CommercialDocumentLine
//   Customer:               /api/2.0.0/Help/Api/POST-Customer-Save

export type SageSettings = {
  line_mode: 'item' | 'account'
  line_selection_id: number | null
  tax_type_standard_id: number | null
  tax_type_zero_id: number | null
  use_our_number: boolean
}

export type OurCustomer = {
  customer_name: string
  contact_name?: string | null
  email?: string | null
  telephone?: string | null
  mobile?: string | null
  fax?: string | null
  website?: string | null
  address?: string | null
  city?: string | null
  county?: string | null
  postcode?: string | null
  vat_no?: string | null
  company_reg?: string | null
}

export type OurInvoice = {
  invoice_number?: string | null
  invoice_ref?: string | null
  title?: string | null
  issue_date?: string | null
  due_date?: string | null
  site_address?: string | null
  site_city?: string | null
  site_county?: string | null
  site_postcode?: string | null
  total?: number | string | null
}

export type OurLine = {
  description: string
  quantity: number | string
  unit?: string | null
  unit_price: number | string
  tax_rate: number | string
}

// Sage's line-type enum (CommercialDocumentLineType).
export const LINE_TYPE_ITEM = 0
export const LINE_TYPE_ACCOUNT = 1

export class PayloadError extends Error {}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

const text = (v: unknown, max: number) => {
  if (v === null || v === undefined) return undefined
  const t = String(v).replace(/\s+/g, ' ').trim()
  return t ? t.slice(0, max) : undefined
}

// Sage line descriptions stop at 100 characters. Longer ones are cut with an
// ellipsis and the full wording goes into the line's Comments.
function lineDescription(desc: string, suffix = '') {
  const full = (desc || '').replace(/\s+/g, ' ').trim() || 'Item'
  const whole = full + suffix
  if (whole.length <= 100) return { Description: whole, Comments: undefined }
  const room = 100 - suffix.length - 1
  return { Description: full.slice(0, Math.max(room, 1)).trimEnd() + '…' + suffix, Comments: full.slice(0, 8000) }
}

const qtyText = (q: number) => (Number.isInteger(q) ? String(q) : String(round2(q)))
const randText = (n: number) => 'R' + round2(n).toFixed(2)

// Up to five address lines of 100 characters: the street address split on new
// lines / commas, then city, province and postal code.
export function addressLines(street?: string | null, ...rest: (string | null | undefined)[]) {
  const parts = [
    ...String(street ?? '').split(/\r?\n|,/),
    ...rest.map(r => String(r ?? '')),
  ].map(p => p.replace(/\s+/g, ' ').trim()).filter(Boolean)
  // More than five parts: keep the first four and squeeze the rest into the fifth.
  const lines = parts.length > 5 ? [...parts.slice(0, 4), parts.slice(4).join(', ')] : parts
  return { lines: lines.map(l => l.slice(0, 100)) }
}

function addressFields(prefix: 'PostalAddress' | 'DeliveryAddress', lines: string[]) {
  const out: Record<string, string> = {}
  lines.slice(0, 5).forEach((l, i) => { out[`${prefix}0${i + 1}`] = l })
  return out
}

export function customerBody(c: OurCustomer) {
  const name = text(c.customer_name, 100)
  if (!name) throw new PayloadError('This customer has no name, and Sage needs one.')
  const { lines } = addressLines(c.address, c.city, c.county, c.postcode)
  const body: Record<string, unknown> = {
    Name: name,
    ContactName: text(c.contact_name, 100),
    Email: text(c.email, 100),
    Telephone: text(c.telephone, 30),
    Mobile: text(c.mobile, 30),
    Fax: text(c.fax, 30),
    WebAddress: text(c.website, 100),
    TaxReference: text(c.vat_no, 30),
    BusinessRegistrationNumber: text(c.company_reg, 50),
    Active: true,
    ...addressFields('PostalAddress', lines),
  }
  for (const k of Object.keys(body)) if (body[k] === undefined) delete body[k]
  return body
}

// Which Sage tax type a line's VAT rate goes to. Only 15% and 0% are mapped:
// anything else would post the wrong VAT, so it is refused.
export function taxTypeFor(rate: number, s: SageSettings) {
  if (Math.abs(rate - 15) < 0.001) {
    if (!s.tax_type_standard_id) throw new PayloadError('Choose the Sage tax type for 15% VAT in Settings › General Settings › Sage Accounting.')
    return s.tax_type_standard_id
  }
  if (Math.abs(rate) < 0.001) {
    if (!s.tax_type_zero_id) throw new PayloadError('This invoice has a 0% VAT line. Choose the Sage tax type for 0% VAT in Settings › General Settings › Sage Accounting.')
    return s.tax_type_zero_id
  }
  throw new PayloadError(`A line has ${rate}% VAT. Sage is only set up for 15% and 0% — change the line or ask for that rate to be added.`)
}

const dateTime = (d?: string | null) => (d ? `${String(d).slice(0, 10)}T00:00:00` : undefined)

export function invoiceBody(inv: OurInvoice, lines: OurLine[], sageCustomerId: number, customer: OurCustomer, s: SageSettings) {
  if (!s.line_selection_id) {
    throw new PayloadError(`Choose the Sage ${s.line_mode === 'account' ? 'sales account' : 'item'} the invoice lines go to, in Settings › General Settings › Sage Accounting.`)
  }
  if (!inv.issue_date) throw new PayloadError('This invoice has no issue date.')
  const usable = lines.filter(l => (Number(l.quantity) || 0) !== 0 || (Number(l.unit_price) || 0) !== 0)
  if (usable.length === 0) throw new PayloadError('This invoice has no lines to send.')

  const ourNumber = text(inv.invoice_ref || inv.invoice_number, 100)

  const Lines = usable.map(l => {
    const q = Number(l.quantity) || 0
    const price = Number(l.unit_price) || 0
    const rate = Number(l.tax_rate) || 0
    const TaxTypeId = taxTypeFor(rate, s)
    if (s.line_mode === 'item') {
      const exclusive = round2(price)
      return {
        LineType: LINE_TYPE_ITEM,
        SelectionId: s.line_selection_id,
        TaxTypeId,
        ...lineDescription(l.description),
        Quantity: q,
        UnitPriceExclusive: exclusive,
        UnitPriceInclusive: round2(exclusive * (1 + rate / 100)),
        Unit: text(l.unit, 100),
      }
    }
    // Account lines: Sage insists on quantity 1, so fold the quantity into the
    // price and keep it readable in the description.
    const exclusive = round2(q * price)
    const suffix = q === 1 ? '' : ` (${qtyText(q)} × ${randText(price)})`
    return {
      LineType: LINE_TYPE_ACCOUNT,
      SelectionId: s.line_selection_id,
      TaxTypeId,
      ...lineDescription(l.description, suffix),
      Quantity: 1,
      UnitPriceExclusive: exclusive,
      UnitPriceInclusive: round2(exclusive * (1 + rate / 100)),
    }
  }).map(line => {
    for (const k of Object.keys(line)) if ((line as Record<string, unknown>)[k] === undefined) delete (line as Record<string, unknown>)[k]
    return line
  })

  const postal = addressLines(customer.address, customer.city, customer.county, customer.postcode).lines
  const delivery = addressLines(inv.site_address, inv.site_city, inv.site_county, inv.site_postcode).lines

  const body: Record<string, unknown> = {
    CustomerId: sageCustomerId,
    CustomerName: text(customer.customer_name, 100),
    Date: dateTime(inv.issue_date),
    DueDate: dateTime(inv.due_date || inv.issue_date),
    Reference: ourNumber,
    ExternalReference: ourNumber,
    Message: text(inv.title, 8000),
    TaxReference: text(customer.vat_no, 30),
    Inclusive: false,
    ...addressFields('PostalAddress', postal),
    ...addressFields('DeliveryAddress', delivery),
    Lines,
  }
  if (s.use_our_number && ourNumber) body.DocumentNumber = ourNumber
  for (const k of Object.keys(body)) if (body[k] === undefined) delete body[k]
  return body
}

// ── Customer matching ──────────────────────────────────────────────────────

export type SageCustomer = { ID: number, Name?: string, Email?: string, Active?: boolean, Telephone?: string, Mobile?: string }

export const normName = (s?: string | null) =>
  String(s ?? '').toLowerCase().replace(/&/g, ' and ').replace(/\b(pty|ltd|limited|cc|inc)\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim()
const normEmail = (s?: string | null) => String(s ?? '').trim().toLowerCase()

// Finds our customer among Sage's by name (ignoring case, punctuation and
// "(Pty) Ltd"); the email only settles a tie between same-named customers.
// An email-only match is never taken on its own — agents and landlords share
// one address across many customers — so it goes to a person to pick, as does
// any tie the email can't settle.
export function matchCustomer(ours: OurCustomer, sage: SageCustomer[]):
  { kind: 'one', customer: SageCustomer } | { kind: 'many', candidates: SageCustomer[] } | { kind: 'none' } {
  const email = normEmail(ours.email)
  const name = normName(ours.customer_name)
  const preferActive = (list: SageCustomer[]) => {
    const active = list.filter(c => c.Active !== false)
    return active.length ? active : list
  }

  const byName = name ? preferActive(sage.filter(c => normName(c.Name) === name)) : []
  if (byName.length === 1) return { kind: 'one', customer: byName[0] }
  if (byName.length > 1) {
    const both = email ? byName.filter(c => normEmail(c.Email) === email) : []
    if (both.length === 1) return { kind: 'one', customer: both[0] }
    return { kind: 'many', candidates: byName }
  }
  const byEmail = email ? preferActive(sage.filter(c => normEmail(c.Email) === email)) : []
  if (byEmail.length) return { kind: 'many', candidates: byEmail }
  return { kind: 'none' }
}

// ── Sage's error replies ───────────────────────────────────────────────────

// Sage returns validation messages in the body of a 400, in a few shapes
// (a list of { Message }, a { Message, ModelState } object, or plain text).
// Pull out every human-readable message.
export function sageMessages(bodyText: string): string[] {
  let parsed: unknown
  try { parsed = JSON.parse(bodyText) } catch { parsed = null }
  const out: string[] = []
  const walk = (v: unknown, depth = 0) => {
    if (depth > 4 || v == null) return
    if (typeof v === 'string') { if (v.trim()) out.push(v.trim()); return }
    if (Array.isArray(v)) { v.forEach(x => walk(x, depth + 1)); return }
    if (typeof v === 'object') {
      const o = v as Record<string, unknown>
      for (const key of ['Message', 'message', 'ExceptionMessage', 'error_description', 'error', 'Errors', 'errors', 'ModelState', 'ValidationErrors']) {
        if (key in o) walk(o[key], depth + 1)
      }
      if (o.ModelState && typeof o.ModelState === 'object') Object.values(o.ModelState as object).forEach(x => walk(x, depth + 1))
    }
  }
  if (parsed !== null) walk(parsed)
  else if (bodyText.trim() && !/^\s*</.test(bodyText)) out.push(bodyText.trim().slice(0, 500))
  return [...new Set(out)].slice(0, 8)
}

// Sage turns Basic Auth away for logins that were registered through Sage
// Account (its newer MFA sign-in): "This account does not support basic
// authentication. Please use OAuth2 to authenticate." Nothing on our side can
// change that: Sage either switches Basic Auth on for the login, or issues our
// OAuth client (then an admin presses Connect Sage). So instead of Sage's raw
// wording, admins see what is happening and what comes next.
export const WAITING_PREFIX = 'Waiting for Sage:'
export const WAITING_FOR_SAGE =
  `${WAITING_PREFIX} Sage has not switched on API sign-in for our Sage login yet (it was registered through Sage Account). ` +
  'Only Sage can change this: they either allow this login for the API, or send our OAuth client details so an admin can press Connect Sage. ' +
  'Nothing in Savvy Works needs changing.'

const BASIC_AUTH_REFUSED = /does not support basic authentication|please use oauth2 to authenticate/i

export function isBasicAuthRefusal(status: number, bodyText: string) {
  return status >= 400 && status < 500 && BASIC_AUTH_REFUSED.test(bodyText)
}

// Log lines written before WAITING_FOR_SAGE existed still carry Sage's raw
// wording; show them the new way too.
export function friendlyLogMessage(message: string) {
  return BASIC_AUTH_REFUSED.test(message) ? WAITING_FOR_SAGE : message
}

export const isWaitingForSage = (message: string) =>
  message.startsWith(WAITING_PREFIX) || BASIC_AUTH_REFUSED.test(message)

export function describeSageFailure(status: number, bodyText: string): string {
  const msgs = sageMessages(bodyText)
  const said = msgs.length ? ` Sage said: ${msgs.join(' · ')}` : ''
  switch (status) {
    case 401: return `Sage refused the login. Check the Sage username, password and API key saved in Supabase.${said}`
    case 402: return `Sage says the subscription or API registration has expired.${said}`
    case 403: return `Sage says this login may not do that.${said}`
    case 404: return `Sage could not find that record.${said}`
    case 415: return `Sage did not accept the request format.${said}`
    case 429: return 'Sage is limiting requests right now (100 a minute, and failed logins lock it for up to an hour). Wait a few minutes and try again.'
    case 503: return 'Sage is down for maintenance. Try again later.'
    default:
      if (status >= 500) return `Sage had an internal error (${status}).${said}`
      return msgs.length ? `Sage refused it: ${msgs.join(' · ')}` : `Sage refused it (HTTP ${status}).`
  }
}
