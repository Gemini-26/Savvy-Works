import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import PageContainer from '../../../shared/components/PageContainer.jsx'
import PageHeader from '../../../shared/components/PageHeader'
import CustomerPicker, { CustomerName } from '../../../shared/components/CustomerPicker'
import { useSuppliers } from '../../../shared/hooks/useSuppliers'
import { formatCurrency } from '../../../shared/utils/formatCurrency'
import { formatDate } from '../../../shared/utils/formatDate'
import { fetchAdjustments, fetchAged, fetchCustomer, fetchStatement } from '../service'
import { cents, downloadCsv, fromCents } from '../utils/money'
import { presets } from '../utils/periods'
import { useLoad } from '../useLoad'
import { Button, DataTable, DateRange, ErrorBox, Field, VoidModal, inputCls } from '../components/ui'
import AdjustmentForm from '../components/AdjustmentForm'
import PaymentForm from '../components/PaymentForm'

export default function StatementsPage() {
  const [params, setParams] = useSearchParams()
  const party = params.get('party') === 'supplier' ? 'supplier' : 'customer'
  const id = params.get('id') || ''
  const customer = party === 'customer'
  const [range, setRange] = useState(presets()[2])
  const [open, setOpen] = useState(null)
  const [pdf, setPdf] = useState({ busy: false, error: null })
  const { suppliers } = useSuppliers()
  const { data, error, loading, reload } = useLoad(async () => {
    const [statement, aged, adjustments] = await Promise.all([fetchStatement(party, id, range.from, range.to), fetchAged(party, range.to, id), fetchAdjustments(party, id)])
    let running = cents(statement.opening)
    const lines = statement.lines.map(l => { running += cents(l.amount); return { ...l, balance: fromCents(running) } })
    return { statement: { ...statement, lines }, aged: aged[0] ?? null, adjustments }
  }, id ? `${party}|${id}|${range.from}|${range.to}` : null)
  const pick = (p, v) => setParams(v ? { party: p, id: v } : { party: p })
  const name = customer ? <CustomerName id={id} fallback="customer" /> : suppliers.find(s => s.id === id)?.name || 'supplier'
  const done = () => { setOpen(null); reload() }

  async function download() {
    setPdf({ busy: true, error: null })
    try {
      const [{ buildStatementPdf }, c] = await Promise.all([import('../utils/pdfs'), fetchCustomer(id)])
      ;(await buildStatementPdf({ customer: c, statement: data.statement, aged: data.aged, ...range })).save(`Statement ${c.customer_name.replace(/[^\w -]/g, '')} ${range.to}.pdf`)
      setPdf({ busy: false, error: null })
    } catch (err) { setPdf({ busy: false, error: err.message || 'Could not make the PDF' }) }
  }
  const csv = [['Date', 'date'], ['Type', 'type'], ['Reference', 'ref'], ['Details', 'detail'], ['Amount', 'amount'], ['Balance', 'balance']].map(([label, f]) => ({ label, get: r => r[f] }))

  return (
    <PageContainer>
      <PageHeader title="Statements" subtitle="Everything charged and paid on one account" actions={data && <>
        <Button onClick={() => setOpen({ type: 'adjust' })}>Opening balance</Button>
        <Button onClick={() => setOpen({ type: 'pay' })}>Record payment</Button>
        <Button onClick={() => downloadCsv(`statement-${range.to}.csv`, csv, data.statement.lines)}>Export</Button>
        {customer && <Button tone="primary" disabled={pdf.busy} onClick={download}>{pdf.busy ? 'Making PDF…' : 'Download PDF'}</Button>}
      </>} />
      <div className="grid sm:grid-cols-[180px_1fr] gap-3 max-w-2xl">
        <Field label="For a"><select value={party} onChange={e => pick(e.target.value, '')} className={inputCls}><option value="customer">Customer</option><option value="supplier">Supplier</option></select></Field>
        <Field label={customer ? 'Customer' : 'Supplier'}>{customer ? <CustomerPicker value={id} onChange={v => pick(party, v)} />
          : <select value={id} onChange={e => pick(party, e.target.value)} className={inputCls}><option value="">Select supplier</option>{suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select>}</Field>
      </div>
      <DateRange value={range} onChange={setRange} />
      <ErrorBox>{error || pdf.error}</ErrorBox>
      {!id && <p className="text-sm text-gray-500">Pick a {party} to see the statement.</p>}
      {loading && <p className="text-sm text-gray-400">Loading…</p>}
      {data && (
        <>
          <div className="flex justify-between text-sm bg-white border border-gray-200 rounded-xl px-4 py-3 flex-wrap gap-2">
            <span>Brought forward <b>{formatCurrency(data.statement.opening)}</b></span>
            <span>Balance on {formatDate(range.to)} <b>{formatCurrency(data.statement.closing)}</b></span>
          </div>
          <DataTable rows={data.statement.lines} rowKey={r => r.source_id} isVoid={() => false} empty="Nothing in these dates." columns={[
            { label: 'Date', render: r => formatDate(r.date) }, { label: 'Type', render: r => r.type }, { label: 'Reference', render: r => r.ref || '—' }, { label: 'Details', render: r => r.detail || '—' },
            { label: customer ? 'Charged' : 'Billed', money: true, render: r => (r.amount > 0 ? formatCurrency(r.amount) : '') },
            { label: 'Paid / credit', money: true, render: r => (r.amount < 0 ? formatCurrency(-r.amount) : '') },
            { label: 'Balance', money: true, render: r => formatCurrency(r.balance) }]} />
          {data.adjustments.length > 0 && (
            <div className="space-y-1"><h2 className="text-sm font-bold text-gray-800">Opening balances and adjustments</h2>
              {data.adjustments.map(a => <p key={a.id} className="text-sm text-gray-600">{formatDate(a.date)} · {a.reason} · {formatCurrency(a.amount)} · {a.created_by_name} <button type="button" className="text-red-600 text-xs font-medium hover:underline ml-2" onClick={() => setOpen({ type: 'void', row: a })}>Void</button></p>)}
            </div>
          )}
        </>
      )}
      {open?.type === 'adjust' && <AdjustmentForm party={party} id={id} name={name} onClose={() => setOpen(null)} onDone={done} />}
      {open?.type === 'pay' && <PaymentForm party={party} customerId={customer ? id : ''} supplierId={customer ? '' : id} onClose={() => setOpen(null)} onDone={done} />}
      {open?.type === 'void' && <VoidModal type="adjustment" id={open.row.id} what={open.row.reason} onClose={() => setOpen(null)} onDone={done} />}
    </PageContainer>
  )
}
