import { jsPDF } from 'jspdf'
import { loadBrandingImages, drawCompanyBlock, companyName } from '../../finance/utils/pdfHeader'
import { pdfText, safeFileName } from '../../policies/utils/signedPolicyPdf'
import { formatCheckDate } from '../vehicleChecklist'
import { ANNEXURE_TITLE, shortBy } from '../toolCheck'

// One tool check as a PDF, laid out like the printed sheet: letterhead,
// person and vehicle details, the tool table (expected / actual / checked / serial /
// notes), the "Checked by" signature, then the signed annexure.

const PAGE_W = 595.28
const PAGE_H = 841.89
const MX = 40
const TOP = 50
const BOTTOM = PAGE_H - 50
const CONTENT_W = PAGE_W - MX * 2

const INK = [25, 25, 25]
const MUTED = [110, 110, 110]
const RULE = [210, 210, 210]
const HEAD_FILL = [238, 238, 238]
const SHORT_FILL = [253, 232, 232]
const RED = [185, 28, 28]
const GREEN = [21, 128, 61]
const ANSWER_INK = [18, 48, 140]

// # | Product name | Expected | Actual | Checked | Serial number | Notes
const COLS = [
  { key: 'n', title: '#', w: 22, align: 'right' },
  { key: 'name', title: 'Product name', w: 148 },
  { key: 'expected', title: 'Expected', w: 50, align: 'center' },
  { key: 'actual', title: 'Actual', w: 44, align: 'center' },
  { key: 'checked', title: 'Checked', w: 52, align: 'center' },
  { key: 'serial', title: 'Serial number', w: 92 },
  { key: 'note', title: 'Notes', w: CONTENT_W - 22 - 148 - 50 - 44 - 52 - 92 },
]
const CELL_PAD = 4
const ROW_FONT = 8.5
const ROW_LH = 10.5

