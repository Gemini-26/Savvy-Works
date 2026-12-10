import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import PageContainer from '../../../shared/components/PageContainer.jsx'
import PageHeader from '../../../shared/components/PageHeader'
import EmptyState from '../../../shared/components/EmptyState'
import SearchBar from '../../../shared/components/SearchBar'
import Avatar from '../../../shared/components/Avatar'
import { fetchAllProfiles } from '../services/profileService'

const ROLE_COLORS = {
  admin:      'bg-purple-100 text-purple-700',
  technician: 'bg-blue-100 text-blue-700',
  viewer:     'bg-gray-100 text-gray-600',
  teamMember: 'bg-teal-100 text-teal-700',
}

// Team members with a log-in are technician logins linked to their team
// member record; show them as Team Member, like the Team Members pages do.
const typeOf = p => p.former_team_member_id && p.role !== 'admin' ? 'teamMember' : p.role
const typeLabel = t => t === 'teamMember' ? 'Team Member' : t

const FILTERS = [
  ['all',     'Everyone'],
  ['users',   'Users (technicians & admins)'],
  ['team',    'Team Members'],
  ['inactive','Inactive'],
]

export default function UserLogsPage() {
  const navigate = useNavigate()
  const [profiles, setProfiles] = useState([])
  const [loading,  setLoading]  = useState(true)
  const [error,    setError]    = useState(null)
  const [search,   setSearch]   = useState('')
  const [filter,   setFilter]   = useState('all')

  useEffect(() => {
    // Every log-in, active or not — the logs list must cover everyone.
    fetchAllProfiles()
      .then(setProfiles)
      .catch(err => setError(err.message || 'Failed to load users'))
      .finally(() => setLoading(false))
  }, [])

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase()
    return profiles.filter(p => {
      if (q && !`${p.full_name || ''} ${p.email || ''}`.toLowerCase().includes(q)) return false
      if (filter === 'users')    return p.is_active && typeOf(p) !== 'teamMember'
      if (filter === 'team')     return p.is_active && typeOf(p) === 'teamMember'
      if (filter === 'inactive') return !p.is_active
      return true
    })
  }, [profiles, search, filter])

  const count = key => profiles.filter(p =>
    key === 'all' ? true
    : key === 'inactive' ? !p.is_active
    : p.is_active && (typeOf(p) === 'teamMember') === (key === 'team')).length

  return (
    <PageContainer>
      <PageHeader title="User Logs" subtitle="Activity history for everyone with a log-in — logins, password changes, clock in/out, and job responses" />

      <div className="mt-4">
        <SearchBar value={search} onChange={setSearch} placeholder="Search by name or email…" />
      </div>

      {!loading && !error && (
        <div className="mt-3 flex flex-wrap gap-2">
          {FILTERS.map(([key, label]) => (
            <button key={key} type="button" onClick={() => setFilter(key)}
              className={`px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${filter === key ? 'bg-blue-600 border-blue-600 text-white' : 'border-gray-300 text-gray-600 hover:bg-gray-50'}`}>
              {label} ({count(key)})
            </button>
          ))}
        </div>
      )}

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg mt-4">
          {error}
        </div>
      )}

      {loading ? (
        <p className="text-sm text-gray-400 mt-4">Loading users…</p>
      ) : shown.length === 0 ? (
        <EmptyState title="No users found" description={search ? 'Nobody matches that search.' : 'There are no users to show logs for yet.'} />
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto mt-4">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs font-semibold text-gray-400 uppercase tracking-wider border-b border-gray-100 bg-gray-50">
                <th className="text-left px-5 py-3">Name</th>
                <th className="text-left px-5 py-3">Type</th>
                <th className="text-left px-5 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {shown.map(p => {
                const type = typeOf(p)
                return (
                  <tr
                    key={p.id}
                    onClick={() => navigate(`/users/logs/${p.id}`)}
                    className="hover:bg-blue-50 transition-colors cursor-pointer"
                  >
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-3">
                        <Avatar name={p.full_name} color={p.color} url={p.avatar_url} size={32} />
                        <div className="min-w-0">
                          <span className="font-medium text-gray-900">{p.full_name}</span>
                          {p.email && <p className="text-xs text-gray-400 truncate">{p.email}</p>}
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-3">
                      <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium capitalize whitespace-nowrap ${ROLE_COLORS[type] ?? 'bg-gray-100 text-gray-600'}`}>
                        {typeLabel(type)}
                      </span>
                    </td>
                    <td className="px-5 py-3">
                      <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${p.is_active ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                        {p.is_active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </PageContainer>
  )
}
