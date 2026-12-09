import { useEffect, useState } from 'react'
import { Clock } from 'lucide-react'
import ClockHoursSummary from '../../../shared/components/ClockHoursSummary'
import ClockTimesModal from '../../../shared/components/ClockTimesModal'
import { fetchActiveShift, fetchShiftHistory, adjustShiftTimes, onWorkShiftChange } from '../../../shared/services/workShiftService'
import { fetchTeamMemberShifts, adjustTeamShiftTimes, onTeamShiftChange } from '../../../shared/services/teamShiftService'
import { teamPlace } from '../../../shared/utils/teamShiftText'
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

// Closed clock-ins joined where they overlap, so someone clocked in twice for
// the same hours (own phone + a Team Leader) isn't paid those hours twice.
function mergeRanges(shifts) {
  const sorted = shifts
    .filter(s => s.clock_in && s.clock_out)
    .map(s => ({ start: new Date(s.clock_in).getTime(), end: new Date(s.clock_out).getTime() }))
    .sort((a, b) => a.start - b.start)
  const out = []
  for (const r of sorted) {
    const last = out[out.length - 1]
    if (last && r.start <= last.end) last.end = Math.max(last.end, r.end)
    else out.push({ ...r })
  }
  return out.map(r => ({ clock_in: new Date(r.start).toISOString(), clock_out: new Date(r.end).toISOString() }))
}

function Source({ s }) {
  if (s.kind === 'own') return null
  const by = s.clocked_in_by_profile?.full_name
  return (
    <span className="ml-1 text-[10px] font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-full px-1.5 py-0.5">
      {by ? `By ${by.trim()}` : 'By a Team Leader'}
    </span>
  )
}

// Every day clock-in for a person, as admin sees it on the user profile: the
// ones on their own login's clock button, plus (for someone who used to be a
// team member) the ones a Team Leader still taps for them on that record.
// Open shifts now, an hours summary, history by day, "Edit times" for admins.
export default function UserDayClockIns({ profileId, formerTeamMemberId, name, canEdit }) {
  const [own, setOwn] = useState([])
  const [team, setTeam] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [editing, setEditing] = useState(null)

  useEffect(() => {
    if (!profileId) return
    let cancelled = false
    const load = () => Promise.all([
      fetchActiveShift(profileId),
      fetchShiftHistory(profileId, 200),
      formerTeamMemberId ? fetchTeamMemberShifts(formerTeamMemberId) : Promise.resolve([]),
    ])
      .then(([open, closed, teamShifts]) => {
        if (cancelled) return
        setOwn([...(open ? [open] : []), ...closed].map(s => ({ ...s, kind: 'own' })))
        setTeam(teamShifts.map(s => ({ ...s, kind: 'team' })))
        setError(null)
      })
      .catch(err => { if (!cancelled) setError(err.message || 'Could not load clock-ins') })
      .finally(() => { if (!cancelled) setLoading(false) })
    load()
    const offWork = onWorkShiftChange(load)
    const offTeam = onTeamShiftChange(load)
    return () => { cancelled = true; offWork(); offTeam() }
  }, [profileId, formerTeamMemberId])

  const all = [...own, ...team].sort((a, b) => new Date(b.clock_in) - new Date(a.clock_in))
  const openShifts = all.filter(s => !s.clock_out)
  const closed = all.filter(s => s.clock_out)

  const byDay = closed.reduce((acc, s) => {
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
        <p className="text-xs text-gray-500">
          Clock in / out on {name ? `${name}'s` : 'their'} own login
          {formerTeamMemberId ? ', plus clock-ins a Team Leader taps for them (marked “By …”)' : ''}.
        </p>
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}

      {loading ? (
        <p className="text-sm text-gray-400">Loading…</p>
      ) : (
        <>
          <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-2">
            {openShifts.length === 0 ? (
              <p className="text-sm text-gray-500">Not clocked in right now.</p>
            ) : openShifts.map(s => (
              <div key={`${s.kind}-${s.id}`} className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-emerald-700">Clocked in now<Source s={s} /></p>
                  <p className="text-xs text-gray-500">
                    Since {formatDate(s.clock_in)} {formatTime(s.clock_in)} · {formatDuration(Date.now() - new Date(s.clock_in).getTime())} so far
                    {s.kind === 'team' ? ` · ${teamPlace(s)}` : ''}
                  </p>
                </div>
                {canEdit && (
                  <button type="button" onClick={() => setEditing(s)} className="text-xs font-semibold text-blue-600 hover:text-blue-700">
                    Edit times
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
            <p className="text-sm font-bold text-gray-900">Hours Summary</p>
            <ClockHoursSummary shifts={mergeRanges(closed)} />
          </div>

          <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
            <p className="text-sm font-bold text-gray-900">Clock History</p>
            {days.length === 0 ? (
              <p className="text-sm text-gray-400">No completed shifts yet.</p>
            ) : (
              days.map(day => {
                const shifts = byDay[day]
                const totalMs = mergeRanges(shifts).reduce((sum, s) => sum + (new Date(s.clock_out) - new Date(s.clock_in)), 0)
                return (
                  <div key={day} className="border-t border-gray-100 pt-2 first:border-t-0 first:pt-0">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold text-gray-500">{formatDate(day)}</p>
                      <p className="text-xs font-semibold text-gray-700">{formatDuration(totalMs)}</p>
                    </div>
                    {shifts.map(s => (
                      <div key={`${s.kind}-${s.id}`} className="flex items-start justify-between gap-3 text-xs text-gray-400">
                        <p>
                          {formatDateTime(s.clock_in)} – {formatDateTime(s.clock_out)}
                          <Source s={s} />
                          {s.clocked_out_by && s.clocked_out_by !== profileId && !s.auto_clocked_out && (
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
          title={editing.kind === 'team' ? 'Edit Team Leader clock-in' : 'Edit day shift'}
          personName={name}
          startLabel="Clock in (started work)"
          endLabel="Clock out (finished work)"
          openLabel="Still clocked in"
          start={editing.clock_in}
          end={editing.clock_out}
          originalStart={editing.original_clock_in}
          originalEnd={editing.original_clock_out}
          note={editing.kind === 'team'
            ? `${teamPlace(editing)}${editing.clocked_in_by_profile?.full_name ? ` · clocked in by ${editing.clocked_in_by_profile.full_name}` : ''}.`
            : undefined}
          onSubmit={async ({ start, end, reason }) => {
            const save = editing.kind === 'team' ? adjustTeamShiftTimes : adjustShiftTimes
            await save(editing.id, { clock_in: start, clock_out: end }, reason)
          }}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  )
}
