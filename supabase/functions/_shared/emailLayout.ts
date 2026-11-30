// The branded frame every customer email shares: red bar, logo, a heading
// with a status badge, then the email's own content, and a dark footer with
// the company's address, contact details and registration numbers. Company
// details come from General Settings (falling back to the app's defaults).
//
// Email clients ignore <style> blocks and modern CSS, so this is old-school
// table layout with inline styles only.

import { DEFAULT_BRAND_COLOR, DEFAULT_COMPANY } from './invoiceEmailDefaults.ts'

// Hosted copy of public/branding/logo.png (the same logo the PDFs use).
const LOGO_URL = 'https://savvy-works.vercel.app/branding/logo.png'

export interface CompanyBrand {
  name: string
  address: string
  tel: string
  email: string
  web: string
  regNo: string
  vatNo: string
  banking: string
  brandColor: string
  // The raw saved General Settings, for emails that need more (e.g. invoice T&Cs).
  // deno-lint-ignore no-explicit-any
  settings: any
}

// deno-lint-ignore no-explicit-any
type Db = any

export async function loadCompanyBrand(db: Db, companyId: string): Promise<CompanyBrand> {
  const { data } = await db.from('company_settings').select('settings').eq('company_id', companyId).maybeSingle()
  const s = data?.settings ?? {}
  const company = { ...DEFAULT_COMPANY, ...(s.company ?? {}) }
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
    settings: s,
  }
}

export function esc(v: unknown): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

// Escaped, with line breaks kept.
export const lines = (v: string) => esc(v).replace(/\n/g, '<br>')

export type BadgeTone = 'green' | 'amber' | 'blue'
const BADGE: Record<BadgeTone, [string, string]> = {
  green: ['#DCFCE7', '#166534'],
  amber: ['#FEF3C7', '#92400E'],
  blue:  ['#DBEAFE', '#1E40AF'],
}

// Label / value rows between two hairlines. Values are already-safe HTML.
export function detailsTable(rows: Array<[string, string, boolean?] | null | false | undefined>): string {
  const body = rows.filter(Boolean).map(r => {
    const [k, v, strong] = r as [string, string, boolean?]
    return `
      <tr>
        <td style="padding:6px 12px 6px 0;color:#6b7280;font-size:14px;vertical-align:top;white-space:nowrap">${esc(k)}</td>
        <td style="padding:6px 0;text-align:right;font-size:14px;color:#111827;${strong ? 'font-weight:bold;' : ''}">${v}</td>
      </tr>`
  }).join('')
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #e5e7eb;border-bottom:1px solid #e5e7eb">${body}</table>`
}

// A tinted box with a brand-coloured edge and a small capitals title.
export function infoBox(brand: string, title: string, bodyHtml: string): string {
  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f9fafb;border:1px solid #e5e7eb;border-left:4px solid ${brand};border-radius:6px">
      <tr><td style="padding:16px 20px">
        <p style="margin:0 0 8px;font-size:12px;font-weight:bold;color:${brand};letter-spacing:1px">${esc(title)}</p>
        ${bodyHtml}
      </td></tr>
    </table>`
}

// Wraps content blocks in the branded frame. Each block is already-safe HTML
// and gets the standard side padding.
export function brandedEmail({ company, heading, badge, greetingName, intro, blocks = [], signOff = true, footnote = '' }: {
  company: CompanyBrand
  heading: string
  badge?: { text: string; tone: BadgeTone }
  greetingName: string
  intro: string          // safe HTML
  blocks?: string[]      // safe HTML, each in its own padded row
  signOff?: boolean
  footnote?: string      // safe HTML, small print under the sign-off
}): string {
  const brand = company.brandColor
  const [bg, fg] = BADGE[badge?.tone ?? 'blue']
  const badgeHtml = badge
    ? `<span style="display:inline-block;padding:4px 12px;border-radius:999px;background:${bg};color:${fg};font-size:12px;font-weight:bold;letter-spacing:.5px">${esc(badge.text)}</span>`
    : ''

  const contact = [
    company.tel && `Tel: ${esc(company.tel)}`,
    company.email && `<a href="mailto:${esc(company.email)}" style="color:#fca5a5;text-decoration:none">${esc(company.email)}</a>`,
    company.web && company.web !== company.email && esc(company.web),
  ].filter(Boolean).join(' &nbsp;·&nbsp; ')

  const legal = [
    company.regNo && `Reg No: ${esc(company.regNo)}`,
    company.vatNo && `VAT No: ${esc(company.vatNo)}`,
  ].filter(Boolean).join(' &nbsp;·&nbsp; ')

  const row = (html: string) => `<tr><td style="padding:0 32px 24px">${html}</td></tr>`

  return `<!doctype html>
<html><body style="margin:0;padding:0;background:#f3f4f6">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f4f6">
<tr><td align="center" style="padding:24px 12px">
  <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#ffffff;border-radius:8px;overflow:hidden;font-family:Arial,Helvetica,sans-serif;color:#111827">
    <tr><td style="height:6px;background:${brand};font-size:0;line-height:0">&nbsp;</td></tr>
    <tr><td style="padding:24px 32px 16px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
        <td style="vertical-align:middle"><img src="${LOGO_URL}" alt="${esc(company.name)}" width="180" style="display:block;width:180px;max-width:180px;height:auto;border:0"></td>
        <td style="vertical-align:middle;text-align:right">
          <p style="margin:0 0 6px;font-size:20px;font-weight:bold;color:#111827">${esc(heading)}</p>
          ${badgeHtml}
        </td>
      </tr></table>
    </td></tr>
    <tr><td style="padding:8px 32px 20px;font-size:15px;line-height:1.6">
      <p style="margin:0 0 12px">Hi ${esc(greetingName)},</p>
      <p style="margin:0">${intro}</p>
    </td></tr>
    ${blocks.filter(Boolean).map(row).join('')}
    ${signOff ? row(`<p style="margin:0;font-size:14px;line-height:1.6;color:#374151">If you have any questions, just reply to this email.</p>
      <p style="margin:12px 0 0;font-size:14px;line-height:1.6;color:#374151">Kind regards,<br><strong>${esc(company.name)}</strong></p>`) : ''}
    ${footnote ? row(footnote) : ''}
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
}
