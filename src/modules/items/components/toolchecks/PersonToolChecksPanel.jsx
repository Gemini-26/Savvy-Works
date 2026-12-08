import { useEffect, useState } from 'react'
import { ChevronRight, Wrench } from 'lucide-react'
import ToolCheckForm from './ToolCheckForm'
import ToolCheckView from './ToolCheckView'
import { fetchToolChecksFor, fetchToolCheck, signToolCheck, deleteToolCheck } from '../../services/toolCheckService'
import { formatCheckDate } from '../../vehicleChecklist'
import { toolCheckBadge } from '../../toolCheck'

export function ToolCheckRow({ check, onOpen, mine = false }) {
  const badge = toolCheckBadge(check)
  return (
    <button onClick={onOpen} className="w-full text-left px-4 py-3 flex items-center gap-3 hover:bg-blue-50 active:bg-gray-50 transition-colors">
      <Wrench size={16} className="text-gray-400 shrink-0" />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-gray-900">{formatCheckDate(check.check_date)}{check.vehicle_registration ? ` · ${check.vehicle_registration}` : ''}</p>
        <p className="text-xs text-gray-500 truncate">
          Checked by {check.checked_by_name || '—'} · {check.items_count} tools
          {check.technician_signed_at ? (mine ? ' · you signed' : ' · signed') : ''}
        </p>
      </div>
      {!check.technician_signed_at && (
        <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 whitespace-nowrap">To sign</span>
      )}
      <span className={`text-xs font-semibold px-2 py-0.5 rounded-full whitespace-nowrap ${badge.cls}`}>{badge.label}</span>
      <ChevronRight size={16} className="text-gray-400 shrink-0" />
    </button>
  )
}

// Admin: Tools & Inventory › {person} › Tool check. Every tool check on this
// person, "+ New tool check", and the PDF of each.
export default function PersonToolChecksPanel({ person, onOpenTools }) {
  const [view, setView] = useState('list') // list | new | check
  const [checks, setChecks] = useState([])
  const [open, setOpen] = useState(null)
  const [signNow, setSignNow] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  async function load() {
    setError(null)
    try { setChecks(await fetchToolChecksFor(person.id)) } catch (err) { setError(err.message || 'Could not load tool checks') } finally { setLoading(false) }
  }
  useEffect(() => { load() }, [person.id])

  async function openCheck(id, { sign = false } = {}) {
    setError(null)
    try { setOpen(await fetchToolCheck(id)); setSignNow(sign); setView('check') } catch (err) { setError(err.message || 'Could not open the tool check') }
  }

  const back = () => { setView('list'); setOpen(null); setSignNow(false) }

  if (view === 'new') {
    return <ToolCheckForm person={person} onBack={back} onOpenTools={onOpenTools}
      onSaved={(saved, { signNow: now }) => { load(); openCheck(saved.id, { sign: now }) }} />
  }
  if (view === 'check' && open) {
    return <ToolCheckView check={open} onBack={back} showPdf
      signIntro={signNow ? `Hand the screen to ${open.technician_name || 'the technician'} to sign` : `${open.technician_name || 'Technician'} signs here now (in person)`}
      onSign={async (sig, comments) => { await signToolCheck(open.id, sig, comments); await openCheck(open.id); load() }}
      onDelete={async () => { await deleteToolCheck(open.id); back(); load() }} />
  }

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border border-gray-200 p-4 flex items-center justify-between gap-3 flex-wrap">
        <div>
          <p className="text-sm font-bold text-gray-900">Tool & inventory checks</p>
          <p className="text-xs text-gray-500">Count the tools on {person.full_name}'s Tools list; they sign the annexure.</p>
        </div>
        <button onClick={() => setView('new')} className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-blue-700">
          + New tool check
        </button>
      </div>

      {error && <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg">{error}</div>}

      <div className="bg-white rounded-xl border border-gray-200">
        <p className="px-4 pt-3 pb-2 text-xs font-semibold text-gray-400 uppercase tracking-wide">Check history</p>
        {loading ? <p className="px-4 pb-4 text-sm text-gray-400">Loading…</p>
          : checks.length === 0 ? <p className="px-4 pb-4 text-sm text-gray-500">No tool checks yet. Start the first one with "+ New tool check".</p>
          : <div className="divide-y divide-gray-100">{checks.map(c => <ToolCheckRow key={c.id} check={c} onOpen={() => openCheck(c.id)} />)}</div>}
      </div>
    </div>
  )
}
