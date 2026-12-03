import { useEffect, useState } from 'react'
import { Car, ChevronRight, PenLine } from 'lucide-react'
import { VehicleDetail } from './VehiclesTab'
import { fetchVehicles, fetchDrivers, fetchMyVehicleData, updateVehicle } from '../../services/vehicleService'
import { formatCheckDate, vehicleStatus } from '../../vehicleChecklist'

// Admin view of one person's vehicle: Tools & Inventory › {person} › Vehicle.
// Shows the vehicle(s) they drive with the full check screen, every check
// done with them as driver, and lets the admin assign or take away a vehicle.
export default function DriverVehiclePanel({ person }) {
  const [vehicles, setVehicles] = useState([])      // all active vehicles, with lastCheck
  const [checks, setChecks] = useState([])          // checks with this person as driver
  const [drivers, setDrivers] = useState([])
  const [openId, setOpenId] = useState(null)
  const [assignId, setAssignId] = useState('')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  async function load() {
    setError(null)
    try {
      const [all, mine, d] = await Promise.all([fetchVehicles(), fetchMyVehicleData(person.id), fetchDrivers()])
      setVehicles(all); setChecks(mine.checks); setDrivers(d)
    } catch (err) {
      setError(err.message || 'Could not load vehicles')
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => { load() }, [person.id])

  const theirs = vehicles.filter(v => v.driver_id === person.id)
  const others = vehicles.filter(v => v.driver_id !== person.id)
  const open = vehicles.find(v => v.id === openId)

  async function setDriver(vehicle, driverId) {
    setBusy(true); setError(null)
    try {
      await updateVehicle(vehicle.id, { ...vehicle, driver_id: driverId })
      setAssignId('')
      await load()
    } catch (err) {
      setError(err.message || 'Could not change the driver')
    } finally {
      setBusy(false)
    }
  }

  if (open) {
    return <VehicleDetail vehicle={open} drivers={drivers} backLabel={`${person.full_name}'s vehicle`}
      onBack={() => setOpenId(null)} onChanged={load} />
  }
  if (loading) return <p className="text-sm text-gray-400">Loading…</p>

  return (
    <div className="space-y-4">
      {error && <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg">{error}</div>}

      {theirs.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-4 text-sm text-gray-500">
          No vehicle is assigned to {person.full_name}.
        </div>
      ) : theirs.map(v => {
        const status = vehicleStatus(v)
        return (
          <div key={v.id} className="bg-white rounded-xl border border-gray-200">
            <button onClick={() => setOpenId(v.id)} className="w-full text-left p-4 flex items-center gap-3 hover:bg-blue-50 transition-colors rounded-t-xl">
              <Car size={22} className="text-gray-400 shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-bold text-gray-900">{v.registration}</p>
                {v.name && v.name !== v.registration && <p className="text-sm font-medium text-gray-700">{v.name}</p>}
                <p className="text-xs text-gray-500">{v.vehicle_code ? `Code ${v.vehicle_code}` : 'No vehicle code'}</p>
                <p className="text-xs text-gray-400">{v.lastCheck ? `Last check ${formatCheckDate(v.lastCheck.check_date)}` : 'Never checked'}</p>
                {v.unsignedCount > 0 && (
                  <p className="flex items-center gap-1 text-xs font-medium text-amber-600"><PenLine size={12} /> {v.unsignedCount} waiting for the driver to sign</p>
                )}
              </div>
              <span className={`text-xs font-semibold px-2 py-0.5 rounded-full whitespace-nowrap ${status.cls}`}>{status.label}</span>
              <ChevronRight size={16} className="text-gray-400 shrink-0" />
            </button>
            <div className="px-4 py-2 border-t border-gray-100 flex items-center justify-between gap-2">
              <span className="text-xs text-gray-500">Open it for "+ New check" and the full history</span>
              <button disabled={busy} onClick={() => setDriver(v, null)} className="text-xs font-medium text-red-600 hover:text-red-700 disabled:opacity-50">
                Take vehicle away
              </button>
            </div>
          </div>
        )
      })}

      {others.length > 0 && (
        <div className="bg-white rounded-xl border border-dashed border-gray-300 p-4 flex flex-wrap items-center gap-2">
          <select value={assignId} onChange={e => setAssignId(e.target.value)}
            className="flex-1 min-w-48 px-3 py-2 text-sm rounded-lg border border-gray-300 bg-white">
            <option value="">Assign a vehicle to {person.full_name}…</option>
            {others.map(v => (
              <option key={v.id} value={v.id}>
                {v.registration}{v.name && v.name !== v.registration ? ` · ${v.name}` : ''}{v.driver?.full_name ? ` (now: ${v.driver.full_name})` : ''}
              </option>
            ))}
          </select>
          <button disabled={!assignId || busy} onClick={() => setDriver(others.find(v => v.id === assignId), person.id)}
            className="px-3 py-2 text-sm font-semibold bg-blue-600 text-white rounded-lg disabled:opacity-50">
            Assign
          </button>
        </div>
      )}

      <div className="bg-white rounded-xl border border-gray-200">
        <p className="px-4 pt-3 pb-2 text-xs font-semibold text-gray-400 uppercase tracking-wide">Checks with {person.full_name} as driver</p>
        {checks.length === 0 ? <p className="px-4 pb-4 text-sm text-gray-500">No checks yet.</p> : (
          <div className="divide-y divide-gray-100">
            {checks.map(c => (
              <button key={c.id} onClick={() => vehicles.some(v => v.id === c.vehicle_id) && setOpenId(c.vehicle_id)}
                className="w-full text-left px-4 py-3 flex items-center gap-3 hover:bg-blue-50 transition-colors">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-gray-900">{c.vehicle_registration} · {formatCheckDate(c.check_date)}</p>
                  <p className="text-xs text-gray-500">By {c.checked_by_name || '—'}{c.driver_signed_at ? ' · driver signed' : ' · waiting for the driver to sign'}</p>
                </div>
                <span className={`text-xs font-semibold px-2 py-0.5 rounded-full whitespace-nowrap ${c.issues_count ? 'bg-red-50 text-red-700' : 'bg-green-50 text-green-700'}`}>
                  {c.issues_count ? `${c.issues_count} issue${c.issues_count === 1 ? '' : 's'}` : 'All OK'}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
