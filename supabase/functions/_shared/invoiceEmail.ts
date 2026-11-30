// The branded invoice / receipt email: logo, summary of the invoice, banking
// details and the invoice T&Cs, all from General Settings (falling back to the
// app's defaults). The full invoice PDF is still attached by the caller.
//
// Email clients ignore <style> blocks and modern CSS, so this is old-school
// table layout with inline styles only.

import { DEFAULT_BRAND_COLOR, DEFAULT_COMPANY, DEFAULT_INVOICE_TERMS } from './invoiceEmailDefaults.ts'

// Hosted copy of public/branding/logo.png (the same logo the PDFs use).
const LOGO_URL = 'https://savvy-works.vercel.app/branding/logo.png'

export interface InvoiceEmailCompany {
  name: string
  address: string
  tel: string
  email: string
  web: string
  regNo: string
  vatNo: string
  banking: string
  brandColor: string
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

// Company letterhead, banking and invoice T&Cs: what the admin saved in
// General Settings, with the app's defaults for anything not saved.
export async function loadInvoiceEmailCompany(db: Db, companyId: string): Promise<InvoiceEmailCompany> {
  const { data } = await db.from('company_settings').select('settings').eq('company_id', companyId).maybeSingle()
  const s = data?.settings ?? {}
  const company = { ...DEFAULT_COMPANY, ...(s.company ?? {}) }
  const inv = s.documents?.invoice ?? {}
  const termsEnabled = inv.termsEnabled ?? true
  return {
    name: company.name,
    address: company.address,
    tel: company.tel,
    email: company.email,
    web: company.web,
    regNo: company.regNo,
    vatNo: company.vatNo,
    banking: company.banking || DEFAULT_COMPANY.banking,
    brandColor: s.branding?.badgeColor || DEFAULT_BRAND_COLOR,
    showBanking: inv.showBanking ?? true,
    terms: termsEnabled ? (inv.termsText ?? DEFAULT_INVOICE_TERMS) : '',
  }
}

function esc(v: unknown): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

const lines = (v: string) => esc(v).replace(/\n/g, '<br>')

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
  const brand = company.brandColor
  const label = invoice.title || invoice.invoice_ref || 'your invoice'

  const subject = paid ? `Receipt for ${ref} – ${company.name}` : `Invoice ${ref} from ${company.name}`

  const intro = paid
    ? `Thank you for your payment of <strong>${money(invoice.total)}</strong> for ${esc(label)}. Your invoice is marked as paid and your receipt is attached.`
    : `Please find attached your invoice for ${esc(label)}.`

  const row = (k: string, v: string, strong = false) => `
    <tr>
      <td style="padding:6px 0;color:#6b7280;font-size:14px">${k}</td>
      <td style="padding:6px 0;text-align:right;font-size:14px;color:#111827;${strong ? 'font-weight:bold;' : ''}">${v}</td>
    </tr>`

  const summary = [
    row('Invoice', esc(ref)),
    invoice.title ? row('For', esc(invoice.title)) : '',
    row('Issue date', date(invoice.issue_date)),
    !paid && invoice.due_date ? row('Due date', date(invoice.due_date)) : '',
    invoice.subtotal != null ? row('Subtotal', money(invoice.subtotal)) : '',
    invoice.tax_total != null ? row('VAT', money(invoice.tax_total)) : '',
    row(paid ? 'Amount paid' : 'Amount due', money(invoice.total), true),
    paid ? row('Paid on', date(invoice.paid_at)) : '',
    paid && invoice.payment_method ? row('Paid by', esc(invoice.payment_method)) : '',
  ].join('')

  const status = paid
    ? `<span style="display:inline-block;padding:4px 12px;border-radius:999px;background:#DCFCE7;color:#166534;font-size:12px;font-weight:bold;letter-spacing:.5px">PAID</span>`
    : `<span style="display:inline-block;padding:4px 12px;border-radius:999px;background:#FEF3C7;color:#92400E;font-size:12px;font-weight:bold;letter-spacing:.5px">PAYMENT DUE</span>`

