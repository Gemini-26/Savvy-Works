import { Link } from 'react-router-dom'
import PageContainer from '../../../shared/components/PageContainer.jsx'
import PageHeader from '../../../shared/components/PageHeader'
import { formatCurrency } from '../../../shared/utils/formatCurrency'
import { formatDate } from '../../../shared/utils/formatDate'
import { fetchOverview } from '../service'
import { useLoad } from '../useLoad'
import { DataTable, ErrorBox, Stat } from '../components/ui'

const LINKS = [
  ['/savvysage/payments', 'Customer payments', 'EFT, cash and part payments'], ['/savvysage/credit-notes', 'Credit notes', 'Returns and corrections'],
  ['/savvysage/statements', 'Statements', 'PDF for any customer'], ['/savvysage/owed-to-us', 'Who owes us', '30 / 60 / 90 days'],
  ['/savvysage/bills', 'Supplier invoices', 'What we must pay'], ['/savvysage/supplier-payments', 'Supplier payments', 'What we have paid'],
  ['/savvysage/expenses', 'Expenses', 'Slips and card payments'], ['/savvysage/vat', 'VAT report', 'VAT in and out'], ['/savvysage/money', 'Money in and out', 'Month by month'],
]

export default function OverviewPage() {
  const { data, error, loading } = useLoad(fetchOverview, 'overview')
  return (
    <PageContainer>
      <PageHeader title="SavvySage" subtitle="What comes in, what goes out and who still owes" />
      <ErrorBox>{error}</ErrorBox>
      {loading && <p className="text-sm text-gray-400">Loading…</p>}
      {data && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <Stat label="Owed to us" value={data.owed_to_us} note={data.on_account > 0 ? `After ${formatCurrency(data.on_account)} credit not matched to invoices` : null} />
            <Stat label="We owe suppliers" value={data.we_owe} />
            <Stat label="Money in this month" value={data.month_in} tone="text-green-700" />
            <Stat label="Money out this month" value={data.month_out} tone="text-red-700" />
          </div>
          {data.paid_but_owing.length > 0 && (
            <div className="space-y-2">
              <h2 className="text-sm font-bold text-amber-700">Check these: marked Paid, but the full amount is not recorded</h2>
              <DataTable rows={data.paid_but_owing} rowKey={r => r.invoice_id} columns={[
                { label: 'Invoice', render: r => <Link className="text-blue-600 hover:underline" to={`/finance/invoices/${r.invoice_id}`}>{r.invoice_ref || 'Open'}</Link> },
                { label: 'Customer', render: r => r.customer_name || '—' },
                { label: 'Invoice total', money: true, render: r => formatCurrency(r.total) },
                { label: 'Not recorded', money: true, render: r => formatCurrency(r.balance) }]} />
            </div>
          )}
          {data.bills_due.length > 0 && (
            <div className="space-y-2">
              <h2 className="text-sm font-bold text-gray-800">Supplier invoices to pay within 7 days</h2>
              <DataTable rows={data.bills_due} columns={[
                { label: 'Supplier', render: r => r.supplier_name }, { label: 'Invoice', render: r => r.bill_number },
                { label: 'Pay by', render: r => formatDate(r.due_date) }, { label: 'Owing', money: true, render: r => formatCurrency(r.balance) }]} />
            </div>
          )}
        </>
      )}
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {LINKS.map(([to, label, note]) => (
          <Link key={to} to={to} className="bg-white border border-gray-200 rounded-xl p-4 hover:border-blue-400 transition-colors">
            <p className="font-semibold text-gray-900">{label}</p><p className="text-sm text-gray-500">{note}</p>
          </Link>
        ))}
      </div>
    </PageContainer>
  )
}
