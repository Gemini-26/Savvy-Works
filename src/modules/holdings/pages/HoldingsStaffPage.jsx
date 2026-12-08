import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Search, Phone, Mail, Clock, ClipboardCheck, AlertTriangle, ChevronRight } from 'lucide-react'
import { fetchHoldingsStaff } from '../services/staffService'
import { Sheet, ErrorNote, Loading, StatCard, inputCls } from '../components/ui'
import { formatDay } from '../fleet'
import Avatar from '../../../shared/components/Avatar'
import { HOLDINGS, roleLabel } from '../../../shared/division'

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'drivers', label: 'Drivers' },
  { id: 'admins', label: 'Admins' },
  { id: 'clocked', label: 'Clocked in' },
]

const isDriver = p => p.role !== 'admin'
const time = iso => new Date(iso).toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit' })
const hours = h => (h >= 10 ? `${Math.round(h)} h` : `${h.toFixed(1)} h`)

function RolePill({ role }) {
  const admin = role === 'admin'
  return (
    <span
      className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold whitespace-nowrap"
      style={admin ? { background: HOLDINGS.black, color: '#ffffff' } : { background: '#ecf8fe', color: '#0a70a5' }}
    >
      {admin ? 'Holdings Admin' : roleLabel(role === 'technician' ? 'driver' : role)}
    </span>
  )
}

function ClockLine({ person }) {
  if (!person.openShift) return <span className="text-xs text-gray-500">Not clocked in</span>
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-900">
      <span className="w-2 h-2 rounded-full" style={{ background: HOLDINGS.blue }} />
      Clocked in since {time(person.openShift.clock_in)}
    </span>
  )
}

