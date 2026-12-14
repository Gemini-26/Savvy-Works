import { useState } from 'react'
import { Plus, Check } from 'lucide-react'
import { HOLDINGS } from '../../../shared/division'
import { addStaffRole, setStaffRole, ACCESS_OPTIONS, accessLabel } from '../../../shared/services/staffRolesService'
import { inputCls } from './ui'

// "Role" on a staff member's sheet (Holdings Admin only): tap a role to give
// it to them, or "+" to add a new role. Every role opens either the Driver app
// or the Holdings Admin app; the database refuses an admin taking away their
// own admin access.
export default function StaffRolePicker({ person, isMe, roles, onRolesChange, onChanged }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [access, setAccess] = useState('driver')

  const currentId = person.staff_role_id

  async function give(role) {
    if (busy || role.id === currentId) return
    setBusy(true)
    setError('')
    setNote('')
    try {
      await setStaffRole(person.id, role.id)
      const moved = role.access !== person.role
      onChanged({ ...person, role: role.access, staff_role_id: role.id, staff_role: role })
      setNote(moved
        ? `${person.full_name} is now ${role.name} and gets the ${accessLabel('holdings', role.access)} after they tap Refresh or sign in again.`
        : `${person.full_name} is now ${role.name}.`)
      return true
    } catch (err) {
      setError(err.message || 'Could not change the role.')
      return false
    } finally {
      setBusy(false)
    }
  }

  async function handleAdd(e) {
    e.preventDefault()
    if (!name.trim()) { setError('Type a name for the new role.'); return }
    if (isMe && access !== 'admin') { setError('You can\'t give yourself a Driver role. Ask another admin.'); return }
    setBusy(true)
    setError('')
    let role
    try {
      role = await addStaffRole('holdings', name, access)
      if (!roles.some(r => r.id === role.id)) onRolesChange([...roles, role])
    } catch (err) {
      setError(err.message || 'Could not add the role.')
      setBusy(false)
      return
    }
    setBusy(false)
    if (await give(role)) {
      setAdding(false)
      setName('')
      setAccess('driver')
    }
  }

  return (
    <div>
      <h3 className="text-xs font-bold uppercase tracking-widest text-gray-500 mb-2">Role</h3>
      <div className="flex flex-wrap gap-2">
        {roles.map(r => {
          const selected = r.id === currentId
          const blocked = isMe && r.access !== 'admin'
          return (
            <button
              key={r.id}
              type="button"
              disabled={busy || blocked}
              onClick={() => give(r)}
              title={blocked ? 'You can\'t take away your own admin access' : accessLabel('holdings', r.access)}
              className="inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-sm font-semibold disabled:opacity-40"
              style={selected
                ? { background: HOLDINGS.blue, borderColor: HOLDINGS.blue, color: '#ffffff' }
                : { background: '#ffffff', borderColor: '#d4d4d4', color: '#0b0b0b' }}
            >
              {selected && <Check size={14} />}
              {r.name}
              {r.access === 'admin' && !selected && <span className="text-[10px] font-bold text-gray-500">ADMIN</span>}
            </button>
          )
        })}
        <button
          type="button"
          disabled={busy}
          onClick={() => { setAdding(a => !a); setError('') }}
          aria-label="Add a new role"
          title="Add a new role"
          className="inline-flex items-center justify-center w-9 h-9 rounded-full border-2 border-dashed disabled:opacity-40"
          style={{ borderColor: HOLDINGS.blue, color: HOLDINGS.blue }}
        >
          <Plus size={16} />
        </button>
      </div>

      {adding && (
        <form onSubmit={handleAdd} className="mt-3 rounded-xl border border-gray-200 p-3 space-y-3">
          <input
            autoFocus
            value={name}
            onChange={e => setName(e.target.value)}
            maxLength={60}
            placeholder="New role, e.g. Yard Manager"
            className={inputCls}
          />
          <div>
            <p className="text-xs font-semibold text-gray-600 mb-1.5">What do people with this role use?</p>
            <div className="grid grid-cols-2 gap-2">
              {ACCESS_OPTIONS.holdings.map(({ value, label, hint }) => (
                <label
                  key={value}
                  className="flex items-start gap-2 rounded-xl border px-3 py-2 text-sm cursor-pointer"
                  style={{ borderColor: access === value ? HOLDINGS.blue : '#e5e5e5' }}
                >
                  <input type="radio" name="access" checked={access === value} onChange={() => setAccess(value)} className="mt-0.5" />
                  <span>
                    <span className="block font-semibold text-gray-900">{label}</span>
                    <span className="block text-[11px] text-gray-500">
                      {hint}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </div>
          <div className="flex gap-2">
            <button type="submit" disabled={busy}
              className="rounded-xl px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              style={{ background: HOLDINGS.blue }}>
              {busy ? 'Saving…' : `Add role and give it to ${person.full_name?.split(' ')[0] || 'them'}`}
            </button>
            <button type="button" disabled={busy} onClick={() => { setAdding(false); setError('') }}
              className="rounded-xl px-4 py-2 text-sm font-semibold text-gray-600 hover:bg-gray-100">
              Cancel
            </button>
          </div>
        </form>
      )}

      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
      {note && <p className="mt-2 text-sm text-gray-700">{note}</p>}
    </div>
  )
}
