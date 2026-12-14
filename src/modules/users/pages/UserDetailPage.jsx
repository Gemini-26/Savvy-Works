import { useState, useEffect } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import PageContainer from '../../../shared/components/PageContainer.jsx'
import { fetchProfile, updateProfile, callChangePassword, fetchPendingPasswordRequest, denyPasswordRequest } from '../services/profileService'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import Avatar from '../../../shared/components/Avatar'
import AvatarUploader from '../../../shared/components/AvatarUploader'
import { History } from 'lucide-react'
import TeamMemberLogSections from '../components/TeamMemberLogSections'
import UserDayClockIns from '../components/UserDayClockIns'
import MoveToTeamMembersCard from '../components/MoveToTeamMembersCard'
import PersonKitCard from '../../items/components/PersonKitCard'
import { fetchTeamMember, setLoginType } from '../services/teamMembersService'
import DivisionBadge from '../../../shared/components/DivisionBadge'
import { divisionOf, roleLabel } from '../../../shared/division'
import ChangeDepartmentModal from '../components/ChangeDepartmentModal'
import RoleField from '../components/RoleField'
import { setStaffRole } from '../../../shared/services/staffRolesService'

const COLORS = [
  { label: 'Blue',   value: '#3B82F6' },
  { label: 'Green',  value: '#10B981' },
  { label: 'Purple', value: '#8B5CF6' },
  { label: 'Orange', value: '#F59E0B' },
  { label: 'Red',    value: '#EF4444' },
  { label: 'Teal',   value: '#14B8A6' },
  { label: 'Indigo', value: '#6366F1' },
  { label: 'Pink',   value: '#EC4899' },
]

const inputCls    = 'w-full px-3 py-1.5 text-sm border border-gray-300 rounded focus:outline-none focus:ring-1 focus:ring-blue-500 bg-white'

function Field({ label, children }) {
  return (
    <div className="flex items-start gap-3">
      <label className="w-32 shrink-0 pt-1.5 text-sm text-gray-700 text-right">{label}</label>
      <div className="flex-1 min-w-0">{children}</div>
    </div>
  )
}

