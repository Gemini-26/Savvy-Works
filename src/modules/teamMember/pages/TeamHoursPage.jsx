import { useEffect, useState } from 'react'
import { CalendarClock } from 'lucide-react'
import { fetchMyClockIns } from '../services/teamMemberAppService'
import { formatDate, formatTime } from '../../../shared/utils/formatDate'

const RANGES = [
  [7, 'Last 7 days'],
  [30, 'Last 30 days'],
  [90, 'Last 90 days'],
]

function hoursText(ms) {
  const m = Math.max(0, Math.round(ms / 60000))
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`
}

const dayKey = iso => {
  const d = new Date(iso)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// My Hours: every clock-in — on my own phone or by a Team Leader — per day.
export default function TeamHoursPage({ profile }) {
  const [days, setDays] = useState(30)
  const [rows, setRows] = useState(null)
  const [error, setError] = useState(null)
  const [now, setNow] = useState(() => Date.now())   // for clock-ins still open

  useEffect(() => {
    if (!profile?.id) return
    let stopped = false
    const since = new Date(Date.now() - days * 86400000)
    since.setHours(0, 0, 0, 0)
    fetchMyClockIns(profile, since.toISOString())
      .then(r => { if (!stopped) { setRows(r); setNow(Date.now()); setError(null) } })
      .catch(err => { if (!stopped) setError(err.message || 'Could not load your hours') })
    return () => { stopped = true }
  }, [profile, days])

  const lengthOf = r => (r.clockOut ? new Date(r.clockOut).getTime() : now) - new Date(r.clockIn).getTime()
  const byDay = {}
  for (const r of rows || []) (byDay[dayKey(r.clockIn)] ||= []).push(r)
  const dayList = Object.keys(byDay).sort((a, b) => b.localeCompare(a))
  const total = (rows || []).reduce((sum, r) => sum + lengthOf(r), 0)

  return (
    <div className="p-4 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-lg font-bold text-gray-900 flex items-center gap-2"><CalendarClock size={18} /> My Hours</h1>
        <select value={days} onChange={e => setDays(Number(e.target.value))}
          className="text-sm border border-gray-300 rounded-lg px-2 py-1.5 bg-white">
          {RANGES.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
        </select>
      </div>

      <div className="bg-white rounded-xl border border-gray-200 p-4 flex items-center justify-between">
        <span className="text-sm text-gray-600">Total</span>
        <span className="text-lg font-bold text-gray-900 tabular-nums">{hoursText(total)}</span>
      </div>

      {error && <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-3 py-2 rounded-lg">{error}</div>}

      {!rows ? (
        <p className="text-sm text-gray-400">Loading…</p>
      ) : dayList.length === 0 ? (
        <p className="text-sm text-gray-400">No clock-ins in this time.</p>
      ) : (
        <div className="space-y-3">
          {dayList.map(day => {
            const list = byDay[day]
            return (
              <div key={day} className="bg-white rounded-xl border border-gray-200 p-4">
                <div className="flex items-center justify-between mb-2">
                  <p className="text-sm font-semibold text-gray-800">{formatDate(list[0].clockIn)}</p>
                  <p className="text-sm font-bold text-gray-900 tabular-nums">{hoursText(list.reduce((s, r) => s + lengthOf(r), 0))}</p>
                </div>
                <div className="divide-y divide-gray-100">
                  {list.map(r => (
                    <div key={r.id} className="py-2">
                      <p className="text-sm text-gray-800 tabular-nums">
                        {formatTime(r.clockIn)} – {r.clockOut ? formatTime(r.clockOut) : <span className="text-emerald-600 font-semibold">now</span>}
                        <span className="ml-2 text-xs text-gray-500">{hoursText(lengthOf(r))}</span>
                      </p>
                      <p className="text-xs text-gray-500">
                        {r.kind === 'team' ? `Clocked in by ${r.by?.trim()}` : r.by ? `Clocked in by ${r.by.trim()}` : 'On my phone'}
                        {r.place ? ` · ${r.place}` : ''}
                        {r.outBy ? ` · out by ${r.outBy.trim()}` : ''}
                        {r.auto ? ' · out automatically at 17:00' : ''}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
