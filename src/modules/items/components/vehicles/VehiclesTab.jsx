import { useEffect, useState } from 'react'
import { ArrowLeft, CalendarDays, Car, PenLine, ChevronRight } from 'lucide-react'
import PageHeader from '../../../../shared/components/PageHeader'
import EmptyState from '../../../../shared/components/EmptyState'
import CheckForm from './CheckForm'
import CheckView from './CheckView'
import {
  fetchVehicles, fetchDrivers, createVehicle, updateVehicle, setVehicleActive,
  fetchVehicleChecks, fetchVehicleCheck, signVehicleCheck, deleteVehicleCheck,
} from '../../services/vehicleService'
import { CHECK_EVERY_DAYS, formatCheckDate, vehicleStatus } from '../../vehicleChecklist'

function VehicleFormModal({ vehicle, drivers, onClose, onSaved }) {
  const [form, setForm] = useState({
    registration: vehicle?.registration || '',
    name: vehicle && vehicle.name !== vehicle.registration ? vehicle.name : '',
    vehicle_code: vehicle?.vehicle_code || '',
    driver_id: vehicle?.driver_id || '',
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))

  async function save() {
    setSaving(true); setError(null)
    try {
      if (vehicle) await updateVehicle(vehicle.id, form)
      else await createVehicle(form)
      onSaved()
    } catch (err) {
      setError(err.message || 'Could not save the vehicle.')
    } finally {
      setSaving(false)
    }
  }

  const input = 'mt-1 w-full px-3 py-2 text-sm rounded-lg border border-gray-200'
  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-xl w-full max-w-sm p-4 space-y-3">
        <h2 className="text-sm font-bold text-gray-900">{vehicle ? 'Edit vehicle' : 'Add vehicle'}</h2>
        <label className="block"><span className="text-xs font-medium text-gray-500">Vehicle Reg *</span>
          <input value={form.registration} onChange={e => set('registration', e.target.value)} placeholder="HX 12 AB GP" className={`${input} uppercase`} /></label>
        <label className="block"><span className="text-xs font-medium text-gray-500">Make and model</span>
          <input value={form.name} onChange={e => set('name', e.target.value)} placeholder="Toyota Hilux 2.4 GD-6" className={input} /></label>
        <label className="block"><span className="text-xs font-medium text-gray-500">Vehicle Code (VIN)</span>
          <input value={form.vehicle_code} onChange={e => set('vehicle_code', e.target.value)} placeholder="AHTCB8CB204165398" className={input} /></label>
        <label className="block"><span className="text-xs font-medium text-gray-500">Assigned Driver</span>
          <select value={form.driver_id} onChange={e => set('driver_id', e.target.value)} className={input}>
            <option value="">— No driver —</option>
            {drivers.map(d => <option key={d.id} value={d.id}>{d.full_name}</option>)}
          </select></label>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="flex gap-2 pt-1">
          <button onClick={onClose} className="flex-1 px-3 py-2 rounded-lg text-sm font-medium border border-gray-200 text-gray-600">Cancel</button>
          <button disabled={saving} onClick={save} className="flex-1 px-3 py-2 rounded-lg text-sm font-semibold bg-blue-600 text-white disabled:opacity-50">
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  )
}

function CheckRow({ check, onOpen }) {
  return (
    <button onClick={onOpen} className="w-full text-left px-4 py-3 flex items-center gap-3 hover:bg-blue-50 transition-colors">
      <CalendarDays size={16} className="text-gray-400 shrink-0" />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-gray-900">{formatCheckDate(check.check_date)}</p>
        <p className="text-xs text-gray-500 truncate">
          By {check.checked_by_name || '—'}{check.odometer_km != null ? ` · ${check.odometer_km.toLocaleString('en-ZA')} km` : ''}
        </p>
      </div>
      {check.driver_id && !check.driver_signed_at && (
        <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 whitespace-nowrap">Driver to sign</span>
      )}
      <span className={`text-xs font-semibold px-2 py-0.5 rounded-full whitespace-nowrap ${check.issues_count ? 'bg-red-50 text-red-700' : 'bg-green-50 text-green-700'}`}>
        {check.issues_count ? `${check.issues_count} issue${check.issues_count === 1 ? '' : 's'}` : 'All OK'}
      </span>
      <ChevronRight size={16} className="text-gray-400 shrink-0" />
    </button>
  )
}

