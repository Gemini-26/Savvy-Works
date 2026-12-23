// Pure helpers for the `xero` edge function: our invoice and customer rows as
// Xero Accounting API 2.0 bodies, and Xero's error replies in plain words.
// No Deno or network code here, so it can be tested with plain Node.
// Field names and lengths follow Xero's own OpenAPI file (XeroAPI/Xero-OpenAPI).

import { addressLines, matchCustomer, type OurCustomer, type OurInvoice, type OurLine } from '../sage/payload.ts'

export type XeroSettings = {
  account_code: string | null
  tax_standard_type: string | null
  tax_zero_type: string | null
}

export type XeroContact = {
  ContactID: string, Name?: string, EmailAddress?: string, ContactStatus?: string,
  Phones?: { PhoneType?: string, PhoneNumber?: string }[],
}

export class PayloadError extends Error {}

const WHERE = 'Settings › General Settings › Xero'

const text = (v: unknown, max: number) => {
  const t = String(v ?? '').replace(/\s+/g, ' ').trim()
  return t ? t.slice(0, max) : undefined
}

// deno-lint-ignore no-explicit-any
const compact = (o: Record<string, any>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined))

// Our email field may hold several addresses separated by commas; Xero takes one.
export const firstEmail = (v?: string | null) =>
  String(v ?? '').split(/[,;\s]+/).find(e => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e))

export const ourNumber = (inv: OurInvoice) => text(inv.invoice_ref || inv.invoice_number, 255)

export function contactBody(c: OurCustomer, customerId: string) {
  const name = text(c.customer_name, 255)
  if (!name) throw new PayloadError('This customer has no name, and Xero needs one.')
  const { lines } = addressLines(c.address)
  const address = compact({
    AddressType: 'POBOX',   // Xero's code for the postal/billing address
    AddressLine1: lines[0], AddressLine2: lines[1], AddressLine3: lines[2],
    AddressLine4: lines.slice(3).join(', ') || undefined,
    City: text(c.city, 255), Region: text(c.county, 255), PostalCode: text(c.postcode, 50),
  })
  const phones = [['DEFAULT', c.telephone], ['MOBILE', c.mobile]]
    .map(([PhoneType, n]) => ({ PhoneType, PhoneNumber: text(n, 50) })).filter(p => p.PhoneNumber)
  return compact({
    Name: name,
    ContactNumber: customerId,   // our ID, so the contact can be recognised later
    EmailAddress: firstEmail(c.email),
    TaxNumber: text(c.vat_no, 50),
    CompanyNumber: text(c.company_reg, 50),
    Addresses: Object.keys(address).length > 1 ? [address] : undefined,
    Phones: phones.length ? phones : undefined,
  })
}

