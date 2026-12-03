import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Car, ChevronRight } from 'lucide-react'
import { fetchMyVehicleData } from '../../services/vehicleService'

// The "My Vehicle" entry on a person's profile. Only shown to drivers:
// someone with a vehicle assigned, or with checks done on them.
export default function VehicleProfileCard({ profile, className = '' }) {
  const [data, setData] = useState(null)

  useEffect(() => {
    if (!profile?.id) return
    fetchMyVehicleData(profile.id).then(setData).catch(() => setData(null))
  }, [profile?.id])

  if (!data || (data.vehicles.length === 0 && data.checks.length === 0)) return null

  const toSign = data.checks.filter(c => !c.driver_signed_at).length
  const regs = data.vehicles.map(v => v.registration).join(', ')

  return (
    <Link to="/profile/vehicle" className={`bg-white rounded-xl border border-gray-200 flex items-center gap-3 hover:border-blue-300 transition-colors ${className}`}>
      <Car size={20} className={`shrink-0 ${toSign ? 'text-amber-500' : 'text-blue-500'}`} />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-bold text-gray-900">My Vehicle</p>
        <p className={`text-xs ${toSign ? 'text-amber-600 font-medium' : 'text-gray-500'}`}>
          {toSign ? `${toSign} check${toSign === 1 ? '' : 's'} to sign` : regs || 'Weekly vehicle checks'}
        </p>
      </div>
      <ChevronRight size={16} className="text-gray-400 shrink-0" />
    </Link>
  )
}
