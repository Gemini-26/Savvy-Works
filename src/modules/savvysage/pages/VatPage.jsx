import { useState } from 'react'
import PageContainer from '../../../shared/components/PageContainer.jsx'
import PageHeader from '../../../shared/components/PageHeader'
import { formatCurrency } from '../../../shared/utils/formatCurrency'
import { formatDate } from '../../../shared/utils/formatDate'
import { fetchVat } from '../service'
import { cents, downloadCsv, fromCents } from '../utils/money'
import { vatPeriod } from '../utils/periods'
import { useLoad } from '../useLoad'
import { Button, DataTable, DateRange, ErrorBox, Field, Stat, inputCls } from '../components/ui'

const remembered = () => { try { return localStorage.getItem('savvysage.vatCategory') === 'B' ? 'B' : 'A' } catch { return 'A' } }

export default function VatPage() {
  const [category, setCategory] = useState(remembered)
  const [range, setRange] = useState(() => vatPeriod(remembered()))
  const { data, error, loading } = useLoad(() => fetchVat(range.from, range.to), `${range.from}|${range.to}`)
  const due = data ? fromCents(cents(data.output_vat) - cents(data.input_vat)) : 0

  function changeCategory(c) {
    setCategory(c)
    setRange(vatPeriod(c))
    try { localStorage.setItem('savvysage.vatCategory', c) } catch { /* private window */ }
  }
  const columns = [
    { label: 'Date', get: r => r.date, render: r => formatDate(r.date) }, { label: 'Type', get: r => r.type, render: r => r.type },
    { label: 'Number', get: r => r.ref, render: r => r.ref || '—' }, { label: 'Name', get: r => r.name, render: r => r.name || '—' },
    ...[['Excl. VAT', 'net'], ['VAT', 'vat'], ['Total', 'total']].map(([label, f]) => ({ label, money: true, get: r => Number(r[f]), render: r => formatCurrency(r[f]) })),
  ]
  const exportAll = () => downloadCsv(`vat-${range.from}-to-${range.to}.csv`, [{ label: 'Section', get: r => r.section }, ...columns, { label: 'Zero-rated excl. VAT', get: r => Number(r.zero_net ?? 0) }, { label: 'Category', get: r => r.category }],
    [...data.sales.map(r => ({ ...r, section: 'Sales' })), ...data.purchases.map(r => ({ ...r, section: 'Purchases' }))])

  return (
    <PageContainer>
      <PageHeader title="VAT report" subtitle="Invoice basis: VAT counts on the invoice date, paid or not" actions={<Button tone="primary" disabled={!data} onClick={exportAll}>Export for accountant</Button>} />
      <div className="w-72"><Field label="Our VAT periods"><select value={category} onChange={e => changeCategory(e.target.value)} className={inputCls}>
        <option value="A">Category A (end of Jan, Mar, May…)</option><option value="B">Category B (end of Feb, Apr, Jun…)</option></select></Field></div>
      <DateRange value={range} onChange={setRange} extra={[{ label: 'This VAT period', ...vatPeriod(category) }, { label: 'Previous VAT period', ...vatPeriod(category, 1) }]} />
      <ErrorBox>{error}</ErrorBox>
      {loading && <p className="text-sm text-gray-400">Loading…</p>}
      {data && (
        <>
          <div className="grid sm:grid-cols-3 gap-4">
            <Stat label="VAT on sales" value={data.output_vat} note={`Sales excl. VAT ${formatCurrency(data.sales_net)}${Number(data.zero_net) ? `, of which ${formatCurrency(data.zero_net)} at 0%` : ''}`} />
            <Stat label="VAT you can claim" value={data.input_vat} note={`Purchases excl. VAT ${formatCurrency(data.purchases_net)}`} />
            <Stat label={due < 0 ? 'SARS owes you' : 'You owe SARS'} value={Math.abs(due)} tone={due < 0 ? 'text-green-700' : 'text-red-700'} />
          </div>
          <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-4 py-3">Figures to check, not a SARS return. It only knows what is in Savvy Works: anything invoiced or bought only in Sage is missing. Have your accountant check it before you submit.</p>
          <h2 className="text-sm font-bold text-gray-800">Sales</h2>
          <DataTable rows={data.sales} columns={columns} rowKey={(r, i) => i} empty="No sales in these dates." />
          <h2 className="text-sm font-bold text-gray-800">Purchases and expenses</h2>
          <DataTable rows={data.purchases} columns={columns} rowKey={(r, i) => i} empty="No purchases in these dates." />
        </>
      )}
    </PageContainer>
  )
}
