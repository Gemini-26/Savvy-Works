import { useEffect, useMemo, useState } from 'react'
import { Search, ClipboardCheck } from 'lucide-react'
import { fetchTrailers } from '../services/fleetService'
import { checkStatus, trailerName, matchesSearch, CHECK_EVERY_DAYS } from '../fleet'
import { TrailerCard, Loading, ErrorNote, inputCls } from '../components/ui'
import { HOLDINGS } from '../../../shared/division'

const FILTERS = [
  { id: 'due',      label: 'Check due' },
  { id: 'all',      label: 'All' },
  { id: 'deployed', label: 'At client' },
  { id: 'vacant',   label: 'Vacant' },
  { id: 'impound',  label: 'Impounded' },
]

// Oldest (or never) checked first.
function byDue(a, b) {
  const da = checkStatus(a).days ?? Infinity
  const db = checkStatus(b).days ?? Infinity
  if (da !== db) return db - da
  return trailerName(a).localeCompare(trailerName(b))
}

// Jobs tab for Holdings drivers: the trailers, the ones whose weekly check
// is due first. Tap one to check it or move it.
export default function HoldingsJobsPage() {
  const [trailers, setTrailers] = useState(null)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('due')
  const [term, setTerm] = useState('')

  useEffect(() => {
    fetchTrailers().then(setTrailers).catch(err => setError(err.message || 'Could not load the trailers.'))
  }, [])

  const dueCount = useMemo(() => (trailers || []).filter(t => checkStatus(t).due).length, [trailers])

  const shown = useMemo(() => {
    let list = trailers || []
    if (filter === 'due') list = list.filter(t => checkStatus(t).due)
    else if (filter !== 'all') list = list.filter(t => t.status === filter)
    return list.filter(t => matchesSearch(t, term)).sort(byDue)
  }, [trailers, filter, term])

  return (
    <div className="p-4 space-y-3">
      <div className="flex items-end justify-between gap-2">
        <h1 className="text-lg font-bold text-gray-900">Jobs</h1>
        {trailers && <p className="text-xs text-gray-500">{trailers.length} trailers</p>}
      </div>

      {trailers && (
        <div className="rounded-2xl p-4 flex items-center gap-3" style={{ background: HOLDINGS.black }}>
          <ClipboardCheck size={28} style={{ color: HOLDINGS.blue }} />
          <div>
            <p className="text-sm font-bold" style={{ color: '#ffffff' }}>
              {dueCount === 0 ? 'All trailers are checked' : `${dueCount} trailer${dueCount === 1 ? '' : 's'} due for a check`}
            </p>
            <p className="text-xs" style={{ color: 'rgba(255,255,255,0.6)' }}>Every trailer is checked once every {CHECK_EVERY_DAYS} days.</p>
          </div>
        </div>
      )}

      <div className="relative">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
        <input
          value={term}
          onChange={e => setTerm(e.target.value)}
          placeholder="Search client, road, serial or tracker no."
          className={`${inputCls} pl-9`}
        />
      </div>

      <div className="flex gap-2 overflow-x-auto -mx-4 px-4 pb-1">
        {FILTERS.map(f => (
          <button
            key={f.id}
            type="button"
            onClick={() => setFilter(f.id)}
            className="shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold border"
            style={filter === f.id
              ? { background: HOLDINGS.blue, borderColor: HOLDINGS.blue, color: '#ffffff' }
              : { background: '#ffffff', borderColor: '#e5e5e5', color: '#404040' }}
          >
            {f.label}{f.id === 'due' && trailers ? ` (${dueCount})` : ''}
          </button>
        ))}
      </div>

      <ErrorNote>{error}</ErrorNote>
      {!trailers && !error && <Loading />}
      {trailers && shown.length === 0 && (
        <p className="p-6 text-center text-sm text-gray-500">
          {filter === 'due' && !term ? 'Nothing is due. Nice work!' : 'No trailers match.'}
        </p>
      )}
      <div className="space-y-2">
        {shown.map(t => <TrailerCard key={t.id} trailer={t} to={`/trailers/${t.id}`} />)}
      </div>
    </div>
  )
}