export default function UserDetailPage() {
  const { id }   = useParams()
  const navigate = useNavigate()
  const { isAdmin, profile: me } = useCurrentUser()

  const [editing,       setEditing]       = useState(false)
  const [loading,       setLoading]       = useState(true)
  const [saving,        setSaving]        = useState(false)
  const [togglingActive, setTogglingActive] = useState(false)
  const [confirmStatus,  setConfirmStatus]  = useState(false)
  const [error,         setError]         = useState(null)
  const [form,          setForm]          = useState(null)

  const [changingPassword, setChangingPassword] = useState(false)
  const [newPassword,      setNewPassword]      = useState('')
  const [confirmPassword,  setConfirmPassword]  = useState('')
  const [passwordSaving,   setPasswordSaving]   = useState(false)
  const [passwordError,    setPasswordError]    = useState(null)
  const [passwordSuccess,  setPasswordSuccess]  = useState(false)
  const [pendingRequest,   setPendingRequest]   = useState(null)
  const [denying,          setDenying]          = useState(false)
  // Change department & login: null closed, otherwise { division?, role? } to start from.
  const [movingLogin,      setMovingLogin]      = useState(null)

  useEffect(() => {
    fetchProfile(id)
      .then(data => { setForm(data); setLoading(false) })
      .catch(err  => { setError(err.message || 'Failed to load profile'); setLoading(false) })
  }, [id])

  useEffect(() => {
    if (!isAdmin) return
    fetchPendingPasswordRequest(id).then(setPendingRequest).catch(() => {})
  }, [id, isAdmin])

  // Made a user from a team member: their old On-Site Log comes with them.
  // Team Member log-ins link by former_team_member_id, Technician log-ins by
  // past_team_member_id (see setLoginType); both bring their old log along.
  const formerTeamMemberId = form?.former_team_member_id || form?.past_team_member_id
  const loginType = form?.role === 'admin' ? 'admin' : form?.former_team_member_id ? 'team_member' : 'technician'
  const [switchingType, setSwitchingType] = useState(false)
  async function switchLoginType(type) {
    if (!formerTeamMemberId || type === loginType) return
    setSwitchingType(true)
    setError(null)
    try {
      await setLoginType(id, formerTeamMemberId, type)
      setForm(prev => ({
        ...prev,
        former_team_member_id: type === 'team_member' ? formerTeamMemberId : null,
        past_team_member_id: type === 'technician' ? formerTeamMemberId : null,
      }))
    } catch (err) {
      setError(err.message || 'Could not change the log-in type')
    } finally {
      setSwitchingType(false)
    }
  }
  const [fetchedTeamMember, setFetchedTeamMember] = useState(null)
  useEffect(() => {
    if (!formerTeamMemberId) return
    fetchTeamMember(formerTeamMemberId).then(setFetchedTeamMember).catch(() => {})
  }, [formerTeamMemberId])
  const formerTeamMember = fetchedTeamMember?.id === formerTeamMemberId ? fetchedTeamMember : null

  async function handleChangePassword(e) {
    e.preventDefault()
    setPasswordError(null)
    if (newPassword.length < 8) {
      setPasswordError('Password must be at least 8 characters')
      return
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('Passwords do not match')
      return
    }
    setPasswordSaving(true)
    try {
      await callChangePassword({ profileId: id, newPassword })
      setPasswordSuccess(true)
      setPendingRequest(null)
      setNewPassword('')
      setConfirmPassword('')
      setTimeout(() => { setChangingPassword(false); setPasswordSuccess(false) }, 1500)
    } catch (err) {
      setPasswordError(err.message || 'Failed to change password')
    } finally {
      setPasswordSaving(false)
    }
  }

  async function handleDenyRequest() {
    if (!pendingRequest) return
    setDenying(true)
    try {
      await denyPasswordRequest(pendingRequest.id, id)
      setPendingRequest(null)
    } catch (err) {
      setError(err.message || 'Failed to deny request')
    } finally {
      setDenying(false)
    }
  }

  function set(field, value) {
    setForm(prev => ({ ...prev, [field]: value }))
  }

  // Role (edit mode): the picked role from staff_roles. Only saved when the
  // admin picked one themselves (roleTouched), not when the list loaded.
  const [roleChoice,  setRoleChoice]  = useState(null)
  const [roleTouched, setRoleTouched] = useState(false)
  const roleName = form?.staff_role?.name || roleLabel(form?.role)

  async function handleSave(e) {
    e.preventDefault()
    setSaving(true)
    setError(null)
    try {
      // The photo is changed on its own (AvatarUploader), never through this
      // form, so a stale copy of it here can't put an old picture back.
      // Role is saved on its own below (set_staff_role checks it), and the
      // joined staff_role isn't a column.
      const details = { ...form }
      delete details.avatar_url
      delete details.staff_role
      delete details.staff_role_id
      delete details.role
      await updateProfile(id, details)
      if (roleTouched && roleChoice && roleChoice.id !== form.staff_role_id) {
        await setStaffRole(id, roleChoice.id)
        setForm(prev => ({ ...prev, role: roleChoice.access, staff_role_id: roleChoice.id, staff_role: roleChoice }))
      }
      setRoleTouched(false)
      setEditing(false)
    } catch (err) {
      setError(err.message || 'Failed to save changes')
    } finally {
      setSaving(false)
    }
  }

  // Users are never deleted from here: removing a profile also wipes their
  // clock-ins, notifications and document history. Deactivating keeps every
  // record and just moves them to Inactive Users; Reactivate undoes it.
  async function handleToggleActive() {
    const next = !form.is_active
    setTogglingActive(true)
    setError(null)
    try {
      await updateProfile(id, { is_active: next })
      setForm(prev => ({ ...prev, is_active: next }))
    } catch (err) {
      setError(err.message || `Failed to ${next ? 'reactivate' : 'deactivate'} user`)
    } finally {
      setTogglingActive(false)
      setConfirmStatus(false)
    }
  }

  if (loading) return <PageContainer><p className="text-sm text-gray-400 mt-8">Loading…</p></PageContainer>
  if (!form)   return <PageContainer><p className="text-sm text-red-500 mt-8">{error || 'User not found.'}</p></PageContainer>

  const ro      = !editing

  return (
    <PageContainer>

      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-3">
          <Avatar name={form.full_name} color={form.color || '#3B82F6'} url={form.avatar_url} size={48} />
          <div>
            <h1 className="text-xl font-bold text-gray-900">{form.full_name}</h1>
            <p className="text-sm text-gray-500 flex items-center gap-2">{roleName} <DivisionBadge division={divisionOf(form)} /></p>
          </div>
        </div>
        <div className="flex gap-2">
          {editing ? (
            <>
              <button type="submit" form="user-detail-form" disabled={saving}
                className="bg-blue-600 text-white px-4 py-2 rounded text-sm font-semibold hover:bg-blue-700 disabled:opacity-50 transition-colors">
                {saving ? 'Saving…' : '💾 Save'}
              </button>
              <button type="button" onClick={() => { setEditing(false); setError(null); setRoleChoice(null); setRoleTouched(false) }}
                className="px-4 py-2 rounded text-sm font-medium border border-gray-300 text-gray-600 hover:bg-gray-50 transition-colors">
                Cancel
              </button>
            </>
          ) : (
            <button type="button" onClick={() => setEditing(true)}
              className="bg-blue-600 text-white px-4 py-2 rounded text-sm font-semibold hover:bg-blue-700 transition-colors">
              ✏️ Edit
            </button>
          )}
          {isAdmin && (
            <button type="button" onClick={() => navigate(`/users/${id}/documents`)}
              className="bg-indigo-600 text-white px-4 py-2 rounded text-sm font-semibold hover:bg-indigo-700 transition-colors">
              📁 Documents
            </button>
          )}
          <button type="button" onClick={() => navigate(-1)}
            className="bg-blue-500 text-white px-4 py-2 rounded text-sm font-semibold hover:bg-blue-600 transition-colors">
            ← Back
          </button>
          {isAdmin && (
            <button type="button" onClick={() => setChangingPassword(true)}
              className="bg-gray-700 text-white px-4 py-2 rounded text-sm font-semibold hover:bg-gray-800 transition-colors">
              🔒 Change Password
            </button>
          )}
          {isAdmin && me?.id !== id && form.auth_user_id && (
            <button type="button" onClick={() => setMovingLogin({})}
              className="bg-black text-white px-4 py-2 rounded text-sm font-semibold hover:bg-gray-800 transition-colors">
              🔁 Department &amp; Login
            </button>
          )}
          {isAdmin && me?.id !== id && (
            form.is_active ? (
              <button type="button" onClick={() => setConfirmStatus(true)}
                className="bg-amber-600 text-white px-4 py-2 rounded text-sm font-semibold hover:bg-amber-700 transition-colors">
                ⏸ Deactivate
              </button>
            ) : (
              <button type="button" onClick={() => setConfirmStatus(true)}
                className="bg-emerald-600 text-white px-4 py-2 rounded text-sm font-semibold hover:bg-emerald-700 transition-colors">
                ▶ Reactivate
              </button>
            )
          )}
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded mt-3">{error}</div>
      )}

      {isAdmin && pendingRequest && (
        <div className="bg-amber-50 border border-amber-200 text-amber-800 text-sm px-4 py-3 rounded mt-3 flex items-center justify-between gap-3">
          <span>{form.full_name} requested a password change on {new Date(pendingRequest.requested_at).toLocaleString()}.</span>
          <div className="flex gap-2 shrink-0">
            <button type="button" onClick={() => setChangingPassword(true)} disabled={denying}
              className="bg-emerald-600 text-white px-3 py-1.5 rounded text-xs font-semibold hover:bg-emerald-700 disabled:opacity-50 transition-colors">
              Approve
            </button>
            <button type="button" onClick={handleDenyRequest} disabled={denying}
              className="bg-white border border-amber-300 text-amber-800 px-3 py-1.5 rounded text-xs font-semibold hover:bg-amber-100 disabled:opacity-50 transition-colors">
              {denying ? 'Denying…' : 'Deny'}
            </button>
          </div>
        </div>
      )}

      <form id="user-detail-form" onSubmit={handleSave}>
        <div className="bg-white border border-gray-200 rounded-xl p-6 space-y-4 max-w-lg">

          {(isAdmin || me?.id === id) && (
            <Field label="Photo">
              <AvatarUploader
                profile={form}
                size={56}
                onChange={url => set('avatar_url', url)}
              />
            </Field>
          )}

          <Field label="Full Name">
            {ro
              ? <p className="py-1.5 text-sm text-gray-800">{form.full_name}</p>
              : <input required value={form.full_name} onChange={e => set('full_name', e.target.value)} className={inputCls} />
            }
          </Field>

          <Field label="Role">
            {ro
              ? <p className="py-1.5 text-sm text-gray-800">{roleName}</p>
              : isAdmin
                ? <RoleField
                    key={divisionOf(form)}
                    division={divisionOf(form)}
                    value={roleChoice || (form.staff_role?.division === divisionOf(form) ? form.staff_role : null)}
                    preferAccess={form.role}
                    onChange={(role, meta) => { setRoleChoice(role); if (!meta?.auto) setRoleTouched(true) }}
                  />
                : <p className="py-1.5 text-sm text-gray-800">{roleName}</p>
            }
          </Field>

          <Field label="Division">
            <div className="py-1.5 flex flex-wrap items-center gap-2">
              <DivisionBadge division={divisionOf(form)} />
              {isAdmin && me?.id !== id && form.auth_user_id && (
                <button type="button" onClick={() => setMovingLogin({})} className="text-xs font-semibold text-blue-600 hover:text-blue-700">
                  Change department &amp; login →
                </button>
              )}
            </div>
            <p className="text-xs text-gray-500">They sign in on this division's tab of the login page{form.email ? <> as <b>{form.email}</b></> : ''}.</p>
          </Field>

          <Field label="Phone">
            {ro
              ? <p className="py-1.5 text-sm text-gray-800">{form.phone || '—'}</p>
              : <input type="tel" value={form.phone || ''} onChange={e => set('phone', e.target.value)} className={inputCls} />
            }
          </Field>

          <Field label="Avatar Colour">
            {ro
              ? <div className="flex items-center gap-2 py-1">
                  <div className="w-6 h-6 rounded-full border border-gray-200" style={{ backgroundColor: form.color }} />
                  <span className="text-sm text-gray-500">{COLORS.find(c => c.value === form.color)?.label || form.color}</span>
                </div>
              : <div className="flex gap-2 flex-wrap mt-1">
                  {COLORS.map(c => (
                    <button
                      key={c.value}
                      type="button"
                      title={c.label}
                      onClick={() => set('color', c.value)}
                      className={`w-7 h-7 rounded-full border-2 transition-transform hover:scale-110 ${form.color === c.value ? 'border-gray-800 scale-110' : 'border-transparent'}`}
                      style={{ backgroundColor: c.value }}
                    />
                  ))}
                </div>
            }
          </Field>

          <Field label="Status">
            {ro
              ? <p className="py-1.5 text-sm text-gray-800">{form.is_active ? 'Active' : 'Inactive'}</p>
              : <label className="flex items-center gap-2 text-sm text-gray-700 mt-1">
                  <input
                    type="checkbox"
                    checked={form.is_active}
                    onChange={e => set('is_active', e.target.checked)}
                    className="w-4 h-4 rounded border-gray-300"
                  />
                  Active
                </label>
            }
          </Field>

        </div>
      </form>

      {isAdmin && <PersonKitCard profileId={id} name={form.full_name} />}

      {isAdmin && <UserDayClockIns profileId={id} formerTeamMemberId={formerTeamMemberId} name={form.full_name?.trim()} canEdit={isAdmin} />}

      {isAdmin && !formerTeamMemberId && form.role === 'technician' && (
        <MoveToTeamMembersCard profile={form}
          onMoved={tmId => setForm(prev => ({ ...prev, former_team_member_id: tmId, past_team_member_id: null }))} />
      )}

      {formerTeamMember && (
        <section className="mt-8">
          <div className="flex items-center justify-between gap-2 mb-1 max-w-2xl">
            <h2 className="flex items-center gap-2 text-base font-bold text-gray-900">
              <History size={18} /> On-Site Log from their team member days
            </h2>
            <button type="button" onClick={() => navigate(`/users/team/${formerTeamMember.id}`)}
              className="text-xs font-semibold text-blue-600 hover:text-blue-700">
              Team member record →
            </button>
          </div>
          {isAdmin && form.role !== 'admin' && (
            <div className="flex flex-wrap items-center gap-2 mb-3 max-w-2xl">
              <span className="text-xs font-semibold text-gray-600">Log-in type:</span>
              {[['team_member', 'Team Member'], ['technician', 'Technician']].map(([value, label]) => (
                <button key={value} type="button" disabled={switchingType} onClick={() => switchLoginType(value)}
                  className={`px-3 py-1 rounded-full text-xs font-semibold border transition-colors disabled:opacity-50 ${loginType === value ? 'bg-blue-600 border-blue-600 text-white' : 'border-gray-300 text-gray-600 hover:bg-gray-50'}`}>
                  {label}
                </button>
              ))}
              <span className="text-[11px] text-gray-400">
                {loginType === 'team_member' ? 'Team Member view; listed on Team Members.' : 'Full technician app; listed on Active Users.'} They see the change after Refresh.
              </span>
            </div>
          )}
          <p className="text-xs text-gray-500 mb-4 max-w-2xl">
            {form.full_name} was a team member{formerTeamMember.role_title ? ` (${formerTeamMember.role_title})` : ''} before becoming a user.
            Below is that team member record: clock-ins a Team Leader taps for them still land here (they are also counted under Day clock-ins above), plus their on-site hours with technicians.
          </p>
          <TeamMemberLogSections member={formerTeamMember} showClockSummary={false} />
        </section>
      )}

      {movingLogin && (
        <ChangeDepartmentModal
          profile={form}
          preset={movingLogin}
          onClose={() => setMovingLogin(null)}
          onDone={next => setForm(prev => ({ ...prev, ...next, staff_role: null, staff_role_id: null }))}
        />
      )}

      {/* Deactivate / reactivate confirmation */}
      {confirmStatus && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-sm p-6 space-y-4">
            <h3 className="text-base font-bold text-gray-900">
              {form.is_active ? 'Deactivate User?' : 'Reactivate User?'}
            </h3>
            <p className="text-sm text-gray-600">
              {form.is_active
                ? <><span className="font-semibold">{form.full_name}</span> will move to Inactive Users. Nothing is deleted — their clock-ins, jobs, documents and history are all kept, and you can reactivate them at any time.</>
                : <><span className="font-semibold">{form.full_name}</span> will move back to Active Users.</>}
            </p>
            <div className="flex gap-3 pt-1">
              <button type="button" onClick={handleToggleActive} disabled={togglingActive}
                className={`flex-1 text-white py-2 rounded text-sm font-semibold disabled:opacity-50 transition-colors ${form.is_active ? 'bg-amber-600 hover:bg-amber-700' : 'bg-emerald-600 hover:bg-emerald-700'}`}>
                {togglingActive ? 'Saving…' : form.is_active ? 'Yes, Deactivate' : 'Yes, Reactivate'}
              </button>
              <button type="button" onClick={() => setConfirmStatus(false)}
                className="flex-1 border border-gray-300 text-gray-600 py-2 rounded text-sm font-medium hover:bg-gray-50 transition-colors">
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Change password */}
      {changingPassword && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-sm p-6 space-y-4">
            <h3 className="text-base font-bold text-gray-900">Change Password</h3>
            <p className="text-sm text-gray-600">
              Set a new password for <span className="font-semibold">{form.full_name}</span>.
            </p>
            {passwordSuccess ? (
              <p className="text-sm text-green-700 bg-green-50 border border-green-200 rounded px-3 py-2">
                Password updated.
              </p>
            ) : (
              <form onSubmit={handleChangePassword} className="space-y-3">
                {passwordError && (
                  <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-3 py-2 rounded">{passwordError}</div>
                )}
                <input
                  type="password"
                  autoFocus
                  placeholder="New password"
                  value={newPassword}
                  onChange={e => setNewPassword(e.target.value)}
                  className={inputCls}
                />
                <input
                  type="password"
                  placeholder="Confirm password"
                  value={confirmPassword}
                  onChange={e => setConfirmPassword(e.target.value)}
                  className={inputCls}
                />
                <div className="flex gap-3 pt-1">
                  <button type="submit" disabled={passwordSaving}
                    className="flex-1 bg-blue-600 text-white py-2 rounded text-sm font-semibold hover:bg-blue-700 disabled:opacity-50 transition-colors">
                    {passwordSaving ? 'Saving…' : 'Set Password'}
                  </button>
                  <button type="button" onClick={() => { setChangingPassword(false); setPasswordError(null); setNewPassword(''); setConfirmPassword('') }}
                    className="flex-1 border border-gray-300 text-gray-600 py-2 rounded text-sm font-medium hover:bg-gray-50 transition-colors">
                    Cancel
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

    </PageContainer>
  )
}
