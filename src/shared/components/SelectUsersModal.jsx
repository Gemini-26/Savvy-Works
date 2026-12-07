import { useEffect, useState } from 'react'
import { fetchClockableUsers } from '../services/workShiftService'
import { canClockInUser } from '../utils/teamClockRules'

// The floating clock button's "Clock-in a user" picker: a Team Leader picks
// other people who have their own login (former team members included, if
// General Settings allows) and clocks them in on their behalf.
//   rules       — userClockRules(...) for the signed-in person
//   disabledIds — users already clocked in (greyed out)
export default function SelectUsersModal({ profileId, rules, disabledIds, busy, error, onConfirm, onClose }) {
  const [users, setUsers] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)
  const [selected, setSelected] = useState([])
  const [search, setSearch] = useState('')

  useEffect(() => {
    fetchClockableUsers()
      .then(list => setUsers(list.filter(u => canClockInUser(rules, u, profileId))))
      .catch(err => setLoadError(err.message || 'Could not load users'))
      .finally(() => setLoading(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const term = search.trim().toLowerCase()
  const shown = term ? users.filter(u => (u.full_name || '').toLowerCase().includes(term)) : users
  const picked = selected.filter(id => !disabledIds?.has(id))

  function toggle(id) {
    setSelected(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id])
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-sm max-h-[85vh] overflow-y-auto">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <h2 className="text-base font-bold text-gray-900">Clock-in a user</h2>
          <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-600 text-xl leading-none">×</button>
        </div>

        <div className="px-5 py-4 space-y-3">
          <p className="text-sm text-gray-500">
            {rules.clockIn === 'former'
              ? 'Pick former team members who are with you.'
              : 'Pick people with their own login who are with you, former team members too.'}
            {' '}Their work shift starts now and shows you clocked them in. You then take a quick selfie of each of them on your phone.
          </p>

          {(loadError || error) && (
            <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-3 py-2 rounded">{loadError || error}</div>
          )}

          {users.length > 6 && (
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search by name"
              className="w-full px-3 py-2 text-sm rounded-lg border border-gray-300 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
          )}

          {loading ? (
            <p className="text-sm text-gray-400">Loading users…</p>
          ) : users.length === 0 ? (
            <p className="text-sm text-gray-400">
              {rules.clockIn === 'former' ? 'There are no former team members to clock in.' : 'There are no other active users to clock in.'}
            </p>
          ) : (
            <div className="space-y-1.5 max-h-64 overflow-y-auto">
              {shown.map(u => {
                const isDisabled = !!disabledIds?.has(u.id)
                const isSelected = !isDisabled && selected.includes(u.id)
                const sub = u.former_team_member_id
                  ? `${u.former_team_member?.role_title || 'Assistant'} · former team member`
                  : (u.role === 'admin' ? 'Admin' : u.role === 'viewer' ? 'Office' : u.role === 'driver' ? 'Driver' : 'Technician')
                return (
                  <button
                    key={u.id}
                    type="button"
                    disabled={isDisabled}
                    onClick={() => toggle(u.id)}
                    className={`w-full flex items-center gap-3 text-left px-3 py-2.5 rounded-lg border transition-colors ${isDisabled ? 'border-gray-200 bg-gray-50 opacity-60' : isSelected ? 'border-blue-400 bg-blue-50' : 'border-gray-200'}`}
                  >
                    <span className={`w-5 h-5 rounded flex items-center justify-center border flex-shrink-0 ${isSelected ? 'bg-blue-600 border-blue-600 text-white' : 'border-gray-300'}`}>
                      {isSelected && '✓'}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-medium text-gray-900 truncate">
                        {u.full_name || 'User'}
                        {isDisabled && <span className="ml-1.5 text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-full px-1.5 py-0.5 align-middle">Clocked in</span>}
                      </span>
                      <span className="block text-xs text-gray-500 truncate">{sub}</span>
                    </span>
                  </button>
                )
              })}
              {shown.length === 0 && <p className="text-sm text-gray-400">Nobody matches “{search}”.</p>}
            </div>
          )}

          <div className="flex gap-3 pt-2">
            <button
              type="button"
              disabled={busy || picked.length === 0}
              onClick={() => onConfirm(picked, users.filter(u => picked.includes(u.id)))}
              className="flex-1 bg-blue-600 text-white py-2 rounded text-sm font-semibold hover:bg-blue-700 disabled:opacity-50 transition-colors"
            >
              {busy ? 'Clocking in…' : picked.length > 0 ? `Clock in ${picked.length} user${picked.length === 1 ? '' : 's'}` : 'Pick a user'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded text-sm font-medium border border-gray-300 text-gray-600 hover:bg-gray-50 transition-colors"
            >
              Cancel
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
