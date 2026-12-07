import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Lock, LockOpen, KeyRound, Eye, EyeOff, Copy, Check, X, Pencil, Send,
  ShieldAlert, ShieldCheck, History, Inbox, Users, RefreshCw, Wand2, Search,
} from 'lucide-react'
import PageContainer from '../../../shared/components/PageContainer.jsx'
import PageHeader from '../../../shared/components/PageHeader'
import Avatar from '../../../shared/components/Avatar'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { formatDate, formatTime } from '../../../shared/utils/formatDate'
import {
  vaultStatus, unlockVault, loadVault, lockVault, revealPassword, revealProposedPassword,
  saveVaultEntry, requestVaultChange, resolveVaultRequest,
} from '../services/credentialVaultService'

// Users › Credential Vault
//
// Login details (username, email, password) of everyone with a login:
// admins, technicians and team members who were given one. Only IT admins
// (Admin@IT) can open it — since 2026-12-07 no other admin can — and only after
// typing their own password again. Every opening and every password shown is
// logged with the name and the time. (The "Request your IT department to make
// changes" flow below is kept for when other admins are let back in.)

const inputCls = 'w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white'
const REVEAL_SECONDS = 20

const EVENT_LABELS = {
  viewed:                     { label: 'Opened the vault',          cls: 'bg-blue-100 text-blue-700' },
  wrong_password:             { label: 'Wrong password',            cls: 'bg-amber-100 text-amber-700' },
  locked_out:                 { label: 'Locked out',                cls: 'bg-red-100 text-red-700' },
  password_revealed:          { label: 'Showed a password',         cls: 'bg-purple-100 text-purple-700' },
  entry_updated:              { label: 'Changed a login (IT)',      cls: 'bg-green-100 text-green-700' },
  entry_added:                { label: 'Login saved',               cls: 'bg-gray-100 text-gray-700' },
  password_changed_elsewhere: { label: 'Password changed on user page', cls: 'bg-amber-100 text-amber-700' },
  request_sent:               { label: 'Asked IT for a change',     cls: 'bg-blue-100 text-blue-700' },
  request_approved:           { label: 'IT approved a request',     cls: 'bg-green-100 text-green-700' },
  request_rejected:           { label: 'IT rejected a request',     cls: 'bg-red-100 text-red-700' },
}

const STATUS_CLS = {
  pending:  'bg-amber-100 text-amber-700',
  approved: 'bg-green-100 text-green-700',
  rejected: 'bg-red-100 text-red-700',
}

const GROUPS = [
  { key: 'all',         label: 'Everyone' },
  { key: 'admin',       label: 'Admins' },
  { key: 'technician',  label: 'Technicians' },
  { key: 'team_member', label: 'Team members' },
  { key: 'other',       label: 'Other' },
]
const groupOf = e => (['admin', 'technician', 'team_member'].includes(e.group) ? e.group : 'other')

const when = iso => iso ? `${formatDate(iso)} ${formatTime(iso)}` : '—'

function strongPassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%*'
  const bytes = crypto.getRandomValues(new Uint8Array(14))
  return Array.from(bytes, b => chars[b % chars.length]).join('')
}

