import { useState } from 'react'
import { useSuppliers } from '../../../shared/hooks/useSuppliers'
import { createSupplier } from '../../finance/services/supplierService'
import { defaultVatRate } from '../../../shared/constants/settingsLists'
import { formatCurrency } from '../../../shared/utils/formatCurrency'
import { todayStr } from '../../../shared/utils/formatDate'
import { addBill, addExpense, fetchOpenBills } from '../service'
import { COST_CATEGORIES, moneyMethods } from '../categories'
import { cents, fromCents, vatInside } from '../utils/money'
import { useLoad } from '../useLoad'
import { Field, FormModal, inputCls } from './ui'

const TITLES = { bill: 'Add supplier invoice', credit: 'Add supplier credit', expense: 'Add expense' }

// kind: 'bill' (pay later), 'credit' (supplier gave money back) or 'expense' (already paid).
export default function CostForm({ kind, onClose, onDone }) {
  const expense = kind === 'expense'
  const { suppliers, reload } = useSuppliers()
  const [f, setF] = useState({ date: todayStr(), due_date: '', supplier_id: '', credits_bill_id: '', bill_number: '', paid_to: '', category: '', description: '', method: 'Card', reference: '', total: '' })
  const [hasVat, setHasVat] = useState(true)
  const [vat, setVat] = useState(null)
  const [newSupplier, setNewSupplier] = useState(null)
  const set = (k, v) => setF(x => ({ ...x, [k]: v }))
  const open = useLoad(() => fetchOpenBills(f.supplier_id), kind === 'credit' && f.supplier_id ? f.supplier_id : null)
  const tax = hasVat ? fromCents(cents(vat ?? vatInside(f.total, defaultVatRate()))) : 0
  const net = fromCents(cents(f.total) - cents(tax))

  async function saveSupplier() {
    if (!newSupplier.trim()) return
    const s = await createSupplier({ name: newSupplier.trim() })
    await reload()
    set('supplier_id', s.id)
    setNewSupplier(null)
  }

  async function submit() {
    if (net < 0) throw new Error('The VAT cannot be more than the total.')
    if (newSupplier !== null) throw new Error('Save the new supplier first.')
    const shared = { date: f.date, category: f.category.trim(), description: f.description || null, subtotal: net, tax_total: tax, total: fromCents(cents(f.total)) }
    if (expense) await addExpense({ ...shared, paid_to: f.paid_to.trim(), method: f.method, reference: f.reference || null })
    else await addBill({ ...shared, kind, supplier_id: f.supplier_id, bill_number: f.bill_number.trim(), due_date: kind === 'bill' ? f.due_date || null : null, credits_bill_id: f.credits_bill_id || null })
    onDone()
  }

  return (
    <FormModal title={TITLES[kind]} onClose={onClose} onSubmit={submit}>
      {expense ? (
        <Field label="Paid to"><input required autoFocus value={f.paid_to} onChange={e => set('paid_to', e.target.value)} className={inputCls} placeholder="e.g. Engen garage" /></Field>
      ) : newSupplier !== null ? (
        <div className="flex gap-2 items-end">
          <div className="flex-1"><Field label="New supplier name"><input autoFocus value={newSupplier} onChange={e => setNewSupplier(e.target.value)} className={inputCls} /></Field></div>
          <button type="button" onClick={saveSupplier} className="px-3 py-2 rounded bg-blue-600 text-white text-sm font-semibold">Add</button>
          <button type="button" onClick={() => setNewSupplier(null)} className="px-3 py-2 rounded border border-gray-300 text-sm">Cancel</button>
        </div>
      ) : (
        <div className="flex gap-2 items-end">
          <div className="flex-1"><Field label="Supplier"><select required value={f.supplier_id} onChange={e => setF(x => ({ ...x, supplier_id: e.target.value, credits_bill_id: '' }))} className={inputCls}>
            <option value="">Select supplier</option>{suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select></Field></div>
          <button type="button" onClick={() => setNewSupplier('')} title="New supplier" aria-label="New supplier" className="w-10 h-[38px] rounded border border-gray-300 text-gray-600 hover:bg-gray-50">+</button>
        </div>
      )}
      <div className="grid sm:grid-cols-2 gap-3">
        {!expense && <Field label={kind === 'credit' ? 'Their credit note number' : 'Their invoice number'}><input required value={f.bill_number} onChange={e => set('bill_number', e.target.value)} className={inputCls} /></Field>}
        <Field label="Date"><input type="date" required max={todayStr()} value={f.date} onChange={e => set('date', e.target.value)} className={inputCls} /></Field>
        {kind === 'bill' && <Field label="Pay by (optional)"><input type="date" min={f.date} value={f.due_date} onChange={e => set('due_date', e.target.value)} className={inputCls} /></Field>}
        {kind === 'credit' && <Field label="Which invoice is it for? (optional)"><select value={f.credits_bill_id} onChange={e => set('credits_bill_id', e.target.value)} className={inputCls}>
          <option value="">Leave on the account</option>{open.data?.map(b => <option key={b.id} value={b.id}>{b.bill_number} · {formatCurrency(b.balance)} owing</option>)}
        </select></Field>}
        <Field label="Category"><input required list="ss-categories" value={f.category} onChange={e => set('category', e.target.value)} className={inputCls} placeholder="Pick or type" /></Field>
        {expense && <Field label="How it was paid"><select value={f.method} onChange={e => set('method', e.target.value)} className={inputCls}>{moneyMethods().map(m => <option key={m}>{m}</option>)}</select></Field>}
        {expense && <Field label="Slip number (optional)"><input value={f.reference} onChange={e => set('reference', e.target.value)} className={inputCls} /></Field>}
      </div>
      <datalist id="ss-categories">{COST_CATEGORIES.map(c => <option key={c} value={c} />)}</datalist>
      <Field label="What was it for? (optional)"><input value={f.description} onChange={e => set('description', e.target.value)} className={inputCls} /></Field>
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="Total including VAT (R)"><input type="number" step="0.01" min="0.01" required value={f.total} onChange={e => { set('total', e.target.value); setVat(null) }} className={inputCls} /></Field>
        <Field label="VAT you can claim (R)" hint={`Excl. VAT: ${formatCurrency(net)}`}><input type="number" step="0.01" min="0" disabled={!hasVat} value={hasVat ? (vat ?? tax) : 0} onChange={e => setVat(e.target.value)} className={`${inputCls} disabled:bg-gray-100`} /></Field>
      </div>
      <label className="flex items-start gap-2 text-sm text-gray-700"><input type="checkbox" checked={hasVat} onChange={e => { setHasVat(e.target.checked); setVat(null) }} className="mt-1" />
        <span>I have a valid tax invoice and can claim the VAT. Untick for fuel, entertainment, or a supplier with no VAT number.</span></label>
    </FormModal>
  )
}
