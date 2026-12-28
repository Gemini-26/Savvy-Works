import { useRef, useState } from 'react'
import { Eye, Heading1, Underline, AlertCircle, RotateCcw, Copy, FileText, Receipt, ShoppingCart } from 'lucide-react'
import { DOCUMENT_DEFAULTS, DOCUMENT_LABELS } from '../documentDefaults'
import { parseTermsMarkup } from '../../finance/utils/standardTermsPage'
import { FieldRow, Group, SettingsField, Switch, inputCls } from './SettingsControls'

const KINDS = [
  ['quote', FileText],
  ['invoice', Receipt],
  ['purchaseOrder', ShoppingCart],
]

// Made-up records for "Preview PDF" — nothing is read from or saved to the database.
const SAMPLE_ITEMS = [
  { description: 'Call-out fee', quantity: 1, unit: 'each', unit_price: 650, tax_rate: 15 },
  { description: 'Replace 150L geyser element and thermostat', quantity: 1, unit: 'each', unit_price: 1450, tax_rate: 15 },
  { description: 'Labour', quantity: 2, unit: 'hour', unit_price: 480, tax_rate: 15 },
]
const sampleTotals = () => {
  const subtotal = SAMPLE_ITEMS.reduce((s, it) => s + it.quantity * it.unit_price, 0)
  const tax_total = subtotal * 0.15
  return { subtotal, tax_total, total: subtotal + tax_total }
}
const today = () => new Date().toISOString().slice(0, 10)
const sampleRecord = {
  ...sampleTotals(),
  title: 'Geyser repair (sample)',
  status: 'draft',
  issue_date: today(),
  valid_until: today(),
  due_date: today(),
  notes: 'This is a sample document generated from the template settings.',
  terms: '',
  customers: { customer_name: 'Sample Customer' },
  site_address: '1 Example Street',
  site_city: 'Boksburg',
  site_postcode: '1459',
}

async function previewPdf(kind, draft) {
  // Open the tab before any await so the browser doesn't block it as a popup.
  const tab = window.open('', '_blank')
  const { withPdfSettings } = await import('../../finance/utils/pdfTemplate')
  let doc
  try {
    await withPdfSettings(draft, async () => {
    if (kind === 'quote') {
      const { buildQuotePdf } = await import('../../quotes/utils/quotePdf')
      doc = await buildQuotePdf({ ...sampleRecord, quote_ref: 'Q-SAMPLE' }, SAMPLE_ITEMS)
    } else if (kind === 'invoice') {
      const { buildInvoicePdf } = await import('../../finance/utils/invoicePdf')
      doc = await buildInvoicePdf({ ...sampleRecord, invoice_ref: 'INV-SAMPLE' }, SAMPLE_ITEMS, [
        { technician_name: 'Sample Technician', scheduled_start: new Date().toISOString(), actual_start: new Date().toISOString(), actual_end: new Date().toISOString() },
      ])
    } else {
      const { buildPurchaseOrderPdf } = await import('../../finance/utils/purchaseOrderPdf')
      doc = await buildPurchaseOrderPdf({ ...sampleRecord, po_ref: 'PO-SAMPLE', supplier_name: 'Sample Supplier', supplier_contact_name: 'Sam Supplier', supplier_address: '12 Supply Road\nAnderbolt', supplier_city: 'Boksburg', supplier_postcode: '1459', reference: 'SUP-123' }, SAMPLE_ITEMS)
    }
    })
  } catch (err) {
    tab?.close()
    throw err
  }
  if (tab) tab.location.href = doc.output('bloburl')
}

function TermsPreview({ text, banking }) {
  const blocks = parseTermsMarkup(text)
  const bank = banking ? banking.split(/\r?\n/).filter(l => l.trim()) : []
  if (!blocks.some(b => b.type !== 'space') && bank.length === 0) {
    return <p className="text-xs text-gray-400 italic">Nothing to show yet.</p>
  }
  return (
    <div className="space-y-2 text-[11px] leading-snug text-gray-800">
      {blocks.map((b, i) => {
        if (b.type === 'space') return null
        if (b.type === 'heading') return <p key={i} className={`font-bold text-xs ${b.underline ? 'underline' : ''}`}>{b.text}</p>
        return <p key={i} className={b.red ? 'text-red-700' : ''}>{b.text}</p>
      })}
      {bank.length > 0 && (
        <div className="pt-1">
          <p className="font-bold text-xs underline">BANKING DETAILS</p>
          {bank.map((l, i) => <p key={i} className="underline">{l}</p>)}
        </div>
      )}
    </div>
  )
}