export default function CredentialVaultPage() {
  const { isAdmin, loading: userLoading } = useCurrentUser()
  const [status, setStatus] = useState(null)
  const [statusError, setStatusError] = useState(null)

  const [vault, setVault] = useState(null)        // data from unlock/load
  const tokenRef = useRef(null)                   // memory only
  const [expiresAt, setExpiresAt] = useState(null)
  const [now, setNow] = useState(() => Date.now())

  const [tab, setTab] = useState('logins')
  const [editing, setEditing] = useState(null)    // entry being edited (IT)
  const [requesting, setRequesting] = useState(null) // entry for a change request (non-IT)
  const [notice, setNotice] = useState(null)

  useEffect(() => {
    if (!isAdmin) return
    vaultStatus().then(setStatus).catch(err => setStatusError(err.message))
  }, [isAdmin])

  const lockNow = useCallback((message) => {
    const t = tokenRef.current
    tokenRef.current = null
    setVault(null)
    setExpiresAt(null)
    setEditing(null)
    setRequesting(null)
    if (message) setNotice(message)
    if (t) lockVault(t).catch(() => {})
  }, [])

  // Lock when leaving the page.
  useEffect(() => () => {
    const t = tokenRef.current
    if (t) lockVault(t).catch(() => {})
  }, [])

  // Countdown, and lock when it runs out.
  useEffect(() => {
    if (!expiresAt) return
    const end = new Date(expiresAt).getTime()
    const id = setInterval(() => {
      const t = Date.now()
      setNow(t)
      if (t >= end) lockNow('The vault locked itself after 10 minutes without activity.')
    }, 1000)
    return () => clearInterval(id)
  }, [expiresAt, lockNow])

  // Every successful server reply resets the 10-minute timer.
  const apply = useCallback((data) => {
    if (data.expiresAt) setExpiresAt(data.expiresAt)
    if (data.entries) setVault(v => ({ ...v, ...data }))
  }, [])

  // Any call that finds the vault already locked on the server.
  const guard = useCallback(async (fn) => {
    try {
      return await fn(tokenRef.current)
    } catch (err) {
      if (err.status === 401) lockNow(err.message)
      throw err
    }
  }, [lockNow])

  function onUnlocked(data) {
    tokenRef.current = data.token
    setNotice(null)
    setTab('logins')
    setVault(data)
    setExpiresAt(data.expiresAt)
    setNow(Date.now())
  }

  if ((!userLoading && !isAdmin) || (status && !status.isItAdmin)) {
    return (
      <PageContainer>
        <PageHeader title="Credential Vault" subtitle="Saved logins of everyone who uses the app" />
        <div className="mt-8 flex justify-center">
          <div className="w-full max-w-sm bg-white border border-gray-200 rounded-xl shadow-sm p-6 text-center">
            <div className="mx-auto w-12 h-12 rounded-full bg-gray-900 text-white flex items-center justify-center">
              <ShieldAlert size={22} />
            </div>
            <h2 className="mt-3 font-semibold text-gray-900">IT only</h2>
            <p className="mt-1 text-sm text-gray-500">Only your IT department can open the Credential Vault.</p>
          </div>
        </div>
      </PageContainer>
    )
  }

  const secondsLeft = expiresAt ? Math.max(0, Math.round((new Date(expiresAt).getTime() - now) / 1000)) : 0
  const pendingCount = vault?.requests?.filter(r => r.status === 'pending').length ?? 0

  return (
    <PageContainer>
      <PageHeader
        title="Credential Vault"
        subtitle="Login details of everyone — admins, technicians and team members — every opening is recorded"
        actions={vault && (
          <div className="flex items-center gap-2">
            <span className="text-xs text-gray-500 tabular-nums hidden sm:inline">
              Locks in {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, '0')}
            </span>
            <button onClick={() => lockNow()} className="flex items-center gap-1.5 px-3 py-2 text-sm font-semibold text-white bg-gray-800 hover:bg-gray-900 rounded-lg">
              <Lock size={14} /> Lock
            </button>
          </div>
        )}
      />

      {notice && (
        <div className="mt-4 bg-blue-50 border border-blue-200 text-blue-800 text-sm px-4 py-3 rounded-lg flex items-start justify-between gap-3">
          <span>{notice}</span>
          <button onClick={() => setNotice(null)} className="text-blue-500 hover:text-blue-700" aria-label="Dismiss"><X size={16} /></button>
        </div>
      )}

      {!vault ? (
        <UnlockCard status={status} statusError={statusError} onUnlocked={onUnlocked} />
      ) : (
        <>
          {!vault.keyConfigured && (
            <div className="mt-4 bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg">
              The vault's encryption key is not set on the server, so passwords cannot be saved or shown yet.
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-gray-600">
            {vault.isItAdmin ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-green-100 text-green-700 font-semibold">
                <ShieldCheck size={13} /> You are IT — you can change logins and decide requests
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-gray-100 text-gray-700 font-semibold">
                <ShieldAlert size={13} /> View only — changes go to IT{vault.itAdmins?.length ? ` (${vault.itAdmins.join(', ')})` : ''}
              </span>
            )}
          </div>

          <div className="mt-4 border-b border-gray-200 flex gap-1 overflow-x-auto">
            <TabButton active={tab === 'logins'} onClick={() => setTab('logins')} icon={Users} label="Logins" count={vault.entries.length} />
            <TabButton active={tab === 'requests'} onClick={() => setTab('requests')} icon={Inbox}
              label={vault.isItAdmin ? 'Change requests' : 'My requests'} count={pendingCount} highlight={vault.isItAdmin && pendingCount > 0} />
            <TabButton active={tab === 'log'} onClick={() => setTab('log')} icon={History} label="Access log" />
          </div>

          {tab === 'logins' && (
            <EntriesList
              vault={vault}
              guard={guard}
              apply={apply}
              onEdit={entry => (vault.isItAdmin ? setEditing(entry) : setRequesting(entry))}
            />
          )}
          {tab === 'requests' && <RequestsList vault={vault} guard={guard} apply={apply} />}
          {tab === 'log' && <AccessLog vault={vault} guard={guard} apply={apply} />}
        </>
      )}

      {editing && (
        <EditEntryModal
          entry={editing}
          onClose={() => setEditing(null)}
          onSave={async (values) => {
            const data = await guard(t => saveVaultEntry(t, { entryId: editing.id, ...values }))
            apply(data)
            setEditing(null)
            setNotice(`${editing.full_name}'s login was saved.`)
          }}
        />
      )}

      {requesting && (
        <RequestChangeModal
          entry={requesting}
          itAdmins={vault?.itAdmins || []}
          onClose={() => setRequesting(null)}
          onSend={async (values) => {
            const data = await guard(t => requestVaultChange(t, { entryId: requesting.id, ...values }))
            apply(data)
            setRequesting(null)
            setNotice('Your request was sent to IT. You will get a notification when they approve or reject it.')
          }}
        />
      )}
    </PageContainer>
  )
}

