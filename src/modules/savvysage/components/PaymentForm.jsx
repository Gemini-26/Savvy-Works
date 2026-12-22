import { useState } from 'react'
import CustomerPicker from '../../../shared/components/CustomerPicker'
import { todayStr } from '../../../shared/utils/formatDate'
import { formatCurrency } from '../../../shared/utils/formatCurrency'
import { fetchOpenInvoices, fetchOpenBills, recordPayment, recordSupplierPayment, allocatePayment } from '../service'
import { useSuppliers } from '../../../shared/hooks/useSuppliers'
import { moneyMethods } from '../categories'
import { cents, fromCents, spreadOldestFirst, sum } from '../utils/money'
import { useLoad } from '../useLoad'
import AllocationTable from './AllocationTable'
import { ErrorBox, Field, FormModal, inputCls } from './ui'

const openCustomer = id => fetchOpenInvoices(id).then(rows => rows.map(r => ({ id: r.invoice_id, ref: r.invoice_ref, date: r.issue_date, balance: r.balance })))
const openSupplier = id => fetchOpenBills(id).then(rows => rows.map(r => ({ id: r.id, ref: r.bill_number, date: r.date, balance: r.balance })))

// Money in from a customer, or money out to a supplier (party="supplier").
// `existing` is a payment whose left-over amount is being put against invoices.
export default function PaymentForm({ party = 'customer', customerId = '', supplierId = '', invoiceId = null, existing = null, onClose, onDone }) {
  const isCustomer = party === 'customer'
  const [who, setWho] = useState(existing?.customer_id || customerId || supplierId)
  const [form, setForm] = useState({ date: todayStr(), amount: '', method: 'EFT', reference: '', notes: '' })
  const [manual, setManual] = useState(null)
  const { suppliers } = useSuppliers()
  const { data, error, loading } = useLoad(() => (isCustomer ? openCustomer(who) : openSupplier(who)), who || null)
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))

  const spare = existing ? fromCents(cents(existing.amount) - cents(sum(existing.ss_payment_allocations, 'amount'))) : 0
  // Opened from an invoice: that invoice is paid first.
  const rows = [...(data ?? [])].sort((a, b) => (b.id === invoiceId) - (a.id === invoiceId))
  const amount = existing ? spare : form.amount !== '' ? form.amount : (invoiceId && rows[0]?.id === invoiceId ? rows[0].balance : '')
  const allocation = manual ?? spreadOldestFirst(amount, rows)
  const over = cents(amount) < Object.values(allocation).reduce((t, v) => t + cents(v), 0)

  async function submit() {
    const allocations = Object.entries(allocation).filter(([, v]) => cents(v) > 0)
      .map(([id, v]) => ({ [isCustomer ? 'invoice_id' : 'bill_id']: id, amount: fromCents(cents(v)) }))
    if (existing) {
      if (!allocations.length) throw new Error('Enter an amount next to at least one invoice.')
      await allocatePayment(existing.id, allocations)
    } else {
      const p = { ...form, amount: fromCents(cents(amount)), allocations }
      if (isCustomer) await recordPayment({ ...p, customer_id: who })
      else await recordSupplierPayment({ ...p, supplier_id: who })
    }
    onDone()
  }

  return (
    <FormModal wide title={existing ? `Use ${formatCurrency(spare)} from ${existing.number}` : isCustomer ? 'Record customer payment' : 'Record supplier payment'}
      submitLabel={existing ? 'Apply' : 'Save payment'} onClose={onClose} onSubmit={submit} disabled={!who || loading || !!error || over}>
      {!existing && (
        <>
          <Field label={isCustomer ? 'Customer' : 'Supplier'}>
            {isCustomer
              ? <CustomerPicker required value={who} onChange={id => { setWho(id); setManual(null) }} />
              : <select required value={who} onChange={e => { setWho(e.target.value); setManual(null) }} className={inputCls}>
                  <option value="">Select supplier</option>
                  {suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>}
          </Field>
          <div className="grid sm:grid-cols-4 gap-3">
            <Field label="Date"><input type="date" required max={todayStr()} value={form.date} onChange={e => set('date', e.target.value)} className={inputCls} /></Field>
            <Field label="Amount (R)"><input type="number" step="0.01" min="0.01" required value={amount} onChange={e => { set('amount', e.target.value); setManual(null) }} className={inputCls} /></Field>
            <Field label="How it was paid"><select value={form.method} onChange={e => set('method', e.target.value)} className={inputCls}>
              {[...new Set(['EFT', ...moneyMethods()])].map(m => <option key={m}>{m}</option>)}
            </select></Field>
            <Field label="Bank reference"><input value={form.reference} onChange={e => set('reference', e.target.value)} className={inputCls} /></Field>
          </div>
        </>
      )}
      {who && (
        <div>
          <p className="text-xs font-medium text-gray-500 mb-1">Which invoices does it pay? Oldest first, change it if needed.</p>
          {error ? <ErrorBox>{error}</ErrorBox> : loading ? <p className="text-sm text-gray-400">Loading invoices…</p>
            : <AllocationTable rows={rows} value={allocation} onChange={setManual} amount={amount}
                leftoverLabel={isCustomer ? 'stays on the customer’s account as credit.' : 'stays on the supplier’s account as credit.'} />}
        </div>
      )}
      {!existing && <Field label="Notes (optional)"><input value={form.notes} onChange={e => set('notes', e.target.value)} className={inputCls} /></Field>}
    </FormModal>
  )
}