// What to type into Xero's contact search: the name without "(Pty) Ltd", since
// Xero looks for the text as written.
export const searchName = (name: string) =>
  name.replace(/[\s,]*\(?\b(pty|proprietary)\b.*$/i, '').replace(/[\s,]+\(?(ltd|limited|cc|inc)\)?\.?\s*$/i, '').trim() || name.trim()

export function matchContact(ours: OurCustomer, contacts: XeroContact[]) {
  const active = contacts.filter(c => (c.ContactStatus ?? 'ACTIVE') === 'ACTIVE')
  const byId = new Map(active.map((c, i) => [i + 1, c]))
  const found = matchCustomer(
    { ...ours, email: firstEmail(ours.email) },
    active.map((c, i) => ({ ID: i + 1, Name: c.Name, Email: c.EmailAddress })),
  )
  if (found.kind === 'one') return { kind: 'one' as const, contact: byId.get(found.customer.ID)! }
  if (found.kind === 'many') return { kind: 'many' as const, contacts: found.candidates.map(c => byId.get(c.ID)!) }
  return { kind: 'none' as const }
}

// Only 15% and 0% are mapped: anything else would post the wrong VAT.
function taxTypeFor(rate: number, s: XeroSettings) {
  if (Math.abs(rate - 15) < 0.001) {
    if (!s.tax_standard_type) throw new PayloadError(`Choose the Xero tax rate for 15% VAT in ${WHERE}.`)
    return s.tax_standard_type
  }
  if (Math.abs(rate) < 0.001) {
    if (!s.tax_zero_type) throw new PayloadError(`This invoice has a 0% VAT line. Choose the Xero tax rate for 0% VAT in ${WHERE}.`)
    return s.tax_zero_type
  }
  throw new PayloadError(`A line has ${rate}% VAT. Xero is only set up for 15% and 0%, so change the line first.`)
}

export function invoiceBody(inv: OurInvoice, lines: OurLine[], contactId: string, s: XeroSettings, url?: string) {
  if (!s.account_code) throw new PayloadError(`Choose the Xero sales account in ${WHERE}.`)
  if (!inv.issue_date) throw new PayloadError('This invoice has no issue date.')
  const number = ourNumber(inv)
  if (!number) throw new PayloadError('This invoice has no invoice number.')
  const usable = lines.filter(l => (Number(l.quantity) || 0) !== 0 || (Number(l.unit_price) || 0) !== 0)
  if (!usable.length) throw new PayloadError('This invoice has no lines to send.')
  const day = (d: string) => d.slice(0, 10)
  return compact({
    Type: 'ACCREC',
    // A draft counts for nothing in the books until someone approves it in Xero.
    Status: 'DRAFT',
    Contact: { ContactID: contactId },
    InvoiceNumber: number,
    Reference: text(inv.title, 255),
    Date: day(inv.issue_date),
    DueDate: day(inv.due_date || inv.issue_date),
    LineAmountTypes: 'Exclusive',
    Url: url,
    LineItems: usable.map(l => ({
      Description: text(l.description, 4000) ?? 'Item',
      Quantity: Number(l.quantity) || 0,
      UnitAmount: Number(l.unit_price) || 0,
      AccountCode: s.account_code,
      TaxType: taxTypeFor(Number(l.tax_rate) || 0, s),
    })),
  })
}

// ── Xero's error replies ───────────────────────────────────────────────────

// Validation problems sit in Elements[].ValidationErrors[].Message (also on
// nested contacts and lines); other errors use Message, Detail or Title.
export function xeroMessages(bodyText: string): string[] {
  let parsed: unknown
  try { parsed = JSON.parse(bodyText) } catch { return [] }
  const found: string[] = []
  const walk = (v: unknown, depth: number) => {
    if (!v || typeof v !== 'object' || depth > 6) return
    if (Array.isArray(v)) return v.forEach(x => walk(x, depth + 1))
    for (const [k, x] of Object.entries(v)) {
      if (k === 'ValidationErrors' && Array.isArray(x)) x.forEach(e => e?.Message && found.push(String(e.Message)))
      else walk(x, depth + 1)
    }
  }
  walk(parsed, 0)
  if (!found.length) {
    const o = parsed as Record<string, unknown>
    const m = o.Detail || o.Message || o.Title
    if (m) found.push(String(m))
  }
  return [...new Set(found)].slice(0, 8)
}

export function describeXeroFailure(status: number, bodyText: string, limit?: string | null) {
  const msgs = xeroMessages(bodyText)
  const said = msgs.length ? ` Xero said: ${msgs.join(' · ')}` : ''
  if (status === 401 || status === 403) {
    return `Xero turned us away. The connection may have been removed in Xero: press Connect Xero again in ${WHERE}.${said}`
  }
  if (status === 404) return `Xero could not find that record.${said}`
  if (status === 429) {
    return /day/i.test(limit ?? '')
      ? "Today's limit of Xero requests is used up. Try again tomorrow."
      : 'Xero is limiting requests right now. Wait a minute and try again.'
  }
  if (status >= 500) return `Xero is having trouble (${status}). Try again later.${said}`
  return msgs.length ? `Xero refused it: ${msgs.join(' · ')}` : `Xero refused it (HTTP ${status}).`
}
