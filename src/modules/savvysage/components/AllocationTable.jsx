import { formatCurrency } from '../../../shared/utils/formatCurrency'
import { formatDate } from '../../../shared/utils/formatDate'
import { cents, fromCents } from '../utils/money'
import { inputCls } from './ui'

// Which open invoices a payment settles. value: { [id]: amount }.
export default function AllocationTable({ rows, value, onChange, amount, leftoverLabel }) {
  const used = Object.values(value).reduce((t, v) => t + cents(v), 0)
  const left = cents(amount) - used
  return (
    <div className="space-y-2">
      {rows.length === 0 ? <p className="text-sm text-gray-500">No open invoices.</p> : (
        <div className="border border-gray-200 rounded-lg overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-xs text-gray-400 bg-gray-50">
              <th className="text-left px-3 py-2">Invoice</th><th className="text-left px-3 py-2">Date</th>
              <th className="text-right px-3 py-2">Owing</th><th className="text-right px-3 py-2 w-36">Pay now</th>
            </tr></thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.id} className="border-t border-gray-100">
                  <td className="px-3 py-1.5">{r.ref || '—'}</td>
                  <td className="px-3 py-1.5 whitespace-nowrap text-gray-500">{formatDate(r.date)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums whitespace-nowrap">{formatCurrency(r.balance)}</td>
                  <td className="px-3 py-1.5">
                    <input type="number" step="0.01" min="0" max={r.balance} value={value[r.id] ?? ''} aria-label={`Pay now on ${r.ref}`}
                      onChange={e => { const next = { ...value }; if (e.target.value === '') delete next[r.id]; else next[r.id] = e.target.value; onChange(next) }}
                      className={`${inputCls} text-right py-1`} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {left < 0 && <p className="text-sm text-red-600">These add up to {formatCurrency(fromCents(-left))} more than the payment.</p>}
      {left > 0 && <p className="text-sm text-amber-700">{formatCurrency(fromCents(left))} {leftoverLabel}</p>}
    </div>
  )
}