function StaffSheet({ person, onClose }) {
  return (
    <Sheet title={person.full_name} onClose={onClose}>
      <div className="flex items-center gap-3">
        <Avatar name={person.full_name} color={person.color || HOLDINGS.blue} url={person.avatar_url} size={56} />
        <div className="min-w-0 space-y-1">
          <RolePill role={person.role} />
          <div><ClockLine person={person} /></div>
          {!person.is_active && <p className="text-xs font-bold text-gray-900">Inactive: can no longer sign in</p>}
        </div>
      </div>

      <div className="space-y-2">
        {person.phone && (
          <a href={`tel:${person.phone}`} className="flex items-center gap-2 rounded-xl border border-gray-200 px-3 py-2.5 text-sm text-gray-900 hover:bg-gray-50">
            <Phone size={16} style={{ color: HOLDINGS.blue }} /> {person.phone}
          </a>
        )}
        {person.email && (
          <a href={`mailto:${person.email}`} className="flex items-center gap-2 rounded-xl border border-gray-200 px-3 py-2.5 text-sm text-gray-900 hover:bg-gray-50 break-all">
            <Mail size={16} style={{ color: HOLDINGS.blue }} /> {person.email}
          </a>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <StatCard label="Hours this week" value={hours(person.hoursThisWeek)} />
        <StatCard label="Checks this week" value={person.checksThisWeek} />
      </div>

      <div>
        <h3 className="text-xs font-bold uppercase tracking-widest text-gray-500 mb-2">Their trailer checks (last 30 days)</h3>
        {person.recentChecks.length === 0 ? (
          <p className="rounded-xl border border-dashed border-gray-300 p-4 text-center text-sm text-gray-500">No checks done in the app yet.</p>
        ) : (
          <div className="rounded-xl border border-gray-200 divide-y divide-gray-100 overflow-hidden">
            {person.recentChecks.map(c => (
              <Link
                key={c.id}
                to={`/trailers/${c.trailer_id}/checks/${c.id}`}
                className="flex items-center gap-3 px-3 py-2.5 hover:bg-gray-50"
              >
                <ClipboardCheck size={16} className="shrink-0" style={{ color: HOLDINGS.blue }} />
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-semibold text-gray-900 truncate">{c.label_at_check || 'Trailer check'}</span>
                  <span className="block text-xs text-gray-500">{formatDay(c.inspected_on)}</span>
                </span>
                {c.issues_count > 0 && (
                  <span className="inline-flex items-center gap-0.5 text-xs text-gray-700"><AlertTriangle size={12} /> {c.issues_count}</span>
                )}
                <ChevronRight size={15} className="text-gray-400" />
              </Link>
            ))}
          </div>
        )}
      </div>

      <p className="text-xs text-gray-500">
        Logins, roles and moving people between Plumbing and Holdings are done by the Plumbing admins
        (Users › Department &amp; Login).
      </p>
    </Sheet>
  )
}

// Everyone who works in Savvy Holdings (drivers and admins), for the Holdings
// manager: who is clocked in, hours this week and their weekly trailer checks.
export default function HoldingsStaffPage() {
  const [staff, setStaff] = useState(null)
  const [error, setError] = useState('')
  const [term, setTerm] = useState('')
  const [filter, setFilter] = useState('all')
  const [showInactive, setShowInactive] = useState(false)
  const [open, setOpen] = useState(null)

  useEffect(() => {
    fetchHoldingsStaff().then(setStaff).catch(err => setError(err.message || 'Could not load your staff.'))
  }, [])

  const active = useMemo(() => (staff || []).filter(p => p.is_active), [staff])
  const inactive = useMemo(() => (staff || []).filter(p => !p.is_active), [staff])
  const shown = useMemo(() => {
    const needle = term.trim().toLowerCase()
    return (showInactive ? staff || [] : active).filter(p => {
      if (filter === 'drivers' && !isDriver(p)) return false
      if (filter === 'admins' && isDriver(p)) return false
      if (filter === 'clocked' && !p.openShift) return false
      if (!needle) return true
      return [p.full_name, p.email, p.phone].filter(Boolean).join(' ').toLowerCase().includes(needle)
    })
  }, [staff, active, showInactive, filter, term])

  const clockedIn = active.filter(p => p.openShift).length
  const checksThisWeek = active.reduce((n, p) => n + p.checksThisWeek, 0)

  return (
    <div className="p-4 lg:p-8 space-y-4">
      <div>
        <h1 className="text-2xl font-black text-gray-900">My staff</h1>
        <p className="text-sm text-gray-500">Everyone who works in Savvy Holdings</p>
      </div>

      <ErrorNote>{error}</ErrorNote>
      {!staff && !error && <Loading />}

      {staff && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <StatCard label="Staff" value={active.length} sub={`${active.filter(isDriver).length} drivers`} dark />
            <StatCard label="Clocked in now" value={clockedIn} />
            <StatCard label="Checks this week" value={checksThisWeek} />
            <StatCard label="Inactive" value={inactive.length} sub="can't sign in" />
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input value={term} onChange={e => setTerm(e.target.value)} placeholder="Search name, phone or email" className={`${inputCls} pl-9`} />
            </div>
            <div className="flex gap-1.5 overflow-x-auto">
              {FILTERS.map(f => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFilter(f.id)}
                  className="rounded-full px-3 py-2 text-sm font-semibold whitespace-nowrap border"
                  style={filter === f.id
                    ? { background: HOLDINGS.blue, borderColor: HOLDINGS.blue, color: '#ffffff' }
                    : { background: '#ffffff', borderColor: '#e5e5e5', color: '#0b0b0b' }}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {inactive.length > 0 && (
            <label className="flex items-center gap-2 text-sm text-gray-700">
              <input type="checkbox" checked={showInactive} onChange={e => setShowInactive(e.target.checked)} />
              Show inactive staff ({inactive.length})
            </label>
          )}

          <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
            {shown.map(p => (
              <button
                key={p.id}
                type="button"
                onClick={() => setOpen(p)}
                className={`text-left bg-white rounded-2xl border border-gray-200 p-4 hover:bg-gray-50 flex flex-col gap-3 ${p.is_active ? '' : 'opacity-60'}`}
              >
                <span className="flex items-start gap-3">
                  <Avatar name={p.full_name} color={p.color || HOLDINGS.blue} url={p.avatar_url} size={44} />
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-bold text-gray-900 truncate">{p.full_name}</span>
                    <span className="flex flex-wrap items-center gap-1.5 mt-0.5">
                      <RolePill role={p.role} />
                      {!p.is_active && <span className="text-[11px] font-bold text-gray-900">Inactive</span>}
                    </span>
                  </span>
                  <ChevronRight size={16} className="text-gray-400 shrink-0" />
                </span>
                <ClockLine person={p} />
                <span className="grid grid-cols-3 gap-2 rounded-xl bg-gray-50 px-3 py-2 text-center">
                  <span>
                    <span className="block text-sm font-black text-gray-900">{hours(p.hoursThisWeek)}</span>
                    <span className="block text-[10px] uppercase tracking-wider text-gray-500">This week</span>
                  </span>
                  <span>
                    <span className="block text-sm font-black text-gray-900">{p.checksThisWeek}</span>
                    <span className="block text-[10px] uppercase tracking-wider text-gray-500">Checks</span>
                  </span>
                  <span>
                    <span className="block text-sm font-black text-gray-900 truncate">{p.lastCheck ? formatDay(p.lastCheck.inspected_on) : '—'}</span>
                    <span className="block text-[10px] uppercase tracking-wider text-gray-500">Last check</span>
                  </span>
                </span>
                {p.phone && (
                  <span className="flex items-center gap-1.5 text-xs text-gray-500">
                    <Phone size={12} /> {p.phone}
                  </span>
                )}
              </button>
            ))}
          </div>
          {shown.length === 0 && <p className="p-6 text-center text-sm text-gray-500">No staff match.</p>}

          <p className="flex items-start gap-2 text-xs text-gray-500">
            <Clock size={14} className="shrink-0 mt-0.5" />
            Hours count from Monday, using the clock-in button. Checks are the weekly trailer checks done in the app.
          </p>
        </>
      )}

      {open && <StaffSheet person={open} onClose={() => setOpen(null)} />}
    </div>
  )
}
