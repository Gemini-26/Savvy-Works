import { useState } from 'react'
import { Link } from 'react-router-dom'
import PageContainer from '../../../shared/components/PageContainer.jsx'
import PageHeader from '../../../shared/components/PageHeader'
import { formatCurrency } from '../../../shared/utils/formatCurrency'
import { todayStr } from '../../../shared/utils/formatDate'
import { fetchAged } from '../service'
import { downloadCsv, sum } from '../utils/money'
import { useLoad } from '../useLoad'
import { Button, DataTable, ErrorBox, Field, inputCls } from '../components/ui'

const BUCKETS = [['0–30 days', 'd0'], ['31–60 days', 'd30'], ['61–90 days', 'd60'], ['Over 90 days', 'd90'], ['Unallocated', 'unapplied'], ['Total', 'total']]

export default function AgedPage({ party }) {
  const customer = party === 'customer'
  const [asOf, setAsOf] = useState(todayStr())
  const { data, error, loading } = useLoad(() => fetchAged(party, asOf), `${party}|${asOf}`)
  const rows = data ?? []
  const csv = [{ label: customer ? 'Customer' : 'Supplier', get: r => r.name }, { label: 'Phone', get: r => r.phone }, { label: 'Email', get: r => r.email }, ...BUCKETS.map(([label, f]) => ({ label, get: r => Number(r[f]) }))]
  return (
    <PageContainer>
      <PageHeader title={customer ? 'Who owes us' : 'Who we owe'} subtitle="Counted in days from the invoice date. Unallocated is money or credit not matched to an invoice."
        actions={<Button disabled={!rows.length} onClick={() => downloadCsv(`${customer ? 'owed-to-us' : 'we-owe'}-${asOf}.csv`, csv, rows)}>Export</Button>} />
      <div className="w-48"><Field label="As it stood on"><input type="date" value={asOf} max={todayStr()} onChange={e => e.target.value && setAsOf(e.target.value)} className={inputCls} /></Field></div>
      <ErrorBox>{error}</ErrorBox>
      {loading ? <p className="text-sm text-gray-400">Loading…</p> : !error && (
        <DataTable rows={rows} rowKey={r => r.id ?? 'none'} empty={customer ? 'Nobody owes anything.' : 'Nothing is owed.'}
          columns={[
            { label: customer ? 'Customer' : 'Supplier', render: r => (r.id ? <Link className="text-blue-600 hover:underline" to={`/savvysage/statements?party=${party}&id=${r.id}`}>{r.name}</Link> : r.name) },
            { label: 'Phone', render: r => r.phone || '—' },
            ...BUCKETS.map(([label, f]) => ({ label, money: true, render: r => (Number(r[f]) ? <span className={f === 'd90' ? 'text-red-700 font-semibold' : f === 'total' ? 'font-bold' : ''}>{formatCurrency(r[f])}</span> : '—') })),
          ]}
          totals={['Total', '', ...BUCKETS.map(([, f]) => formatCurrency(sum(rows, f)))]} />
      )}
    </PageContainer>
  )
}