function TabButton({ active, onClick, icon: Icon, label, count, highlight }) {
  return (
    <button onClick={onClick}
      className={`flex items-center gap-1.5 px-3 py-2 text-sm font-medium border-b-2 -mb-px whitespace-nowrap ${active ? 'border-blue-600 text-blue-700' : 'border-transparent text-gray-500 hover:text-gray-700'}`}>
      <Icon size={15} /> {label}
      {count > 0 && (
        <span className={`ml-0.5 text-[11px] px-1.5 py-0.5 rounded-full font-semibold ${highlight ? 'bg-red-600 text-white' : 'bg-gray-100 text-gray-600'}`}>{count}</span>
      )}
    </button>
  )
}

// ── Locked ─────────────────────────────────────────────────────────────────
function UnlockCard({ status, statusError, onUnlocked }) {
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  async function submit(e) {
    e.preventDefault()
    if (!password) return
    setBusy(true)
    setError(null)
    try {
      const data = await unlockVault(password)
      setPassword('')
      onUnlocked(data)
    } catch (err) {
      setError(err.message || 'Could not open the vault')
      setPassword('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mt-8 flex justify-center">
      <form onSubmit={submit} className="w-full max-w-sm bg-white border border-gray-200 rounded-xl shadow-sm p-6">
        <div className="mx-auto w-12 h-12 rounded-full bg-gray-900 text-white flex items-center justify-center">
          <Lock size={22} />
        </div>
        <h2 className="mt-3 text-center font-semibold text-gray-900">This page is locked</h2>
        <p className="mt-1 text-center text-sm text-gray-500">Type <strong>your own</strong> password to open it.</p>

        {status?.isItAdmin && status.pendingRequests > 0 && (
          <p className="mt-3 text-center text-xs font-semibold text-red-600">
            {status.pendingRequests} change request{status.pendingRequests === 1 ? '' : 's'} waiting for you
          </p>
        )}

        <div className="mt-4 relative">
          <input type={show ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)}
            autoFocus autoComplete="current-password" placeholder="Your password" className={`${inputCls} pr-10`}
            disabled={busy || status?.lockedOut} />
          <button type="button" onClick={() => setShow(s => !s)} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600" aria-label={show ? 'Hide password' : 'Show password'}>
            {show ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        </div>

        {(error || statusError || status?.lockedOut) && (
          <div className="mt-3 bg-red-50 border border-red-200 text-red-700 text-sm px-3 py-2 rounded-lg">
            {error || statusError || 'Too many wrong passwords. Try again in 15 minutes.'}
          </div>
        )}

        <button type="submit" disabled={busy || !password}
          className="mt-4 w-full flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-50">
          <LockOpen size={15} /> {busy ? 'Checking…' : 'Open vault'}
        </button>

        <p className="mt-4 text-[11px] text-gray-500 leading-relaxed text-center">
          Your name and the time are recorded every time the vault is opened and every time a password is shown. It locks itself after 10 minutes without activity.
        </p>
      </form>
    </div>
  )
}

// ── Logins ─────────────────────────────────────────────────────────────────
function EntriesList({ vault, guard, apply, onEdit }) {
  const [group, setGroup] = useState('all')
  const [search, setSearch] = useState('')
  const [revealed, setRevealed] = useState({})   // entryId -> { password, until }
  const [busyId, setBusyId] = useState(null)
  const [copiedId, setCopiedId] = useState(null)
  const [error, setError] = useState(null)
  const [now, setNow] = useState(() => Date.now())   // re-draws the countdown

  useEffect(() => {
    if (!Object.keys(revealed).length) return
    const id = setInterval(() => {
      const t = Date.now()
      setNow(t)
      setRevealed(r => {
        const keep = Object.fromEntries(Object.entries(r).filter(([, v]) => v.until > t))
        return Object.keys(keep).length === Object.keys(r).length ? r : keep
      })
    }, 1000)
    return () => clearInterval(id)
  }, [revealed])

  async function getPassword(entry) {
    const have = revealed[entry.id]
    if (have) return have.password
    setBusyId(entry.id)
    setError(null)
    try {
      const data = await guard(t => revealPassword(t, entry.id))
      apply(data)
      setRevealed(r => ({ ...r, [entry.id]: { password: data.password, until: Date.now() + REVEAL_SECONDS * 1000 } }))
      return data.password
    } catch (err) {
      setError(err.message)
      return null
    } finally {
      setBusyId(null)
    }
  }

  async function toggle(entry) {
    if (revealed[entry.id]) {
      setRevealed(r => { const n = { ...r }; delete n[entry.id]; return n })
      return
    }
    await getPassword(entry)
  }

  async function copy(entry) {
    const pw = await getPassword(entry)
    if (!pw) return
    try {
      await navigator.clipboard.writeText(pw)
      setCopiedId(entry.id)
      setTimeout(() => setCopiedId(c => (c === entry.id ? null : c)), 2000)
    } catch {
      setError('Copy did not work in this browser — use Show and copy it by hand.')
    }
  }

  if (vault.entries.length === 0) {
    return (
      <div className="mt-8 text-center text-sm text-gray-500">
        Nobody has a log-in yet. New users, and team members given a log-in, are saved here automatically.
      </div>
    )
  }

  const counts = vault.entries.reduce((c, e) => { const g = groupOf(e); c[g] = (c[g] || 0) + 1; return c }, {})
  const q = search.trim().toLowerCase()
  const shownEntries = vault.entries.filter(e =>
    (group === 'all' || groupOf(e) === group)
    && (!q || [e.full_name, e.username, e.email, e.login_email].some(v => v && v.toLowerCase().includes(q))))
  const missing = shownEntries.filter(e => !e.has_password).length

  return (
    <div className="mt-4">
      <div className="flex flex-col sm:flex-row sm:items-center gap-2 mb-3">
        <div className="flex flex-wrap gap-1.5">
          {GROUPS.filter(g => g.key === 'all' || counts[g.key]).map(g => (
            <button key={g.key} onClick={() => setGroup(g.key)}
              className={`px-3 py-1.5 text-sm rounded-full border ${group === g.key ? 'bg-blue-600 border-blue-600 text-white font-semibold' : 'bg-white border-gray-300 text-gray-700 hover:bg-gray-50'}`}>
              {g.label} <span className={group === g.key ? 'text-blue-100' : 'text-gray-400'}>{g.key === 'all' ? vault.entries.length : counts[g.key]}</span>
            </button>
          ))}
        </div>
        <div className="relative sm:ml-auto sm:w-64">
          <Search size={15} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name or email" className={`${inputCls} pl-8`} />
        </div>
      </div>
      {missing > 0 && (
        <p className="mb-3 text-xs text-gray-500">
          {missing} of these {missing === 1 ? 'has' : 'have'} no password on record — the login system never keeps a readable copy of a password made before it went through the vault. Use <strong>Edit</strong> to set a new one (tick "Also change their real login") and it is saved here.
        </p>
      )}
      {error && <div className="mb-3 bg-red-50 border border-red-200 text-red-700 text-sm px-3 py-2 rounded-lg">{error}</div>}
      {shownEntries.length === 0 && <p className="text-sm text-gray-500 text-center py-8">Nobody matches.</p>}
      <div className="grid gap-3">
        {shownEntries.map(entry => {
          const shown = revealed[entry.id]
          const secs = shown ? Math.max(0, Math.ceil((shown.until - now) / 1000)) : 0
          const emailDiffers = entry.login_email && entry.email && entry.login_email.toLowerCase() !== entry.email.toLowerCase()
          return (
            <div key={entry.id} className="bg-white border border-gray-200 rounded-xl p-4">
              <div className="flex items-start gap-3">
                <Avatar name={entry.full_name} color={entry.color} url={entry.avatar_url} size={40} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-gray-900">{entry.full_name}</span>
                    {entry.role && <span className="text-[11px] px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 capitalize">{entry.role}</span>}
                    {entry.group === 'team_member' && <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700">Team member</span>}
                    {entry.division === 'holdings' && <span className="text-[11px] px-2 py-0.5 rounded-full bg-sky-50 text-sky-700">Holdings</span>}
                    {entry.is_active === false && <span className="text-[11px] px-2 py-0.5 rounded-full bg-gray-100 text-gray-600">Inactive</span>}
                    {entry.profile_id == null && <span className="text-[11px] px-2 py-0.5 rounded-full bg-gray-100 text-gray-600">User removed</span>}
                  </div>

                  <dl className="mt-2 grid grid-cols-1 sm:grid-cols-3 gap-x-4 gap-y-2 text-sm">
                    <div className="min-w-0">
                      <dt className="text-[11px] uppercase tracking-wide text-gray-400 font-semibold">Username</dt>
                      <dd className="text-gray-800 break-all">{entry.username || '—'}</dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-[11px] uppercase tracking-wide text-gray-400 font-semibold">Email</dt>
                      <dd className="text-gray-800 break-all">{entry.email || '—'}</dd>
                      {emailDiffers && (
                        <dd className="text-[11px] text-amber-700 mt-0.5">Their login is now {entry.login_email}</dd>
                      )}
                    </div>
                    <div className="min-w-0">
                      <dt className="text-[11px] uppercase tracking-wide text-gray-400 font-semibold">Password</dt>
                      {entry.has_password ? (
                        <dd className="flex items-center gap-2">
                          <span className={`font-mono text-gray-900 break-all ${shown ? '' : 'tracking-widest'}`}>
                            {shown ? shown.password : '••••••••••'}
                          </span>
                          <button onClick={() => toggle(entry)} disabled={busyId === entry.id}
                            className="text-gray-400 hover:text-gray-700 disabled:opacity-50" title={shown ? 'Hide' : 'Show (recorded in the access log)'}>
                            {shown ? <EyeOff size={15} /> : <Eye size={15} />}
                          </button>
                          <button onClick={() => copy(entry)} disabled={busyId === entry.id}
                            className="text-gray-400 hover:text-gray-700 disabled:opacity-50" title="Copy (recorded in the access log)">
                            {copiedId === entry.id ? <Check size={15} className="text-green-600" /> : <Copy size={15} />}
                          </button>
                          {shown && <span className="text-[11px] text-gray-400 tabular-nums">{secs}s</span>}
                        </dd>
                      ) : (
                        <dd className="text-gray-400 italic">Not on record</dd>
                      )}
                    </div>
                  </dl>

                  {entry.notes && <p className="mt-2 text-xs text-gray-500">{entry.notes}</p>}
                  <p className="mt-2 text-[11px] text-gray-400">
                    {entry.password_set_at ? `Password saved ${when(entry.password_set_at)}` : 'No password saved'}
                    {entry.updated_by_name ? ` · last changed by ${entry.updated_by_name}, ${when(entry.updated_at)}` : ''}
                  </p>
                </div>

                <button onClick={() => onEdit(entry)}
                  className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-gray-700 border border-gray-300 hover:bg-gray-50 rounded-lg">
                  <Pencil size={14} /> Edit
                </button>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ── IT: edit a login ───────────────────────────────────────────────────────
function EditEntryModal({ entry, onClose, onSave }) {
  const [username, setUsername] = useState(entry.username || '')
  const [email, setEmail] = useState(entry.email || '')
  const [password, setPassword] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [notes, setNotes] = useState(entry.notes || '')
  const [applyToLogin, setApplyToLogin] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  const emailChanged = email.trim().toLowerCase() !== (entry.email || '').toLowerCase()
  const touchesLogin = !!password || emailChanged

  async function submit(e) {
    e.preventDefault()
    if (password && password.length < 8) return setError('Passwords must be at least 8 characters.')
    setSaving(true)
    setError(null)
    try {
      await onSave({ username, email, password: password || null, notes, applyToLogin: touchesLogin && applyToLogin && !!entry.profile_id })
    } catch (err) {
      setError(err.message || 'Could not save')
      setSaving(false)
    }
  }

  return (
    <Modal title={`Edit ${entry.full_name}'s login`} subtitle="IT only — every change is recorded" onClose={onClose}>
      <form onSubmit={submit}>
        <div className="px-5 py-4 space-y-4 overflow-y-auto">
          <Field label="Username"><input value={username} onChange={e => setUsername(e.target.value)} className={inputCls} /></Field>
          <Field label="Email"><input type="email" value={email} onChange={e => setEmail(e.target.value)} className={inputCls} /></Field>
          <Field label="New password" hint="Leave empty to keep the current one.">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <input type={showPw ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)}
                  autoComplete="new-password" placeholder="Min. 8 characters" className={`${inputCls} pr-9 font-mono`} />
                <button type="button" onClick={() => setShowPw(s => !s)} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
                  {showPw ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
              <button type="button" onClick={() => { setPassword(strongPassword()); setShowPw(true) }}
                className="flex items-center gap-1 px-3 text-sm text-gray-700 border border-gray-300 hover:bg-gray-50 rounded-lg" title="Make a strong password">
                <Wand2 size={14} /> Make one
              </button>
            </div>
          </Field>
          <Field label="Notes"><textarea value={notes} onChange={e => setNotes(e.target.value)} rows={2} className={inputCls} /></Field>

          {touchesLogin && entry.profile_id && (
            <label className="flex items-start gap-2 text-sm text-gray-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 cursor-pointer">
              <input type="checkbox" checked={applyToLogin} onChange={e => setApplyToLogin(e.target.checked)} className="mt-0.5 rounded border-gray-300" />
              <span>
                Also change their real login{password && emailChanged ? ' (password and email)' : password ? ' password' : ' email'}
                <span className="block text-[11px] text-gray-500">Untick to update this record only — then the vault and their real login will not match.</span>
              </span>
            </label>
          )}

          {error && <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-3 py-2 rounded-lg">{error}</div>}
        </div>
        <ModalButtons onClose={onClose} busy={saving} label={saving ? 'Saving…' : 'Save'} />
      </form>
    </Modal>
  )
}

// ── Not IT: "Request your IT department to make changes" ────────────────────
function RequestChangeModal({ entry, itAdmins, onClose, onSend }) {
  const [reason, setReason] = useState('')
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState(null)

  async function submit(e) {
    e.preventDefault()
    if (!reason.trim()) return setError('Say what needs to change and why.')
    if (password && password.length < 8) return setError('Passwords must be at least 8 characters.')
    setSending(true)
    setError(null)
    try {
      await onSend({ reason: reason.trim(), username: username.trim() || null, email: email.trim() || null, password: password || null })
    } catch (err) {
      setError(err.message || 'Could not send the request')
      setSending(false)
    }
  }

  return (
    <Modal title="Request your IT department to make changes" subtitle={`About ${entry.full_name}'s login`} onClose={onClose} icon={ShieldAlert}>
      <form onSubmit={submit}>
        <div className="px-5 py-4 space-y-4 overflow-y-auto">
          <p className="text-sm text-gray-600 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            Only IT{itAdmins.length ? ` (${itAdmins.join(', ')})` : ''} can change saved logins. Your request goes to them and they approve or reject it. You'll get a notification either way.
          </p>
          <Field label="What needs to change, and why?" required>
            <textarea value={reason} onChange={e => setReason(e.target.value)} rows={3} autoFocus className={inputCls}
              placeholder="e.g. He forgot his password and needs a new one before Monday" />
          </Field>
          <p className="text-xs font-semibold text-gray-500">New values (optional — only fill in what should change)</p>
          <Field label="New username"><input value={username} onChange={e => setUsername(e.target.value)} placeholder={entry.username || ''} className={inputCls} /></Field>
          <Field label="New email"><input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder={entry.email || ''} className={inputCls} /></Field>
          <Field label="New password">
            <div className="relative">
              <input type={showPw ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)}
                autoComplete="new-password" placeholder="Min. 8 characters" className={`${inputCls} pr-9 font-mono`} />
              <button type="button" onClick={() => setShowPw(s => !s)} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
                {showPw ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
          </Field>
          {error && <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-3 py-2 rounded-lg">{error}</div>}
        </div>
        <ModalButtons onClose={onClose} busy={sending} label={sending ? 'Sending…' : 'Send to IT'} icon={Send} />
      </form>
    </Modal>
  )
}

// ── Requests ───────────────────────────────────────────────────────────────
function RequestsList({ vault, guard, apply }) {
  const [deciding, setDeciding] = useState(null)   // { request, decision }

  if (vault.requests.length === 0) {
    return <p className="mt-8 text-center text-sm text-gray-500">{vault.isItAdmin ? 'No change requests yet.' : "You haven't asked IT for any changes."}</p>
  }

  return (
    <div className="mt-4 grid gap-3">
      {vault.requests.map(r => (
        <div key={r.id} className="bg-white border border-gray-200 rounded-xl p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-gray-900">{r.entry_name || 'Unknown login'}</span>
                <span className={`text-[11px] px-2 py-0.5 rounded-full font-semibold capitalize ${STATUS_CLS[r.status]}`}>{r.status}</span>
              </div>
              <p className="text-xs text-gray-500 mt-0.5">Asked by {r.requested_by_name || 'an admin'} · {when(r.requested_at)}</p>
              <p className="text-sm text-gray-800 mt-2 whitespace-pre-wrap">{r.reason}</p>
              {(r.proposed_username || r.proposed_email || r.has_proposed_password) && (
                <ul className="mt-2 text-xs text-gray-600 space-y-0.5">
                  {r.proposed_username && <li>New username: <strong>{r.proposed_username}</strong></li>}
                  {r.proposed_email && <li>New email: <strong>{r.proposed_email}</strong></li>}
                  {r.has_proposed_password && <li>A new password was supplied</li>}
                </ul>
              )}
              {r.status !== 'pending' && (
                <p className="text-xs text-gray-500 mt-2">
                  {r.status === 'approved' ? 'Approved' : 'Rejected'} by {r.resolved_by_name || 'IT'} · {when(r.resolved_at)}
                  {r.resolution_note ? ` — “${r.resolution_note}”` : ''}
                </p>
              )}
            </div>
            {vault.isItAdmin && r.status === 'pending' && (
              <div className="flex gap-2 shrink-0">
                <button onClick={() => setDeciding({ request: r, decision: 'approved' })}
                  className="flex items-center gap-1 px-3 py-1.5 text-sm font-semibold text-white bg-green-600 hover:bg-green-700 rounded-lg">
                  <Check size={14} /> Approve
                </button>
                <button onClick={() => setDeciding({ request: r, decision: 'rejected' })}
                  className="flex items-center gap-1 px-3 py-1.5 text-sm font-semibold text-red-700 border border-red-200 hover:bg-red-50 rounded-lg">
                  <X size={14} /> Reject
                </button>
              </div>
            )}
          </div>
        </div>
      ))}

      {deciding && (
        <DecideModal
          {...deciding}
          guard={guard}
          apply={apply}
          onClose={() => setDeciding(null)}
        />
      )}
    </div>
  )
}

function DecideModal({ request, decision, guard, apply, onClose }) {
  const approving = decision === 'approved'
  const touchesLogin = approving && (request.has_proposed_password || !!request.proposed_email)
  const [note, setNote] = useState('')
  const [applyToLogin, setApplyToLogin] = useState(true)
  const [proposed, setProposed] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  async function showProposed() {
    try {
      const data = await guard(t => revealProposedPassword(t, request.id))
      apply(data)
      setProposed(data.password)
    } catch (err) { setError(err.message) }
  }

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const data = await guard(t => resolveVaultRequest(t, request.id, decision, { note: note.trim() || null, applyToLogin: touchesLogin && applyToLogin }))
      apply(data)
      onClose()
    } catch (err) {
      setError(err.message || 'Could not save the decision')
      setBusy(false)
    }
  }

  return (
    <Modal title={approving ? 'Approve this change' : 'Reject this request'} subtitle={`${request.entry_name} · asked by ${request.requested_by_name || 'an admin'}`} onClose={onClose}>
      <form onSubmit={submit}>
        <div className="px-5 py-4 space-y-4 overflow-y-auto">
          <p className="text-sm text-gray-700 whitespace-pre-wrap bg-gray-50 border border-gray-200 rounded-lg px-3 py-2">{request.reason}</p>

          {approving && (
            <div className="text-sm text-gray-700 space-y-1">
              {!request.proposed_username && !request.proposed_email && !request.has_proposed_password && (
                <p className="text-xs text-gray-500">No new values were supplied. Approve, then make the change yourself with Edit.</p>
              )}
              {request.proposed_username && <p>Username → <strong>{request.proposed_username}</strong></p>}
              {request.proposed_email && <p>Email → <strong>{request.proposed_email}</strong></p>}
              {request.has_proposed_password && (
                <p className="flex items-center gap-2">
                  Password → {proposed ? <code className="font-mono bg-gray-100 px-1.5 py-0.5 rounded">{proposed}</code> : (
                    <button type="button" onClick={showProposed} className="text-blue-600 hover:underline text-sm">show (recorded)</button>
                  )}
                </p>
              )}
            </div>
          )}

          {touchesLogin && (
            <label className="flex items-start gap-2 text-sm text-gray-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 cursor-pointer">
              <input type="checkbox" checked={applyToLogin} onChange={e => setApplyToLogin(e.target.checked)} className="mt-0.5 rounded border-gray-300" />
              <span>
                Also change their real login
                <span className="block text-[11px] text-gray-500">Untick to update the vault record only.</span>
              </span>
            </label>
          )}

          <Field label={approving ? 'Note (optional)' : 'Reason for rejecting (optional)'}>
            <textarea value={note} onChange={e => setNote(e.target.value)} rows={2} className={inputCls} />
          </Field>
          {error && <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-3 py-2 rounded-lg">{error}</div>}
        </div>
        <ModalButtons onClose={onClose} busy={busy}
          label={busy ? 'Saving…' : approving ? 'Approve' : 'Reject'}
          tone={approving ? 'green' : 'red'} />
      </form>
    </Modal>
  )
}

// ── Access log ─────────────────────────────────────────────────────────────
function AccessLog({ vault, guard, apply }) {
  const [busy, setBusy] = useState(false)
  const [filter, setFilter] = useState('')

  async function refresh() {
    setBusy(true)
    try { apply(await guard(t => loadVault(t))) } catch { /* guard handles a lock */ } finally { setBusy(false) }
  }

  const rows = filter ? vault.log.filter(r => r.event === filter) : vault.log

  return (
    <div className="mt-4">
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <select value={filter} onChange={e => setFilter(e.target.value)} className="px-3 py-2 text-sm border border-gray-300 rounded-lg bg-white">
          <option value="">Everything</option>
          {Object.entries(EVENT_LABELS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>
        <button onClick={refresh} disabled={busy} className="flex items-center gap-1.5 px-3 py-2 text-sm text-gray-700 border border-gray-300 hover:bg-gray-50 rounded-lg disabled:opacity-50">
          <RefreshCw size={14} className={busy ? 'animate-spin' : ''} /> Refresh
        </button>
        <span className="text-xs text-gray-400">Latest 300 · cannot be edited or deleted</span>
      </div>

      {rows.length === 0 ? (
        <p className="text-sm text-gray-500 text-center py-8">Nothing recorded yet.</p>
      ) : (
        <div className="bg-white border border-gray-200 rounded-xl overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-[11px] uppercase tracking-wide text-gray-500">
              <tr>
                <th className="text-left font-semibold px-4 py-2">When</th>
                <th className="text-left font-semibold px-4 py-2">Who</th>
                <th className="text-left font-semibold px-4 py-2">What</th>
                <th className="text-left font-semibold px-4 py-2">About</th>
                <th className="text-left font-semibold px-4 py-2">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {rows.map(r => {
                const ev = EVENT_LABELS[r.event] || { label: r.event, cls: 'bg-gray-100 text-gray-700' }
                return (
                  <tr key={r.id}>
                    <td className="px-4 py-2 whitespace-nowrap text-gray-700 tabular-nums">{when(r.created_at)}</td>
                    <td className="px-4 py-2 whitespace-nowrap text-gray-900 font-medium">{r.actor_name || '—'}</td>
                    <td className="px-4 py-2 whitespace-nowrap"><span className={`text-[11px] px-2 py-0.5 rounded-full font-semibold ${ev.cls}`}>{ev.label}</span></td>
                    <td className="px-4 py-2 whitespace-nowrap text-gray-700">{r.entry_name || '—'}</td>
                    <td className="px-4 py-2 text-gray-500 min-w-[200px]">{r.detail || ''}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

// ── Bits ───────────────────────────────────────────────────────────────────
function Modal({ title, subtitle, icon: Icon = KeyRound, onClose, children }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div onClick={e => e.stopPropagation()} className="bg-white rounded-xl shadow-xl w-full max-w-md max-h-[92vh] flex flex-col overflow-hidden">
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-gray-100 shrink-0">
          <div className="flex items-start gap-2.5">
            <Icon size={18} className="text-blue-600 mt-0.5 shrink-0" />
            <div>
              <h2 className="font-semibold text-gray-900">{title}</h2>
              {subtitle && <p className="text-xs text-gray-500 mt-0.5">{subtitle}</p>}
            </div>
          </div>
          <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-600" aria-label="Close"><X size={18} /></button>
        </div>
        <div className="overflow-y-auto">{children}</div>
      </div>
    </div>
  )
}

function ModalButtons({ onClose, busy, label, icon: Icon, tone = 'blue' }) {
  const toneCls = { blue: 'bg-blue-600 hover:bg-blue-700', green: 'bg-green-600 hover:bg-green-700', red: 'bg-red-600 hover:bg-red-700' }[tone]
  return (
    <div className="flex justify-end gap-2 px-5 py-4 border-t border-gray-100">
      <button type="button" onClick={onClose} className="px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-50 rounded-lg">Cancel</button>
      <button type="submit" disabled={busy} className={`flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white rounded-lg disabled:opacity-50 ${toneCls}`}>
        {Icon && <Icon size={14} />} {label}
      </button>
    </div>
  )
}

function Field({ label, hint, required, children }) {
  return (
    <div>
      <label className="block text-xs font-semibold text-gray-600 mb-1">{label}{required && <span className="text-red-500 ml-0.5">*</span>}</label>
      {children}
      {hint && <p className="text-[11px] text-gray-500 mt-1">{hint}</p>}
    </div>
  )
}
