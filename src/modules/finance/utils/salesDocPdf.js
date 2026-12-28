import { jsPDF } from 'jspdf'
import { formatCurrency } from '../../../shared/utils/formatCurrency'
import { loadBrandingImages, drawPdfHeader, drawTermsPage, drawTextLines, sectionHeading } from './pdfHeader'
import { docTemplate, drawFooters, hexToRgb } from './pdfTemplate'
import { drawStandardTermsPage, termsAlreadyIn } from './standardTermsPage'

const MARGIN = 40
const PAGE_W = 595.28 // A4 pt
const PAGE_H = 841.89 // A4 pt
const CONTENT_W = PAGE_W - MARGIN * 2

function formatDateTime(iso) {
  if (!iso) return '—'
  return new Date(iso).toLocaleString('en-ZA', { dateStyle: 'medium', timeStyle: 'short' })
}

// The quote and invoice PDFs: same layout, driven by their template in
// General Settings › Document Templates.
//   kind:   'quote' | 'invoice'
//   record: the quote / invoice row (with customers + site fields)
//   dates:  [label, value] rows for the details column, after Title/Status
export async function buildSalesDocPdf({ kind, record, ref, lineItems, technicians, dates }) {
  const tpl = docTemplate(kind)
  const doc = new jsPDF({ unit: 'pt', format: 'a4' })
  const branding = await loadBrandingImages()
  const fill = hexToRgb(tpl.tableFill, [245, 245, 245])

  let y = drawPdfHeader(doc, branding, {
    title: tpl.title,
    ref,
    marginX: MARGIN,
    pageW: PAGE_W,
    marginTop: MARGIN,
    tpl,
  })

  // ── Customer / details ───────────────────────────────────────────────────
  sectionHeading(doc, tpl, tpl.partyHeading, MARGIN, y)
  sectionHeading(doc, tpl, tpl.detailsHeading, MARGIN + CONTENT_W / 2, y)
  y += 14

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10)
  doc.setTextColor(20, 20, 20)
  const partyLines = [
    record.customers?.customer_name || '—',
    record.site_address,
    [record.site_city, record.site_county].filter(Boolean).join(', '),
    record.site_postcode,
  ].filter(Boolean)
  const partyEndY = drawTextLines(doc, partyLines, { x: MARGIN, y, width: CONTENT_W / 2 - 20 })

  const detailLines = [
    ['Title', record.title || '—'],
    tpl.showStatus && ['Status', (record.status || '—').toUpperCase()],
    ...dates,
  ].filter(Boolean)
  detailLines.forEach(([label, value], i) => {
    doc.setTextColor(100, 100, 100)
    doc.text(label, MARGIN + CONTENT_W / 2, y + i * 14)
    doc.setTextColor(20, 20, 20)
    doc.text(value, MARGIN + CONTENT_W / 2 + 80, y + i * 14)
  })
  const detailEndY = y + detailLines.length * 14

  y = Math.max(partyEndY, detailEndY) + 20

  // ── Technicians (who did the work) — invoices only ──────────────────────
  if (tpl.showTechnicians && technicians && technicians.length > 0) {
    sectionHeading(doc, tpl, 'TECHNICIANS', MARGIN, y)
    y += 12

    const techColX = [MARGIN, MARGIN + 130, MARGIN + 280, MARGIN + 400]
    doc.setFontSize(8)
    doc.text('Technician', techColX[0], y)
    doc.text('Appointed Start', techColX[1], y)
    doc.text('Started', techColX[2], y)
    doc.text('Finished', techColX[3], y)
    y += 4
    doc.setDrawColor(230, 230, 230)
    doc.line(MARGIN, y, PAGE_W - MARGIN, y)
    y += 12

    doc.setFont('helvetica', 'normal')
    doc.setTextColor(20, 20, 20)
    technicians.forEach(t => {
      doc.text(t.technician_name || '—', techColX[0], y)
      doc.text(formatDateTime(t.scheduled_start), techColX[1], y)
      doc.text(formatDateTime(t.actual_start), techColX[2], y)
      doc.text(formatDateTime(t.actual_end), techColX[3], y)
      y += 14
    })
    y += 12
  }

  // ── Line items table ─────────────────────────────────────────────────────
  const colX = {
    desc: MARGIN,
    qty:  MARGIN + 260,
    unit: MARGIN + 300,
    price: MARGIN + 350,
    tax:  MARGIN + 420,
    total: PAGE_W - MARGIN,
  }

  function tableHeader() {
    doc.setFillColor(...fill)
    doc.rect(MARGIN, y, CONTENT_W, 20, 'F')
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8)
    doc.setTextColor(...hexToRgb(tpl.headingColor))
    doc.text('DESCRIPTION', colX.desc + 4, y + 13)
    doc.text('QTY',   colX.qty, y + 13)
    doc.text('UNIT',  colX.unit, y + 13)
    doc.text('PRICE', colX.price, y + 13)
    if (tpl.showTaxColumn) doc.text('TAX%', colX.tax, y + 13)
    doc.text('TOTAL', colX.total - 4, y + 13, { align: 'right' })
    y += 20
  }

  tableHeader()
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  doc.setTextColor(20, 20, 20)

  const items = lineItems && lineItems.length > 0 ? lineItems : []
  if (items.length === 0) {
    doc.setTextColor(150, 150, 150)
    doc.text('No line items.', colX.desc + 4, y + 14)
    y += 24
  } else {
    items.forEach((it, i) => {
      if (y > 760) { doc.addPage(); y = MARGIN; tableHeader(); doc.setFont('helvetica', 'normal'); doc.setFontSize(9) }
      const lineTotal = (Number(it.quantity) || 0) * (Number(it.unit_price) || 0)
      if (i % 2 === 1) {
        doc.setFillColor(250, 250, 250)
        doc.rect(MARGIN, y, CONTENT_W, 18, 'F')
      }
      doc.setTextColor(20, 20, 20)
      doc.text(String(it.description || ''), colX.desc + 4, y + 13, { maxWidth: 250 })
      doc.text(String(it.quantity), colX.qty, y + 13)
      doc.text(String(it.unit || ''), colX.unit, y + 13)
      doc.text(formatCurrency(it.unit_price), colX.price, y + 13)
      if (tpl.showTaxColumn) doc.text(`${it.tax_rate}%`, colX.tax, y + 13)
      doc.text(formatCurrency(lineTotal), colX.total - 4, y + 13, { align: 'right' })
      y += 18
    })
    y += 6
  }

  // ── Totals ───────────────────────────────────────────────────────────────
  if (y > PAGE_H - 120) { doc.addPage(); y = MARGIN }
  doc.setDrawColor(220, 220, 220)
  doc.line(MARGIN + CONTENT_W - 200, y, PAGE_W - MARGIN, y)
  y += 16

  const totalsRows = [
    ['Subtotal', formatCurrency(record.subtotal)],
    ['Tax',      formatCurrency(record.tax_total)],
  ]
  totalsRows.forEach(([label, value]) => {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(9)
    doc.setTextColor(100, 100, 100)
    doc.text(label, PAGE_W - MARGIN - 200, y)
    doc.setTextColor(20, 20, 20)
    doc.text(value, PAGE_W - MARGIN, y, { align: 'right' })
    y += 16
  })
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(11)
  doc.text('Total', PAGE_W - MARGIN - 200, y)
  doc.text(formatCurrency(record.total), PAGE_W - MARGIN, y, { align: 'right' })
  y += 30

  // ── Notes ────────────────────────────────────────────────────────────────
  if (tpl.showNotes && record.notes) {
    if (y > PAGE_H - 80) { doc.addPage(); y = MARGIN }
    sectionHeading(doc, tpl, 'NOTES', MARGIN, y)
    y += 14
    doc.setFont('helvetica', 'normal')
    doc.setTextColor(20, 20, 20)
    doc.text(record.notes, MARGIN, y, { maxWidth: CONTENT_W })
  }

  // ── This record's own terms — own page(s), since this is usually several
  // paragraphs that would otherwise overflow off the page ──────────────────
  if (record.terms) {
    drawTermsPage(doc, record.terms, { marginX: MARGIN, pageW: PAGE_W, pageH: PAGE_H, styled: true })
  }

  // ── The company's standard T&Cs (+ banking details), unless an invoice's
  // own terms above already say the same ───────────────────────────────────
  const already = kind === 'invoice' ? termsAlreadyIn(record.terms, tpl) : { terms: false, banking: false }
  const addTerms = tpl.termsEnabled && !already.terms
  const addBanking = tpl.showBanking && !already.banking
  if (addTerms || addBanking) {
    drawStandardTermsPage(doc, addTerms ? tpl.termsText : '', { banking: addBanking })
  }

  drawFooters(doc, tpl, { marginX: MARGIN, pageW: PAGE_W, pageH: PAGE_H })
  return doc
}