function when(ts) {
  if (!ts) return ''
  return new Date(ts).toLocaleString('en-ZA', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function imageFit(pdf, dataUrl, maxW, maxH) {
  try {
    const p = pdf.getImageProperties(dataUrl)
    const k = Math.min(maxW / p.width, maxH / p.height)
    return { w: p.width * k, h: p.height * k, format: /jpe?g/i.test(p.fileType) ? 'JPEG' : 'PNG' }
  } catch {
    return null
  }
}

export function buildToolCheckPdf(check, branding = null) {
  const pdf = new jsPDF({ unit: 'pt', format: 'a4', compress: true })
  let y = TOP

  const newPage = () => { pdf.addPage(); y = TOP }
  const ensure = h => { if (y + h > BOTTOM) { newPage(); return true } return false }

  // ── Letterhead ─────────────────────────────────────────────────
  let ly = y
  if (branding?.logo) {
    try { pdf.addImage(branding.logo.dataUrl, branding.logo.format, MX, y, 120, 40, 'logo', 'FAST'); ly = y + 50 } catch { /* text-only header */ }
  }
  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(17); pdf.setTextColor(...INK)
  pdf.text('TOOL & INVENTORY CHECK', MX, ly + 14)
  pdf.setFont('helvetica', 'normal'); pdf.setFontSize(9.5); pdf.setTextColor(...MUTED)
  pdf.text(pdfText(`${check.technician_name || ''} · ${formatCheckDate(check.check_date)}`), MX, ly + 28)
  const ry = drawCompanyBlock(pdf, { pageW: PAGE_W, marginX: MX, marginTop: y + 6 })
  y = Math.max(ly + 38, ry) + 6
  pdf.setDrawColor(...RULE); pdf.setLineWidth(0.8)
  pdf.line(MX, y, PAGE_W - MX, y)
  y += 16

  // ── Details ────────────────────────────────────────────────────
  const details = [
    ['Date', formatCheckDate(check.check_date)],
    ['Vehicle Reg', check.vehicle_registration || '—'],
    ['Assigned Technician', check.technician_name || '—'],
    ['Vehicle Code', check.vehicle_code || '—'],
  ]
  const half = CONTENT_W / 2
  details.forEach(([label, value], i) => {
    const x = MX + (i % 2) * half
    const rowY = y + Math.floor(i / 2) * 16
    pdf.setFont('helvetica', 'bold'); pdf.setFontSize(9); pdf.setTextColor(...MUTED)
    pdf.text(`${label}:`, x, rowY)
    pdf.setFont('helvetica', 'normal'); pdf.setTextColor(...INK)
    pdf.text(pdfText(value), x + 100, rowY)
  })
  y += 32

  const items = Array.isArray(check.items) ? check.items : []
  const short = items.filter(i => shortBy(i) > 0)
  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(10)
  pdf.setTextColor(...(short.length ? RED : GREEN))
  pdf.text(short.length
    ? `${short.length} of ${items.length} tools short (${check.missing_units ?? short.reduce((n, i) => n + shortBy(i), 0)} piece${(check.missing_units ?? 0) === 1 ? '' : 's'} missing)`
    : `All ${items.length} tools present`, MX, y)
  y += 14

  // ── Tool table ─────────────────────────────────────────────────
  const drawHeader = () => {
    pdf.setFillColor(...HEAD_FILL); pdf.setDrawColor(...RULE); pdf.setLineWidth(0.5)
    pdf.rect(MX, y, CONTENT_W, 16, 'FD')
    pdf.setFont('helvetica', 'bold'); pdf.setFontSize(8); pdf.setTextColor(...INK)
    let x = MX
    for (const c of COLS) {
      const tx = c.align === 'right' ? x + c.w - CELL_PAD : c.align === 'center' ? x + c.w / 2 : x + CELL_PAD
      pdf.text(c.title, tx, y + 11, { align: c.align || 'left' })
      x += c.w
    }
    y += 16
  }
  drawHeader()

  items.forEach((item, idx) => {
    const missing = shortBy(item)
    const cells = {
      n: String(idx + 1),
      name: pdfText(item.name),
      expected: String(item.expected ?? ''),
      actual: String(item.actual ?? ''),
      checked: missing ? `Short ${missing}` : 'Yes',
      serial: pdfText(item.serial || ''),
      note: pdfText(item.note || ''),
    }
    pdf.setFont('helvetica', 'normal'); pdf.setFontSize(ROW_FONT)
    const lines = Object.fromEntries(COLS.map(c => [c.key, pdf.splitTextToSize(cells[c.key], c.w - CELL_PAD * 2)]))
    const rowH = Math.max(...COLS.map(c => lines[c.key].length)) * ROW_LH + 6
    if (ensure(rowH)) drawHeader()

    if (missing) { pdf.setFillColor(...SHORT_FILL); pdf.rect(MX, y, CONTENT_W, rowH, 'F') }
    pdf.setDrawColor(...RULE); pdf.setLineWidth(0.5)
    let x = MX
    for (const c of COLS) {
      pdf.rect(x, y, c.w, rowH)
      const isChecked = c.key === 'checked'
      pdf.setFont('helvetica', isChecked ? 'bold' : 'normal')
      pdf.setTextColor(...(isChecked ? (missing ? RED : GREEN) : INK))
      lines[c.key].forEach((line, li) => {
        const tx = c.align === 'right' ? x + c.w - CELL_PAD : c.align === 'center' ? x + c.w / 2 : x + CELL_PAD
        pdf.text(line, tx, y + 11 + li * ROW_LH, { align: c.align || 'left' })
      })
      x += c.w
    }
    y += rowH
  })
  y += 18

  // ── Checked by ─────────────────────────────────────────────────
  ensure(90)
  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(10); pdf.setTextColor(...INK)
  pdf.text('Checked by:', MX, y)
  pdf.setFont('helvetica', 'normal')
  pdf.text(pdfText(check.checked_by_name || '—'), MX + 70, y)
  const adminSig = check.admin_signature && imageFit(pdf, check.admin_signature, 150, 45)
  if (adminSig) {
    try { pdf.addImage(check.admin_signature, adminSig.format, MX + 300, y - 30, adminSig.w, adminSig.h, 'adminsig', 'FAST') } catch { /* skip */ }
  }
  pdf.setDrawColor(...RULE); pdf.line(MX + 300, y + 18, MX + 470, y + 18)
  pdf.setFontSize(8); pdf.setTextColor(...MUTED)
  pdf.text('Signature', MX + 300, y + 28)
  pdf.text(pdfText(`Signed ${when(check.admin_signed_at)}`), MX, y + 14)
  y += 46

  // ── Annexure ───────────────────────────────────────────────────
  pdf.setFont('helvetica', 'normal'); pdf.setFontSize(9.5)
  const paras = String(check.annexure_text || '').split(/\n\s*\n/).map(p => pdf.splitTextToSize(pdfText(p.trim()), CONTENT_W - 20))
  const comments = pdf.splitTextToSize(pdfText(check.technician_comments || 'None.'), CONTENT_W - 20)
  const boxH = 30 + paras.reduce((n, p) => n + p.length * 12.5 + 6, 0) + 18 + comments.length * 12.5 + 110
  if (y + boxH > BOTTOM) newPage()

  const boxTop = y
  y += 18
  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(10.5); pdf.setTextColor(...INK)
  pdf.text(pdfText(ANNEXURE_TITLE).toUpperCase(), MX + 10, y)
  y += 16
  pdf.setFont('helvetica', 'normal'); pdf.setFontSize(9.5)
  for (const p of paras) {
    p.forEach(line => { pdf.text(line, MX + 10, y); y += 12.5 })
    y += 6
  }
  pdf.setFont('helvetica', 'bold'); pdf.text('Employee Comments / Explanation:', MX + 10, y); y += 13
  pdf.setFont('helvetica', 'normal'); pdf.setTextColor(...(check.technician_comments ? ANSWER_INK : MUTED))
  comments.forEach(line => { pdf.text(line, MX + 10, y); y += 12.5 })
  y += 12

  const signed = !!check.technician_signature
  pdf.setTextColor(...INK)
  pdf.setFont('helvetica', 'bold'); pdf.text('Technician Name:', MX + 10, y)
  pdf.setFont('helvetica', 'normal'); pdf.setTextColor(...ANSWER_INK); pdf.text(pdfText(check.technician_name || '—'), MX + 120, y)
  y += 16
  pdf.setTextColor(...INK); pdf.setFont('helvetica', 'bold'); pdf.text('Technician Signature:', MX + 10, y)
  const techSig = signed && imageFit(pdf, check.technician_signature, 160, 45)
  if (techSig) {
    try { pdf.addImage(check.technician_signature, techSig.format, MX + 120, y - 12, techSig.w, techSig.h, 'techsig', 'FAST') } catch { /* skip */ }
  } else {
    pdf.setFont('helvetica', 'bold'); pdf.setTextColor(...RED); pdf.text('NOT YET SIGNED', MX + 120, y)
  }
  y += 44
  pdf.setTextColor(...INK); pdf.setFont('helvetica', 'bold'); pdf.text('Date:', MX + 10, y)
  pdf.setFont('helvetica', 'normal'); pdf.setTextColor(...ANSWER_INK)
  pdf.text(signed
    ? pdfText(`${when(check.technician_signed_at)}${check.technician_signed_where === 'own_phone' ? ' (signed on own phone)' : check.technician_signed_where === 'in_person' ? ' (signed in person)' : ''}`)
    : '—', MX + 120, y)
  y += 14

  pdf.setDrawColor(...(signed ? GREEN : RED)); pdf.setLineWidth(1)
  pdf.rect(MX, boxTop, CONTENT_W, y - boxTop)

  // ── Footers ────────────────────────────────────────────────────
  const pages = pdf.getNumberOfPages()
  for (let p = 1; p <= pages; p++) {
    pdf.setPage(p)
    pdf.setDrawColor(...RULE); pdf.setLineWidth(0.6)
    pdf.line(MX, PAGE_H - 38, PAGE_W - MX, PAGE_H - 38)
    pdf.setFont('helvetica', 'normal'); pdf.setFontSize(7.5); pdf.setTextColor(...MUTED)
    pdf.text(pdfText(`Tool & inventory check · ${check.technician_name || ''} · ${formatCheckDate(check.check_date)}`), MX, PAGE_H - 26)
    pdf.text(`Page ${p} of ${pages}`, PAGE_W - MX, PAGE_H - 26, { align: 'right' })
  }

  pdf.setProperties({
    title: `Tool check ${check.technician_name || ''} ${check.check_date}`,
    subject: 'Tool & inventory check',
    author: companyName(),
    creator: companyName(),
  })
  return pdf
}

export function toolCheckFileName(check) {
  return `${safeFileName(`Tool check - ${check.technician_name || 'technician'} - ${check.check_date}`, 'Tool check')}.pdf`
}

export async function makeToolCheckPdf(check) {
  const branding = await loadBrandingImages().catch(() => null)
  return buildToolCheckPdf(check, branding)
}