export function VehicleDetail({ vehicle, drivers, onBack, onChanged, backLabel = 'All vehicles' }) {
  const [view, setView] = useState('history') // history | new | check
  const [checks, setChecks] = useState([])
  const [openCheck, setOpenCheck] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [editing, setEditing] = useState(false)

  async function load() {
    setLoading(true); setError(null)
    try { setChecks(await fetchVehicleChecks(vehicle.id)) } catch (err) { setError(err.message || 'Could not load checks') } finally { setLoading(false) }
  }
  useEffect(() => { load() }, [vehicle.id])

  async function open(checkId) {
    setError(null)
    try { setOpenCheck(await fetchVehicleCheck(checkId)); setView('check') } catch (err) { setError(err.message || 'Could not open the check') }
  }

  async function toggleActive() {
    setError(null)
    try { await setVehicleActive(vehicle.id, !vehicle.active); onChanged(); onBack() } catch (err) { setError(err.message) }
  }

  if (view === 'new') {
    return <CheckForm vehicle={vehicle} drivers={drivers} onBack={() => setView('history')}
      onSaved={saved => { load(); onChanged(); open(saved.id) }} />
  }
  if (view === 'check' && openCheck) {
    return <CheckView check={openCheck} onBack={() => { setView('history'); setOpenCheck(null) }}
      signLabel={`${openCheck.driver_name || 'Driver'} signs here now`}
      onSign={async sig => { await signVehicleCheck(openCheck.id, sig); await open(openCheck.id); load(); onChanged() }}
      onDelete={async () => { await deleteVehicleCheck(openCheck.id); setView('history'); setOpenCheck(null); load(); onChanged() }} />
  }

  const status = vehicleStatus({ ...vehicle, lastCheck: checks[0] || null })
  return (
    <div className="space-y-4">
      <button onClick={onBack} className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700">
        <ArrowLeft size={16} /> {backLabel}
      </button>

      <div className="bg-white rounded-xl border border-gray-200 p-4 flex items-start justify-between gap-3 flex-wrap">
        <div>
          <div className="flex items-center gap-2">
            <p className="text-lg font-bold text-gray-900">{vehicle.registration}</p>
            {vehicle.active ? <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${status.cls}`}>{status.label}</span>
              : <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-gray-100 text-gray-600">Inactive</span>}
          </div>
          <p className="text-sm text-gray-500">
            {[vehicle.name !== vehicle.registration ? vehicle.name : null, vehicle.vehicle_code ? `Code ${vehicle.vehicle_code}` : null].filter(Boolean).join(' · ') || 'No make or code yet'}
          </p>
          <p className="text-sm text-gray-500">Assigned driver: {vehicle.driver?.full_name || 'None'}</p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => setEditing(true)} className="px-3 py-2 rounded-lg text-sm font-medium border border-gray-200 text-gray-600">Edit</button>
          {vehicle.active && (
            <button onClick={() => setView('new')} className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-blue-700">+ New check</button>
          )}
        </div>
      </div>

      {error && <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg">{error}</div>}

      <div className="bg-white rounded-xl border border-gray-200">
        <p className="px-4 pt-3 pb-2 text-xs font-semibold text-gray-400 uppercase tracking-wide">Check history</p>
        {loading ? <p className="px-4 pb-4 text-sm text-gray-400">Loading…</p>
          : checks.length === 0 ? <p className="px-4 pb-4 text-sm text-gray-500">No checks yet. Start the first one with "+ New check".</p>
          : <div className="divide-y divide-gray-100">{checks.map(c => <CheckRow key={c.id} check={c} onOpen={() => open(c.id)} />)}</div>}
      </div>

      <button onClick={toggleActive} className={`text-xs font-medium ${vehicle.active ? 'text-red-600 hover:text-red-700' : 'text-blue-600 hover:text-blue-700'}`}>
        {vehicle.active ? 'Deactivate this vehicle (its checks are kept)' : 'Make this vehicle active again'}
      </button>

      {editing && <VehicleFormModal vehicle={vehicle} drivers={drivers} onClose={() => setEditing(false)}
        onSaved={() => { setEditing(false); onChanged() }} />}
    </div>
  )
}

export default function VehiclesTab() {
  const [vehicles, setVehicles] = useState([])
  const [drivers, setDrivers] = useState([])
  const [showInactive, setShowInactive] = useState(false)
  const [selectedId, setSelectedId] = useState(null)
  const [adding, setAdding] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  async function load() {
    setError(null)
    try {
      const [v, d] = await Promise.all([fetchVehicles({ activeOnly: !showInactive }), fetchDrivers()])
      setVehicles(v); setDrivers(d)
    } catch (err) {
      setError(err.message || 'Could not load vehicles')
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => { load() }, [showInactive])

  const selected = vehicles.find(v => v.id === selectedId)
  if (selected) {
    return <VehicleDetail vehicle={selected} drivers={drivers} onBack={() => setSelectedId(null)} onChanged={load} />
  }

  return (
    <>
      <PageHeader
        title="Vehicles"
        subtitle={`Company vehicles, their drivers and the weekly checklist (due every ${CHECK_EVERY_DAYS} days)`}
        actions={
          <button onClick={() => setAdding(true)} className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-blue-700 transition-colors">
            + Add vehicle
          </button>
        }
      />

      {error && <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg">{error}</div>}

      <label className="flex items-center gap-2 text-xs text-gray-500">
        <input type="checkbox" checked={showInactive} onChange={e => setShowInactive(e.target.checked)} /> Show inactive vehicles
      </label>

      {loading ? (
        <p className="text-sm text-gray-400">Loading vehicles…</p>
      ) : vehicles.length === 0 ? (
        <EmptyState title="Add your first vehicle" description="Add a bakkie with its registration, code and driver, then do its weekly check." />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {vehicles.map(v => {
            const status = v.active ? vehicleStatus(v) : { label: 'Inactive', cls: 'bg-gray-100 text-gray-600' }
            return (
              <button key={v.id} onClick={() => setSelectedId(v.id)}
                className="text-left bg-white rounded-xl border border-gray-200 p-4 hover:border-blue-300 transition-colors space-y-1">
                <div className="flex items-start justify-between gap-2">
                  <span className="flex items-center gap-2 text-sm font-bold text-gray-900"><Car size={16} className="text-gray-400" /> {v.registration}</span>
                  <span className={`text-xs font-semibold px-2 py-0.5 rounded-full whitespace-nowrap ${status.cls}`}>{status.label}</span>
                </div>
                {v.name && v.name !== v.registration && (
                  <p className="text-sm font-medium text-gray-700">{v.name}</p>
                )}
                <p className="text-xs text-gray-500">
                  {[v.vehicle_code ? `Code ${v.vehicle_code}` : null, v.driver?.full_name ? `Driver: ${v.driver.full_name}` : 'No driver'].filter(Boolean).join(' · ')}
                </p>
                <p className="text-xs text-gray-400">
                  {v.lastCheck ? `Last check ${formatCheckDate(v.lastCheck.check_date)}` : 'Never checked'}
                </p>
                {v.unsignedCount > 0 && (
                  <p className="flex items-center gap-1 text-xs font-medium text-amber-600"><PenLine size={12} /> {v.unsignedCount} waiting for the driver to sign</p>
                )}
              </button>
            )
          })}
        </div>
      )}

      {adding && <VehicleFormModal drivers={drivers} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); load() }} />}
    </>
  )
}
