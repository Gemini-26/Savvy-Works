import { useState } from 'react'
import PageContainer from '../../../shared/components/PageContainer.jsx'
import PageHeader from '../../../shared/components/PageHeader'
import { formatCurrency } from '../../../shared/utils/formatCurrency'
import { fetchMoney } from '../service'
import { downloadCsv, fromCents, cents, sum } from '../utils/money'
import { presets } from '../utils/periods'
import { useLoad } from '../useLoad'
import { Button, DataTable, DateRange, ErrorBox, Stat } from '../components/ui'

const monthName = m => new Date(`${m}-01T12:00:00`).toLocaleDateString('en-ZA', { month: 'long', year: 'numeric' })
const minus = (a, b) => fromCents(cents(a) - cents(b))

export default function MoneyPage() {
  const [range, setRange] = useState(presets()[3])
  const { data, error, loading } = useLoad(() => fetchMoney(range.from, range.to), `${range.from}|${range.to}`)
  const months = (data?.months ?? []).map(m => ({ ...m, id: m.month, left: minus(m.money_in, m.money_out), profit: minus(m.sales, m.costs) }))
  const moneyCols = [['Money in', 'money_in'], ['Money out', 'money_out'], ['Left over', 'left'], ['Invoiced excl. VAT', 'sales'], ['Costs excl. VAT', 'costs'], ['Profit before other items', 'profit']]
  const cols = list => list.map(([label, f]) => ({ label, money: true, render: r => <span className={Number(r[f]) < 0 ? 'text-red-700' : ''}>{formatCurrency(r[f])}</span> }))
  return (
    <PageContainer>
      <PageHeader title="Money in and out" subtitle="What moved in the bank, next to what was invoiced and spent"
        actions={<Button tone="primary" disabled={!months.length} onClick={() => downloadCsv(`money-${range.from}-to-${range.to}.csv`, [{ label: 'Month', get: r => r.month }, ...moneyCols.map(([label, f]) => ({ label, get: r => Number(r[f]) }))], months)}>Export for accountant</Button>} />
      <DateRange value={range} onChange={setRange} />
      <ErrorBox>{error}</ErrorBox>
      {loading && <p className="text-sm text-gray-400">Loading…</p>}
      {data && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <Stat label="Money in" value={sum(months, 'money_in')} tone="text-green-700" /><Stat label="Money out" value={sum(months, 'money_out')} tone="text-red-700" />
            <Stat label="Left over" value={sum(months, 'left')} /><Stat label="Profit before other items" value={sum(months, 'profit')} note="Excludes wages, loans, tax and stock unless captured here" />
          </div>
          <DataTable rows={months} empty="Nothing in these dates." columns={[{ label: 'Month', render: r => monthName(r.month) }, ...cols(moneyCols)]} totals={['Total', ...moneyCols.map(([, f]) => formatCurrency(sum(months, f)))]} />
          <div className="grid lg:grid-cols-2 gap-6">
            <div className="space-y-2"><h2 className="text-sm font-bold text-gray-800">How it was paid</h2><DataTable rows={data.methods} rowKey={r => r.method} empty="Nothing yet." columns={[{ label: 'Method', render: r => r.method }, ...cols([['In', 'money_in'], ['Out', 'money_out']])]} /></div>
            <div className="space-y-2"><h2 className="text-sm font-bold text-gray-800">What it was spent on (excl. VAT)</h2><DataTable rows={data.costs} rowKey={r => r.category} empty="Nothing yet." columns={[{ label: 'Category', render: r => r.category }, ...cols([['Cost', 'net'], ['VAT', 'vat']])]} /></div>
          </div>
        </>
      )}
    </PageContainer>
  )
}
