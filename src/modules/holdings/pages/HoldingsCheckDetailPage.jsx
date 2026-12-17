import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Trash2 } from 'lucide-react'
import { fetchInspection, deleteInspection } from '../services/fleetService'
import { RATINGS, formatDay, describeLocation, checklistParts, checklistLabel, sortKeys } from '../fleet'
import useChecklist from '../useChecklist'
import { Loading, ErrorNote } from '../components/ui'
import ConfirmDialog from '../../../shared/components/ConfirmDialog'
import { HOLDINGS } from '../../../shared/division'

function Answer({ text, bad }) {
  return (
    <span
      className="rounded-full px-2.5 py-0.5 text-xs font-bold"
      style={bad ? { background: HOLDINGS.black, color: '#ffffff' } : { background: '#ecf8fe', color: '#0a70a5' }}
    >
      {text}
    </span>
  )
}

// One saved check, read only. Managers can delete one made by mistake.
export default function HoldingsCheckDetailPage({ profile }) {
  const { id, checkId } = useParams()
  const navigate = useNavigate()
  const [check, setCheck] = useState(null)
  const [error, setError] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const checklist = useChecklist()

  useEffect(() => {
    fetchInspection(checkId)
      .then(c => (c ? setCheck(c) : setError('Check not found.')))
      .catch(err => setError(err.message || 'Could not load the check.'))
  }, [checkId])

  async function remove() {
    setBusy(true)
    try {
      await deleteInspection(checkId)
      navigate(`/trailers/${id}`, { replace: true, state: { notice: 'Check deleted.' } })
    } catch (err) {
      setError(err.message || 'Could not delete the check.')
      setBusy(false)
      setConfirming(false)
    }
  }

  if (error) return <div className="p-4"><ErrorNote>{error}</ErrorNote></div>
  if (!check || !checklist.loaded) return <Loading />

  // What this check answered (even items hidden since), then any question on
  // today's checklist it didn't have ("Not answered").
  const rows = (answers, items) => sortKeys([...new Set([...Object.keys(answers || {}), ...items.map(i => i.key)])])
    .map(key => ({ key, label: checklistLabel(key) }))
  const parts = checklistParts(checklist.items)
  const PRESENT_ITEMS = rows(check.present, parts.present)
  const CONDITION_ITEMS = rows(check.condition, parts.condition)

  return (
    <div className="p-4 space-y-4">
      <button type="button" onClick={() => navigate(-1)} className="flex items-center gap-1 text-sm font-semibold text-gray-600">
        <ArrowLeft size={16} /> Back
      </button>

      <section className="rounded-2xl p-4" style={{ background: HOLDINGS.black }}>
        <p className="text-[11px] font-bold uppercase tracking-widest" style={{ color: HOLDINGS.blue }}>
          Check · {formatDay(check.inspected_on)}
        </p>
        <h1 className="text-lg font-bold" style={{ color: '#ffffff' }}>{check.label_at_check || 'Trailer'}</h1>
        <p className="text-xs" style={{ color: 'rgba(255,255,255,0.65)' }}>
          {describeLocation(check.location_at_check)} · by {check.inspector_name || 'unknown'}
          {check.imported ? ' · from the spreadsheet' : ''}
        </p>
      </section>

      <section className="bg-white rounded-2xl border border-gray-200 divide-y divide-gray-100">
        <h2 className="px-4 pt-4 pb-2 text-sm font-bold text-gray-900">Is it there?</h2>
        {PRESENT_ITEMS.map(i => {
          const v = check.present?.[i.key]
          return (
            <div key={i.key} className="flex items-center justify-between px-4 py-2">
              <span className="text-sm text-gray-800">{i.label}</span>
              {v === undefined ? <span className="text-xs text-gray-400">Not answered</span> : <Answer text={v ? 'Yes' : 'No'} bad={!v} />}
            </div>
          )
        })}
      </section>

      <section className="bg-white rounded-2xl border border-gray-200 divide-y divide-gray-100">
        <h2 className="px-4 pt-4 pb-2 text-sm font-bold text-gray-900">Condition</h2>
        {CONDITION_ITEMS.map(i => {
          const v = check.condition?.[i.key]
          const label = RATINGS.find(r => r.value === v)?.label
          return (
            <div key={i.key} className="flex items-center justify-between px-4 py-2">
              <span className="text-sm text-gray-800">{i.label}</span>
              {label ? <Answer text={label} bad={v === 'poor'} /> : <span className="text-xs text-gray-400">Not answered</span>}
            </div>
          )
        })}
      </section>

      {check.comment && (
        <section className="bg-white rounded-2xl border border-gray-200 p-4">
          <h2 className="text-sm font-bold text-gray-900 mb-1">Comment</h2>
          <p className="text-sm text-gray-700">{check.comment}</p>
        </section>
      )}

      {check.latitude != null && (
        <a
          href={`https://www.google.com/maps?q=${check.latitude},${check.longitude}`}
          target="_blank"
          rel="noreferrer"
          className="block text-center text-sm font-semibold text-blue-600"
        >
          Where the check was done (map)
        </a>
      )}

      {profile?.role === 'admin' && (
        <button type="button" onClick={() => setConfirming(true)} className="w-full flex items-center justify-center gap-2 rounded-xl border border-red-200 bg-white py-2.5 text-sm font-semibold text-red-600">
          <Trash2 size={15} /> Delete this check
        </button>
      )}

      {confirming && (
        <ConfirmDialog
          title="Delete this check?"
          message="Only do this for a check saved by mistake. It can't be undone."
          confirmLabel="Delete"
          busy={busy}
          onConfirm={remove}
          onCancel={() => setConfirming(false)}
        />
      )}
    </div>
  )
}
