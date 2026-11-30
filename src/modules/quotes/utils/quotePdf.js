import { formatDate } from '../../../shared/utils/formatDate'
import { buildSalesDocPdf } from '../../finance/utils/salesDocPdf'

// Layout, wording and T&Cs come from General Settings › Document Templates ›
// Quote (see finance/utils/salesDocPdf.js).
export async function buildQuotePdf(quote, lineItems) {
  return buildSalesDocPdf({
    kind: 'quote',
    record: quote,
    ref: quote.quote_ref,
    lineItems,
    dates: [
      ['Issue Date', formatDate(quote.issue_date)],
      ['Valid Until', quote.valid_until ? formatDate(quote.valid_until) : '—'],
    ],
  })
}

export async function downloadQuotePdf(quote, lineItems) {
  const doc = await buildQuotePdf(quote, lineItems)
  doc.save(`${quote.quote_ref || 'quote'}.pdf`)
}

// Opens the PDF in a new tab for on-screen review before committing to a download —
// same document, just output('bloburl') instead of save().
export async function previewQuotePdf(quote, lineItems) {
  // Open the tab synchronously (before the await) so popup blockers don't kill it.
  const tab = window.open('', '_blank')
  const doc = await buildQuotePdf(quote, lineItems)
  if (tab) tab.location.href = doc.output('bloburl')
}
