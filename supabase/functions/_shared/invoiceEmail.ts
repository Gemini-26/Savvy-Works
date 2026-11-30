// The branded invoice / receipt email: summary of the invoice, banking details
// and the invoice T&Cs, inside the shared branded frame (emailLayout.ts). The
// full invoice PDF is still attached by the caller.

import { brandedEmail, detailsTable, esc, infoBox, lines, loadCompanyBrand, type CompanyBrand } from './emailLayout.ts'
import { DEFAULT_INVOICE_TERMS } from './invoiceEmailDefaults.ts'

export interface InvoiceEmailCompany extends CompanyBrand {
  showBanking: boolean
  terms: string
}

export interface InvoiceEmailInvoice {
  invoice_ref?: string | null
  title?: string | null
  total?: number | string | null
  subtotal?: number | string | null
  tax_total?: number | string | null
  issue_date?: string | null
  due_date?: string | null
  paid_at?: string | null
  payment_status?: string | null
  payment_method?: string | null
}

// deno-lint-ignore no-explicit-any
type Db = any

// Company letterhead plus the invoice's banking / T&Cs switches and text from
// General Settings › Document Templates › Invoice.
export async function loadInvoiceEmailCompany(db: Db, companyId: string): Promise<InvoiceEmailCompany> {
  const brand = await loadCompanyBrand(db, companyId)
  const inv = brand.settings.documents?.invoice ?? {}
  const termsEnabled = inv.termsEnabled ?? true
  return {
    ...brand,
    showBanking: inv.showBanking ?? true,
    terms: termsEnabled ? (inv.termsText ?? DEFAULT_INVOICE_TERMS) : '',
  }
}

function money(v: unknown): string {
  const n = Number(v) || 0
  const [whole, cents] = n.toFixed(2).split('.')
  return `R ${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${cents}`
}

function date(v?: string | null): string {
  if (!v) return '—'
  const d = new Date(v)
  if (isNaN(d.getTime())) return esc(v)
  return d.toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Johannesburg' })
}

// Same markers as the PDF T&Cs page: "# " heading, "## " underlined heading,
// "! " red paragraph, blank line = gap.
function termsHtml(text: string): string {
  return text.split('\n').map(raw => {
    const line = raw.trim()
    if (!line) return ''
    if (line.startsWith('## ')) return `<p style="margin:12px 0 4px;font-weight:bold;text-decoration:underline;color:#333">${esc(line.slice(3))}</p>`
    if (line.startsWith('# '))  return `<p style="margin:12px 0 4px;font-weight:bold;color:#333">${esc(line.slice(2))}</p>`
    if (line.startsWith('! '))  return `<p style="margin:0 0 6px;color:#B91C1C">${esc(line.slice(2))}</p>`
    return `<p style="margin:0 0 6px">${esc(line)}</p>`
  }).join('')
}

export function buildInvoiceEmail({ invoice, customerName, company }: {
  invoice: InvoiceEmailInvoice
  customerName: string
  company: InvoiceEmailCompany
}): { subject: string; html: string } {
  const ref = invoice.invoice_ref || 'your invoice'
  const paid = invoice.payment_status === 'paid'
  const label = invoice.title || invoice.invoice_ref || 'your invoice'

  const subject = paid ? `Receipt for ${ref} – ${company.name}` : `Invoice ${ref} from ${company.name}`

  const intro = paid
    ? `Thank you for your payment of <strong>${money(invoice.total)}</strong> for ${esc(label)}. Your invoice is marked as paid and your receipt is attached.`
    : `Please find attached your invoice for ${esc(label)}.`

  const summary = detailsTable([
    ['Invoice', esc(ref)],
    invoice.title && ['For', esc(invoice.title)],
    ['Issue date', date(invoice.issue_date)],
    !paid && invoice.due_date && ['Due date', date(invoice.due_date)],
    invoice.subtotal != null && ['Subtotal', money(invoice.subtotal)],
    invoice.tax_total != null && ['VAT', money(invoice.tax_total)],
    [paid ? 'Amount paid' : 'Amount due', money(invoice.total), true],
    paid && ['Paid on', date(invoice.paid_at)],
    paid && invoice.payment_method && ['Paid by', esc(invoice.payment_method)],
  ])

  const banking = company.showBanking && company.banking
    ? infoBox(company.brandColor, 'BANKING DETAILS',
        `<p style="margin:0;font-size:14px;line-height:1.6;color:#111827">${lines(company.banking)}</p>
         <p style="margin:8px 0 0;font-size:13px;color:#6b7280">Reference: <strong style="color:#111827">${esc(ref)}</strong></p>`)
    : ''

  const attachedNote = `<p style="margin:0;font-size:14px;line-height:1.6;color:#374151">The full invoice is attached as a PDF.</p>`

  const terms = company.terms
    ? `<p style="margin:0 0 8px;font-size:12px;font-weight:bold;color:${company.brandColor};letter-spacing:1px">TERMS &amp; CONDITIONS</p>
       <div style="font-size:11px;line-height:1.5;color:#6b7280">${termsHtml(company.terms)}</div>`
    : ''

  const html = brandedEmail({
    company,
    heading: paid ? 'RECEIPT' : 'INVOICE',
    badge: paid ? { text: 'PAID', tone: 'green' } : { text: 'PAYMENT DUE', tone: 'amber' },
    greetingName: customerName,
    intro,
    blocks: [summary, banking, attachedNote],
    footnote: terms,
  })

  return { subject, html }
}
