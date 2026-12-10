import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CheckCircle2, AlertTriangle, Loader2, Link2, Search, Eye, EyeOff } from 'lucide-react'
import PageContainer from '../../../shared/components/PageContainer.jsx'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import {
  fetchTeamMembers, fetchExistingLogins, convertTeamMemberToUser, linkTeamMemberToExistingUser, LOGIN_TYPE_LABELS,
} from '../services/teamMembersService'
import { fetchOpenTeamShifts } from '../../../shared/services/teamShiftService'
import { formatTime } from '../../../shared/utils/formatDate'

// Turn many team members into app users in one go. Each row goes through the
// same steps as the "Create Log-in" button (login, Credential Vault, link to the
// team member record so the On-Site Log follows them, record switched off),
// one person after another, so one failure never stops the rest.

const inputCls = 'w-full px-2 py-1.5 text-sm rounded border border-gray-300 focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white'
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const PATTERNS = [
  ['first.last', 'firstname.lastname'],
  ['first', 'firstname'],
  ['firstlast', 'firstnamelastname'],
  ['flast', 'first initial + lastname'],
]

const normName = s => (s || '').toLowerCase().replace(/\s+/g, ' ').trim()
const slug = s => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, '')

function emailFor(fullName, pattern, domain) {
  const parts = (fullName || '').trim().split(/\s+/).map(slug).filter(Boolean)
  if (!parts.length || !domain) return ''
  const first = parts[0]
  const last = parts.length > 1 ? parts[parts.length - 1] : ''
  const local = {
    'first.last': last ? `${first}.${last}` : first,
    first,
    firstlast: `${first}${last}`,
    flast: last ? `${first[0]}${last}` : first,
  }[pattern]
  return `${local}@${domain.replace(/^@/, '').trim().toLowerCase()}`
}

function StatusCell({ row }) {
  if (row.status === 'working') return <span className="flex items-center gap-1 text-xs text-blue-600"><Loader2 size={13} className="animate-spin" /> Working…</span>
  if (row.status === 'done') return <span className="flex items-center gap-1 text-xs font-semibold text-emerald-700"><CheckCircle2 size={13} /> {row.message}</span>
  if (row.status === 'failed') return <span className="flex items-start gap-1 text-xs text-red-600"><AlertTriangle size={13} className="shrink-0 mt-0.5" /> {row.message}</span>
  if (row.status === 'skipped') return <span className="text-xs text-amber-700">{row.message}</span>
  return null
}

