import { useState } from 'react'
import { Link } from 'react-router-dom'
import PageContainer from '../../../shared/components/PageContainer.jsx'
import PageHeader from '../../../shared/components/PageHeader'
import { formatCurrency } from '../../../shared/utils/formatCurrency'
import { formatDate } from '../../../shared/utils/formatDate'
import { fetchBillBalances, fetchBills, fetchCreditNotes, fetchCustomer, fetchExpenses, fetchPayments, fetchSupplierPayments } from '../service'
import { cents, downloadCsv, fromCents, sum } from '../utils/money'
import { presets } from '../utils/periods'
import { useLoad } from '../useLoad'
import { Button, DataTable, DateRange, ErrorBox, VoidModal, inputCls } from '../components/ui'
import PaymentForm from '../components/PaymentForm'
import RefundForm from '../components/RefundForm'
import CreditNoteForm from '../components/CreditNoteForm'
import CostForm from '../components/CostForm'

const date = { label: 'Date', get: r => r.date, render: r => formatDate(r.date) }
const money = (label, get) => ({ label, money: true, get, render: r => formatCurrency(get(r)) })
const text = (label, get) => ({ label, get, render: r => get(r) || '—' })
const spare = r => (r.kind === 'payment' && !r.voided_at ? fromCents(cents(r.amount) - cents(sum(r.ss_payment_allocations, 'amount'))) : 0)
const signedPayment = r => (r.kind === 'refund' ? -1 : 1) * Number(r.amount)
const billSign = r => (r.kind === 'credit' ? -1 : 1)
const SOURCES = { marked_paid: 'Marked paid by hand', payfast: 'PayFast', backfill: 'Paid before SavvySage', xero: 'From Xero' }

// The five entry lists share one page: a date range, a search, a table, a
// spreadsheet export and Void.
const KINDS = {
  payments: {
    title: 'Customer payments', fetch: fetchPayments, voidType: 'payment', name: r => r.number,
    actions: [['payment', 'Record payment'], ['refund', 'Record refund']],
    columns: [date, text('Number', r => r.number), text('Customer', r => r.customers?.customer_name),
      { label: 'Invoices', get: r => r.ss_payment_allocations.map(a => a.invoices?.invoice_ref).join(' '),
        render: r => r.ss_payment_allocations.length ? r.ss_payment_allocations.map(a => <Link key={a.invoice_id} to={`/finance/invoices/${a.invoice_id}`} className="text-blue-600 hover:underline mr-2">{a.invoices?.invoice_ref || 'Invoice'}</Link>) : 'On account' },
      text('How', r => r.method), text('Reference', r => [r.reference, SOURCES[r.source]].filter(Boolean).join(' · ')), money('Amount', signedPayment)],
    amount: signedPayment, canVoid: r => !['payfast', 'xero'].includes(r.source),
  },
  'credit-notes': {
    title: 'Credit notes', fetch: fetchCreditNotes, voidType: 'credit_note', name: r => r.number, actions: [['creditNote', 'New credit note']],
    columns: [date, text('Number', r => r.number), text('Customer', r => r.customers?.customer_name),
      { label: 'Invoice', get: r => r.invoices?.invoice_ref, render: r => <Link to={`/finance/invoices/${r.invoice_id}`} className="text-blue-600 hover:underline">{r.invoices?.invoice_ref || 'Invoice'}</Link> },
      text('Reason', r => r.reason), money('Excl. VAT', r => Number(r.subtotal)), money('VAT', r => Number(r.tax_total)), money('Total', r => Number(r.total))],
    amount: r => Number(r.total),
  },
  bills: {
    title: 'Supplier invoices', voidType: 'bill', name: r => r.bill_number, actions: [['bill', 'Add supplier invoice'], ['credit', 'Add supplier credit']],
    fetch: async range => {
      const [rows, open] = await Promise.all([fetchBills(range), fetchBillBalances()])
      const by = new Map(open.map(b => [b.id, b]))
      return rows.map(r => ({ ...r, balance: Number(by.get(r.id)?.balance ?? 0) }))
    },
    columns: [date, text('Supplier', r => r.suppliers?.name), text('Number', r => r.bill_number), text('Category', r => r.category), text('For', r => r.description),
      { label: 'Pay by', get: r => r.due_date, render: r => (r.due_date ? formatDate(r.due_date) : '—') },
      money('VAT', r => billSign(r) * r.tax_total), money('Total', r => billSign(r) * r.total),
      { label: 'Owing', money: true, get: r => r.balance, render: r => (r.kind === 'credit' ? 'Credit' : r.voided_at ? '—' : r.balance > 0 ? formatCurrency(r.balance) : 'Paid') }],
    amount: r => billSign(r) * r.total,
  },
  'supplier-payments': {
    title: 'Supplier payments', fetch: fetchSupplierPayments, voidType: 'supplier_payment', name: r => r.number, actions: [['supplierPayment', 'Record payment']],
    note: 'This records payments you made at the bank. It does not send any money.',
    columns: [date, text('Number', r => r.number), text('Supplier', r => r.suppliers?.name),
      text('Invoices', r => r.ss_supplier_payment_allocations.map(a => a.ss_bills?.bill_number).join(', ') || 'On account'),
      text('How', r => r.method), text('Reference', r => r.reference), money('Amount', r => Number(r.amount))],
    amount: r => Number(r.amount),
  },
  expenses: {
    title: 'Expenses', fetch: fetchExpenses, voidType: 'expense', name: r => `expense at ${r.paid_to}`, actions: [['expense', 'Add expense']],
    note: 'For things paid on the spot. If you pay later, add a supplier invoice instead.',
    columns: [date, text('Paid to', r => r.paid_to), text('Category', r => r.category), text('For', r => r.description), text('How', r => r.method), text('Slip', r => r.reference),
      money('Excl. VAT', r => Number(r.subtotal)), money('VAT', r => Number(r.tax_total)), money('Total', r => Number(r.total))],
    amount: r => Number(r.total),
  },
}

