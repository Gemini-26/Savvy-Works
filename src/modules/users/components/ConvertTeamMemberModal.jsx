import { useState } from 'react'
import { X, Wrench, ShieldCheck, HardHat } from 'lucide-react'
import { convertTeamMemberToUser } from '../services/teamMembersService'

const inputCls = 'w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white'

const ROLES = [
  { value: 'team_member', label: 'Team Member', icon: HardHat,     hint: 'Team Member view: their hours, jobs and clock-ins with a Team Leader' },
  { value: 'technician',  label: 'Technician',  icon: Wrench,      hint: 'Full technician app: jobs, clock-ins, site photos, clocks in others' },
  { value: 'admin',       label: 'Admin',       icon: ShieldCheck, hint: 'Full access to the office side of the system' },
]

// Turns a team member (no login) into an app user (login + profile).
// The team member record stays, deactivated, so their past clock-ins,
// on-site hours and documents are kept.
export default function ConvertTeamMemberModal({ member, clockedIn = false, onClose, onConverted }) {
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState(member.phone || '')
  const [role, setRole] = useState('team_member')
  const [setPasswordNow, setSetPasswordNow] = useState(true)
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  async function handleSubmit(e) {
    e.preventDefault()
    setError(null)
    if (!email.trim()) return setError('An email address is required — it is what they log in with.')
    if (setPasswordNow) {
      if (password.length < 8) return setError('The password must be at least 8 characters.')
      if (password !== confirm) return setError('The two passwords do not match.')
    }
    setSaving(true)
    try {
      const result = await convertTeamMemberToUser(member, {
        email: email.trim(),
        phone: phone.trim(),
        role,
        password: setPasswordNow ? password : null,
      })
      onConverted(result)
    } catch (err) {
      setError(err.message || 'Failed to make this team member a user')
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <form onSubmit={handleSubmit} onClick={e => e.stopPropagation()}
        className="bg-white rounded-xl shadow-xl w-full max-w-lg max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 shrink-0">
          <div>
            <h2 className="font-semibold text-gray-900">Create a log-in</h2>
            <p className="text-xs text-gray-500 mt-0.5">{member.full_name}</p>
          </div>
          <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-600" aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="px-5 py-4 space-y-4 overflow-y-auto">
          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1">Email (login)<span className="text-red-500 ml-0.5">*</span></label>
            <input type="email" required autoFocus value={email} onChange={e => setEmail(e.target.value)} placeholder="name@example.com" className={inputCls} />
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1">Phone</label>
            <input type="tel" value={phone} onChange={e => setPhone(e.target.value)} placeholder="082 000 0000" className={inputCls} />
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-600 mb-1">They will be</label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {ROLES.map(r => {
                const Icon = r.icon
                const selected = role === r.value
                return (
                  <button key={r.value} type="button" onClick={() => setRole(r.value)}
                    className={`text-left rounded-lg border px-3 py-2.5 transition-colors ${selected ? 'border-blue-500 bg-blue-50 ring-1 ring-blue-500' : 'border-gray-200 hover:border-gray-300'}`}>
                    <span className={`flex items-center gap-1.5 text-sm font-semibold ${selected ? 'text-blue-700' : 'text-gray-800'}`}>
                      <Icon size={14} />{r.label}
                    </span>
                    <span className="block text-[11px] text-gray-500 mt-0.5 leading-snug">{r.hint}</span>
                  </button>
                )
              })}
            </div>
          </div>

          <div>
            <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
              <input type="checkbox" checked={setPasswordNow} onChange={e => setSetPasswordNow(e.target.checked)} className="rounded border-gray-300" />
              Create a password for them now
            </label>
            {setPasswordNow ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2">
                <input type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="Password (min. 8)" minLength={8} autoComplete="new-password" className={inputCls} />
                <input type="password" value={confirm} onChange={e => setConfirm(e.target.value)} placeholder="Confirm password" autoComplete="new-password" className={inputCls} />
              </div>
            ) : (
              <p className="text-[11px] text-gray-500 mt-1.5">
                They won't be able to log in yet. Set their password later from their user page (Change Password).
              </p>
            )}
          </div>

          <p className="text-xs text-gray-500 bg-blue-50 border border-blue-100 rounded-lg px-3 py-2">
            {role === 'technician'
              ? `${member.full_name} moves to Active Users as a technician and clocks in on their own phone from now on.`
              : `${member.full_name} stays on Active Team Members (marked “Has login”) and clocks in on their own phone from now on.`}
            {' '}Their past clock-ins, on-site hours and documents come with them.
          </p>

          <p className="text-xs text-gray-500 bg-gray-50 border border-gray-200 rounded-lg px-3 py-2">
            Their login email{setPasswordNow ? ' and password are' : ' is'} saved, encrypted, in the Credential Vault (Users › Credential Vault).
          </p>

          {clockedIn && (
            <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
              They are clocked in as a team member right now. That clock-in stays open until it is clocked out (or the 17:00 auto clock-out).
            </p>
          )}

          {error && <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-3 py-2 rounded-lg">{error}</div>}
        </div>

        <div className="flex justify-end gap-2 px-5 py-4 border-t border-gray-100 shrink-0">
          <button type="button" onClick={onClose} className="px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-50 rounded-lg">Cancel</button>
          <button type="submit" disabled={saving}
            className="px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-50">
            {saving ? 'Creating log-in…' : 'Create Log-in'}
          </button>
        </div>
      </form>
    </div>
  )
}