function TermsEditor({ value, onChange, disabled }) {
  const ref = useRef(null)

  // Puts the marker at the start of the line the cursor is on (or swaps it).
  function mark(prefix) {
    const el = ref.current
    if (!el) return
    const start = el.selectionStart
    const lineStart = value.lastIndexOf('\n', start - 1) + 1
    const lineEnd = value.indexOf('\n', start) === -1 ? value.length : value.indexOf('\n', start)
    const line = value.slice(lineStart, lineEnd).replace(/^(## |# |! )/, '')
    const next = value.slice(0, lineStart) + prefix + line + value.slice(lineEnd)
    onChange(next)
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(lineStart + prefix.length + line.length, lineStart + prefix.length + line.length) })
  }

  const tool = 'inline-flex items-center gap-1 px-2 py-1 rounded border border-gray-300 bg-white text-xs text-gray-700 hover:bg-gray-50 disabled:opacity-50'
  return (
    <div className="w-full space-y-1.5">
      <div className="flex flex-wrap gap-1.5">
        <button type="button" className={tool} disabled={disabled} onClick={() => mark('# ')}><Heading1 size={13} /> Heading</button>
        <button type="button" className={tool} disabled={disabled} onClick={() => mark('## ')}><Underline size={13} /> Underlined heading</button>
        <button type="button" className={tool} disabled={disabled} onClick={() => mark('! ')}><AlertCircle size={13} className="text-red-600" /> Red paragraph</button>
        <button type="button" className={tool} disabled={disabled} onClick={() => mark('')}>Plain</button>
      </div>
      <textarea ref={ref} rows={14} value={value} disabled={disabled} onChange={e => onChange(e.target.value)}
        className={`${inputCls} font-mono text-xs leading-relaxed`} spellCheck />
      <p className="text-[11px] text-gray-500">
        One paragraph per line. Start a line with <code># </code> for a heading, <code>## </code> for an underlined heading,
        or <code>! </code> for red text.
      </p>
    </div>
  )
}