export default function EntriesPage({ kind }) {
  const k = KINDS[kind]
  const [range, setRange] = useState(presets()[2])
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState(null)
  const [pdfError, setPdfError] = useState(null)
  const { data, error, loading, reload } = useLoad(() => k.fetch(range), `${kind}|${range.from}|${range.to}`)

  const q = search.trim().toLowerCase()
  const rows = (data ?? []).filter(r => !q || k.columns.some(c => String(c.get(r) ?? '').toLowerCase().includes(q)))
  const live = rows.filter(r => !r.voided_at)
  const close = () => setOpen(null)
  const done = () => { close(); reload() }

  async function creditPdf(note) {
    setPdfError(null)
    try {
      const [{ buildCreditNotePdf }, customer] = await Promise.all([import('../utils/pdfs'), fetchCustomer(note.customer_id)])
      ;(await buildCreditNotePdf({ note, customer, invoiceRef: note.invoices?.invoice_ref || '' })).save(`${note.number}.pdf`)
    } catch (err) { setPdfError(err.message || 'Could not make the PDF') }
  }

  const columns = [...k.columns, {
    label: '', render: r => r.voided_at ? <span className="text-xs" title={`${r.voided_by_name || ''}: ${r.void_reason || ''}`}>Void</span> : (
      <span className="flex gap-3 justify-end text-xs font-medium whitespace-nowrap">
        {kind === 'payments' && spare(r) > 0 && r.customer_id && <button type="button" className="text-blue-600 hover:underline" onClick={() => setOpen({ type: 'allocate', row: r })}>Use {formatCurrency(spare(r))}</button>}
        {kind === 'credit-notes' && <button type="button" className="text-blue-600 hover:underline" onClick={() => creditPdf(r)}>PDF</button>}
        {(k.canVoid?.(r) ?? true) && <button type="button" className="text-red-600 hover:underline" onClick={() => setOpen({ type: 'void', row: r })}>Void</button>}
      </span>
    ),
  }]

  return (
    <PageContainer>
      <PageHeader title={k.title} subtitle={k.note} actions={<>
        <Button disabled={!rows.length} onClick={() => downloadCsv(`${kind}-${range.from}-to-${range.to}.csv`, [...k.columns, { label: 'Void', get: r => (r.voided_at ? 'Yes' : '') }], rows)}>Export</Button>
        {k.actions.map(([type, label], i) => <Button key={type} tone={i ? 'plain' : 'primary'} onClick={() => setOpen({ type })}>{label}</Button>)}
      </>} />
      <DateRange value={range} onChange={setRange} />
      <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search this list…" aria-label="Search" className={`${inputCls} max-w-sm`} />
      <ErrorBox>{error || pdfError}</ErrorBox>
      {loading ? <p className="text-sm text-gray-400">Loading…</p> : !error && (
        <>
          <p className="text-sm text-gray-600">{live.length} {live.length === 1 ? 'entry' : 'entries'} · <span className="font-bold text-gray-900">{formatCurrency(sum(live, k.amount))}</span></p>
          <DataTable columns={columns} rows={rows} empty="Nothing in these dates." />
        </>
      )}
      {open?.type === 'payment' && <PaymentForm onClose={close} onDone={done} />}
      {open?.type === 'allocate' && <PaymentForm existing={open.row} onClose={close} onDone={done} />}
      {open?.type === 'refund' && <RefundForm onClose={close} onDone={done} />}
      {open?.type === 'supplierPayment' && <PaymentForm party="supplier" onClose={close} onDone={done} />}
      {open?.type === 'creditNote' && <CreditNoteForm onClose={close} onDone={done} />}
      {['bill', 'credit', 'expense'].includes(open?.type) && <CostForm kind={open.type} onClose={close} onDone={done} />}
      {open?.type === 'void' && <VoidModal type={k.voidType} id={open.row.id} what={k.name(open.row)} onClose={close} onDone={done} />}
    </PageContainer>
  )
}
