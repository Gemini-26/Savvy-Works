import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Wrench, Package, Car, ChevronRight } from 'lucide-react'
import { fetchKitSummaries, kitLink } from '../services/kitSummaryService'

// On a user's profile (admin view): their tools, inventory and vehicle,
// each linking to that part of Active Assets › Tools & Inventory › {person}.
export default function PersonKitCard({ profileId, name }) {
  const [kit, setKit] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    if (!profileId) return
    fetchKitSummaries([profileId])
      .then(all => setKit(all[profileId] || { tools: 0, inventory: 0, vehicles: [] }))
      .catch(err => setError(err.message || 'Could not load'))
  }, [profileId])

  const rows = kit ? [
    { sub: 'tools', icon: Wrench, label: 'Tools', value: `${kit.tools} item${kit.tools === 1 ? '' : 's'}` },
    { sub: 'inventory', icon: Package, label: 'Inventory', value: `${kit.inventory} item${kit.inventory === 1 ? '' : 's'}` },
    {
      sub: 'vehicle', icon: Car, label: 'Vehicle',
      value: kit.vehicles.length
        ? kit.vehicles.map(v => v.name && v.name !== v.registration ? `${v.registration} · ${v.name}` : v.registration).join(', ')
        : 'None assigned',
    },
  ] : []

  return (
    <section className="mt-8 max-w-2xl">
      <h2 className="text-base font-bold text-gray-900 mb-2">Tools, inventory and vehicle</h2>
      <div className="bg-white rounded-xl border border-gray-200 divide-y divide-gray-100">
        {error ? <p className="p-4 text-sm text-red-600">{error}</p>
          : !kit ? <p className="p-4 text-sm text-gray-400">Loading…</p>
          : rows.map(({ sub, icon: Icon, label, value }) => (
            <Link key={sub} to={kitLink(profileId, sub)} className="flex items-center gap-3 px-4 py-3 hover:bg-blue-50 transition-colors">
              <Icon size={18} className="text-gray-400 shrink-0" />
              <span className="w-24 text-sm font-medium text-gray-700">{label}</span>
              <span className="flex-1 min-w-0 text-sm text-gray-900 truncate">{value}</span>
              <ChevronRight size={16} className="text-gray-400 shrink-0" />
            </Link>
          ))}
      </div>
      <p className="text-xs text-gray-500 mt-1">Opens {name ? `${name}'s` : 'their'} page under Active Assets › Tools &amp; Inventory.</p>
    </section>
  )
}
