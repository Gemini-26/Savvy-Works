import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, LabelList,
} from 'recharts'
import { Truck } from 'lucide-react'
import { fetchTrailerMoves } from '../services/staffService'
import {
  RANGE_PRESETS, GROUPS, presetRange, defaultGroup, movesOverTime, movesPerPerson,
  moveSummary, describeMove, KIND_LABELS,
} from '../moveStats'
import { StatCard, ErrorNote, Loading, inputCls } from './ui'
import { HOLDINGS } from '../../../shared/division'

// "Trailer moves" on the manager's My staff page: pick dates, see how many
// trailers were moved per day / week / month, by whom, and the list itself.

// Bars use the darker Holdings blue: the light one is too faint on white.
const BAR = HOLDINGS.blueDark
const GRID = '#e5e5e5'
const AXIS_TEXT = '#737373'

const pretty = key => new Date(`${key}T00:00:00`).toLocaleDateString('en-ZA', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
const when = iso => new Date(iso).toLocaleString('en-ZA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`

function Chip({ active, onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-full px-3 py-1.5 text-xs font-semibold whitespace-nowrap border"
      style={active
        ? { background: HOLDINGS.black, borderColor: HOLDINGS.black, color: '#ffffff' }
        : { background: '#ffffff', borderColor: '#e5e5e5', color: '#0b0b0b' }}
    >
      {children}
    </button>
  )
}

function ChartTip({ active, payload }) {
  if (!active || !payload?.length) return null
  const row = payload[0].payload
  return (
    <div className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs shadow-sm">
      <p className="font-bold text-gray-900">{row.label || row.name}</p>
      <p className="text-gray-700">{plural(row.moves, 'move', 'moves')}</p>
      <p className="text-gray-500">{plural(row.trailers, 'trailer', 'different trailers')}</p>
    </div>
  )
}

function Panel({ title, sub, children }) {
  return (
    <section className="bg-white rounded-2xl border border-gray-200 p-4">
      <h3 className="text-sm font-bold text-gray-900">{title}</h3>
      {sub && <p className="text-xs text-gray-500">{sub}</p>}
      <div className="mt-3">{children}</div>
    </section>
  )
}

export default function TrailerMovesPanel({ staff = [] }) {
  const [preset, setPreset] = useState('month')
  const [range, setRange] = useState(() => presetRange('month'))
  const [group, setGroup] = useState(() => defaultGroup(range.from, range.to))
  const [person, setPerson] = useState('all')
  // The last load, tagged with its dates: while they differ from the
  // chosen dates the new ones are still loading.
  const [loaded, setLoaded] = useState({ key: '', rows: null, error: '' })
  const [showAll, setShowAll] = useState(false)

  const valid = range.from && range.to && range.from <= range.to
  const rangeKey = `${range.from}|${range.to}`
  const current = loaded.key === rangeKey
  const moves = current ? loaded.rows : null
  const error = current ? loaded.error : ''

  useEffect(() => {
    if (!valid) return
    let live = true
    fetchTrailerMoves(range.from, range.to)
      .then(rows => { if (live) setLoaded({ key: rangeKey, rows, error: '' }) })
      .catch(err => { if (live) setLoaded({ key: rangeKey, rows: null, error: err.message || 'Could not load the trailer moves.' }) })
    return () => { live = false }
  }, [range.from, range.to, rangeKey, valid])

  function choosePreset(id) {
    setPreset(id)
    if (id === 'custom') return
    const r = presetRange(id)
    setRange(r)
    setGroup(defaultGroup(r.from, r.to))
  }

  function setDay(which, value) {
    setPreset('custom')
    const r = { ...range, [which]: value }
    setRange(r)
    if (r.from && r.to && r.from <= r.to) setGroup(defaultGroup(r.from, r.to))
  }

  const shown = useMemo(
    () => (moves || []).filter(m => person === 'all' || m.done_by === person),
    [moves, person],
  )
  const overTime = useMemo(
    () => (valid ? movesOverTime(shown, range.from, range.to, group) : []),
    [shown, range.from, range.to, group, valid],
  )
  const people = useMemo(
    () => movesPerPerson(moves || [], staff.filter(p => p.is_active)),
    [moves, staff],
  )
  const summary = useMemo(
    () => (valid ? moveSummary(shown, range.from, range.to) : null),
    [shown, range.from, range.to, valid],
  )
  const topPerson = people.find(p => p.moves > 0)
  const newestFirst = useMemo(() => [...shown].reverse(), [shown])
  const listed = showAll ? newestFirst : newestFirst.slice(0, 15)
  const groupLabel = GROUPS.find(g => g.id === group)?.label.toLowerCase()
  const personName = person === 'all' ? null : staff.find(p => p.id === person)?.full_name

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <Truck size={18} style={{ color: HOLDINGS.blue }} />
        <h2 className="text-lg font-black text-gray-900">Trailer moves</h2>
      </div>

      {/* Filters: one row of controls above the graphs */}
      <div className="bg-white rounded-2xl border border-gray-200 p-3 space-y-3">
        <div className="flex gap-1.5 overflow-x-auto pb-0.5">
          {RANGE_PRESETS.map(p => (
            <Chip key={p.id} active={preset === p.id} onClick={() => choosePreset(p.id)}>{p.label}</Chip>
          ))}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <label className="block">
            <span className="block text-[11px] font-bold uppercase tracking-widest text-gray-500 mb-1">From</span>
            <input type="date" value={range.from} max={range.to || undefined} onChange={e => setDay('from', e.target.value)} className={inputCls} />
          </label>
          <label className="block">
            <span className="block text-[11px] font-bold uppercase tracking-widest text-gray-500 mb-1">To</span>
            <input type="date" value={range.to} min={range.from || undefined} onChange={e => setDay('to', e.target.value)} className={inputCls} />
          </label>
          <label className="block">
            <span className="block text-[11px] font-bold uppercase tracking-widest text-gray-500 mb-1">Bars per</span>
            <select value={group} onChange={e => setGroup(e.target.value)} className={inputCls}>
              {GROUPS.map(g => <option key={g.id} value={g.id}>{g.label}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="block text-[11px] font-bold uppercase tracking-widest text-gray-500 mb-1">Person</span>
            <select value={person} onChange={e => setPerson(e.target.value)} className={inputCls}>
              <option value="all">Everyone</option>
              {staff.filter(p => p.is_active).map(p => <option key={p.id} value={p.id}>{p.full_name}</option>)}
            </select>
          </label>
        </div>
      </div>

      {!valid && <ErrorNote>Pick a "From" day on or before the "To" day.</ErrorNote>}
      <ErrorNote>{error}</ErrorNote>
      {valid && !moves && !error && <Loading />}

      {valid && moves && summary && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <StatCard dark label="Trailers moved" value={summary.trailers} sub={`${plural(summary.moves, 'move', 'moves')} in ${plural(summary.days, 'day', 'days')}`} />
            <StatCard label="Per day" value={summary.perDay >= 10 ? Math.round(summary.perDay) : summary.perDay.toFixed(1)} sub="moves on average" />
            <StatCard
              label="Busiest day"
              value={summary.busiest ? summary.busiest.moves : 0}
              sub={summary.busiest ? pretty(summary.busiest.day) : 'No moves yet'}
            />
            {personName ? (
              <StatCard label="Showing" value={summary.moves} sub={`moves by ${personName}`} />
            ) : (
              <StatCard
                label="Most moves"
                value={topPerson ? topPerson.moves : 0}
                sub={topPerson ? topPerson.name : 'Nobody yet'}
              />
            )}
          </div>

          <div className="grid lg:grid-cols-3 gap-3">
            <div className="lg:col-span-2">
              <Panel
                title={`Moves per ${groupLabel}`}
                sub={personName ? `By ${personName}` : 'Everyone'}
              >
                {summary.moves === 0 ? (
                  <p className="h-56 flex items-center justify-center text-sm text-gray-500">No trailers were moved in these dates.</p>
                ) : (
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={overTime} margin={{ top: 16, right: 4, left: -24, bottom: 0 }}>
                        <CartesianGrid vertical={false} stroke={GRID} />
                        <XAxis dataKey="label" tick={{ fontSize: 11, fill: AXIS_TEXT }} axisLine={{ stroke: GRID }} tickLine={false} interval="preserveStartEnd" minTickGap={12} />
                        <YAxis tick={{ fontSize: 11, fill: AXIS_TEXT }} axisLine={false} tickLine={false} allowDecimals={false} />
                        <Tooltip content={<ChartTip />} cursor={{ fill: '#f5f5f5' }} />
                        <Bar dataKey="moves" fill={BAR} radius={[4, 4, 0, 0]} maxBarSize={24} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </Panel>
            </div>

            <Panel title="What changed" sub="Each move is one of these">
              <div className="space-y-3">
                {Object.entries(KIND_LABELS).map(([kind, label]) => {
                  const n = summary.kinds[kind]
                  const pct = summary.moves ? Math.round((n / summary.moves) * 100) : 0
                  return (
                    <div key={kind}>
                      <div className="flex items-baseline justify-between text-xs">
                        <span className="font-semibold text-gray-900">{label}</span>
                        <span className="text-gray-700"><b className="text-gray-900">{n}</b> · {pct}%</span>
                      </div>
                      <div className="mt-1 h-2 rounded-full bg-gray-100 overflow-hidden">
                        <div className="h-full rounded-full" style={{ width: `${pct}%`, background: BAR }} />
                      </div>
                    </div>
                  )
                })}
              </div>
            </Panel>
          </div>

          <Panel title="Moves per person" sub="Everyone in Holdings, in these dates">
            {people.length === 0 ? (
              <p className="text-sm text-gray-500">No staff yet.</p>
            ) : (
              <div style={{ height: Math.max(120, people.length * 36 + 16) }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={people} layout="vertical" margin={{ top: 0, right: 32, left: 0, bottom: 0 }}>
                    <CartesianGrid horizontal={false} stroke={GRID} />
                    <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: AXIS_TEXT }} axisLine={false} tickLine={false} />
                    <YAxis type="category" dataKey="name" width={130} tick={{ fontSize: 12, fill: '#0b0b0b' }} axisLine={{ stroke: GRID }} tickLine={false} />
                    <Tooltip content={<ChartTip />} cursor={{ fill: '#f5f5f5' }} />
                    <Bar dataKey="moves" fill={BAR} radius={[0, 4, 4, 0]} maxBarSize={20}>
                      <LabelList dataKey="moves" position="right" style={{ fontSize: 12, fontWeight: 700, fill: '#0b0b0b' }} />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </Panel>

          <Panel
            title="The moves"
            sub={summary.moves ? `${plural(summary.moves, 'move', 'moves')}, newest first` : 'Nothing in these dates'}
          >
            {summary.moves > 0 && (
              <>
                <div className="overflow-x-auto -mx-4">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-[11px] uppercase tracking-wider text-gray-500 border-b border-gray-200">
                        <th className="px-4 py-2 font-bold">When</th>
                        <th className="px-2 py-2 font-bold">Trailer</th>
                        <th className="px-2 py-2 font-bold">Change</th>
                        <th className="px-2 py-2 font-bold">What</th>
                        <th className="px-4 py-2 font-bold">By</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {listed.map(m => (
                        <tr key={m.id} className="align-top">
                          <td className="px-4 py-2 whitespace-nowrap text-gray-700">{when(m.created_at)}</td>
                          <td className="px-2 py-2">
                            <Link to={`/trailers/${m.trailer_id}`} className="font-semibold text-gray-900 hover:underline whitespace-nowrap">
                              #{m.trailer?.serial_no || '—'}
                            </Link>
                            <span className="block text-xs text-gray-500">{m.trailer?.label || m.to_label || 'Vacant'}</span>
                          </td>
                          <td className="px-2 py-2 whitespace-nowrap text-gray-700">{KIND_LABELS[m.kind] || m.kind}</td>
                          <td className="px-2 py-2 text-gray-900 min-w-[12rem]">{describeMove(m)}</td>
                          <td className="px-4 py-2 whitespace-nowrap text-gray-700">{m.done_by_name || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {newestFirst.length > listed.length && (
                  <button type="button" onClick={() => setShowAll(true)} className="mt-3 text-sm font-semibold" style={{ color: HOLDINGS.blueDark }}>
                    Show all {newestFirst.length} moves
                  </button>
                )}
              </>
            )}
          </Panel>
        </>
      )}
    </div>
  )
}
