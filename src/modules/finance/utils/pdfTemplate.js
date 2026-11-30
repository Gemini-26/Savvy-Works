import { getSettings } from '../../settings/settingsStore'

// Every PDF builder reads its layout from General Settings › Document
// Templates through these helpers. The settings page's "Preview PDF" button
// renders with the unsaved draft by wrapping the build in withPdfSettings().

let override = null

export function pdfSettings() {
  return override ?? getSettings()
}

export async function withPdfSettings(settings, build) {
  override = settings
  try {
    return await build()
  } finally {
    override = null
  }
}

// kind: 'quote' | 'invoice' | 'purchaseOrder'
export function docTemplate(kind) {
  return pdfSettings().documents[kind]
}

export function hexToRgb(hex, fallback = [100, 100, 100]) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex ?? '').trim())
  if (!m) return fallback
  const n = parseInt(m[1], 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

// Footer text on every page and "Page x of y", as the template asks.
export function drawFooters(doc, tpl, { marginX, pageW, pageH }) {
  const pageCount = doc.internal.getNumberOfPages()
  const footer = String(tpl.footer ?? '').trim()
  if (!footer && !tpl.showPageNumbers) return
  for (let p = 1; p <= pageCount; p++) {
    doc.setPage(p)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8)
    doc.setTextColor(120, 120, 120)
    if (footer) {
      const width = pageW - marginX * 2 - (tpl.showPageNumbers ? 70 : 0)
      doc.text(doc.splitTextToSize(footer, width)[0], marginX, pageH - 25)
    }
    if (tpl.showPageNumbers) doc.text(`Page ${p} of ${pageCount}`, pageW - marginX, pageH - 25, { align: 'right' })
  }
}
