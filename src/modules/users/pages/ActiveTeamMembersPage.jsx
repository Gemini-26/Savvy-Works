import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Users, Phone, KeyRound } from 'lucide-react'
import PageContainer from '../../../shared/components/PageContainer.jsx'
import PageHeader from '../../../shared/components/PageHeader'
import EmptyState from '../../../shared/components/EmptyState'
import { fetchTeamMembers, createTeamMember, updateTeamMember, setTeamMemberActive, fetchConvertedTeamMemberIds, fetchConvertedUsers } from '../services/teamMembersService'
import { fetchActiveShiftsForCompany } from '../../../shared/services/workShiftService'
import Avatar from '../../../shared/components/Avatar'
import { fetchOpenTeamShifts, onTeamShiftChange } from '../../../shared/services/teamShiftService'
import { formatTime } from '../../../shared/utils/formatDate'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import ConvertTeamMemberModal from '../components/ConvertTeamMemberModal'
import MakeTeamMemberModal from '../components/MakeTeamMemberModal'

const inputCls = 'w-full px-3 py-2 text-sm rounded border border-gray-300 focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white'

export default function ActiveTeamMembersPage({ activeOnly = true }) {
  const navigate = useNavigate()
  const { isAdmin } = useCurrentUser()
  const [members, setMembers] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [showForm, setShowForm] = useState(false)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({ full_name: '', phone: '', role_title: '' })
  const [editingId, setEditingId] = useState(null)
  const [editForm, setEditForm] = useState({ full_name: '', phone: '', role_title: '' })
  const [converting, setConverting] = useState(null)
  const [makingTeam, setMakingTeam] = useState(null)
  const [convertedIds, setConvertedIds] = useState(new Set())

  async function load() {
    setLoading(true)
    try {
      const data = await fetchTeamMembers(activeOnly)
      setMembers(data)
      setError(null)
    } catch (err) {
      setError(err.message || 'Failed to load team members')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [activeOnly])
  useEffect(() => { fetchConvertedTeamMemberIds().then(setConvertedIds).catch(() => {}) }, [activeOnly])

  // Team members who were made users keep their login and profile, but are
  // listed here (not under Active Users) so the whole crew is in one place.
  const [loginUsers, setLoginUsers] = useState([])
  useEffect(() => { fetchConvertedUsers(activeOnly).then(setLoginUsers).catch(() => {}) }, [activeOnly])
  // Their own clock-ins (on their login): profile id -> open shift.
  const [userClockedIn, setUserClockedIn] = useState({})
  useEffect(() => {
    fetchActiveShiftsForCompany()
      .then(rows => setUserClockedIn(Object.fromEntries(rows.map(r => [r.technician_id, r]))))
      .catch(() => {})
  }, [])

  // Who is clocked in right now (member id -> their open clock-in).
  const [clockedIn, setClockedIn] = useState({})
  useEffect(() => {
    const refresh = () => fetchOpenTeamShifts()
      .then(rows => setClockedIn(Object.fromEntries(rows.map(r => [r.team_member_id, r]))))
      .catch(() => {})
    refresh()
    return onTeamShiftChange(refresh)
  }, [])

  function set(field, value) {
    setForm(prev => ({ ...prev, [field]: value }))
  }

  async function handleAdd(e) {
    e.preventDefault()
    if (!form.full_name.trim()) {
      setError('Full name is required.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      await createTeamMember(form)
      setForm({ full_name: '', phone: '', role_title: '' })
      setShowForm(false)
      await load()
    } catch (err) {
      setError(err.message || 'Failed to add team member')
    } finally {
      setSaving(false)
    }
  }

  async function handleToggleActive(member) {
    try {
      await setTeamMemberActive(member.id, !member.is_active)
      await load()
    } catch (err) {
      setError(err.message || 'Failed to update team member')
    }
  }

  function startEdit(member) {
    setEditingId(member.id)
    setEditForm({ full_name: member.full_name, phone: member.phone || '', role_title: member.role_title || '' })
    setError(null)
  }

  function setEditField(field, value) {
    setEditForm(prev => ({ ...prev, [field]: value }))
  }

  async function handleSaveEdit(member) {
    if (!editForm.full_name.trim()) {
      setError('Full name is required.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      await updateTeamMember(member.id, editForm)
      setEditingId(null)
      await load()
    } catch (err) {
      setError(err.message || 'Failed to update team member')
    } finally {
      setSaving(false)
    }
  }

  const title = activeOnly ? 'Active Team Members' : 'Inactive Team Members'

  // Team members without a login, plus the ones who were made users (shown
  // once, as their user — their old team member record is hidden).
  const entries = [
    ...members.filter(m => !convertedIds.has(m.id)).map(m => ({ name: m.full_name, member: m })),
    ...loginUsers.map(u => ({ name: u.full_name, user: u })),
  ].sort((a, b) => (a.name || '').trim().localeCompare((b.name || '').trim()))

  return (
    <PageContainer>
      <div className="flex items-center justify-between">
        <PageHeader
          title={title}
          subtitle="Assistants, labourers, painters, plumbers and tilers. Those marked “Has login” clock in on their own phone; the rest are clocked in by a Team Leader. Open anyone to see their on-site hours."
        />
        {isAdmin && activeOnly && (
          <div className="flex gap-2">
          <button
            onClick={() => navigate('/users/team/make-users')}
            className="bg-emerald-600 text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-emerald-700 transition-colors"
          >
            Create log-ins in bulk
          </button>
          <button
            onClick={() => setShowForm(v => !v)}
            className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-blue-700 transition-colors"
          >
            {showForm ? 'Cancel' : '+ Add Team Member'}
          </button>
          </div>
        )}
      </div>

      {showForm && (
        <form onSubmit={handleAdd} className="bg-white rounded-xl border border-gray-200 p-5 mt-4 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">Full Name<span className="text-red-500 ml-0.5">*</span></label>
              <input className={inputCls} value={form.full_name} onChange={e => set('full_name', e.target.value)} placeholder="e.g. John Dube" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">Phone</label>
              <input className={inputCls} value={form.phone} onChange={e => set('phone', e.target.value)} placeholder="e.g. 082 000 0000" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">Role / Trade</label>
              <input className={inputCls} value={form.role_title} onChange={e => set('role_title', e.target.value)} placeholder="e.g. Labourer" />
            </div>
          </div>
          <div className="flex gap-3">
            <button type="submit" disabled={saving} className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-blue-700 disabled:opacity-50 transition-colors">
              {saving ? 'Adding…' : 'Add Team Member'}
            </button>
          </div>
        </form>
      )}

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg mt-4">{error}</div>
      )}

      {loading ? (
        <p className="text-sm text-gray-400 mt-4">Loading team members…</p>
      ) : entries.length === 0 ? (
        <EmptyState
          title={activeOnly ? 'No team members registered' : 'No inactive team members'}
          description={activeOnly ? 'Add a labourer or helper so technicians can select them when clocking in on a job.' : ''}
        />
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden mt-4">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs font-semibold text-gray-400 uppercase tracking-wider border-b border-gray-100 bg-gray-50">
                <th className="text-left px-5 py-3">Name</th>
                <th className="text-left px-5 py-3">Role / Trade</th>
                <th className="text-left px-5 py-3">Phone</th>
                <th className="text-left px-5 py-3">Status</th>
                {isAdmin && <th className="text-right px-5 py-3">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {entries.map(entry => {
                if (entry.user) {
                  const u = entry.user
                  const shift = userClockedIn[u.id] || clockedIn[u.former_team_member_id]
                  return (
                    <tr key={`u-${u.id}`} className="hover:bg-blue-50/50 transition-colors">
                      <td className="px-5 py-3">
                        <button type="button" onClick={() => navigate(`/users/${u.id}`)} className="flex items-center gap-3 text-left group">
                          <Avatar name={u.full_name} color={u.color} url={u.avatar_url} size={32} />
                          <span className="font-medium text-gray-900 group-hover:text-blue-600">{u.full_name?.trim()}</span>
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-full px-1.5 py-0.5" title={u.email || undefined}>
                            <KeyRound size={10} /> Has login
                          </span>
                        </button>
                      </td>
                      <td className="px-5 py-3 text-gray-600">{u.former_team_member?.role_title || '—'}</td>
                      <td className="px-5 py-3 text-gray-600">
                        {u.phone ? <span className="flex items-center gap-1"><Phone size={12} className="text-gray-400" />{u.phone}</span> : '—'}
                      </td>
                      <td className="px-5 py-3">
                        <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${u.is_active ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                          {u.is_active ? 'Active' : 'Inactive'}
                        </span>
                        {shift && (
                          <span className="ml-2 inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-100 text-emerald-700" title={shift.site_label || undefined}>
                            Clocked in {formatTime(shift.clock_in)}
                          </span>
                        )}
                      </td>
                      {isAdmin && (
                        <td className="px-5 py-3 text-right whitespace-nowrap">
                          <button onClick={() => navigate(`/users/${u.id}`)} className="text-xs font-medium text-blue-600 hover:text-blue-800 mr-3">
                            Profile &amp; On-Site Log
                          </button>
                          <button onClick={() => navigate(`/users/${u.id}/documents`)} className="text-xs font-medium text-blue-600 hover:text-blue-800">
                            Documents
                          </button>
                        </td>
                      )}
                    </tr>
                  )
                }
                const m = entry.member
                const isEditing = editingId === m.id
                if (isEditing) {
                  return (
                    <tr key={m.id} className="bg-blue-50/40">
                      <td className="px-5 py-3">
                        <input className={inputCls} value={editForm.full_name} onChange={e => setEditField('full_name', e.target.value)} placeholder="Full Name" />
                      </td>
                      <td className="px-5 py-3">
                        <input className={inputCls} value={editForm.role_title} onChange={e => setEditField('role_title', e.target.value)} placeholder="Role / Trade" />
                      </td>
                      <td className="px-5 py-3">
                        <input className={inputCls} value={editForm.phone} onChange={e => setEditField('phone', e.target.value)} placeholder="Phone" />
                      </td>
                      <td className="px-5 py-3">
                        <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${m.is_active ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                          {m.is_active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      {isAdmin && (
                        <td className="px-5 py-3 text-right whitespace-nowrap">
                          <button disabled={saving} onClick={() => handleSaveEdit(m)} className="text-xs font-medium text-green-600 hover:text-green-800 mr-3 disabled:opacity-50">
                            {saving ? 'Saving…' : 'Save'}
                          </button>
                          <button disabled={saving} onClick={() => setEditingId(null)} className="text-xs font-medium text-gray-500 hover:text-gray-700">
                            Cancel
                          </button>
                        </td>
                      )}
                    </tr>
                  )
                }
                return (
                  <tr key={m.id} className="hover:bg-blue-50/50 transition-colors">
                    <td className="px-5 py-3">
                      <button
                        type="button"
                        onClick={() => navigate(`/users/team/${m.id}`)}
                        className="flex items-center gap-3 text-left group"
                      >
                        <div className="w-8 h-8 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center flex-shrink-0">
                          <Users size={14} />
                        </div>
                        <span className="font-medium text-gray-900 group-hover:text-blue-600">{m.full_name}</span>
                        {m.is_casual && <span className="text-[10px] font-semibold text-amber-600 bg-amber-50 border border-amber-200 rounded-full px-1.5 py-0.5">Casual</span>}
                      </button>
                    </td>
                    <td className="px-5 py-3 text-gray-600">{m.role_title || '—'}</td>
                    <td className="px-5 py-3 text-gray-600">
                      {m.phone ? (
                        <span className="flex items-center gap-1"><Phone size={12} className="text-gray-400" />{m.phone}</span>
                      ) : '—'}
                    </td>
                    <td className="px-5 py-3">
                      <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${m.is_active ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                        {m.is_active ? 'Active' : 'Inactive'}
                      </span>
                      {clockedIn[m.id] && (
                        <span
                          className="ml-2 inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-100 text-emerald-700"
                          title={clockedIn[m.id].site_label || undefined}
                        >
                          Clocked in {formatTime(clockedIn[m.id].clock_in)}
                        </span>
                      )}
                    </td>
                    {isAdmin && (
                      <td className="px-5 py-3 text-right whitespace-nowrap">
                        <button
                          onClick={() => navigate(`/users/team/${m.id}`)}
                          className="text-xs font-medium text-blue-600 hover:text-blue-800 mr-3"
                        >
                          On-Site Log
                        </button>
                        <button
                          onClick={() => navigate(`/users/team/${m.id}/documents`)}
                          className="text-xs font-medium text-blue-600 hover:text-blue-800 mr-3"
                        >
                          Documents
                        </button>
                        <button
                          onClick={() => startEdit(m)}
                          className="text-xs font-medium text-gray-600 hover:text-gray-900 mr-3"
                        >
                          Edit
                        </button>
                        {m.is_casual && (
                          <button
                            onClick={() => setMakingTeam(m)}
                            className="text-xs font-medium text-emerald-600 hover:text-emerald-800 mr-3"
                            title="Make this casual a regular team member (then they can get a log-in)"
                          >
                            Make team member
                          </button>
                        )}
                        {m.is_active && !m.is_casual && (
                          <button
                            onClick={() => setConverting(m)}
                            className="text-xs font-medium text-emerald-600 hover:text-emerald-800 mr-3"
                            title="Give them their own log-in (they stay on Team Members)"
                          >
                            Create Log-in
                          </button>
                        )}
                        <button
                          onClick={() => handleToggleActive(m)}
                          className="text-xs font-medium text-blue-600 hover:text-blue-800"
                        >
                          {m.is_active ? 'Deactivate' : 'Reactivate'}
                        </button>
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {makingTeam && (
        <MakeTeamMemberModal
          member={makingTeam}
          onClose={() => setMakingTeam(null)}
          onDone={async () => {
            setMakingTeam(null)
            if (activeOnly) await load()
            else navigate('/users/team/active')
          }}
        />
      )}

      {converting && (
        <ConvertTeamMemberModal
          member={converting}
          clockedIn={!!clockedIn[converting.id]}
          onClose={() => setConverting(null)}
          onConverted={({ profileId }) => {
            setConverting(null)
            navigate(profileId ? `/users/${profileId}` : '/users/active')
          }}
        />
      )}
    </PageContainer>
  )
}
