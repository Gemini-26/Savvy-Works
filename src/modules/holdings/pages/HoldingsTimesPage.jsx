import { useEffect, useState } from 'react'
import { fetchHoldingsClockTimes } from '../services/staffService'
import { ErrorNote, Loading, StatCard, inputCls } from '../components/ui'
import Avatar from '../../../shared/components/Avatar'
import DateRangeFilter from '../../../shared/components/DateRangeFilter'
import TeamShiftAdjustedNote from '../../../shared/components/TeamShiftAdjustedNote'
import { AdjustedNote, Source, EditDayShiftModal } from '../../users/components/UserDayClockIns'
import { HOLDINGS } from '../../../shared/division'
import { onWorkShiftChange } from '../../../shared/services/workShiftService'
import { onTeamShiftChange } from '../../../shared/services/teamShiftService'
import { makeRange, rangeBounds, isValidRange } from '../../../shared/utils/dateRange'
import { formatDate, formatDateTime, formatTime, toDateStr } from '../../../shared/utils/formatDate'
import { formatHoursDuration, mergeRanges } from '../../../shared/utils/shiftSummary'

// Finished hours, counting time clocked twice over only once.
const workedMs = shifts => mergeRanges(shifts).reduce((sum, s) => sum + (new Date(s.clock_out) - new Date(s.clock_in)), 0)

function Panel({ title, children }) {
  return (
    <section className="bg-white rounded-2xl border border-gray-200 p-4">
      <h2 className="text-sm font-bold text-gray-900 mb-2">{title}</h2>
      {children}
    </section>
  )
}

function EditButton({ onClick }) {
  return (
    <button type="button" onClick={onClick} className="text-xs font-semibold text-blue-600 hover:text-blue-700">
      Edit times
    </button>
  )
}

