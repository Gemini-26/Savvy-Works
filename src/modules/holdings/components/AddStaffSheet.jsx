import { useState } from 'react'
import { Plus, Check, Eye, EyeOff, Shuffle } from 'lucide-react'
import { HOLDINGS, HOLDINGS_LOGIN_DOMAIN } from '../../../shared/division'
import { callCreateUser, fetchProfileIdForLogin } from '../../users/services/profileService'
import { ACCESS_OPTIONS, accessLabel, addStaffRole, setStaffRole } from '../../../shared/services/staffRolesService'
import { Sheet, Field, ErrorNote, PrimaryButton, inputCls } from './ui'

// "name@savvyholdings.co.za" from the first name typed.
function suggestEmail(fullName) {
  const first = (fullName || '').trim().split(/\s+/)[0]?.toLowerCase().replace(/[^a-z0-9]/g, '')
  return first ? `${first}@${HOLDINGS_LOGIN_DOMAIN}` : ''
}

// A temporary password that is easy to read out (no 0/O, 1/l/I).
function makePassword() {
  const letters = 'abcdefghjkmnpqrstuvwxyz'
  const digits = '23456789'
  const pick = (set, n) => Array.from(crypto.getRandomValues(new Uint32Array(n)), x => set[x % set.length]).join('')
  const word = pick(letters, 6)
  return `${word[0].toUpperCase()}${word.slice(1)}-${pick(digits, 4)}`
}

