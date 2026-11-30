import { formatDate } from '../../../shared/utils/formatDate'
import { buildSalesDocPdf } from './salesDocPdf'

// Layout, wording and T&Cs come from General Settings › Document Templates ›
// Invoice (see salesDocPdf.js).
export async function buildInvoicePdf(invoice, lineItems, technicians) {
  return buildSalesDocPdf({
    kind: 'invoice',
    record: invoice,
    ref: invoice.invoice_ref,
    lineItems,
    technicians,
    dates: [
      ['Issue Date', formatDate(invoice.issue_date)],
      ['Due Date', invoice.due_date ? formatDate(invoice.due_date) : '—'],
    ],
  })
}

export async function downloadInvoicePdf(invoice, lineItems, technicians) {
  const doc = await buildInvoicePdf(invoice, lineItems, technicians)
  doc.save(`${invoice.invoice_ref || 'invoice'}.pdf`)
}

// Base64-encodes the PDF (no data: prefix) for handing off to the
// send-invoice-receipt Edge Function as an email attachment.
export async function invoicePdfBase64(invoice, lineItems, technicians) {
  const doc = await buildInvoicePdf(invoice, lineItems, technicians)
  return doc.output('datauristring').split(',')[1]
}

// Opens the PDF in a new tab for on-screen review before the user commits
// to downloading it — same document, just `output('bloburl')` instead of `save()`.
export async function previewInvoicePdf(invoice, lineItems, technicians) {
  // Open the tab synchronously (before the await) so popup blockers don't kill it.
  const tab = window.open('', '_blank')
  const doc = await buildInvoicePdf(invoice, lineItems, technicians)
  if (tab) tab.location.href = doc.output('bloburl')
}
