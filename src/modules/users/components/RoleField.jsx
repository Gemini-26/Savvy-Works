import { useEffect, useState } from 'react'
import { Plus } from 'lucide-react'
import { ACCESS_OPTIONS, accessLabel, addStaffRole, fetchStaffRoles } from '../../../shared/services/staffRolesService'

const inputCls = 'w-full px-3 py-2 text-sm rounded border border-gray-300 focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white'

// Role drop-down for a division, with "+" to type a new role. The new role
// asks what it can use (its access level), so permissions stay the same ones.
// `value` is the chosen role (object) or null; onChange(role, { auto }) on
// every pick (auto = picked for them when the list loaded, not by the admin).
export default function RoleField({ division, value, onChange, preferAccess }) {
  const [roles, setRoles] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [access, setAccess] = useState(ACCESS_OPTIONS[division][0].value)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  // Load the division's roles; pick one with the preferred access level when
  // nothing (or a role from the other division) is chosen. The parent keys
  // this field by division, so switching division starts it afresh.
  useEffect(() => {
    let live = true
    fetchStaffRoles(division)
      .then(list => {
        if (!live) return
        setRoles(list)
        if (!value || value.division !== division) {
          onChange(list.find(r => r.access === preferAccess) || list[0] || null, { auto: true })
        }
      })
      .catch(err => live && setLoadError(err.message || 'Could not load roles'))
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload per division only
  }, [division])

  async function handleAdd() {
    if (!name.trim()) { setError('Type a name for the new role.'); return }
    setSaving(true)
    setError(null)
    try {
      const role = await addStaffRole(division, name, access)
      setRoles(prev => (prev.some(r => r.id === role.id) ? prev : [...prev, role]))
      onChange(role)
      setAdding(false)
      setName('')
    } catch (err) {
      setError(err.message || 'Could not add the role')
    } finally {
      setSaving(false)
    }
  }

  if (loadError) return <p className="text-sm text-red-600">{loadError}</p>
  if (!roles) return <p className="text-sm text-gray-400">Loading roles…</p>

  return (
    <div>
      <div className="flex gap-2">
        <select
          value={value?.id || ''}
          onChange={e => onChange(roles.find(r => r.id === e.target.value) || null)}
          className={inputCls}
        >
          {roles.map(r => (
            <option key={r.id} value={r.id}>
              {r.name}{r.name.toLowerCase() === accessLabel(division, r.access).toLowerCase() ? '' : ` — ${accessLabel(division, r.access)}`}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => { setAdding(a => !a); setError(null) }}
          title="Add a new role"
          aria-label="Add a new role"
          className="shrink-0 w-10 h-[38px] flex items-center justify-center rounded border border-dashed border-blue-400 text-blue-600 hover:bg-blue-50"
        >
          <Plus size={18} />
        </button>
      </div>

      {adding && (
        <div className="mt-2 rounded-lg border border-blue-200 bg-blue-50/40 p-3 space-y-3">
          <input
            autoFocus
            value={name}
            maxLength={60}
            onChange={e => setName(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); handleAdd() } }}
            placeholder="New role, e.g. Site Supervisor"
            className={inputCls}
          />
          <div>
            <p className="text-xs font-medium text-gray-600 mb-1.5">What do people with this role use?</p>
            <div className="grid sm:grid-cols-3 gap-2">
              {ACCESS_OPTIONS[division].map(o => (
                <label key={o.value}
                  className={`flex items-start gap-2 rounded border px-2.5 py-2 text-sm cursor-pointer bg-white ${access === o.value ? 'border-blue-500' : 'border-gray-200'}`}>
                  <input type="radio" name="new-role-access" checked={access === o.value} onChange={() => setAccess(o.value)} className="mt-0.5" />
                  <span>
                    <span className="block font-semibold text-gray-900">{o.label}</span>
                    <span className="block text-[11px] text-gray-500">{o.hint}</span>
                  </span>
                </label>
              ))}
            </div>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={handleAdd} disabled={saving}
              className="bg-blue-600 text-white px-4 py-1.5 rounded text-sm font-semibold hover:bg-blue-700 disabled:opacity-50">
              {saving ? 'Adding…' : 'Add role'}
            </button>
            <button type="button" onClick={() => { setAdding(false); setError(null) }} disabled={saving}
              className="px-3 py-1.5 rounded text-sm font-medium text-gray-600 hover:bg-gray-100">
              Cancel
            </button>
          </div>
        </div>
      )}

      {error && <p className="text-sm text-red-600 mt-1">{error}</p>}
      {value && (
        <p className="text-xs text-gray-500 mt-1">
          {value.name} uses the <strong>{accessLabel(division, value.access)}</strong>.
        </p>
      )}
    </div>
  )
}