// "Clock times" for the Holdings manager: the same as the Plumbing admins'
// User Timesheets report, for Savvy Holdings people only. Who is clocked in
// now, hours per person and every clock-in and clock-out in the chosen dates.
export default function HoldingsTimesPage({ profile }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [range, setRange] = useState(() => makeRange('7d'))
  const [personId, setPersonId] = useState('all')
  const [editing, setEditing] = useState(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [now, setNow] = useState(() => Date.now())
  const canEdit = profile?.role === 'admin'

  const { from, to } = range
  const valid = isValidRange({ from, to })
  const rangeKey = `${from}|${to}`

  useEffect(() => {
    if (!valid) return
    let live = true
    const { fromIso, toIso } = rangeBounds({ from, to })
    fetchHoldingsClockTimes({ from: fromIso, to: toIso })
      .then(d => { if (live) { setData({ ...d, rangeKey: `${from}|${to}` }); setNow(Date.now()); setError('') } })
      .catch(err => { if (live) setError(err.message || 'Could not load the clock times.') })
    return () => { live = false }
  }, [from, to, valid, reloadKey])

  useEffect(() => {
    const refresh = () => setReloadKey(k => k + 1)
    const offWork = onWorkShiftChange(refresh)
    const offTeam = onTeamShiftChange(refresh)
    return () => { offWork(); offTeam() }
  }, [])

  // Keeps the "clocked in now" running times current.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30000)
    return () => clearInterval(t)
  }, [])

  const shifts = (data?.shifts || []).filter(s => personId === 'all' || s.person.id === personId)
  const openShifts = shifts.filter(s => !s.clock_out)
  // While other dates load, don't show the old dates' history under them.
  const current = valid && data?.rangeKey === rangeKey
  const closed = current ? shifts.filter(s => s.clock_out) : []

  const byDay = {}
  const byPerson = {}
  for (const s of closed) {
    ;(byDay[toDateStr(s.clock_in)] ||= []).push(s)
    ;(byPerson[s.person.id] ||= []).push(s)
  }
  const days = Object.keys(byDay).sort((a, b) => b.localeCompare(a))
  const totals = Object.values(byPerson)
    .map(list => ({
      person: list[0].person,
      ms: workedMs(list),
      days: new Set(list.map(s => toDateStr(s.clock_in))).size,
    }))
    .sort((a, b) => b.ms - a.ms)
  const totalMs = totals.reduce((sum, t) => sum + t.ms, 0)

  return (
    <div className="p-4 lg:p-8 space-y-4">
      <div>
        <h1 className="text-2xl font-black text-gray-900">Clock times</h1>
        <p className="text-sm text-gray-500">When your Holdings staff clocked in and out</p>
      </div>

      <ErrorNote>{error}</ErrorNote>
      {!data && !error && <Loading />}

      {data && (
        <>
          <div className="flex flex-col lg:flex-row lg:items-center gap-3">
            <select value={personId} onChange={e => setPersonId(e.target.value)} className={`${inputCls} lg:max-w-xs`} aria-label="Person">
              <option value="all">Everyone</option>
              {data.people.map(p => (
                <option key={p.id} value={p.id}>{p.full_name}{p.is_active ? '' : ' (inactive)'}</option>
              ))}
            </select>
            <DateRangeFilter value={range} onChange={setRange} />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <StatCard label="Clocked in now" value={openShifts.length} dark />
            <StatCard label="Hours worked" value={current ? formatHoursDuration(totalMs) : '…'} sub="finished clock-ins, chosen dates" />
          </div>

          <Panel title="Clocked in now">
            {openShifts.length === 0 ? (
              <p className="text-sm text-gray-500">No one is clocked in.</p>
            ) : (
              <div className="divide-y divide-gray-100">
                {openShifts.map(s => (
                  <div key={`${s.kind}-${s.id}`} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar name={s.person.full_name} color={s.person.color || HOLDINGS.blue} url={s.person.avatar_url} size={32} />
                      <div className="min-w-0 text-xs text-gray-500">
                        <p className="text-sm font-semibold text-gray-900 truncate">{s.person.full_name}</p>
                        <p>Since {formatDateTime(s.clock_in)}<Source s={s} /></p>
                        {s.kind === 'team' ? <TeamShiftAdjustedNote shift={s} /> : <AdjustedNote shift={s} />}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-sm font-bold text-gray-900">{formatHoursDuration(Math.max(0, now - new Date(s.clock_in)))}</p>
                      {canEdit && <EditButton onClick={() => setEditing(s)} />}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Panel>

          {!valid ? (
            <p className="text-sm text-gray-500">Pick a from and to date.</p>
          ) : !current ? (
            !error && <Loading />
          ) : (
            <>
              {totals.length > 0 && (
                <Panel title="Hours per person">
                  <div className="divide-y divide-gray-100">
                    {totals.map(t => (
                      <div key={t.person.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                        <span className="min-w-0 truncate text-gray-900">{t.person.full_name}</span>
                        <span className="shrink-0 text-gray-500">
                          {t.days} {t.days === 1 ? 'day' : 'days'} · <span className="font-bold text-gray-900">{formatHoursDuration(t.ms)}</span>
                        </span>
                      </div>
                    ))}
                  </div>
                </Panel>
              )}

              <Panel title="Clock history">
                {days.length === 0 ? (
                  <p className="text-sm text-gray-500">No finished clock-ins in these dates.</p>
                ) : (
                  <div className="space-y-4">
                    {days.map(day => (
                      <div key={day} className="border-t border-gray-100 pt-3 first:border-t-0 first:pt-0">
                        <p className="text-xs font-bold uppercase tracking-wide text-gray-500">{formatDate(day)}</p>
                        <div className="divide-y divide-gray-100">
                          {byDay[day].map(s => (
                            <div key={`${s.kind}-${s.id}`} className="flex items-start justify-between gap-3 py-2">
                              <div className="min-w-0 text-xs text-gray-500">
                                <p className="text-sm font-semibold text-gray-900 truncate">{s.person.full_name}</p>
                                <p>
                                  {formatTime(s.clock_in)} – {toDateStr(s.clock_out) === day ? formatTime(s.clock_out) : formatDateTime(s.clock_out)}
                                  <Source s={s} />
                                </p>
                                {s.auto_clocked_out ? (
                                  <p className="text-amber-600">Clocked out automatically</p>
                                ) : s.clocked_out_by && s.clocked_out_by !== s.person.id && (
                                  <p className="text-amber-600">Clocked out by {s.clocked_out_by_profile?.full_name || 'admin'}</p>
                                )}
                                {s.kind === 'team' ? <TeamShiftAdjustedNote shift={s} /> : <AdjustedNote shift={s} />}
                              </div>
                              <div className="text-right shrink-0">
                                <p className="text-sm font-bold text-gray-900">{formatHoursDuration(new Date(s.clock_out) - new Date(s.clock_in))}</p>
                                {canEdit && <EditButton onClick={() => setEditing(s)} />}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Panel>
            </>
          )}
        </>
      )}

      {/* Above the floating clock button (z 9997). */}
      {editing && (
        <div className="relative z-[9998]">
          <EditDayShiftModal shift={editing} name={editing.person.full_name?.trim()} onClose={() => setEditing(null)} />
        </div>
      )}
    </div>
  )
}
