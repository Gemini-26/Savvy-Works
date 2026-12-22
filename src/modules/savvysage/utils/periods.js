import { toDateStr } from '../../../shared/utils/formatDate'

const month = (y, m) => new Date(y, m, 1)
const lastDay = (y, m) => new Date(y, m + 1, 0)

// SARS two-month VAT periods. Category A ends in odd months (Jan, Mar…),
// category B in even months (Feb, Apr…).
export function vatPeriod(category, back = 0, today = new Date()) {
  const m = today.getMonth()
  const endsThisMonth = category === 'A' ? m % 2 === 0 : m % 2 === 1
  const end = (endsThisMonth ? m : m + 1) - back * 2
  const y = today.getFullYear()
  return { from: toDateStr(month(y, end - 1)), to: toDateStr(lastDay(y, end)) }
}

export function presets(today = new Date()) {
  const y = today.getFullYear(), m = today.getMonth()
  const fy = m >= 2 ? y : y - 1 // March to February
  return [
    { label: 'This month', from: toDateStr(month(y, m)), to: toDateStr(lastDay(y, m)) },
    { label: 'Last month', from: toDateStr(month(y, m - 1)), to: toDateStr(lastDay(y, m - 1)) },
    { label: 'Last 3 months', from: toDateStr(month(y, m - 2)), to: toDateStr(lastDay(y, m)) },
    { label: 'Tax year (Mar–Feb)', from: toDateStr(month(fy, 2)), to: toDateStr(lastDay(fy + 1, 1)) },
  ]
}
