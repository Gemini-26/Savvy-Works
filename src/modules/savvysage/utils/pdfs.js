import { jsPDF } from 'jspdf'
import { formatCurrency as currency } from '../../../shared/utils/formatCurrency'
import { formatDate } from '../../../shared/utils/formatDate'
import { loadBrandingImages, drawPdfHeader, drawTextLines, sectionHeading } from '../../finance/utils/pdfHeader'
import { docTemplate, drawFooters, hexToRgb, pdfSettings } from '../../finance/utils/pdfTemplate'
import { cents, fromCents } from './money'

const M = 40, W = 595.28, H = 841.89
// jsPDF measures the non-breaking space in "R 1 150,00" wrongly, which pushes
// right-aligned amounts off the edge. Plain spaces line up.
const formatCurrency = v => currency(v).replace(/[\u00a0\u202f]/g, ' ')

async function start(title, ref) {
  const tpl = { ...docTemplate('invoice'), showPageNumbers: true }
  const doc = new jsPDF({ unit: 'pt', format: 'a4' })
  const y = drawPdfHeader(doc, await loadBrandingImages(), { title, ref, marginX: M, pageW: W, marginTop: M, tpl })
  return { doc, tpl, y }
}

function customerLines(c) {
  return [c.customer_name, c.address, [c.city, c.county].filter(Boolean).join(', '), c.postcode, (c.vat_no || c.vat_number) && `VAT No: ${c.vat_no || c.vat_number}`]
}

// cols: [{ label, x, right?, width? }]; rows: string[][]
function table(doc, tpl, y, cols, rows) {
  const head = () => {
    doc.setFillColor(...hexToRgb(tpl.tableFill, [245, 245, 245]))
    doc.rect(M, y, W - M * 2, 20, 'F')
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(...hexToRgb(tpl.headingColor))
    cols.forEach(c => doc.text(c.label, c.x, y + 13, c.right ? { align: 'right' } : undefined))
    y += 20
  }
  head()
  rows.forEach(r => {
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9)
    const cells = r.map((t, i) => (cols[i].width ? doc.splitTextToSize(String(t ?? ''), cols[i].width) : [String(t ?? '')]))
    const h = Math.max(...cells.map(c => c.length)) * 11 + 7
    if (y + h > H - 60) { doc.addPage(); y = M; head(); doc.setFont('helvetica', 'normal'); doc.setFontSize(9) }
    doc.setTextColor(20, 20, 20)
    cells.forEach((c, i) => doc.text(c, cols[i].x, y + 13, cols[i].right ? { align: 'right' } : undefined))
    doc.setDrawColor(238, 238, 238); doc.line(M, y + h, W - M, y + h)
    y += h
  })
  return y
}

export async function buildStatementPdf({ customer, statement, aged, from, to }) {
  const { doc, tpl, y: top } = await start('Statement', `${formatDate(from)} to ${formatDate(to)}`)
  let y = top
  sectionHeading(doc, tpl, 'TO', M, y)
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(20, 20, 20)
  const endY = drawTextLines(doc, customerLines(customer), { x: M, y: y + 14, width: 260 })
  doc.setFont('helvetica', 'bold'); doc.setFontSize(10)
  const closing = Number(statement.closing)
  doc.text(closing < 0 ? 'In credit' : 'Amount due', W - M, y, { align: 'right' })
  doc.setFontSize(18); doc.text(formatCurrency(Math.abs(closing)), W - M, y + 22, { align: 'right' })
  y = Math.max(endY, y + 40) + 14

  // Running balance in cents, so it always lands exactly on the closing balance.
  const running = statement.lines.reduce((out, l) => [...out, (out.at(-1) ?? cents(statement.opening)) + cents(l.amount)], [])
  const rows = [['', 'Balance brought forward', '', '', '', formatCurrency(statement.opening)],
    ...statement.lines.map((l, i) => [formatDate(l.date), l.type, [l.ref, l.type === 'Invoice' || l.type.startsWith('Opening') ? l.detail : null].filter(Boolean).join(' · '),
      l.amount > 0 ? formatCurrency(l.amount) : '', l.amount < 0 ? formatCurrency(-l.amount) : '', formatCurrency(fromCents(running[i]))])]
  y = table(doc, tpl, y, [
    { label: 'DATE', x: M + 4 }, { label: 'TYPE', x: M + 72, width: 90 }, { label: 'DETAILS', x: M + 166, width: 130 },
    { label: 'CHARGED', x: M + 372, right: true }, { label: 'PAID / CREDIT', x: M + 444, right: true }, { label: 'BALANCE', x: W - M - 4, right: true },
  ], rows) + 24

  const bank = String(pdfSettings().company.banking || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean)
  if (y + 60 + bank.length * 13 > H - 50) { doc.addPage(); y = M }
  if (aged) {
    const boxes = [['0–30 days', aged.d0], ['31–60 days', aged.d30], ['61–90 days', aged.d60], ['Over 90 days', aged.d90], ['Unallocated', aged.unapplied], ['Total', aged.total]]
    const bw = (W - M * 2) / boxes.length
    boxes.forEach(([label, v], i) => {
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(100, 100, 100)
      doc.text(label, M + bw * (i + 1) - 6, y, { align: 'right' })
      doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(20, 20, 20)
      doc.text(formatCurrency(v), M + bw * (i + 1) - 6, y + 14, { align: 'right' })
    })
    y += 40
  }
  if (closing > 0 && bank.length) {
    sectionHeading(doc, tpl, 'PLEASE PAY INTO', M, y)
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(20, 20, 20)
    drawTextLines(doc, bank, { x: M, y: y + 14, width: W - M * 2, lineHeight: 13 })
  }
  drawFooters(doc, tpl, { marginX: M, pageW: W, pageH: H })
  return doc
}

export async function buildCreditNotePdf({ note, customer, invoiceRef }) {
  const { doc, tpl, y: top } = await start('Tax Credit Note', note.number)
  let y = top
  sectionHeading(doc, tpl, 'CREDIT TO', M, y)
  sectionHeading(doc, tpl, 'DETAILS', W / 2, y)
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(20, 20, 20)
  const a = drawTextLines(doc, customerLines(customer), { x: M, y: y + 14, width: 230 })
  const b = drawTextLines(doc, [`Date: ${formatDate(note.date)}`, `For invoice: ${invoiceRef}`, `Reason: ${note.reason}`, note.voided_at && 'VOID - this credit note was cancelled'], { x: W / 2, y: y + 14, width: 250 })
  y = Math.max(a, b) + 14
  y = table(doc, tpl, y, [
    { label: 'DESCRIPTION', x: M + 4, width: 230 }, { label: 'QTY', x: M + 290, right: true }, { label: 'PRICE', x: M + 375, right: true },
    { label: 'VAT', x: M + 415, right: true }, { label: 'TOTAL EXCL. VAT', x: W - M - 4, right: true },
  ], note.lines.map(l => [l.description, l.quantity, formatCurrency(l.unit_price), `${l.tax_rate}%`, formatCurrency(l.quantity * l.unit_price)])) + 20
  if (y > H - 110) { doc.addPage(); y = M }
  ;[['Subtotal', note.subtotal], ['VAT', note.tax_total], ['Total credit', note.total]].forEach(([label, v], i) => {
    doc.setFont('helvetica', i === 2 ? 'bold' : 'normal'); doc.setFontSize(i === 2 ? 11 : 9)
    doc.text(label, W - M - 200, y); doc.text(formatCurrency(v), W - M, y, { align: 'right' }); y += 17
  })
  drawFooters(doc, tpl, { marginX: M, pageW: W, pageH: H })
  return doc
}
