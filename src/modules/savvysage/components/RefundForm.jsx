import { useState } from 'react'
import CustomerPicker from '../../../shared/components/CustomerPicker'
import { todayStr } from '../../../shared/utils/formatDate'
import { recordPayment } from '../service'
import { moneyMethods } from '../categories'
import { fromCents, cents } from '../utils/money'
import { Field, FormModal, inputCls } from './ui'

// Money given back that sits on the customer's account (an overpayment).
// A refund of something that was invoiced goes through a credit note.
export default function RefundForm({ onClose, onDone }) {
  const [f, setF] = useState({ customer_id: '', date: todayStr(), amount: '', method: 'EFT', reference: '', notes: '' })
  const set = (k, v) => setF(x => ({ ...x, [k]: v }))
  return (
    <FormModal title="Record a refund" submitLabel="Save refund" onClose={onClose} disabled={!f.customer_id}
      onSubmit={async () => { await recordPayment({ ...f, kind: 'refund', amount: fromCents(cents(f.amount)) }); onDone() }}>
      <p className="text-sm text-gray-600">For money a customer overpaid. To refund work that was invoiced, use a credit note on that invoice instead. This records the refund, it does not send any money.</p>
      <Field label="Customer"><CustomerPicker required value={f.customer_id} onChange={v => set('customer_id', v)} /></Field>
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="Date"><input type="date" required max={todayStr()} value={f.date} onChange={e => set('date', e.target.value)} className={inputCls} /></Field>
        <Field label="Amount (R)"><input type="number" step="0.01" min="0.01" required value={f.amount} onChange={e => set('amount', e.target.value)} className={inputCls} /></Field>
        <Field label="How it was paid back"><select value={f.method} onChange={e => set('method', e.target.value)} className={inputCls}>{[...new Set(['EFT', ...moneyMethods()])].map(m => <option key={m}>{m}</option>)}</select></Field>
        <Field label="Bank reference"><input value={f.reference} onChange={e => set('reference', e.target.value)} className={inputCls} /></Field>
      </div>
    </FormModal>
  )
}
