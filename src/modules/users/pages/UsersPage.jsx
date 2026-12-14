import { useEffect, useState } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import PageContainer from '../../../shared/components/PageContainer.jsx'
import PageHeader from '../../../shared/components/PageHeader'
import EmptyState from '../../../shared/components/EmptyState'
import PaginationBar from '../../../shared/components/PaginationBar'
import SearchBar from '../../../shared/components/SearchBar'
import Avatar from '../../../shared/components/Avatar'
import { fetchProfiles } from '../services/profileService'
import { fetchConvertedUsers } from '../services/teamMembersService'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { fetchKitSummaries, kitLink } from '../../items/services/kitSummaryService'

const ROLE_COLORS = {
  admin:      'bg-purple-100 text-purple-700',
  technician: 'bg-blue-100 text-blue-700',
  viewer:     'bg-gray-100 text-gray-600',
}

// Three small links per person: tools, inventory and vehicle, each opening
// that part of Active Assets › Tools & Inventory › {person}.
function KitLinks({ kit, onOpen }) {
  if (!kit) kit = { tools: 0, inventory: 0, vehicles: [] }
  const link = (sub, text, muted) => (
    <button type="button" onClick={e => { e.stopPropagation(); onOpen(sub) }}
      className={`text-xs font-medium whitespace-nowrap hover:underline ${muted ? 'text-gray-400' : 'text-blue-600'}`}>
      {text}
    </button>
  )
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
      {link('tools', `${kit.tools} tool${kit.tools === 1 ? '' : 's'}`, !kit.tools)}
      <span className="text-gray-300">·</span>
      {link('inventory', `${kit.inventory} inventory`, !kit.inventory)}
      <span className="text-gray-300">·</span>
      {link('vehicle', kit.vehicles.length ? kit.vehicles.map(v => v.registration).join(', ') : 'No vehicle', !kit.vehicles.length)}
    </div>
  )
}

export default function UsersPage({ activeOnly = true }) {
  const navigate = useNavigate()
  const location = useLocation()
  const { isAdmin } = useCurrentUser()
  const [profiles,    setProfiles]    = useState([])
  const [total,       setTotal]       = useState(0)
  const [page,        setPage]        = useState(0)
  const [loadingMore, setLoadingMore] = useState(false)
  const [loading,     setLoading]     = useState(true)
  const [error,       setError]       = useState(null)
  const [search,      setSearch]      = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  // Users who used to be team members are listed under Team Members instead.
  const [convertedCount, setConvertedCount] = useState(0)
  // Each person's tools, inventory and vehicle (admins only), keyed by profile id.
  const [kits, setKits] = useState({})
  useEffect(() => {
    if (!isAdmin || profiles.length === 0) return
    fetchKitSummaries(profiles.map(p => p.id)).then(setKits).catch(() => setKits({}))
  }, [isAdmin, profiles])
  useEffect(() => {
    fetchConvertedUsers(activeOnly).then(rows => setConvertedCount(rows.length)).catch(() => {})
  }, [activeOnly])

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 300)
    return () => clearTimeout(t)
  }, [search])

  useEffect(() => {
    setProfiles([])
    setTotal(0)
    setPage(0)
    load(0, true)
  }, [location.key, activeOnly, debouncedSearch])

  async function load(pageNum, replace = false) {
    if (replace) setLoading(true)
    else setLoadingMore(true)
    setError(null)
    try {
      const result = await fetchProfiles(activeOnly, pageNum, debouncedSearch, { leadersOnly: true })
      setTotal(result.count ?? 0)
      setProfiles(prev => replace ? result.data : [...prev, ...result.data])
      setPage(pageNum)
    } catch (err) {
      setError(err.message || 'Failed to load users')
    } finally {
      setLoading(false)
      setLoadingMore(false)
    }
  }

  const title    = activeOnly ? 'Active Users' : 'Inactive Users'
  const subtitle = activeOnly
    ? 'Team Leaders and office staff. Assistants, labourers and other former team members are under Team Members.'
    : 'Deactivated Team Leaders and office staff'

  return (
    <PageContainer>
      <div className="flex items-center justify-between">
        <PageHeader title={title} subtitle={subtitle} />
        {isAdmin && (
          <button
            onClick={() => navigate('/users/new')}
            className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-blue-700 transition-colors"
          >
            + New User
          </button>
        )}
      </div>

      <div className="mt-4">
        <SearchBar value={search} onChange={setSearch} placeholder="Search by name or email…" />
      </div>

      {convertedCount > 0 && (
        <button type="button" onClick={() => navigate(activeOnly ? '/users/team/active' : '/users/team/inactive')}
          className="mt-3 w-full text-left text-sm bg-blue-50 border border-blue-200 text-blue-800 rounded-lg px-4 py-2.5 hover:bg-blue-100">
          {convertedCount} {activeOnly ? '' : 'inactive '}{convertedCount === 1 ? 'person who used to be a team member has' : 'people who used to be team members have'} a login
          but {convertedCount === 1 ? 'is' : 'are'} listed under <strong>{activeOnly ? 'Active' : 'Inactive'} Team Members</strong> →
        </button>
      )}

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg mt-4">
          {error}
        </div>
      )}

      {loading ? (
        <p className="text-sm text-gray-400 mt-4">Loading users…</p>
      ) : profiles.length === 0 ? (
        <EmptyState
          title={activeOnly ? 'No users found' : 'No inactive users'}
          description={activeOnly
            ? 'Add your first technician or staff member to get started.'
            : 'Everyone on the team is currently active.'}
        />
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden mt-4">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs font-semibold text-gray-400 uppercase tracking-wider border-b border-gray-100 bg-gray-50">
                <th className="text-left px-5 py-3">Name</th>
                <th className="text-left px-5 py-3">Role</th>
                {isAdmin && <th className="text-left px-5 py-3">Tools, inventory and vehicle</th>}
                <th className="text-left px-5 py-3">Email</th>
                <th className="text-left px-5 py-3">Phone</th>
                <th className="text-left px-5 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {profiles.map(p => (
                <tr
                  key={p.id}
                  onClick={() => navigate(`/users/${p.id}`)}
                  className="hover:bg-blue-50 transition-colors cursor-pointer"
                >
                  <td className="px-5 py-3">
                    <div className="flex items-center gap-3">
                      <Avatar name={p.full_name} color={p.color} url={p.avatar_url} size={32} />
                      <span className="font-medium text-gray-900">{p.full_name}</span>
                    </div>
                  </td>
                  <td className="px-5 py-3">
                    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium capitalize ${ROLE_COLORS[p.role] ?? 'bg-gray-100 text-gray-600'}`}>
                      {p.staff_role?.name || p.role}
                    </span>
                  </td>
                  {isAdmin && (
                    <td className="px-5 py-3">
                      <KitLinks kit={kits[p.id]} onOpen={sub => navigate(kitLink(p.id, sub))} />
                    </td>
                  )}
                  <td className="px-5 py-3 text-gray-600">{p.email || '—'}</td>
                  <td className="px-5 py-3 text-gray-600">{p.phone || '—'}</td>
                  <td className="px-5 py-3">
                    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${p.is_active ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                      {p.is_active ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <PaginationBar
            count={total}
            shown={profiles.length}
            onLoadMore={() => load(page + 1)}
            loading={loadingMore}
          />
        </div>
      )}
    </PageContainer>
  )
}
