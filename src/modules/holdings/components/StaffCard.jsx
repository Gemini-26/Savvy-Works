import { useEffect, useState } from 'react'
import { Phone, ChevronRight } from 'lucide-react'
import Avatar from '../../../shared/components/Avatar'
import { HOLDINGS, roleLabel } from '../../../shared/division'
import { fetchMyStaffSummary, hours } from '../services/staffService'

// One Holdings person's week at a glance: clocked in or not, hours this week,
// trailer checks, trailers moved and their last check. Used on "My staff" for
// everyone, and on each person's own Home (drivers) / Dashboard (admins).

// "10 Dec" this year, "10 Dec 2025" otherwise: four figures share one row.
function shortDay(dateStr) {
  if (!dateStr) return '—'
  const d = new Date(`${dateStr}T00:00:00`)
  const opts = { day: 'numeric', month: 'short' }
  if (d.getFullYear() !== new Date().getFullYear()) opts.year = 'numeric'
  return d.toLocaleDateString('en-ZA', opts)
}

const time = iso => new Date(iso).toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit' })

export function RolePill({ role, name }) {
  const admin = role === 'admin'
  return (
    <span
      className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold whitespace-nowrap"
      style={admin ? { background: HOLDINGS.black, color: '#ffffff' } : { background: '#ecf8fe', color: '#0a70a5' }}
    >
      {name || (admin ? 'Holdings Admin' : roleLabel(role === 'technician' ? 'driver' : role))}
    </span>
  )
}

export function ClockLine({ person }) {
  if (!person.openShift) return <span className="text-xs text-gray-500">Not clocked in</span>
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-900">
      <span className="w-2 h-2 rounded-full" style={{ background: HOLDINGS.blue }} />
      Clocked in since {time(person.openShift.clock_in)}
    </span>
  )
}

function Figure({ value, label }) {
  return (
    <span className="min-w-0">
      <span className="block text-sm font-black text-gray-900 truncate">{value}</span>
      <span className="block text-[10px] uppercase tracking-wider text-gray-500 truncate">{label}</span>
    </span>
  )
}

// The figures row on its own (also used in the details sheet).
export function StaffFigures({ person }) {
  return (
    <span className="grid grid-cols-4 gap-2 rounded-xl bg-gray-50 px-3 py-2 text-center">
      <Figure value={hours(person.hoursThisWeek)} label="This week" />
      <Figure value={person.checksThisWeek} label="Checks" />
      <Figure value={person.movedThisWeek} label="Moved" />
      <Figure value={shortDay(person.lastCheck?.inspected_on)} label="Last check" />
    </span>
  )
}

// The card. With onClick it is a button (My staff); without, a plain panel.
// `action` sits below it, outside that button (e.g. the manager's Clock out).
export default function StaffCard({ person, onClick, action }) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <div className={`bg-white rounded-2xl border border-gray-200 overflow-hidden flex flex-col ${person.is_active === false ? 'opacity-60' : ''}`}>
    <Tag
      {...(onClick ? { type: 'button', onClick } : {})}
      className={`w-full flex-1 text-left p-4 flex flex-col gap-3 ${onClick ? 'hover:bg-gray-50' : ''}`}
    >
      <span className="flex items-start gap-3">
        <Avatar name={person.full_name} color={person.color || HOLDINGS.blue} url={person.avatar_url} size={44} />
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-bold text-gray-900 truncate">{person.full_name}</span>
          <span className="flex flex-wrap items-center gap-1.5 mt-0.5">
            <RolePill role={person.role} name={person.staff_role?.name} />
            {person.is_active === false && <span className="text-[11px] font-bold text-gray-900">Inactive</span>}
          </span>
        </span>
        {onClick && <ChevronRight size={16} className="text-gray-400 shrink-0" />}
      </span>
      <ClockLine person={person} />
      <StaffFigures person={person} />
      {person.phone && (
        <span className="flex items-center gap-1.5 text-xs text-gray-500">
          <Phone size={12} /> {person.phone}
        </span>
      )}
    </Tag>
    {action && <div className="px-4 pb-4">{action}</div>}
    </div>
  )
}

// The signed-in person's own card, with a heading. Shows nothing if it
// can't load (it's extra information, not something to block the page on).
export function MyStaffCard({ profile, title = 'My week' }) {
  const [me, setMe] = useState(null)

  useEffect(() => {
    let live = true
    fetchMyStaffSummary(profile?.id)
      .then(p => { if (live) setMe(p) })
      .catch(() => { if (live) setMe(null) })
    return () => { live = false }
  }, [profile?.id])

  if (!me) return null
  return (
    <section className="space-y-2">
      <h2 className="px-1 text-xs font-bold uppercase tracking-widest text-gray-500">{title}</h2>
      <StaffCard person={me} />
    </section>
  )
}
