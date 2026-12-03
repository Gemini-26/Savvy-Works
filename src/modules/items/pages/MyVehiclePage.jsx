import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, Car, PenLine, ChevronRight } from 'lucide-react'
import CheckView from '../components/vehicles/CheckView'
import { fetchMyVehicleData, fetchVehicleCheck, signVehicleCheck } from '../services/vehicleService'
import { CHECK_EVERY_DAYS, daysSince, formatCheckDate } from '../vehicleChecklist'

// Profile › My Vehicle: a driver sees their vehicle, every check done on
// it while they were the driver, and signs the ones waiting for them.
// `embedded`: shown as the Vehicle tab of a technician's Tools & Vehicle page.
export default function MyVehiclePage({ profile, embedded = false }) {
  const [vehicles, setVehicles] = useState([])
  const [checks, setChecks] = useState([])
  const [openCheck, setOpenCheck] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [justSigned, setJustSigned] = useState(false)

  async function load() {
    if (!profile?.id) return
    setError(null)
    try {
      const data = await fetchMyVehicleData(profile.id)
      setVehicles(data.vehicles); setChecks(data.checks)
    } catch (err) {
      setError(err.message || 'Could not load your vehicle')
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => { load() }, [profile?.id])

  async function open(id) {
    setError(null); setJustSigned(false)
    try { setOpenCheck(await fetchVehicleCheck(id)) } catch (err) { setError(err.message || 'Could not open the check') }
  }

  if (openCheck) {
    return (
      <div className={embedded ? '' : 'p-4 max-w-2xl mx-auto'}>
        <CheckView check={openCheck} onBack={() => setOpenCheck(null)}
          onSign={openCheck.driver_id === profile?.id ? async sig => {
            await signVehicleCheck(openCheck.id, sig)
            setOpenCheck(null); setJustSigned(true); load()
          } : null} />
      </div>
    )
  }

  const toSign = checks.filter(c => !c.driver_signed_at)

  return (
    <div className={embedded ? 'space-y-4' : 'p-4 max-w-2xl mx-auto space-y-4'}>
      {!embedded && (
        <>
          <Link to="/profile" className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700">
            <ArrowLeft size={16} /> Profile
          </Link>
          <h1 className="text-lg font-bold text-gray-900">My Vehicle</h1>
        </>
      )}

      {error && <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg">{error}</div>}
      {justSigned && <div className="bg-green-50 border border-green-200 text-green-700 text-sm px-4 py-3 rounded-lg">Signed. Thank you.</div>}

      {loading ? <p className="text-sm text-gray-400">Loading…</p> : (
        <>
          {vehicles.length === 0 ? (
            <div className="bg-white rounded-xl border border-gray-200 p-4 text-sm text-gray-500">No vehicle is assigned to you right now.</div>
          ) : vehicles.map(v => {
            const last = checks.find(c => c.vehicle_id === v.id)
            const due = !last || daysSince(last.check_date) >= CHECK_EVERY_DAYS
            return (
              <div key={v.id} className="bg-white rounded-xl border border-gray-200 p-4 flex items-center gap-3">
                <Car size={22} className="text-gray-400 shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold text-gray-900">{v.registration}{v.vehicle_code ? ` · ${v.vehicle_code}` : ''}</p>
                  <p className="text-xs text-gray-500">{v.name !== v.registration ? v.name : 'Company vehicle'}</p>
                  <p className={`text-xs ${due ? 'text-amber-600 font-medium' : 'text-gray-400'}`}>
                    {last ? `Last check ${formatCheckDate(last.check_date)}` : 'Not checked yet'}{due ? ' · weekly check due' : ''}
                  </p>
                </div>
              </div>
            )
          })}

          {toSign.length > 0 && (
            <div className="bg-white rounded-xl border border-amber-200">
              <p className="px-4 pt-3 pb-2 text-xs font-semibold text-amber-700 uppercase tracking-wide flex items-center gap-1.5">
                <PenLine size={13} /> Waiting for your signature
              </p>
              <div className="divide-y divide-gray-100">
                {toSign.map(c => <CheckLine key={c.id} check={c} onOpen={() => open(c.id)} />)}
              </div>
            </div>
          )}

          <div className="bg-white rounded-xl border border-gray-200">
            <p className="px-4 pt-3 pb-2 text-xs font-semibold text-gray-400 uppercase tracking-wide">Check history</p>
            {checks.length === 0 ? <p className="px-4 pb-4 text-sm text-gray-500">No checks have been done with you as the driver yet.</p> : (
              <div className="divide-y divide-gray-100">
                {checks.map(c => <CheckLine key={c.id} check={c} onOpen={() => open(c.id)} />)}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}

function CheckLine({ check, onOpen }) {
  return (
    <button onClick={onOpen} className="w-full text-left px-4 py-3 flex items-center gap-3 active:bg-gray-50">
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-gray-900">{check.vehicle_registration} · {formatCheckDate(check.check_date)}</p>
        <p className="text-xs text-gray-500">Checked by {check.checked_by_name || '—'}{check.driver_signed_at ? ' · you signed' : ''}</p>
      </div>
      <span className={`text-xs font-semibold px-2 py-0.5 rounded-full whitespace-nowrap ${check.issues_count ? 'bg-red-50 text-red-700' : 'bg-green-50 text-green-700'}`}>
        {check.issues_count ? `${check.issues_count} issue${check.issues_count === 1 ? '' : 's'}` : 'All OK'}
      </span>
      <ChevronRight size={16} className="text-gray-400 shrink-0" />
    </button>
  )
}
