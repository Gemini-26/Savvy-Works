import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, PenLine } from 'lucide-react'
import ToolCheckView from '../components/toolchecks/ToolCheckView'
import { ToolCheckRow } from '../components/toolchecks/PersonToolChecksPanel'
import { fetchToolChecksFor, fetchToolCheck, signToolCheck } from '../services/toolCheckService'

// A person's own tool checks: the ones waiting for their signature on the
// annexure, and their history. `embedded`: shown as the Tool check tab of a
// technician's Tools & Vehicle page; otherwise the page /profile/tool-checks.
export default function MyToolChecksPage({ profile, embedded = false }) {
  const [checks, setChecks] = useState([])
  const [open, setOpen] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [justSigned, setJustSigned] = useState(false)

  async function load() {
    if (!profile?.id) return
    setError(null)
    try { setChecks(await fetchToolChecksFor(profile.id)) } catch (err) { setError(err.message || 'Could not load your tool checks') } finally { setLoading(false) }
  }
  useEffect(() => { load() }, [profile?.id])

  async function openCheck(id) {
    setError(null); setJustSigned(false)
    try { setOpen(await fetchToolCheck(id)) } catch (err) { setError(err.message || 'Could not open the tool check') }
  }

  const wrap = embedded ? 'space-y-4' : 'p-4 max-w-2xl mx-auto space-y-4'

  if (open) {
    return (
      <div className={wrap}>
        <ToolCheckView check={open} onBack={() => setOpen(null)} signIntro="Sign the annexure"
          onSign={open.technician_id === profile?.id ? async (sig, comments) => {
            await signToolCheck(open.id, sig, comments)
            setOpen(null); setJustSigned(true); load()
          } : null} />
      </div>
    )
  }

  const toSign = checks.filter(c => !c.technician_signed_at)

  return (
    <div className={wrap}>
      {!embedded && (
        <>
          <Link to="/profile" className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700">
            <ArrowLeft size={16} /> Profile
          </Link>
          <h1 className="text-lg font-bold text-gray-900">My Tool Checks</h1>
        </>
      )}

      {error && <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg">{error}</div>}
      {justSigned && <div className="bg-green-50 border border-green-200 text-green-700 text-sm px-4 py-3 rounded-lg">Signed. Thank you.</div>}

      {loading ? <p className="text-sm text-gray-400">Loading…</p> : (
        <>
          {toSign.length > 0 && (
            <div className="bg-white rounded-xl border border-amber-200">
              <p className="px-4 pt-3 pb-2 text-xs font-semibold text-amber-700 uppercase tracking-wide flex items-center gap-1.5">
                <PenLine size={13} /> Waiting for your signature
              </p>
              <div className="divide-y divide-gray-100">
                {toSign.map(c => <ToolCheckRow key={c.id} check={c} mine onOpen={() => openCheck(c.id)} />)}
              </div>
            </div>
          )}

          <div className="bg-white rounded-xl border border-gray-200">
            <p className="px-4 pt-3 pb-2 text-xs font-semibold text-gray-400 uppercase tracking-wide">Tool checks</p>
            {checks.length === 0
              ? <p className="px-4 pb-4 text-sm text-gray-500">No tool checks have been done on your tools yet.</p>
              : <div className="divide-y divide-gray-100">{checks.map(c => <ToolCheckRow key={c.id} check={c} mine onOpen={() => openCheck(c.id)} />)}</div>}
          </div>
        </>
      )}
    </div>
  )
}