  const banking = company.showBanking && company.banking ? `
    <tr><td style="padding:0 32px 24px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f9fafb;border:1px solid #e5e7eb;border-left:4px solid ${brand};border-radius:6px">
        <tr><td style="padding:16px 20px">
          <p style="margin:0 0 8px;font-size:12px;font-weight:bold;color:${brand};letter-spacing:1px">BANKING DETAILS</p>
          <p style="margin:0;font-size:14px;line-height:1.6;color:#111827">${lines(company.banking)}</p>
          <p style="margin:8px 0 0;font-size:13px;color:#6b7280">Reference: <strong style="color:#111827">${esc(ref)}</strong></p>
        </td></tr>
      </table>
    </td></tr>` : ''

  const terms = company.terms ? `
    <tr><td style="padding:0 32px 24px">
      <p style="margin:0 0 8px;font-size:12px;font-weight:bold;color:${brand};letter-spacing:1px">TERMS &amp; CONDITIONS</p>
      <div style="font-size:11px;line-height:1.5;color:#6b7280">${termsHtml(company.terms)}</div>
    </td></tr>` : ''

  const contact = [
    company.tel && `Tel: ${esc(company.tel)}`,
    company.email && `<a href="mailto:${esc(company.email)}" style="color:${brand};text-decoration:none">${esc(company.email)}</a>`,
    company.web && company.web !== company.email && esc(company.web),
  ].filter(Boolean).join(' &nbsp;·&nbsp; ')

  const legal = [
    company.regNo && `Reg No: ${esc(company.regNo)}`,
    company.vatNo && `VAT No: ${esc(company.vatNo)}`,
  ].filter(Boolean).join(' &nbsp;·&nbsp; ')

  const html = `<!doctype html>
<html><body style="margin:0;padding:0;background:#f3f4f6">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f4f6">
<tr><td align="center" style="padding:24px 12px">
  <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#ffffff;border-radius:8px;overflow:hidden;font-family:Arial,Helvetica,sans-serif;color:#111827">
    <tr><td style="height:6px;background:${brand};font-size:0;line-height:0">&nbsp;</td></tr>
    <tr><td style="padding:24px 32px 16px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
        <td style="vertical-align:middle"><img src="${LOGO_URL}" alt="${esc(company.name)}" width="180" style="display:block;width:180px;max-width:180px;height:auto;border:0"></td>
        <td style="vertical-align:middle;text-align:right">
          <p style="margin:0 0 6px;font-size:20px;font-weight:bold;color:#111827">${paid ? 'RECEIPT' : 'INVOICE'}</p>
          ${status}
        </td>
      </tr></table>
    </td></tr>
    <tr><td style="padding:8px 32px 16px;font-size:15px;line-height:1.6">
      <p style="margin:0 0 12px">Hi ${esc(customerName)},</p>
      <p style="margin:0">${intro}</p>
    </td></tr>
    <tr><td style="padding:0 32px 24px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #e5e7eb;border-bottom:1px solid #e5e7eb">
        ${summary}
      </table>
    </td></tr>
    ${banking}
    <tr><td style="padding:0 32px 24px;font-size:14px;line-height:1.6;color:#374151">
      <p style="margin:0">The full invoice is attached as a PDF. If you have any questions, just reply to this email.</p>
      <p style="margin:12px 0 0">Kind regards,<br><strong>${esc(company.name)}</strong></p>
    </td></tr>
    ${terms}
    <tr><td style="padding:20px 32px;background:#111827;color:#d1d5db;font-size:12px;line-height:1.6;text-align:center">
      <p style="margin:0 0 4px;font-weight:bold;color:#ffffff">${esc(company.name)}</p>
      <p style="margin:0 0 4px">${esc(company.address).replace(/,?\n/g, ', ')}</p>
      ${contact ? `<p style="margin:0 0 4px">${contact}</p>` : ''}
      ${legal ? `<p style="margin:0;color:#9ca3af">${legal}</p>` : ''}
    </td></tr>
  </table>
</td></tr>
</table>
</body></html>`

  return { subject, html }
}
