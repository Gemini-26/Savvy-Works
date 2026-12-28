import { pdfSettings } from './pdfTemplate'
import { INVOICE_DEFAULT_TERMS } from '../../settings/documentDefaults'

const MARGIN = 40
const PAGE_W = 595.28  // A4 pt
const PAGE_H = 841.89  // A4 pt
const CONTENT_W = PAGE_W - MARGIN * 2

const BLACK = [20, 20, 20]
const RED   = [190, 20, 20]

// Parses the T&Cs markup from General Settings › Document Templates into
// blocks (see documentDefaults.js for the syntax). Shared with the live
// preview on the settings page so both read the text the same way.
export function parseTermsMarkup(text) {
  return String(text ?? '').replace(/\r\n/g, '\n').split('\n').map(raw => {
    const line = raw.trimEnd()
    if (!line.trim()) return { type: 'space' }
    if (line.startsWith('## ')) return { type: 'heading', underline: true, text: line.slice(3).trim() }
    if (line.startsWith('# ')) return { type: 'heading', text: line.slice(2).trim() }
    if (line.startsWith('! ')) return { type: 'paragraph', red: true, text: line.slice(2).trim() }
    return { type: 'paragraph', text: line.trim() }
  })
}

// Whether a record's own Terms box already carries the company terms and/or the
// banking details, so the standard page doesn't print them a second time. Any
// one long paragraph in common counts, so an edited copy is still recognised.
export function termsAlreadyIn(recordTerms, tpl) {
  const flat = str => String(str ?? '').replace(/\s+/g, ' ').trim()
  const own = flat(recordTerms)
  const paragraphs = [tpl.defaultTerms, tpl.termsText, INVOICE_DEFAULT_TERMS]
    .flatMap(text => parseTermsMarkup(text))
    .map(b => flat(b.text))
    .filter(p => p.length > 80)
  const bank = flat(pdfSettings().company.banking)
  return {
    terms: paragraphs.some(p => own.includes(p)),
    banking: Boolean(bank) && own.includes(bank),
  }
}

// The company's standard T's & C's (and, if switched on, banking details) on
// their own last page(s) — the same on every document of a type, unlike the
// per-record "Terms" box, which stays free text for job-specific notes.
export function drawStandardTermsPage(doc, text, { banking = false } = {}) {
  const blocks = parseTermsMarkup(text).filter((b, i, all) => b.type !== 'space' || (i > 0 && all[i - 1].type !== 'space'))
  const bankLines = banking
    ? String(pdfSettings().company.banking || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean)
    : []
  if (!blocks.some(b => b.type !== 'space') && bankLines.length === 0) return

  doc.addPage()
  let y = MARGIN
  const ensureRoom = () => { if (y > PAGE_H - MARGIN) { doc.addPage(); y = MARGIN } }

  function paragraph(str, { color = BLACK, size = 8.5, gap = 14 } = {}) {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(size)
    doc.setTextColor(...color)
    doc.splitTextToSize(str, CONTENT_W).forEach(line => {
      ensureRoom()
      doc.text(line, MARGIN, y)
      y += size + 2.5
    })
    y += gap
  }

  function heading(str, { size = 10.5, underline = false, gap = 8 } = {}) {
    ensureRoom()
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(size)
    doc.setTextColor(...BLACK)
    doc.splitTextToSize(str, CONTENT_W).forEach(line => {
      doc.text(line, MARGIN, y)
      if (underline) {
        doc.setDrawColor(...BLACK)
        doc.line(MARGIN, y + 2, MARGIN + doc.getTextWidth(line), y + 2)
      }
      y += size + gap
    })
  }

  blocks.forEach(b => {
    if (b.type === 'heading') heading(b.text, { underline: b.underline })
    else if (b.type === 'paragraph') paragraph(b.text, { color: b.red ? RED : BLACK })
    // A blank line between paragraphs is already covered by the paragraph gap.
  })

  if (bankLines.length) {
    y += 4
    heading('BANKING DETAILS', { underline: true, gap: 10 })
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(9.5)
    doc.setTextColor(...BLACK)
    bankLines.forEach(line => {
      ensureRoom()
      doc.text(line, MARGIN, y)
      doc.line(MARGIN, y + 2, MARGIN + doc.getTextWidth(line), y + 2)
      y += 14
    })
  }
}
