import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight, Wrench } from 'lucide-react'
import { fetchTrailers } from '../services/fleetService'
import { inspectionProblems, trailerName, describeLocation, formatDay } from '../fleet'
import { Loading, ErrorNote } from '../components/ui'
import { HOLDINGS } from '../../../shared/division'

// What needs fixing across the fleet, from each trailer's latest check:
// grouped by problem ("Arrow frame missing — 30 trailers") and per trailer.
export default function HoldingsRepairsPage() {
  const [trailers, setTrailers] = useState(null)
  const [error, setError] = useState('')
  const [problem, setProblem] = useState('')

  useEffect(() => {
    fetchTrailers().then(setTrailers).catch(err => setError(err.message || 'Could not load the trailers.'))
  }, [])

  const { groups, withProblems } = useMemo(() => {
    const g = {}
    const list = []
    for (const t of trailers || []) {
      const problems = inspectionProblems(t.last_present, t.last_condition)
      if (!problems.length) continue
      list.push({ trailer: t, problems })
      for (const p of problems) (g[p.key] ||= { key: p.key, label: p.label, trailers: [] }).trailers.push(t)
    }
    return { groups: Object.values(g).sort((a, b) => b.trailers.length - a.trailers.length), withProblems: list }
  }, [trailers])

  const shown = problem ? withProblems.filter(w => w.problems.some(p => p.key === problem)) : withProblems

  return (
    <div className="p-4 lg:p-8 space-y-4">
      <div>
        <h1 className="text-2xl font-black text-gray-900">Repairs</h1>
        <p className="text-sm text-gray-500">From each trailer's latest check: anything missing or in poor condition.</p>
      </div>

      <ErrorNote>{error}</ErrorNote>
      {!trailers && !error && <Loading />}

      {trailers && (
        <div className="grid lg:grid-cols-[300px_1fr] gap-4 items-start">
          {/* By problem */}
          <section className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
            <h2 className="px-4 pt-4 pb-2 text-sm font-bold text-gray-900">By problem</h2>
            <button
              type="button"
              onClick={() => setProblem('')}
              className="w-full flex items-center justify-between px-4 py-2 text-sm"
              style={!problem ? { background: '#ecf8fe', color: '#0a70a5', fontWeight: 700 } : { color: '#404040' }}
            >
              All problems <span>{withProblems.length}</span>
            </button>
            {groups.map(g => (
              <button
                key={g.key}
                type="button"
                onClick={() => setProblem(g.key)}
                className="w-full flex items-center justify-between px-4 py-2 text-sm border-t border-gray-100"
                style={problem === g.key ? { background: '#ecf8fe', color: '#0a70a5', fontWeight: 700 } : { color: '#404040' }}
              >
                {g.label}
                <span className="rounded-full px-2 py-0.5 text-xs font-bold" style={{ background: HOLDINGS.black, color: '#ffffff' }}>{g.trailers.length}</span>
              </button>
            ))}
            {groups.length === 0 && <p className="px-4 pb-4 text-sm text-gray-500">Nothing needs fixing.</p>}
          </section>

          {/* Trailers */}
          <section className="space-y-2">
            {shown.map(({ trailer: t, problems }) => (
              <Link key={t.id} to={`/trailers/${t.id}`} className="flex items-center gap-3 bg-white rounded-2xl border border-gray-200 p-3.5 hover:bg-gray-50">
                <span className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style={{ background: HOLDINGS.black, color: HOLDINGS.blue }}>
                  <Wrench size={18} />
                </span>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold text-gray-900 truncate">
                    <span className="text-gray-400 font-black mr-1.5">#{t.serial_no || '—'}</span>{trailerName(t)}
                  </p>
                  <p className="text-xs text-gray-500 truncate">{describeLocation(t.location)} · checked {formatDay(t.last_inspected_on)}</p>
                  <p className="text-xs text-gray-800 mt-0.5">{problems.map(p => p.label).join(' · ')}</p>
                  {t.last_comment && <p className="text-xs text-gray-500 italic truncate">“{t.last_comment}”</p>}
                </div>
                <ChevronRight size={16} className="text-gray-400 shrink-0" />
              </Link>
            ))}
          </section>
        </div>
      )}
    </div>
  )
}