export default function BulkMakeUsersPage() {
  const navigate = useNavigate()
  const { isAdmin } = useCurrentUser()

  const [members, setMembers] = useState([])
  const [logins, setLogins] = useState([])
  const [clockedIn, setClockedIn] = useState({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  // id -> { selected, email, password, role, status, message, profileId }
  const [rows, setRows] = useState({})
  const [query, setQuery] = useState('')
  const [pattern, setPattern] = useState('first.last')
  const [domain, setDomain] = useState('savvyplumbing.co.za')
  const [sharedPassword, setSharedPassword] = useState('')
  const [showPasswords, setShowPasswords] = useState(false)
  const [running, setRunning] = useState(false)
  const [confirming, setConfirming] = useState(false)

  useEffect(() => {
    Promise.all([fetchTeamMembers(true), fetchExistingLogins(), fetchOpenTeamShifts().catch(() => [])])
      .then(([tm, profiles, shifts]) => {
        const permanent = tm.filter(m => !m.is_casual)
        setMembers(permanent)
        setLogins(profiles)
        setClockedIn(Object.fromEntries(shifts.map(s => [s.team_member_id, s])))
        setRows(Object.fromEntries(permanent.map(m => [m.id, {
          selected: false, email: '', password: '', role: 'team_member', status: 'idle', message: '',
        }])))
      })
      .catch(err => setError(err.message || 'Failed to load team members'))
      .finally(() => setLoading(false))
  }, [])

  const setRow = (id, patch) => setRows(prev => ({ ...prev, [id]: { ...prev[id], ...patch } }))

  // Logins with the same name as a team member (and not already linked to
  // another team member) — likely the same person, made separately.
  const nameMatches = useMemo(() => {
    const byName = {}
    for (const p of logins) {
      if (p.former_team_member_id || p.past_team_member_id) continue
      const k = normName(p.full_name)
      if (k) (byName[k] ||= []).push(p)
    }
    return Object.fromEntries(members.map(m => [m.id, byName[normName(m.full_name)] || []]))
  }, [logins, members])

  const usedEmails = useMemo(() => {
    const map = {}
    for (const p of logins) if (p.email) map[p.email.toLowerCase()] = p
    return map
  }, [logins])

  const visible = members.filter(m => !query || normName(m.full_name).includes(normName(query)) || normName(m.role_title).includes(normName(query)))
  const selected = members.filter(m => rows[m.id]?.selected && rows[m.id].status !== 'done')

  // What's wrong with a selected row, or null if it's ready.
  function problemFor(m, batchEmails) {
    const r = rows[m.id]
    const email = r.email.trim().toLowerCase()
    if (!email) return 'Needs an email address.'
    if (!EMAIL_RE.test(email)) return 'That email address doesn’t look right.'
    if (usedEmails[email]) return `Email already used by ${usedEmails[email].full_name}.`
    if (batchEmails[email] > 1) return 'Same email as another person in this list.'
    if (r.password && r.password.length < 8) return 'Password must be at least 8 characters (or leave it empty).'
    return null
  }

  const batchEmails = {}
  for (const m of selected) {
    const e = rows[m.id].email.trim().toLowerCase()
    if (e) batchEmails[e] = (batchEmails[e] || 0) + 1
  }
  const problems = Object.fromEntries(selected.map(m => [m.id, problemFor(m, batchEmails)]))
  const ready = selected.filter(m => !problems[m.id])

  function selectAll(on) {
    setRows(prev => {
      const next = { ...prev }
      for (const m of visible) if (next[m.id].status !== 'done') next[m.id] = { ...next[m.id], selected: on }
      return next
    })
  }

  function fillEmails() {
    setRows(prev => {
      const next = { ...prev }
      for (const m of selected) if (!next[m.id].email.trim()) next[m.id] = { ...next[m.id], email: emailFor(m.full_name, pattern, domain) }
      return next
    })
  }

  function applyToSelected(patch) {
    setRows(prev => {
      const next = { ...prev }
      for (const m of selected) next[m.id] = { ...next[m.id], ...patch }
      return next
    })
  }

  async function runAll() {
    setConfirming(false)
    setRunning(true)
    for (const m of ready) {
      const r = rows[m.id]
      setRow(m.id, { status: 'working', message: '' })
      try {
        const { profileId } = await convertTeamMemberToUser(m, {
          email: r.email.trim().toLowerCase(),
          phone: m.phone || '',
          role: r.role,
          password: r.password || null,
        })
        setRow(m.id, { status: 'done', selected: false, profileId, message: r.password ? 'Log-in created' : 'Log-in created — set a password later' })
        // So the "email already used" check knows about it straight away.
        setLogins(prev => [...prev, { id: profileId, full_name: m.full_name, email: r.email.trim().toLowerCase(), role: r.role === 'admin' ? 'admin' : 'technician', is_active: true, former_team_member_id: r.role === 'technician' ? null : m.id, past_team_member_id: r.role === 'technician' ? m.id : null }])
      } catch (err) {
        setRow(m.id, { status: 'failed', message: err.message || 'Failed' })
      }
    }
    setRunning(false)
  }

  async function linkExisting(m, profile) {
    setRow(m.id, { status: 'working', message: '' })
    try {
      await linkTeamMemberToExistingUser(m, profile.id)
      setLogins(prev => prev.map(p => (p.id === profile.id ? { ...p, former_team_member_id: m.id } : p)))
      setRow(m.id, { status: 'done', selected: false, profileId: profile.id, message: `Linked to ${profile.email || 'their login'}` })
    } catch (err) {
      setRow(m.id, { status: 'failed', message: err.message || 'Could not link' })
    }
  }

  if (!isAdmin) {
    return <PageContainer><p className="text-sm text-gray-500 mt-8">Only admins can create log-ins.</p></PageContainer>
  }
  if (loading) return <PageContainer><p className="text-sm text-gray-400 mt-8">Loading team members…</p></PageContainer>
  if (error) return <PageContainer><p className="text-sm text-red-500 mt-8">{error}</p></PageContainer>

  const clockedInCount = members.filter(m => clockedIn[m.id] && rows[m.id]?.status !== 'done').length
  const doneCount = members.filter(m => rows[m.id]?.status === 'done').length
  const allVisibleSelected = visible.length > 0 && visible.every(m => rows[m.id].selected || rows[m.id].status === 'done')

  return (
    <PageContainer>
      <div className="flex items-center justify-between gap-3 mb-1">
        <h1 className="text-xl font-bold text-gray-900">Create log-ins in bulk</h1>
        <button type="button" onClick={() => navigate('/users/team/active')}
          className="px-4 py-2 rounded text-sm font-medium border border-gray-300 text-gray-600 hover:bg-gray-50">
          ← Back
        </button>
      </div>
      <p className="text-sm text-gray-500 mb-4 max-w-3xl">
        Tick the team members who need a log-in, give each one an email address (their username), and choose Technician or Admin.
        Each person gets exactly what the single “Create Log-in” button does: they stay on Team Members (marked “Has login”),
        clock in on their own phone, and keep their On-Site Log. Leave a password empty to set it later from their profile.
      </p>

      {clockedInCount > 0 && (
        <div className="max-w-3xl mb-4 text-sm bg-amber-50 border border-amber-200 text-amber-800 rounded-lg px-4 py-3">
          <strong>{clockedInCount === 1 ? '1 of them is' : `${clockedInCount} of them are`} clocked in as {clockedInCount === 1 ? 'a team member' : 'team members'} right now.</strong> Creating their log-ins
          does not clock them out — those clock-ins close as usual (or at 17:00). If they also clock in on their new login today, today is
          counted twice, so it’s simplest to do this after 17:00, or tell them to start on their own login tomorrow.
        </div>
      )}

      {/* Quick fill for everyone ticked */}
      <div className="bg-white border border-gray-200 rounded-xl p-4 mb-4 grid gap-4 lg:grid-cols-3">
        <div>
          <p className="text-xs font-semibold text-gray-600 mb-1.5">Fill empty emails for ticked people</p>
          <div className="flex flex-wrap items-center gap-1.5">
            <select value={pattern} onChange={e => setPattern(e.target.value)} className={`${inputCls} w-auto`}>
              {PATTERNS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
            </select>
            <span className="text-gray-400">@</span>
            <input value={domain} onChange={e => setDomain(e.target.value)} className={`${inputCls} w-44`} />
            <button type="button" disabled={!selected.length} onClick={fillEmails}
              className="px-3 py-1.5 rounded bg-blue-50 border border-blue-200 text-blue-700 text-xs font-semibold disabled:opacity-40">
              Fill
            </button>
          </div>
          {members[0] && <p className="text-[11px] text-gray-400 mt-1">e.g. {emailFor(members[0].full_name, pattern, domain)}</p>}
        </div>
        <div>
          <p className="text-xs font-semibold text-gray-600 mb-1.5">Same temporary password for ticked people</p>
          <div className="flex items-center gap-1.5">
            <input type={showPasswords ? 'text' : 'password'} value={sharedPassword} onChange={e => setSharedPassword(e.target.value)}
              placeholder="Min. 8 characters" autoComplete="new-password" className={`${inputCls} w-48`} />
            <button type="button" disabled={!selected.length || sharedPassword.length < 8} onClick={() => applyToSelected({ password: sharedPassword })}
              className="px-3 py-1.5 rounded bg-blue-50 border border-blue-200 text-blue-700 text-xs font-semibold disabled:opacity-40">
              Apply
            </button>
          </div>
          <p className="text-[11px] text-gray-400 mt-1">Or type one per person below. Empty = set it later.</p>
        </div>
        <div>
          <p className="text-xs font-semibold text-gray-600 mb-1.5">Ticked people will be</p>
          <div className="flex gap-1.5">
            <button type="button" disabled={!selected.length} onClick={() => applyToSelected({ role: 'team_member' })}
              className="px-3 py-1.5 rounded border border-gray-300 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-40">All Team Members</button>
            <button type="button" disabled={!selected.length} onClick={() => applyToSelected({ role: 'technician' })}
              className="px-3 py-1.5 rounded border border-gray-300 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-40">All Technicians</button>
            <button type="button" disabled={!selected.length} onClick={() => applyToSelected({ role: 'admin' })}
              className="px-3 py-1.5 rounded border border-gray-300 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-40">All Admins</button>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 mb-2">
        <div className="relative">
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search name or trade" className={`${inputCls} pl-8 w-64`} />
        </div>
        <button type="button" onClick={() => setShowPasswords(v => !v)} className="flex items-center gap-1 text-xs font-semibold text-gray-600 hover:text-gray-900">
          {showPasswords ? <EyeOff size={14} /> : <Eye size={14} />} {showPasswords ? 'Hide' : 'Show'} passwords
        </button>
        <span className="text-xs text-gray-500">{members.length} active team members · {doneCount} done</span>
      </div>

      <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto mb-24">
        <table className="w-full text-sm min-w-[940px]">
          <thead>
            <tr className="text-xs font-semibold text-gray-400 uppercase tracking-wider border-b border-gray-100 bg-gray-50">
              <th className="px-3 py-3 w-8">
                <input type="checkbox" checked={allVisibleSelected} onChange={e => selectAll(e.target.checked)} disabled={running} aria-label="Tick everyone shown" />
              </th>
              <th className="text-left px-3 py-3">Team member</th>
              <th className="text-left px-3 py-3 min-w-[240px]">Email (login)</th>
              <th className="text-left px-3 py-3">Password</th>
              <th className="text-left px-3 py-3">Role</th>
              <th className="text-left px-3 py-3 w-56">Result</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-50">
            {visible.map(m => {
              const r = rows[m.id]
              const done = r.status === 'done'
              const locked = done || running
              const match = nameMatches[m.id]
              const problem = r.selected ? problems[m.id] : null
              return (
                <tr key={m.id} className={done ? 'bg-emerald-50/50' : r.selected ? 'bg-blue-50/40' : ''}>
                  <td className="px-3 py-2.5 align-top">
                    <input type="checkbox" checked={r.selected} disabled={locked} onChange={e => setRow(m.id, { selected: e.target.checked })} aria-label={`Tick ${m.full_name}`} />
                  </td>
                  <td className="px-3 py-2.5 align-top">
                    <p className="font-medium text-gray-900">{m.full_name}</p>
                    <p className="text-xs text-gray-500">{m.role_title || 'Team member'}{m.phone ? ` · ${m.phone}` : ''}</p>
                    {clockedIn[m.id] && !done && (
                      <span className="inline-block mt-1 text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-full px-1.5 py-0.5">
                        Clocked in {formatTime(clockedIn[m.id].clock_in)}
                      </span>
                    )}
                    {match.length > 0 && !done && (
                      <div className="mt-1.5 text-[11px] bg-amber-50 border border-amber-200 rounded-lg px-2 py-1.5 text-amber-800 space-y-1">
                        <p className="font-semibold">Already has a login with this name:</p>
                        {match.map(p => (
                          <div key={p.id} className="flex items-center justify-between gap-2">
                            <span className="truncate">{p.email || 'no email'}{p.is_active ? '' : ' (inactive)'}</span>
                            <button type="button" disabled={running} onClick={() => linkExisting(m, p)}
                              className="shrink-0 flex items-center gap-1 font-semibold text-blue-700 hover:text-blue-900 disabled:opacity-40">
                              <Link2 size={12} /> Link instead
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2.5 align-top">
                    <input type="email" value={r.email} disabled={locked} placeholder="name@example.com"
                      onChange={e => setRow(m.id, { email: e.target.value, selected: true })}
                      className={`${inputCls} ${problem && /email/i.test(problem) ? 'border-red-400' : ''}`} />
                  </td>
                  <td className="px-3 py-2.5 align-top">
                    <input type={showPasswords ? 'text' : 'password'} value={r.password} disabled={locked} placeholder="Set later" autoComplete="new-password"
                      onChange={e => setRow(m.id, { password: e.target.value })}
                      className={`${inputCls} ${problem && /password/i.test(problem) ? 'border-red-400' : ''}`} />
                  </td>
                  <td className="px-3 py-2.5 align-top">
                    <select value={r.role} disabled={locked} onChange={e => setRow(m.id, { role: e.target.value })} className={inputCls}>
                      <option value="team_member">Team Member</option>
                      <option value="technician">Technician</option>
                      <option value="admin">Admin</option>
                    </select>
                  </td>
                  <td className="px-3 py-2.5 align-top">
                    {problem ? <span className="text-xs text-red-600">{problem}</span> : <StatusCell row={r} />}
                    {done && r.profileId && (
                      <button type="button" onClick={() => navigate(`/users/${r.profileId}`)} className="block text-xs font-semibold text-blue-600 hover:text-blue-800 mt-0.5">
                        Open profile →
                      </button>
                    )}
                  </td>
                </tr>
              )
            })}
            {visible.length === 0 && (
              <tr><td colSpan={6} className="px-3 py-8 text-center text-sm text-gray-400">No active team members{query ? ' match that search' : ''}.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Action bar — the clock button steps out of its way (data-clock-avoid). */}
      <div className="sticky bottom-3 z-30" data-clock-avoid>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3 shadow-lg">
          <span className="text-sm text-gray-700">
            <strong>{selected.length}</strong> ticked
            {selected.length > ready.length && <span className="text-red-600"> · {selected.length - ready.length} need fixing</span>}
            {doneCount > 0 && <span className="text-emerald-700"> · {doneCount} done</span>}
          </span>
          <button type="button" disabled={running || ready.length === 0} onClick={() => setConfirming(true)}
            className="bg-blue-600 text-white px-5 py-2 rounded-lg text-sm font-semibold hover:bg-blue-700 disabled:opacity-50">
            {running ? 'Creating log-ins…' : `Create ${ready.length} log-in${ready.length === 1 ? '' : 's'}`}
          </button>
        </div>
      </div>

      {confirming && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setConfirming(false)}>
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md p-6 space-y-4" onClick={e => e.stopPropagation()}>
            <h3 className="text-base font-bold text-gray-900">Create {ready.length} log-in{ready.length === 1 ? '' : 's'}?</h3>
            <p className="text-sm text-gray-600">
              Each gets a log-in with the email shown and stays on Team Members (marked “Has login”), keeping their On-Site Log.
              {selected.length > ready.length && ` ${selected.length - ready.length} ticked ${selected.length - ready.length === 1 ? 'person needs' : 'people need'} fixing first and will be skipped.`}
            </p>
            <ul className="text-xs text-gray-600 max-h-40 overflow-y-auto border border-gray-100 rounded-lg divide-y divide-gray-50">
              {ready.map(m => (
                <li key={m.id} className="px-3 py-1.5 flex justify-between gap-2">
                  <span className="font-medium text-gray-800 truncate">{m.full_name}</span>
                  <span className="truncate">{rows[m.id].email.trim().toLowerCase()} · {LOGIN_TYPE_LABELS[rows[m.id].role] || 'Team Member'}</span>
                </li>
              ))}
            </ul>
            <div className="flex gap-3">
              <button type="button" onClick={runAll} className="flex-1 bg-blue-600 text-white py-2 rounded text-sm font-semibold hover:bg-blue-700">Yes, create them</button>
              <button type="button" onClick={() => setConfirming(false)} className="flex-1 border border-gray-300 text-gray-600 py-2 rounded text-sm font-medium hover:bg-gray-50">Cancel</button>
            </div>
          </div>
        </div>
      )}
    </PageContainer>
  )
}
