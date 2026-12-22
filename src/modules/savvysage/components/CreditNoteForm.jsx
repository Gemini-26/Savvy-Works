import { useState } from 'react'
import CustomerPicker from '../../../shared/components/CustomerPicker'
import { formatCurrency } from '../../../shared/utils/formatCurrency'
import { todayStr } from '../../../shared/utils/formatDate'
import { createCreditNote, fetchCreditable, fetchInvoiceForCredit, fetchInvoiceMoney } from '../service'
import { moneyMethods } from '../categories'
import { cents, fromCents, lineTotals } from '../utils/money'
import { useLoad } from '../useLoad'
import { ErrorBox, Field, FormModal, inputCls } from './ui'

async function loadInvoice(id) {
  const [invoice, money] = await Promise.all([fetchInvoiceForCredit(id), fetchInvoiceMoney(id)])
  const lines = [...invoice.invoice_items].sort((a, b) => a.sort_order - b.sort_order)
    .map(l => ({ description: l.description, max: Number(l.quantity), quantity: 0, unit_price: Number(l.unit_price), tax_rate: Number(l.tax_rate) }))
  return { ...money.balance, lines }
}

export default function CreditNoteForm({ invoiceId = null, onClose, onDone }) {
  const [customerId, setCustomerId] = useState('')
  const [picked, setPicked] = useState(invoiceId || '')
  const [edited, setEdited] = useState(null)
  const [form, setForm] = useState({ date: todayStr(), reason: '' })
  const [refund, setRefund] = useState({ on: false, method: 'EFT', reference: '' })
  const choices = useLoad(() => fetchCreditable(customerId), invoiceId ? null : customerId || null)
  const { data: inv, error, loading } = useLoad(() => loadInvoice(picked), picked || null)

  const lines = edited ?? inv?.lines ?? []
  const totals = lineTotals(lines)
  const left = inv ? fromCents(cents(inv.total) - cents(inv.credited)) : 0
  const refundable = inv ? fromCents(Math.max(cents(totals.total) - Math.max(cents(inv.balance), 0), 0)) : 0
  const setLine = (i, k, v) => setEdited(lines.map((l, j) => (j === i ? { ...l, [k]: v } : l)))

  async function submit() {
    const used = lines.filter(l => Number(l.quantity) > 0)
      .map(l => ({ description: l.description, quantity: Number(l.quantity), unit_price: Number(l.unit_price), tax_rate: Number(l.tax_rate) }))
    if (!used.length) throw new Error('Enter the quantity to credit on at least one line.')
    await createCreditNote({ invoice_id: picked, ...form, lines: used, refund: refund.on && refundable > 0 ? { method: refund.method, reference: refund.reference } : null })
    onDone()
  }

  return (
    <FormModal wide title={`Credit note${inv ? ` for ${inv.invoice_ref}` : ''}`} submitLabel={`Credit ${formatCurrency(totals.total)}`} onClose={onClose} onSubmit={submit}
      disabled={!inv || totals.total <= 0 || cents(totals.total) - cents(left) > 1}>
      {!invoiceId && (
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Customer"><CustomerPicker required value={customerId} onChange={v => { setCustomerId(v); setPicked(''); setEdited(null) }} /></Field>
          <Field label="Invoice"><select required value={picked} onChange={e => { setPicked(e.target.value); setEdited(null) }} className={inputCls} disabled={!customerId}>
            <option value="">{choices.loading ? 'Loading…' : choices.data?.length === 0 ? 'No invoices to credit' : 'Select invoice'}</option>
            {choices.data?.map(c => <option key={c.invoice_id} value={c.invoice_id}>{c.invoice_ref} · {formatCurrency(c.total)}</option>)}
          </select></Field>
        </div>
      )}
      <ErrorBox>{error || choices.error}</ErrorBox>
      {loading && <p className="text-sm text-gray-400">Loading invoice…</p>}
      {inv && (
        <>
          <div className="flex items-center justify-between gap-3 flex-wrap text-sm text-gray-600">
            <span>Invoice {formatCurrency(inv.total)}, paid {formatCurrency(inv.paid)}, still open to credit {formatCurrency(left)}</span>
            <button type="button" onClick={() => setEdited(inv.lines.map(l => ({ ...l, quantity: l.max })))} className="text-blue-600 font-medium hover:underline">Credit the whole invoice</button>
          </div>
          <div className="border border-gray-200 rounded-lg overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-xs text-gray-400 bg-gray-50">
                <th className="text-left px-3 py-2">Line</th><th className="text-right px-3 py-2 w-32">Qty to credit</th>
                <th className="text-right px-3 py-2 w-32">Price excl. VAT</th><th className="text-right px-3 py-2">VAT</th>
              </tr></thead>
              <tbody>{lines.map((l, i) => (
                <tr key={i} className="border-t border-gray-100">
                  <td className="px-3 py-1.5">{l.description} <span className="text-gray-400">(invoiced {l.max})</span></td>
                  <td className="px-3 py-1.5"><input type="number" step="any" min="0" max={l.max} value={l.quantity} onChange={e => setLine(i, 'quantity', e.target.value)} className={`${inputCls} text-right py-1`} aria-label={`Quantity to credit: ${l.description}`} /></td>
                  <td className="px-3 py-1.5"><input type="number" step="0.01" min="0" max={l.unit_price} value={l.unit_price} onChange={e => setLine(i, 'unit_price', e.target.value)} className={`${inputCls} text-right py-1`} aria-label={`Price: ${l.description}`} /></td>
                  <td className="px-3 py-1.5 text-right text-gray-500">{l.tax_rate}%</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <p className="text-right text-sm text-gray-600">Excl. VAT {formatCurrency(totals.subtotal)} · VAT {formatCurrency(totals.tax_total)} · <span className="font-bold text-gray-900">Total {formatCurrency(totals.total)}</span></p>
          <div className="grid sm:grid-cols-3 gap-3">
            <Field label="Date"><input type="date" required min={inv.issue_date} max={todayStr()} value={form.date} onChange={e => setForm({ ...form, date: e.target.value })} className={inputCls} /></Field>
            <div className="sm:col-span-2"><Field label="Reason"><input required value={form.reason} onChange={e => setForm({ ...form, reason: e.target.value })} className={inputCls} placeholder="e.g. Material returned" /></Field></div>
          </div>
          {refundable > 0 && (
            <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 space-y-2">
              <label className="flex items-start gap-2 text-sm text-amber-900">
                <input type="checkbox" checked={refund.on} onChange={e => setRefund({ ...refund, on: e.target.checked })} className="mt-1" />
                <span>{formatCurrency(refundable)} of this was already paid. Tick if you have paid it back to the customer; otherwise it stays on their account as credit.</span>
              </label>
              {refund.on && (
                <div className="grid sm:grid-cols-2 gap-3">
                  <Field label="How it was paid back"><select value={refund.method} onChange={e => setRefund({ ...refund, method: e.target.value })} className={inputCls}>{[...new Set(['EFT', ...moneyMethods()])].map(m => <option key={m}>{m}</option>)}</select></Field>
                  <Field label="Bank reference"><input value={refund.reference} onChange={e => setRefund({ ...refund, reference: e.target.value })} className={inputCls} /></Field>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </FormModal>
  )
}
