import { useState } from 'react'
import { todayStr } from '../../../shared/utils/formatDate'
import { addAdjustment } from '../service'
import { cents, fromCents } from '../utils/money'
import { Field, FormModal, inputCls } from './ui'

export default function AdjustmentForm({ party, id, name, onClose, onDone }) {
  const [f, setF] = useState({ date: todayStr(), amount: '', sign: '1', reason: 'Opening balance from Sage' })
  const set = (k, v) => setF(x => ({ ...x, [k]: v }))
  const customer = party === 'customer'
  return (
    <FormModal title={<>Opening balance: {name}</>} onClose={onClose} onSubmit={async () => {
      await addAdjustment({ [customer ? 'customer_id' : 'supplier_id']: id, date: f.date, amount: fromCents(cents(f.amount) * Number(f.sign)), reason: f.reason })
      onDone()
    }}>
      <p className="text-sm text-gray-600">For what was owed before SavvySage started. Leave out invoices that are already in Savvy Works, or they count twice. It does not change the VAT report.</p>
      <Field label="Who owes?"><select value={f.sign} onChange={e => set('sign', e.target.value)} className={inputCls}>
        <option value="1">{customer ? 'The customer owes us' : 'We owe the supplier'}</option>
        <option value="-1">{customer ? 'We owe the customer (credit)' : 'The supplier owes us (credit)'}</option>
      </select></Field>
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="Amount (R)"><input type="number" step="0.01" min="0.01" required value={f.amount} onChange={e => set('amount', e.target.value)} className={inputCls} /></Field>
        <Field label="Owed since"><input type="date" required max={todayStr()} value={f.date} onChange={e => set('date', e.target.value)} className={inputCls} /></Field>
      </div>
      <Field label="Reason"><input required value={f.reason} onChange={e => set('reason', e.target.value)} className={inputCls} /></Field>
    </FormModal>
  )
}
