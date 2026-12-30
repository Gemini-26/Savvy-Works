import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { RefreshCw, Search, Gauge, Fuel } from 'lucide-react'
import PageContainer from '../../../shared/components/PageContainer.jsx'
import PageHeader from '../../../shared/components/PageHeader'
import VehicleMap from '../components/VehicleMap'
import { fetchVehicles } from '../../items/services/vehicleService'
import { fetchVehiclePositions } from '../services/vehicleTrackingService'
import { STATES, lastSeen, matchVehicles, timeAgo, vehicleState } from '../vehicleTracking'

const POLL_MS = 30_000
const ORDER = ['driving', 'idling', 'parked', 'stale', 'none']

function VehicleRow({ row, configured, selected, onSelect }) {
  const p = row.position
  const state = STATES[row.state]
  const canShow = row.state !== 'none'
  return (
    <button disabled={!canShow} onClick={() => onSelect(row.key)}
      className={`w-full text-left px-4 py-3 space-y-1 transition-colors ${selected ? 'bg-blue-50' : canShow ? 'hover:bg-gray-50' : 'cursor-default'}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-bold text-gray-900">{row.registration}</span>
        {configured && (
          <span className={`text-xs font-semibold px-2 py-0.5 rounded-full whitespace-nowrap ${state.cls}`}>
            {row.state === 'driving' ? `${state.label} · ${p.speed} km/h` : p ? state.label : 'Not on Cartrack'}
          </span>
        )}
      </div>
      <p className="text-xs text-gray-500">
        {[row.name, row.driver ? `Driver: ${row.driver}` : 'No driver'].filter(Boolean).join(' · ')}
      </p>
      {p?.address && <p className="text-xs text-gray-700">{p.address}</p>}
      {p && (
        <p className="flex items-center gap-3 flex-wrap text-xs text-gray-400">
          <span>Last signal {timeAgo(lastSeen(p))}</span>
          {p.odometerKm != null && <span className="flex items-center gap-1"><Gauge size={12} /> {p.odometerKm.toLocaleString('en-ZA')} km</span>}
          {p.fuelPercent != null && <span className="flex items-center gap-1"><Fuel size={12} /> {Math.round(p.fuelPercent)}%</span>}
        </p>
      )}
    </button>
  )
}

export default function VehicleTrackingPage() {
  const [vehicles, setVehicles] = useState([])
  const [answer, setAnswer] = useState(null) // { configured, vehicles, fetchedAt }
  const [vehiclesError, setVehiclesError] = useState(null)
  const [error, setError] = useState(null)
  const [refreshing, setRefreshing] = useState(true)
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState(null) // { key, at }
  const busy = useRef(false)
  const stopped = useRef(false) // asking again on a timer would not help

  const refresh = useCallback(async () => {
    if (busy.current) return
    busy.current = true
    try {
      const data = await fetchVehiclePositions()
      stopped.current = !data.configured
      setAnswer(data)
      setError(null)
    } catch (err) {
      // The last known positions stay on the map; the message says they're old.
      stopped.current = err.code === 'login_refused'
      setError(err.message)
    } finally {
      busy.current = false
      setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    fetchVehicles().then(setVehicles).catch(err => setVehiclesError(err.message || 'Could not load our vehicle list'))
    refresh()
    const tick = () => { if (!document.hidden && !stopped.current) { setRefreshing(true); refresh() } }
    const id = setInterval(tick, POLL_MS)
    document.addEventListener('visibilitychange', tick)
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', tick) }
  }, [refresh])

  const configured = answer?.configured === true
  const rows = useMemo(() => matchVehicles(vehicles, answer?.vehicles || [])
    .map(r => ({ ...r, state: vehicleState(r.position) }))
    .sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || a.registration.localeCompare(b.registration)),
  [vehicles, answer])
  const onMap = useMemo(() => rows.filter(r => r.state !== 'none'), [rows])

  const words = search.trim().toLowerCase()
  const shown = rows.filter(r => !words || [r.registration, r.name, r.driver, r.position?.address].some(t => t?.toLowerCase().includes(words)))
  const ours = shown.filter(r => r.known)
  const others = shown.filter(r => !r.known)
  const select = key => setSelected({ key, at: Date.now() })
  const list = items => items.map(r => (
    <VehicleRow key={r.key} row={r} configured={configured} selected={selected?.key === r.key} onSelect={select} />
  ))

  return (
    <PageContainer>
      <PageHeader
        title="Vehicle Tracking"
        subtitle={answer?.fetchedAt
          ? `From Cartrack at ${new Date(answer.fetchedAt).toLocaleTimeString('en-ZA')}, updates every 30 seconds`
          : 'Where the company vehicles are, from Cartrack'}
        actions={
          <button onClick={() => { setRefreshing(true); refresh() }} disabled={refreshing}
            className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium border border-gray-200 text-gray-600 bg-white hover:bg-gray-50 disabled:opacity-50">
            <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} /> Refresh
          </button>
        }
      />

      {answer && !configured && (
        <div className="bg-amber-50 border border-amber-200 text-amber-800 text-sm px-4 py-3 rounded-lg">
          <strong>Waiting for Cartrack.</strong> The map is ready. Vehicles appear here once a working Cartrack API password is saved on the server.
        </div>
      )}
      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg">
          {error}{answer?.fetchedAt ? ' The positions below are the last ones received.' : ''}
        </div>
      )}
      {vehiclesError && <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg">{vehiclesError}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-white rounded-xl border border-gray-200 overflow-hidden self-start">
          <div className="flex items-center gap-x-4 gap-y-1 flex-wrap px-4 py-3 border-b border-gray-100 text-xs text-gray-500">
            {['driving', 'idling', 'parked', 'stale'].map(k => (
              <span key={k} className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full inline-block" style={{ background: STATES[k].color }} />
                {STATES[k].label}{configured ? ` (${rows.filter(r => r.state === k).length})` : ''}
              </span>
            ))}
          </div>
          <VehicleMap rows={onMap} selected={selected} onSelect={select} />
        </div>

        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden self-start">
          <div className="p-3 border-b border-gray-100 relative">
            <Search size={14} className="absolute left-6 top-1/2 -translate-y-1/2 text-gray-400" />
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search registration, driver or place"
              className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-gray-200" />
          </div>
          <div className="divide-y divide-gray-100 lg:max-h-[580px] overflow-y-auto">
            {list(ours)}
            {others.length > 0 && (
              <p className="px-4 py-2 text-xs text-gray-500 bg-gray-50">
                <strong>On Cartrack but not in Savvy Works.</strong> If one of these is ours, check its registration under{' '}
                <Link to="/items/assets/active?tab=vehicles" className="text-blue-600 hover:underline">Vehicles</Link>.
              </p>
            )}
            {list(others)}
            {shown.length === 0 && (
              <p className="px-4 py-6 text-sm text-gray-400 text-center">
                {words ? 'No vehicle matches that.' : answer || error ? 'No vehicles yet.' : 'Loading…'}
              </p>
            )}
          </div>
        </div>
      </div>
    </PageContainer>
  )
}
