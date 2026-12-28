import { Fragment, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import PageContainer from '../../../shared/components/PageContainer.jsx'
import PageHeader from '../../../shared/components/PageHeader'
import EmptyState from '../../../shared/components/EmptyState'
import SearchBar from '../../../shared/components/SearchBar'
import DateRangeFilter from '../../../shared/components/DateRangeFilter'
import PaginationBar from '../../../shared/components/PaginationBar'
import { isValidRange, makeRange } from '../../../shared/utils/dateRange'
import { formatDate, formatDateTime } from '../../../shared/utils/formatDate'
import { formatCurrency } from '../../../shared/utils/formatCurrency'
import { useSettingsState } from '../settingsStore'
import { fetchChangeLog, LOGGED_RECORDS } from '../services/changeLogService'

// Stored field names that don't read well on screen; the rest are tidied by
// fieldLabel ("site_postcode" → "Site postcode").
const FIELD_LABELS = {
  county: 'Province', site_county: 'Site province', supplier_county: 'Supplier province',
  customer_id: 'Customer', supplier_id: 'Supplier', assigned_to: 'Assigned to',
  vat_no: 'VAT number', company_reg: 'Company reg. number', payment_terms_days: 'Payment terms (days)',
}
const MONEY = new Set(['total', 'credit_limit'])
const DATES = new Set(['issue_date', 'due_date', 'valid_until', 'start_date', 'complete_by'])
const LINKED = new Set(['customer_id', 'supplier_id', 'assigned_to'])
const PREVIEW = 4   // changes shown before "Show all"

function fieldLabel(field) {
  const words = field.replace(/_/g, ' ')
  return FIELD_LABELS[field] ?? words.charAt(0).toUpperCase() + words.slice(1)
}

function shownValue(field, value, names) {
  if (value === null || value === undefined || value === '') return null
  if (LINKED.has(field)) return names[value] ?? 'Someone or something since removed'
  if (MONEY.has(field)) return formatCurrency(value)
  if (field === 'scheduled_for') return formatDateTime(value)
  if (DATES.has(field)) return formatDate(value.slice(0, 10))
  if (field === 'active') return value === 'true' ? 'Yes' : 'No'
  return value
}

function Value({ field, value, names, className }) {
  const text = shownValue(field, value, names)
  if (text === null) return <span className="italic text-gray-400">blank</span>
  return <span className={`whitespace-pre-line break-words ${className}`}>{text}</span>
}

function Entry({ entry, names }) {
  const [all, setAll] = useState(false)
  const deleted = entry.action === 'deleted'
  const record = LOGGED_RECORDS[entry.table_name]
  const name = entry.record_name || 'No name'
  const changes = all ? entry.changes : entry.changes.slice(0, PREVIEW)

  return (
    <li className="px-5 py-4">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
        <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${deleted ? 'bg-red-100 text-red-700' : 'bg-blue-100 text-blue-700'}`}>
          {deleted ? 'Deleted' : 'Edited'}
        </span>
        <span className="text-gray-500">{record?.label ?? entry.table_name}</span>
        {!deleted && record?.path
          ? <Link to={record.path(entry.record_id)} className="font-semibold text-blue-700 hover:underline">{name}</Link>
          : <span className="font-semibold text-gray-900">{name}</span>}
        <span className="text-xs text-gray-500 sm:ml-auto">
          {entry.done_by_name || 'Unknown person'} · {formatDateTime(entry.created_at)}
        </span>
      </div>

      {changes.length > 0 ? (
        <dl className="mt-2 grid grid-cols-1 sm:grid-cols-[11rem_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
          {changes.map(c => (
            <Fragment key={c.field}>
              <dt className="text-gray-500">{fieldLabel(c.field)}</dt>
              <dd className="min-w-0 text-gray-800">
                <Value field={c.field} value={c.from} names={names} className={deleted ? '' : 'text-gray-500 line-through'} />
                {!deleted && <>
                  <span className="mx-2 text-gray-400" aria-label="changed to">→</span>
                  <Value field={c.field} value={c.to} names={names} className="font-medium" />
                </>}
              </dd>
            </Fragment>
          ))}
        </dl>
      ) : (
        <p className="mt-2 text-sm text-gray-400">The record had no details filled in.</p>
      )}
      {entry.changes.length > PREVIEW && (
        <button type="button" onClick={() => setAll(v => !v)} className="mt-2 text-xs font-semibold text-blue-700 hover:underline">
          {all ? 'Show less' : `Show all ${entry.changes.length} fields`}
        </button>
      )}
    </li>
  )
}

const selectCls = 'px-3 py-2 text-sm rounded border border-gray-300 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500'

export default function ChangeLogPage() {
  const { profile } = useSettingsState()
  const isAdmin = profile?.role === 'admin'
  const [table, setTable]   = useState('')
  const [action, setAction] = useState('')
  const [search, setSearch] = useState('')
  const [range, setRange]   = useState(() => makeRange('7d'))
  const [result, setResult] = useState({ entries: [], count: 0, names: {} })
  const [page, setPage]     = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError]   = useState(null)
  const request = useRef(0)   // an older reply never replaces a newer one

  async function load(nextPage) {
    const mine = ++request.current
    setLoading(true)
    setError(null)
    try {
      const got = await fetchChangeLog({ table, action, search, range }, nextPage)
      if (mine !== request.current) return
      setPage(nextPage)
      setResult(prev => nextPage === 0 ? got : {
        // Something logged since page 1 shifts the pages; don't show it twice.
        entries: [...prev.entries, ...got.entries.filter(e => !prev.entries.some(p => p.id === e.id))],
        count: got.count,
        names: { ...prev.names, ...got.names },
      })
    } catch (err) {
      if (mine === request.current) setError(err.message || 'Could not load the change log')
    } finally {
      if (mine === request.current) setLoading(false)
    }
  }

  useEffect(() => {
    if (!isAdmin || !isValidRange(range)) return
    const t = setTimeout(() => load(0), 250)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, table, action, search, range])

  if (!isAdmin) {
    return (
      <PageContainer>
        <PageHeader title="Change Log" />
        <EmptyState title="Admins only" description="Only an admin can read the change log." />
      </PageContainer>
    )
  }

  const { entries, count, names } = result
  return (
    <PageContainer>
      <PageHeader title="Change Log" subtitle="Who edited or deleted customers, leads, suppliers, quotes, invoices, jobs and purchase orders" />

      <div className="space-y-3">
        <SearchBar value={search} onChange={setSearch} placeholder="Search by record or person…" />
        <div className="flex flex-wrap items-center gap-3">
          <select value={table} onChange={e => setTable(e.target.value)} className={selectCls} aria-label="Record type">
            <option value="">All records</option>
            {Object.entries(LOGGED_RECORDS).map(([key, r]) => <option key={key} value={key}>{r.label}s</option>)}
          </select>
          <select value={action} onChange={e => setAction(e.target.value)} className={selectCls} aria-label="What happened">
            <option value="">Edited and deleted</option>
            <option value="edited">Edited only</option>
            <option value="deleted">Deleted only</option>
          </select>
          <DateRangeFilter value={range} onChange={setRange} />
        </div>
      </div>

      {error && <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg">{error}</div>}

      {!error && (loading && entries.length === 0 ? (
        <p className="text-sm text-gray-400">Loading…</p>
      ) : entries.length === 0 ? (
        <EmptyState title="Nothing logged" description="No changes match these filters. Changes are only logged from the day the log was switched on." />
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <ul className="divide-y divide-gray-100">
            {entries.map(e => <Entry key={e.id} entry={e} names={names} />)}
          </ul>
          <PaginationBar count={count} shown={entries.length} loading={loading} onLoadMore={() => load(page + 1)} />
        </div>
      ))}
    </PageContainer>
  )
}