export default function TemplatesPanel({ draft, onChange, readOnly }) {
  const [kind, setKind] = useState('quote')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const tpl = draft.documents[kind]
  const base = `documents.${kind}`
  const field = (key, label, type, extra = {}) => ({ key: `${base}.${key}`, label, type, ...extra })
  const F = f => <SettingsField key={f.key} field={f} draft={draft} onChange={onChange} readOnly={readOnly} />
  const label = DOCUMENT_LABELS[kind]

  async function preview() {
    setBusy(true)
    setError(null)
    try { await previewPdf(kind, draft) } catch (e) { setError(e.message || 'Could not build the preview.') } finally { setBusy(false) }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-gray-300 overflow-hidden bg-white">
          {KINDS.map(([k, Icon]) => (
            <button key={k} type="button" onClick={() => setKind(k)}
              className={`flex items-center gap-1.5 px-3.5 py-2 text-sm border-l border-gray-300 first:border-l-0 transition-colors
                ${k === kind ? 'bg-blue-600 text-white font-semibold' : 'text-gray-600 hover:bg-gray-50'}`}>
              <Icon size={15} /> {DOCUMENT_LABELS[k]}
            </button>
          ))}
        </div>
        <button type="button" onClick={preview} disabled={busy}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-sm font-semibold bg-gray-800 text-white hover:bg-gray-900 disabled:opacity-50">
          <Eye size={15} /> {busy ? 'Building…' : `Preview ${label} PDF`}
        </button>
      </div>
      <p className="text-xs text-gray-500 -mt-2">The preview uses sample data and the settings on this page, including changes you haven’t saved yet.</p>
      {error && <p className="text-sm text-red-600">{error}</p>}

      <Group title={`${label} — page layout`}>
        {F(field('title', 'Document title', 'text', { help: kind === 'purchaseOrder' ? 'Printed as “<title> - PO number”.' : 'The large heading under the logo.' }))}
        {kind !== 'purchaseOrder' && F(field('partyHeading', 'Customer heading', 'text', { help: 'Above the customer’s name and address. Leave empty to hide the heading.' }))}
        {kind !== 'purchaseOrder' && F(field('detailsHeading', 'Details heading', 'text'))}
        {F(field('showLogo', 'Company logo', 'toggle'))}
        {F(field('showBadges', 'B-BBEE and IOPSA badges', 'toggle'))}
        {F(field('showStatus', 'Show the status', 'toggle', { help: 'e.g. DRAFT / PAID on the document.' }))}
        {F(field('showTaxColumn', 'Tax % column', 'toggle', { help: 'The tax total under the table is always shown.' }))}
        {kind === 'invoice' && F(field('showTechnicians', 'Technicians who did the work', 'toggle', { help: 'Names with their start and finish times.' }))}
        {F(field('showNotes', 'Notes', 'toggle', { help: 'The Notes box of each record.' }))}
        {F(field('tableFill', 'Table header colour', 'color'))}
        {F(field('headingColor', 'Heading text colour', 'color'))}
        {F(field('footer', 'Footer text', 'text', { help: 'Small print at the bottom of every page, e.g. “Thank you for your business”.' }))}
        {F(field('showPageNumbers', 'Page numbers', 'toggle'))}
      </Group>

      <Group title={`New ${label.toLowerCase()} defaults`}>
        {F(field('defaultNotes', 'Pre-filled notes', 'textarea', { rows: 3, help: `Put into the Notes box of every new ${label.toLowerCase()}. It can still be changed per record.` }))}
        {kind !== 'purchaseOrder' && F(field('defaultTerms', 'Pre-filled terms', 'textarea', { rows: 10, help: `Put into the Terms box of every new ${label.toLowerCase()}${kind === 'invoice' ? '. While they are there, the standard T’s & C’s page below is left out of the PDF so nothing prints twice.' : ' — for job-specific terms. Your standard T’s & C’s below are added automatically.'}` }))}
      </Group>

      <Group
        title="Standard T’s & C’s"
        aside={(
          <div className="flex gap-1.5">
            {kind !== 'invoice' && (
              <button type="button" disabled={readOnly}
                onClick={() => onChange(`${base}.termsText`, draft.documents.invoice.termsText)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-gray-300 bg-white text-[11px] text-gray-600 hover:bg-gray-50 disabled:opacity-50">
                <Copy size={12} /> Copy from invoice
              </button>
            )}
            <button type="button" disabled={readOnly}
              onClick={() => onChange(`${base}.termsText`, DOCUMENT_DEFAULTS[kind].termsText)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-gray-300 bg-white text-[11px] text-gray-600 hover:bg-gray-50 disabled:opacity-50">
              <RotateCcw size={12} /> Original text
            </button>
          </div>
        )}
      >
        <FieldRow label={`Add T’s & C’s page to every ${label.toLowerCase()}`} help="Printed on its own last page(s).">
          <Switch checked={tpl.termsEnabled} disabled={readOnly} label="Add T&Cs page" onChange={v => onChange(`${base}.termsEnabled`, v)} />
        </FieldRow>
        <div className={`grid gap-4 lg:grid-cols-2 px-5 py-4 border-t border-gray-100 ${tpl.termsEnabled ? '' : 'opacity-60'}`}>
          <TermsEditor value={tpl.termsText} disabled={readOnly} onChange={v => onChange(`${base}.termsText`, v)} />
          <div>
            <div className="text-[11px] font-bold uppercase tracking-widest text-gray-400 mb-1.5">How it will look</div>
            <div className="rounded-md border border-gray-200 bg-white p-4 max-h-[340px] overflow-y-auto shadow-inner">
              <TermsPreview text={tpl.termsEnabled ? tpl.termsText : ''} banking={tpl.showBanking ? draft.company.banking : ''} />
            </div>
          </div>
        </div>
        <FieldRow label="Banking details" help="Added under the T’s & C’s.">
          <Switch checked={tpl.showBanking} disabled={readOnly} label="Show banking details" onChange={v => onChange(`${base}.showBanking`, v)} />
        </FieldRow>
        {F({ key: 'company.banking', label: 'Banking details text', type: 'textarea', rows: 4, help: 'One line per row. Shared by every document type.' })}
      </Group>
    </div>
  )
}
