import { useEffect, useState } from 'react'
import { Clock } from 'lucide-react'
import ClockHoursSummary from '../../../shared/components/ClockHoursSummary'
import ClockTimesModal from '../../../shared/components/ClockTimesModal'
import { fetchActiveShift, fetchShiftHistory, adjustShiftTimes, onWorkShiftChange } from '../../../shared/services/workShiftService'
import { formatDate, formatDateTime, formatTime, toDateStr } from '../../../shared/utils/formatDate'

function formatDuration(ms) {
  const totalMinutes = Math.round(ms / 60000)
  const h = Math.floor(totalMinutes / 60)
  const m = totalMinutes % 60
  return h > 0 ? `${h}h ${m}m` : `${m}m`
}

function AdjustedNote({ shift }) {
  if (!shift.times_adjusted_at) return null
  const original = shift.original_clock_in
    ? ` · originally in ${new Date(shift.original_clock_in).toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit' })}`
    : ''
  return (
    <span className="block text-amber-600">
      Adjusted by {shift.times_adjusted_by_name || 'an admin'}{original}
      {shift.adjustment_reason && <span className="text-gray-400"> · {shift.adjustment_reason}</span>}
    </span>
  )
}

// The person's own day clock-ins (their login's clock button), as admin sees
// them on the user profile: open shift now, hours summary and history by day,
// with "Edit times" for admins. Same records as their My Profile / My Hours.
export default function UserDayClockIns({ profileId, name, canEdit }) {
  const [open, setOpen] = useState(null)
  const [history, setHistory] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [editing, setEditing] = useState(null)

  useEffect(() => {
    if (!profileId) return
    let cancelled = false
    const load = () => Promise.all([fetchActiveShift(profileId), fetchShiftHistory(profileId, 200)])
      .then(([a, h]) => { if (!cancelled) { setOpen(a); setHistory(h); setError(null) } })
      .catch(err => { if (!cancelled) setError(err.message || 'Could not load clock-ins') })
      .finally(() => { if (!cancelled) setLoading(false) })
    load()
    const off = onWorkShiftChange(load)
    return () => { cancelled = true; off() }
  }, [profileId])

  const byDay = history.reduce((acc, s) => {
    const key = toDateStr(s.clock_in)
    ;(acc[key] = acc[key] || []).push(s)
    return acc
  }, {})
  const days = Object.keys(byDay).sort((a, b) => b.localeCompare(a))

  return (
    <section className="mt-8 max-w-2xl space-y-4">
      <div>
        <h2 className="flex items-center gap-2 text-base font-bold text-gray-900">
          <Clock size={18} /> Day clock-ins
        </h2>
        <p className="text-xs text-gray-500">Clock in / out on {name ? `${name}'s` : 'their'} own login.</p>
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}

      {loading ? (
        <p className="text-sm text-gray-400">Loading…</p>
      ) : (
        <>
          <div className="bg-white rounded-xl border border-gray-200 p-4">
            {open ? (
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-emerald-700">Clocked in now</p>
                  <p className="text-xs text-gray-500">
                    Since {formatDate(open.clock_in)} {formatTime(open.clock_in)} · {formatDuration(Date.now() - new Date(open.clock_in).getTime())} so far
                  </p>
                </div>
                {canEdit && (
                  <button type="button" onClick={() => setEditing(open)} className="text-xs font-semibold text-blue-600 hover:text-blue-700">
                    Edit times
                  </button>
                )}
              </div>
            ) : (
              <p className="text-sm text-gray-500">Not clocked in right now.</p>
            )}
          </div>

          <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
            <p className="text-sm font-bold text-gray-900">Hours Summary</p>
            <ClockHoursSummary shifts={history} />
          </div>

          <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
            <p className="text-sm font-bold text-gray-900">Clock History</p>
            {days.length === 0 ? (
              <p className="text-sm text-gray-400">No completed shifts yet.</p>
            ) : (
              days.map(day => {
                const shifts = byDay[day]
                const totalMs = shifts.reduce((sum, s) => sum + (new Date(s.clock_out) - new Date(s.clock_in)), 0)
                return (
                  <div key={day} className="border-t border-gray-100 pt-2 first:border-t-0 first:pt-0">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold text-gray-500">{formatDate(day)}</p>
                      <p className="text-xs font-semibold text-gray-700">{formatDuration(totalMs)}</p>
                    </div>
                    {shifts.map(s => (
                      <div key={s.id} className="flex items-start justify-between gap-3 text-xs text-gray-400">
                        <p>
                          {formatDateTime(s.clock_in)} – {formatDateTime(s.clock_out)}
                          {s.clocked_out_by && s.clocked_out_by !== profileId && (
                            <span className="text-amber-600"> (clocked out by {s.clocked_out_by_profile?.full_name || 'admin'})</span>
                          )}
                          {s.auto_clocked_out && <span className="text-amber-600"> (clocked out automatically)</span>}
                          <AdjustedNote shift={s} />
                        </p>
                        {canEdit && (
                          <button type="button" onClick={() => setEditing(s)} className="shrink-0 font-semibold text-blue-600 hover:text-blue-700">
                            Edit times
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )
              })
            )}
          </div>
        </>
      )}

      {editing && (
        <ClockTimesModal
          title="Edit day shift"
          personName={name}
          startLabel="Clock in (started work)"
          endLabel="Clock out (finished work)"
          openLabel="Still clocked in"
          start={editing.clock_in}
          end={editing.clock_out}
          originalStart={editing.original_clock_in}
          originalEnd={editing.original_clock_out}
          onSubmit={async ({ start, end, reason }) => {
            await adjustShiftTimes(editing.id, { clock_in: start, clock_out: end }, reason)
          }}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  )
}
