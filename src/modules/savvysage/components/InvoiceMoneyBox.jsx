import { useState } from 'react'
import { formatCurrency } from '../../../shared/utils/formatCurrency'
import { formatDate } from '../../../shared/utils/formatDate'
import { useSettingsState } from '../../settings/settingsStore'
import { fetchInvoiceMoney } from '../service'
import { useLoad } from '../useLoad'
import CreditNoteForm from './CreditNoteForm'
import PaymentForm from './PaymentForm'
import { Button } from './ui'

// Paid / credited / still owing on the invoice page, for Plumbing admins.
// Stays hidden until the SavvySage tables exist, so the page never breaks.
export default function InvoiceMoneyBox({ invoice, onChanged }) {
  const { profile } = useSettingsState()
  const isAdmin = profile?.role === 'admin' && (profile?.division ?? 'plumbing') === 'plumbing'
  const [open, setOpen] = useState(null)
  const { data, reload } = useLoad(() => fetchInvoiceMoney(invoice.id), isAdmin ? `${invoice.id}|${invoice.status}|${invoice.total}` : null)
  const b = data?.balance
  if (!b?.counts) return null
  const done = () => { setOpen(null); reload(); onChanged() }
  const entries = [...data.payments.map(p => ({ id: p.id, date: p.date, text: `${p.kind === 'refund' ? 'Refund' : 'Payment'} ${p.number}${p.method ? ` · ${p.method}` : ''}`, amount: p.allocated, void: p.voided_at })),
    ...data.credits.map(c => ({ id: c.id, date: c.date, text: `Credit note ${c.number} · ${c.reason}`, amount: c.total, void: c.voided_at }))].sort((x, y) => x.date.localeCompare(y.date))
  return (
    <div className="bg-white border border-gray-200 rounded-xl p-4 mb-4 space-y-3">
      <div className="flex items-center gap-x-6 gap-y-2 flex-wrap text-sm">
        <h2 className="font-bold text-gray-800">SavvySage</h2>
        <span className="text-gray-600">Paid <b className="text-gray-900">{formatCurrency(b.paid)}</b></span>
        {Number(b.credited) > 0 && <span className="text-gray-600">Credited <b className="text-gray-900">{formatCurrency(b.credited)}</b></span>}
        <span className="text-gray-600">{b.balance < 0 ? 'In credit' : 'Still owing'} <b className={b.balance > 0 ? 'text-red-700' : 'text-green-700'}>{formatCurrency(Math.abs(b.balance))}</b></span>
        <div className="ml-auto flex gap-2">
          {b.balance > 0 && b.customer_id && <Button tone="primary" onClick={() => setOpen('pay')}>Record payment</Button>}
          {b.total > b.credited && <Button onClick={() => setOpen('credit')}>Credit note</Button>}
        </div>
      </div>
      {entries.length > 0 && <ul className="text-sm text-gray-600 divide-y divide-gray-50">{entries.map(e => (
        <li key={e.id} className={`flex justify-between py-1 ${e.void ? 'line-through text-gray-400' : ''}`}><span>{formatDate(e.date)} · {e.text}</span><span className="tabular-nums">{formatCurrency(e.amount)}</span></li>))}</ul>}
      {open === 'pay' && <PaymentForm customerId={b.customer_id} invoiceId={invoice.id} onClose={() => setOpen(null)} onDone={done} />}
      {open === 'credit' && <CreditNoteForm invoiceId={invoice.id} onClose={() => setOpen(null)} onDone={done} />}
    </div>
  )
}
