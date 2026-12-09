import { useState, useEffect, useMemo } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { Eye, ArrowRightCircle } from 'lucide-react'
import PageContainer from '../../../shared/components/PageContainer.jsx'
import PageHeader from '../../../shared/components/PageHeader'
import EmptyState from '../../../shared/components/EmptyState'
import PaginationBar from '../../../shared/components/PaginationBar'
import FilterBar from '../../../shared/components/FilterBar'
import AssigneesCell from '../../../shared/components/AssigneesCell'
import useListFilters from '../../../shared/hooks/useListFilters'
import { fetchStaffOptions, toOptions } from '../../../shared/utils/listFilters'
import { SA_PROVINCES } from '../../../shared/constants/regions'
import QuotePreviewModal from '../components/QuotePreviewModal'
import { fetchQuotes, convertQuoteToJob, canConvertQuote, confirmConvertQuote } from '../services/quoteService'
import { formatCurrency } from '../../../shared/utils/formatCurrency'
import { formatDate } from '../../../shared/utils/formatDate'

const STATUS_COLORS = {
  draft:     'bg-gray-100 text-gray-600',
  sent:      'bg-blue-100 text-blue-700',
  actioned:  'bg-yellow-100 text-yellow-700',
  accepted:  'bg-green-100 text-green-700',
  rejected:  'bg-red-100 text-red-600',
  converted: 'bg-teal-100 text-teal-700',
}

