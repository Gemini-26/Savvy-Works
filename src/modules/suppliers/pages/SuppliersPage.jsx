import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import PageContainer from '../../../shared/components/PageContainer.jsx'
import PageHeader from '../../../shared/components/PageHeader'
import EmptyState from '../../../shared/components/EmptyState'
import PaginationBar from '../../../shared/components/PaginationBar'
import SearchBar from '../../../shared/components/SearchBar'
import { fetchSupplierList } from '../../finance/services/supplierService'

// Active / Inactive Suppliers — a read-only list, so the Dashboard's
// "Active Suppliers" tile opens the suppliers it counts.
export default function SuppliersPage({ active = true }) {
  const location = useLocation()
  const [rows, setRows] = useState([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(0)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState(null)
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 300)
    return () => clearTimeout(t)
  }, [search])

  useEffect(() => { load(0, true) }, [location.key, active, debouncedSearch])

  async function load(pageNum, replace = false) {
    if (replace) setLoading(true)
    else setLoadingMore(true)
    setError(null)
    try {
      const result = await fetchSupplierList(active, debouncedSearch, pageNum)
      setTotal(result.count ?? 0)
      setRows(prev => replace ? result.data : [...prev, ...result.data])
      setPage(pageNum)
    } catch (err) {
      setError(err.message || 'Failed to load suppliers')
    } finally {
      setLoading(false)
      setLoadingMore(false)
    }
  }

  return (
    <PageContainer>
      <PageHeader
        title={active ? 'Active Suppliers' : 'Inactive Suppliers'}
        subtitle={`${total} supplier${total === 1 ? '' : 's'} marked ${active ? 'active' : 'inactive'}`}
      />

      <SearchBar value={search} onChange={setSearch} placeholder="Search by name, contact or email…" />

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg">{error}</div>
      )}

      {loading ? (
        <p className="text-sm text-gray-400">Loading suppliers…</p>
      ) : rows.length === 0 ? (
        <EmptyState title="No suppliers found" description={active ? 'No active suppliers yet.' : 'No inactive suppliers.'} />
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs font-semibold text-gray-400 uppercase tracking-wider border-b border-gray-100 bg-gray-50">
                <th className="text-left px-4 py-3 w-10">#</th>
                <th className="text-left px-4 py-3">Supplier</th>
                <th className="text-left px-4 py-3">Contact</th>
                <th className="text-left px-4 py-3">Email</th>
                <th className="text-left px-4 py-3">Phone</th>
                <th className="text-left px-4 py-3">Mobile</th>
                <th className="text-left px-4 py-3">Address</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {rows.map((s, i) => (
                <tr key={s.id}>
                  <td className="px-4 py-3 text-gray-400 tabular-nums">{i + 1}</td>
                  <td className="px-4 py-3 font-medium text-gray-900 whitespace-nowrap">{s.name}</td>
                  <td className="px-4 py-3 text-gray-600 whitespace-nowrap">{s.contact_name || '—'}</td>
                  <td className="px-4 py-3 text-gray-600">{s.email || '—'}</td>
                  <td className="px-4 py-3 text-gray-600 whitespace-nowrap">{s.phone || '—'}</td>
                  <td className="px-4 py-3 text-gray-600 whitespace-nowrap">{s.mobile || '—'}</td>
                  <td className="px-4 py-3 text-gray-600 max-w-[220px] truncate">
                    {[s.address, s.city, s.postcode].filter(Boolean).join(', ') || '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <PaginationBar count={total} shown={rows.length} onLoadMore={() => load(page + 1)} loading={loadingMore} />
        </div>
      )}
    </PageContainer>
  )
}