// Holdings › My staff › "Add staff": a Holdings Admin makes a Savvy Holdings
// login (the create-user function only lets a Holdings admin make Holdings
// logins) and gives it a role.
export default function AddStaffSheet({ roles, onRolesChange, onClose, onCreated }) {
  const [fullName, setFullName] = useState('')
  // null = follow the name (name@savvyholdings.co.za) until the admin types.
  const [typedEmail, setTypedEmail] = useState(null)
  const email = typedEmail ?? suggestEmail(fullName)
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState(makePassword)
  const [showPassword, setShowPassword] = useState(true)
  const [roleId, setRoleId] = useState(() => roles.find(r => r.access === 'driver')?.id || roles[0]?.id || '')
  const [adding, setAdding] = useState(false)
  const [newName, setNewName] = useState('')
  const [newAccess, setNewAccess] = useState('driver')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(null)

  const role = roles.find(r => r.id === roleId)

  async function handleAddRole() {
    if (!newName.trim()) { setError('Type a name for the new role.'); return }
    setSaving(true)
    setError('')
    try {
      const created = await addStaffRole('holdings', newName, newAccess)
      if (!roles.some(r => r.id === created.id)) onRolesChange([...roles, created])
      setRoleId(created.id)
      setAdding(false)
      setNewName('')
    } catch (err) {
      setError(err.message || 'Could not add the role.')
    } finally {
      setSaving(false)
    }
  }

  async function handleCreate(e) {
    e.preventDefault()
    if (!fullName.trim()) { setError('Type their full name.'); return }
    if (!email.trim()) { setError('Type their login email.'); return }
    if (password.length < 8) { setError('The password needs at least 8 characters.'); return }
    if (!role) { setError('Pick a role.'); return }
    setSaving(true)
    setError('')
    let created = false
    try {
      const { id: authUserId } = await callCreateUser({
        email: email.trim().toLowerCase(),
        password,
        full_name: fullName.trim(),
        role: role.access,
        phone: phone.trim() || null,
        color: HOLDINGS.blue,
        division: 'holdings',
      })
      created = true
      const profileId = await fetchProfileIdForLogin(authUserId)
      if (profileId) await setStaffRole(profileId, role.id)
      setDone({ name: fullName.trim(), email: email.trim().toLowerCase(), password, role })
      onCreated()
    } catch (err) {
      setError(created
        ? `${fullName.trim()}'s login was made, but the role "${role.name}" could not be set (${err.message}). Set it on their card.`
        : (err.message || 'Could not make the login.'))
      if (created) onCreated()
    } finally {
      setSaving(false)
    }
  }

  if (done) {
    return (
      <Sheet title="Login made" onClose={onClose} footer={<PrimaryButton className="w-full" onClick={onClose}>Done</PrimaryButton>}>
        <p className="text-sm text-gray-700">
          <strong>{done.name}</strong> can now sign in on the <strong>Holdings</strong> tab of the login page as {done.role.name}
          ({accessLabel('holdings', done.role.access)}). Give them these details:
        </p>
        <div className="rounded-xl border border-gray-200 divide-y divide-gray-100 text-sm">
          <div className="flex justify-between gap-3 px-3 py-2.5"><span className="text-gray-500">Email</span><span className="font-semibold text-gray-900 break-all">{done.email}</span></div>
          <div className="flex justify-between gap-3 px-3 py-2.5"><span className="text-gray-500">Password</span><span className="font-mono font-semibold text-gray-900">{done.password}</span></div>
        </div>
        <p className="text-xs text-gray-500">They can change the password themselves under Profile once signed in.</p>
      </Sheet>
    )
  }

  return (
    <Sheet
      title="Add staff"
      onClose={onClose}
      footer={(
        <PrimaryButton className="w-full" type="submit" form="add-staff-form" disabled={saving}>
          {saving ? 'Making login…' : 'Make login'}
        </PrimaryButton>
      )}
    >
      <form id="add-staff-form" onSubmit={handleCreate} className="space-y-4">
        <Field label="Full name">
          <input autoFocus value={fullName} onChange={e => setFullName(e.target.value)} placeholder="e.g. Thabo Nkosi" className={inputCls} />
        </Field>

        <Field label="Login email" hint={`Usually name@${HOLDINGS_LOGIN_DOMAIN}. They sign in with this.`}>
          <input type="email" value={email} onChange={e => setTypedEmail(e.target.value)}
            placeholder={`name@${HOLDINGS_LOGIN_DOMAIN}`} className={inputCls} autoComplete="off" />
        </Field>

        <Field label="Phone (optional)">
          <input type="tel" value={phone} onChange={e => setPhone(e.target.value)} placeholder="082 000 0000" className={inputCls} />
        </Field>

        <Field label="Temporary password" hint="At least 8 characters. You'll see it again on the next screen.">
          <span className="flex gap-2">
            <span className="relative flex-1">
              <input type={showPassword ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)}
                minLength={8} className={`${inputCls} pr-10 font-mono`} autoComplete="new-password" />
              <button type="button" onClick={() => setShowPassword(s => !s)} aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-gray-700">
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </span>
            <button type="button" onClick={() => setPassword(makePassword())} title="Make a new password"
              className="shrink-0 inline-flex items-center gap-1 rounded-xl border border-gray-300 px-3 text-sm font-semibold text-gray-700 hover:bg-gray-50">
              <Shuffle size={14} /> New
            </button>
          </span>
        </Field>

        <div>
          <span className="block text-xs font-semibold text-gray-600 mb-1">Role</span>
          <div className="flex flex-wrap gap-2">
            {roles.map(r => {
              const selected = r.id === roleId
              return (
                <button key={r.id} type="button" onClick={() => setRoleId(r.id)}
                  className="inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-sm font-semibold"
                  style={selected
                    ? { background: HOLDINGS.blue, borderColor: HOLDINGS.blue, color: '#ffffff' }
                    : { background: '#ffffff', borderColor: '#d4d4d4', color: '#0b0b0b' }}>
                  {selected && <Check size={14} />}
                  {r.name}
                  {r.access === 'admin' && !selected && <span className="text-[10px] font-bold text-gray-500">ADMIN</span>}
                </button>
              )
            })}
            <button type="button" onClick={() => { setAdding(a => !a); setError('') }} aria-label="Add a new role" title="Add a new role"
              className="inline-flex items-center justify-center w-9 h-9 rounded-full border-2 border-dashed"
              style={{ borderColor: HOLDINGS.blue, color: HOLDINGS.blue }}>
              <Plus size={16} />
            </button>
          </div>
          {role && <p className="text-[11px] text-gray-400 mt-1">{role.name} uses the {accessLabel('holdings', role.access)}.</p>}

          {adding && (
            <div className="mt-3 rounded-xl border border-gray-200 p-3 space-y-3">
              <input value={newName} onChange={e => setNewName(e.target.value)} maxLength={60}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); handleAddRole() } }}
                placeholder="New role, e.g. Yard Manager" className={inputCls} />
              <div className="grid grid-cols-2 gap-2">
                {ACCESS_OPTIONS.holdings.map(o => (
                  <label key={o.value} className="flex items-start gap-2 rounded-xl border px-3 py-2 text-sm cursor-pointer"
                    style={{ borderColor: newAccess === o.value ? HOLDINGS.blue : '#e5e5e5' }}>
                    <input type="radio" name="new-access" checked={newAccess === o.value} onChange={() => setNewAccess(o.value)} className="mt-0.5" />
                    <span>
                      <span className="block font-semibold text-gray-900">{o.label}</span>
                      <span className="block text-[11px] text-gray-500">{o.hint}</span>
                    </span>
                  </label>
                ))}
              </div>
              <button type="button" onClick={handleAddRole} disabled={saving}
                className="rounded-xl px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" style={{ background: HOLDINGS.blue }}>
                Add role
              </button>
            </div>
          )}
        </div>

        <ErrorNote>{error}</ErrorNote>
      </form>
    </Sheet>
  )
}
