import { useState } from 'react'
import { ArrowRight, CheckCircle2 } from 'lucide-react'
import { callChangeLogin, callChangePassword } from '../services/profileService'
import DivisionBadge from '../../../shared/components/DivisionBadge'
import { DIVISIONS, divisionOf, rolesFor, roleLabel, defaultRoleFor, suggestLoginEmail } from '../../../shared/division'

const inputCls = 'w-full px-3 py-2 text-sm rounded border border-gray-300 focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white'

// Admins: move a person between Savvy Civils & Plumbing and Savvy Holdings,
// with the login that goes with it. One save changes the department, role and
// login email, ends their current sign-ins (so their phone goes back to the
// login page) and, if typed, sets a new password.
export default function ChangeDepartmentModal({ profile, preset, onClose, onDone }) {
  const from = divisionOf(profile)
  const startDivision = preset?.division || (from === 'holdings' ? 'plumbing' : 'holdings')
  const [division, setDivision] = useState(startDivision)
  const [role, setRole] = useState(preset?.role || defaultRoleFor(startDivision, profile.role))
  const [email, setEmail] = useState(suggestLoginEmail(profile.email, startDivision))
  const [password, setPassword] = useState('')
  const [signOut, setSignOut] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(null)

  function pickDivision(next) {
    setDivision(next)
    setRole(defaultRoleFor(next, profile.role))
    setEmail(suggestLoginEmail(profile.email, next))
  }

  const moving = division !== from
  const emailChanges = email.trim().toLowerCase() !== (profile.email || '').toLowerCase()
  const roleChanges = role !== profile.role
  const nothing = !moving && !emailChanges && !roleChanges && !password
  const tab = division === 'holdings' ? 'Holdings' : 'Civils & Plumbing'
  const app = division === 'holdings'
    ? (role === 'admin' ? 'the Holdings Admin app (trailers, clients, repairs)' : 'the Holdings driver app (trailer jobs and weekly checks)')
    : (role === 'admin' || role === 'viewer' ? 'the Plumbing office app' : 'the Plumbing technician app')

  async function save() {
    setError('')
    if (!email.trim()) { setError('Give them a login email.'); return }
    if (password && password.length < 8) { setError('The new password must be at least 8 characters.'); return }
    setSaving(true)
    try {
      if (moving || emailChanges || roleChanges) {
        await callChangeLogin({
          profileId: profile.id,
          division,
          role,
          newEmail: emailChanges ? email.trim() : undefined,
          signOut,
        })
      }
      if (password) await callChangePassword({ profileId: profile.id, newPassword: password })
      const next = { division, role, email: emailChanges ? email.trim().toLowerCase() : profile.email }
      setDone(next)
      onDone?.(next)
    } catch (err) {
      setError(err.message || 'Could not change their login.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-xl w-full max-w-md max-h-[92vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="px-6 pt-5 pb-3 border-b border-gray-100">
          <h3 className="text-base font-bold text-gray-900">Change department &amp; login</h3>
          <p className="text-sm text-gray-500">{profile.full_name}</p>
        </div>

        {done ? (
          <div className="p-6 space-y-4">
            <div className="flex items-start gap-3 rounded-lg bg-green-50 border border-green-200 p-4">
              <CheckCircle2 size={20} className="text-green-600 shrink-0 mt-0.5" />
              <div className="text-sm text-green-900 space-y-1">
                <p className="font-semibold">Done. {profile.full_name} is now in {DIVISIONS[done.division].name} as {roleLabel(done.role)}.</p>
                <p>They sign in on the <b>{done.division === 'holdings' ? 'Holdings' : 'Civils & Plumbing'}</b> tab with <b>{done.email}</b>{password ? ' and the new password' : ' and their usual password'}.</p>
                {signOut && <p>Their current sign-ins have ended; their phone shows the login page the next time the app talks to the server.</p>}
              </div>
            </div>
            <button type="button" onClick={onClose} className="w-full bg-blue-600 text-white py-2 rounded text-sm font-semibold hover:bg-blue-700">Close</button>
          </div>
        ) : (
          <div className="p-6 space-y-4">
            <div>
              <p className="text-xs font-medium text-gray-500 mb-1">Department</p>
              <div className="flex items-center gap-2 mb-2 text-sm text-gray-600">
                Now: <DivisionBadge division={from} /> {moving && <><ArrowRight size={14} /> <DivisionBadge division={division} /></>}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {Object.values(DIVISIONS).map(d => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => pickDivision(d.id)}
                    className={`rounded-lg border px-3 py-2.5 text-sm font-semibold text-left ${division === d.id ? 'border-blue-500 bg-blue-50 text-blue-800' : 'border-gray-200 text-gray-700 hover:bg-gray-50'}`}
                  >
                    {d.short}
                    {d.id === from && <span className="block text-[11px] font-normal text-gray-500">current</span>}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">Role</label>
              <select value={role} onChange={e => setRole(e.target.value)} className={inputCls}>
                {rolesFor(division, division === from ? profile.role : null).map(r => (
                  <option key={r} value={r}>{roleLabel(r)}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">Login email</label>
              <input type="email" value={email} onChange={e => setEmail(e.target.value)} className={inputCls} autoComplete="off" />
              <p className="text-xs text-gray-500 mt-1">
                Now: {profile.email || '—'}
                {emailChanges && profile.email && (
                  <> · <button type="button" className="text-blue-600 hover:underline" onClick={() => setEmail(profile.email)}>keep it</button></>
                )}
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">New password <span className="font-normal">(optional)</span></label>
              <input type="password" value={password} onChange={e => setPassword(e.target.value)} className={inputCls} placeholder="Leave empty to keep their password" autoComplete="new-password" />
            </div>

            <label className="flex items-start gap-2 text-sm text-gray-700">
              <input type="checkbox" checked={signOut} onChange={e => setSignOut(e.target.checked)} className="mt-0.5 w-4 h-4 rounded border-gray-300" />
              <span>Sign them out everywhere now, so they have to sign in again with the new login</span>
            </label>

            <div className="rounded-lg bg-gray-50 border border-gray-200 p-3 text-xs text-gray-600 space-y-1">
              <p className="font-semibold text-gray-800">After saving</p>
              <p>• They get {app}.</p>
              <p>• They sign in on the <b>{tab}</b> tab{emailChanges ? <> with <b>{email.trim().toLowerCase()}</b></> : ''}.</p>
              {moving && <p>• The {from === 'holdings' ? 'Holdings' : 'Civils & Plumbing'} tab turns them away from now on.</p>}
              <p>• Their history (clock-ins, documents, signed policies) stays with them.</p>
            </div>

            {error && <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-3 py-2 rounded">{error}</div>}

            <div className="flex gap-3">
              <button type="button" onClick={save} disabled={saving || nothing}
                className="flex-1 bg-blue-600 text-white py-2 rounded text-sm font-semibold hover:bg-blue-700 disabled:opacity-50">
                {saving ? 'Saving…' : moving ? `Move to ${DIVISIONS[division].label}` : 'Save login'}
              </button>
              <button type="button" onClick={onClose} className="flex-1 border border-gray-300 text-gray-600 py-2 rounded text-sm font-medium hover:bg-gray-50">
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