function StatusBadge({ status }) {
  const cls   = STATUS_COLORS[status] ?? 'bg-gray-100 text-gray-600'
  const label = status?.replace(/_/g, ' ') ?? '—'
  return (
    <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-semibold capitalize ${cls}`}>
      {label}
    </span>
  )
}

const TITLES = {
  open:      'Open Quotes',
  draft:     'Draft Quotes',
  actioned:  'Actioned Quotes',
  accepted:  'Accepted Quotes',
  converted: 'Converted Quotes',
}

export default function QuotesPage({ statusFilter }) {
  const navigate = useNavigate()
  const location = useLocation()
  const [quotes,      setQuotes]      = useState([])
  const [total,       setTotal]       = useState(0)
  const [page,        setPage]        = useState(0)
  const [loadingMore, setLoadingMore] = useState(false)
  const [loading,     setLoading]     = useState(true)
  const [error,       setError]       = useState(null)
  const { search, setSearch, filters, setFilters, debouncedSearch, debouncedFilters, filterKey } = useListFilters()
  const [staff, setStaff] = useState([])
  const [previewId,    setPreviewId]    = useState(null)
  const [convertingId, setConvertingId] = useState(null)

  useEffect(() => { fetchStaffOptions().then(setStaff).catch(() => {}) }, [])

  useEffect(() => {
    setQuotes([])
    setTotal(0)
    setPage(0)
    load(0, true)
  }, [location.key, statusFilter, debouncedSearch, filterKey])

  async function load(pageNum, replace = false) {
    if (replace) setLoading(true)
    else setLoadingMore(true)
    setError(null)
    try {
      const result = await fetchQuotes(statusFilter, pageNum, debouncedSearch, debouncedFilters)
      setTotal(result.count ?? 0)
      setQuotes(prev => replace ? result.data : [...prev, ...result.data])
      setPage(pageNum)
    } catch (err) {
      setError(err.message || 'Failed to load quotes')
    } finally {
      setLoading(false)
      setLoadingMore(false)
    }
  }

  const filterFields = useMemo(() => [
    { key: 'quoteRef',    label: 'Quote Ref',    type: 'text', placeholder: 'Quote ref' },
    { key: 'customer',    label: 'Customer',     type: 'text', placeholder: 'Customer name, email or phone' },
    { key: 'title',       label: 'Title',        type: 'text', placeholder: 'Quote title' },
    { key: 'siteAddress', label: 'Site Address', type: 'text', placeholder: 'Site address, city, postcode' },
    { key: 'jobRef',      label: 'Job Ref',      type: 'text', placeholder: 'Converted job ref' },
    { key: 'leadRef',     label: 'Lead Ref',     type: 'text', placeholder: 'Lead ref' },
    { key: 'keywords',    label: 'Keywords',     type: 'text', placeholder: 'Any words', hint: 'Searches the title, notes and terms' },
    { key: 'technician',  label: 'Assigned To',  type: 'multi', options: staff },
    ...(statusFilter ? [] : [{ key: 'status', label: 'Status', type: 'multi', options: toOptions(Object.keys(STATUS_COLORS)) }]),
    { key: 'province',    label: 'Province',     type: 'multi', options: toOptions(SA_PROVINCES) },
    { key: 'issued',      label: 'Issued On',    type: 'dateRange' },
    { key: 'validUntil',  label: 'Valid Until',  type: 'dateRange' },
    { key: 'created',     label: 'Created On',   type: 'dateRange' },
    { key: 'total',       label: 'Total (R)',    type: 'numberRange' },
  ], [statusFilter, staff])

  const filtering = !!debouncedSearch || filterKey !== '{}'

  const title    = TITLES[statusFilter] ?? 'All Quotes'
  const subtitle = statusFilter === 'open' ? 'Draft, sent, actioned or accepted — not yet converted or rejected'
                 : statusFilter ? `Quotes with status "${statusFilter}"` : 'All customer quotes'

  async function handleConvert(e, quote) {
    e.stopPropagation()
    if (!confirmConvertQuote(quote)) return
    setConvertingId(quote.id)
    setError(null)
    try {
      const job = await convertQuoteToJob(quote)
      navigate(`/jobs/${job.id}`)
    } catch (err) {
      setError(err.message || 'Failed to convert quote to job')
      setConvertingId(null)
    }
  }

  return (
    <PageContainer>
      <div className="flex items-center justify-between mb-6">
        <PageHeader title={title} subtitle={subtitle} />
        <button
          onClick={() => navigate('/quotes/new')}
          className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-blue-700 transition-colors"
        >
          + New Quote
        </button>
      </div>

      <FilterBar
        search={search}
        onSearchChange={setSearch}
        placeholder="Search quote ref, title, customer, address…"
        fields={filterFields}
        values={filters}
        onChange={setFilters}
        defaultOpen={!statusFilter}
      />

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg mb-4">
          {error}
        </div>
      )}

      {loading ? (
        <p className="text-sm text-gray-400">Loading quotes…</p>
      ) : quotes.length === 0 ? (
        <EmptyState
          title="No quotes found"
          description={filtering ? 'No quotes match your search or filters.' : 'Create your first quote to send to a customer.'}
        />
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs font-semibold text-gray-400 uppercase tracking-wider border-b border-gray-100">
                <th className="text-left px-5 py-3">Quote Ref.</th>
                <th className="text-left px-5 py-3">Title</th>
                <th className="text-left px-5 py-3">Customer</th>
                <th className="text-left px-5 py-3">Assigned To</th>
                <th className="text-left px-5 py-3">Issued</th>
                <th className="text-left px-5 py-3">Valid Until</th>
                <th className="text-right px-5 py-3">Total</th>
                <th className="text-left px-5 py-3">Status</th>
                <th className="text-right px-5 py-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {quotes.map((q) => {
                const canConvert = canConvertQuote(q)
                return (
                  <tr
                    key={q.id}
                    onClick={() => navigate(`/quotes/${q.id}`)}
                    className="hover:bg-blue-50 transition-colors cursor-pointer"
                  >
                    <td className="px-5 py-3 font-mono text-xs text-gray-500">{q.quote_ref ?? '—'}</td>
                    <td className="px-5 py-3 font-medium text-gray-900">{q.title ?? '—'}</td>
                    <td className="px-5 py-3 text-gray-600">{q.customers?.customer_name ?? '—'}</td>
                    <AssigneesCell names={q.profiles?.full_name ? [q.profiles.full_name] : []} />
                    <td className="px-5 py-3 text-gray-600">{formatDate(q.issue_date)}</td>
                    <td className="px-5 py-3 text-gray-600">{formatDate(q.valid_until)}</td>
                    <td className="px-5 py-3 text-right font-medium text-gray-900">{formatCurrency(q.total)}</td>
                    <td className="px-5 py-3"><StatusBadge status={q.status} /></td>
                    <td className="px-5 py-3">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          title="Preview quote"
                          onClick={e => { e.stopPropagation(); setPreviewId(q.id) }}
                          className="flex items-center gap-1 px-2 py-1 rounded border border-gray-300 text-xs font-medium text-gray-600 hover:border-blue-300 hover:text-blue-600 hover:bg-blue-50 transition-colors"
                        >
                          <Eye size={14} /> Preview
                        </button>
                        {canConvert && (
                          <button
                            type="button"
                            title="Convert to job"
                            onClick={e => handleConvert(e, q)}
                            disabled={convertingId === q.id}
                            className="flex items-center gap-1 px-2 py-1 rounded border border-teal-300 text-xs font-medium text-teal-700 bg-teal-50 hover:bg-teal-100 transition-colors disabled:opacity-50"
                          >
                            <ArrowRightCircle size={14} /> {convertingId === q.id ? 'Converting…' : 'Convert'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>

          <PaginationBar
            count={total}
            shown={quotes.length}
            onLoadMore={() => load(page + 1)}
            loading={loadingMore}
          />
        </div>
      )}

      {previewId && (
        <QuotePreviewModal
          quoteId={previewId}
          onClose={() => setPreviewId(null)}
          onConverted={() => load(0, true)}
        />
      )}
    </PageContainer>
  )
}
