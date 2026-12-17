import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Copy } from 'lucide-react'
import { fetchTrailer, createInspection, currentPosition } from '../services/fleetService'
import { RATINGS, trailerName, describeLocation, trailerIds, formatDay, checklistParts } from '../fleet'
import useChecklist from '../useChecklist'
import { PrimaryButton, Loading, ErrorNote, inputCls } from '../components/ui'
import { HOLDINGS } from '../../../shared/division'

function Choice({ options, value, onChange }) {
  return (
    <div className="flex gap-1.5">
      {options.map(o => {
        const on = value === o.value
        const bad = o.value === false || o.value === 'poor'
        return (
          <button
            key={String(o.value)}
            type="button"
            onClick={() => onChange(o.value)}
            className="min-w-[52px] flex-1 rounded-lg px-2 py-2 text-xs font-bold border transition-colors"
            style={on
              ? bad
                ? { background: HOLDINGS.black, borderColor: HOLDINGS.black, color: '#ffffff' }
                : { background: HOLDINGS.blue, borderColor: HOLDINGS.blue, color: '#ffffff' }
              : { background: '#ffffff', borderColor: '#d4d4d4', color: '#525252' }}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

const YES_NO = [{ value: true, label: 'Yes' }, { value: false, label: 'No' }]

// The weekly trailer check, on the phone. The questions come from the
// checklist the Holdings Admin keeps (Checklist screen).
// Who, when and where are stamped by the database (and the phone's GPS).
export default function HoldingsInspectionPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [trailer, setTrailer] = useState(null)
  const [present, setPresent] = useState({})
  const [condition, setCondition] = useState({})
  const [comment, setComment] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const checklist = useChecklist()
  const { present: PRESENT_ITEMS, condition: CONDITION_ITEMS } = checklistParts(checklist.items)

  useEffect(() => {
    fetchTrailer(id).then(setTrailer).catch(err => setError(err.message || 'Could not load the trailer.'))
  }, [id])

  const missingPresent = PRESENT_ITEMS.filter(i => present[i.key] === undefined)
  const missingCondition = CONDITION_ITEMS.filter(i => condition[i.key] === undefined)
  const answered = PRESENT_ITEMS.length + CONDITION_ITEMS.length - missingPresent.length - missingCondition.length
  const total = PRESENT_ITEMS.length + CONDITION_ITEMS.length

  // Start from the last check's answers (then change what's different).
  // Only items still on the checklist are copied.
  function copyLast() {
    const only = (answers, items) => Object.fromEntries(items.filter(i => answers?.[i.key] !== undefined).map(i => [i.key, answers[i.key]]))
    setPresent(only(trailer.last_present, PRESENT_ITEMS))
    setCondition(only(trailer.last_condition, CONDITION_ITEMS))
  }

  async function save() {
    if (missingPresent.length || missingCondition.length) {
      setError(`Answer every question first (${total - answered} left).`)
      return
    }
    setSaving(true)
    setError('')
    try {
      const where = await currentPosition()
      // Save only the answers to questions on today's checklist.
      const keep = (answers, items) => Object.fromEntries(items.map(i => [i.key, answers[i.key]]))
      await createInspection({ trailer_id: id, present: keep(present, PRESENT_ITEMS), condition: keep(condition, CONDITION_ITEMS), comment, ...(where || {}) })
      navigate(`/trailers/${id}`, { replace: true, state: { notice: 'Check saved. Thank you!' } })
    } catch (err) {
      setError(err.message || 'Could not save the check.')
      setSaving(false)
    }
  }

  if (!trailer || !checklist.loaded) return error ? <div className="p-4"><ErrorNote>{error}</ErrorNote></div> : <Loading />

  const hasLast = trailer.last_present && Object.keys(trailer.last_present).length > 0

  return (
    <div className="p-4 space-y-4">
      <button type="button" onClick={() => navigate(-1)} className="flex items-center gap-1 text-sm font-semibold text-gray-600">
        <ArrowLeft size={16} /> Back
      </button>

      <section className="rounded-2xl p-4" style={{ background: HOLDINGS.black }}>
        <p className="text-[11px] font-bold uppercase tracking-widest" style={{ color: HOLDINGS.blue }}>Weekly check</p>
        <h1 className="text-lg font-bold" style={{ color: '#ffffff' }}>{trailerName(trailer)}</h1>
        <p className="text-xs" style={{ color: 'rgba(255,255,255,0.65)' }}>{describeLocation(trailer.location)} · {trailerIds(trailer)}</p>
      </section>

      {hasLast && (
        <button type="button" onClick={copyLast} className="w-full flex items-center justify-center gap-2 rounded-xl border border-gray-300 bg-white py-2.5 text-sm font-semibold text-gray-800">
          <Copy size={15} /> Start from last check ({formatDay(trailer.last_inspected_on)})
        </button>
      )}

      <section className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
        <h2 className="px-4 pt-4 pb-1 text-sm font-bold text-gray-900">Is it there?</h2>
        <div className="divide-y divide-gray-100">
          {PRESENT_ITEMS.map(item => (
            <div key={item.key} className="flex items-center gap-3 px-4 py-2.5">
              <span className="flex-1 text-sm text-gray-800">{item.label}</span>
              <div className="w-32">
                <Choice options={YES_NO} value={present[item.key]} onChange={v => setPresent(p => ({ ...p, [item.key]: v }))} />
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
        <h2 className="px-4 pt-4 pb-1 text-sm font-bold text-gray-900">What condition is it in?</h2>
        <div className="divide-y divide-gray-100">
          {CONDITION_ITEMS.map(item => (
            <div key={item.key} className="px-4 py-2.5 space-y-1.5">
              <span className="block text-sm text-gray-800">{item.label}</span>
              <Choice options={RATINGS} value={condition[item.key]} onChange={v => setCondition(c => ({ ...c, [item.key]: v }))} />
            </div>
          ))}
        </div>
      </section>

      <section className="bg-white rounded-2xl border border-gray-200 p-4 space-y-2">
        <h2 className="text-sm font-bold text-gray-900">Comment</h2>
        <textarea
          value={comment}
          onChange={e => setComment(e.target.value)}
          rows={3}
          className={inputCls}
          placeholder="What needs fixing? e.g. no arrow, one tyre flat, frame bent"
        />
      </section>

      <ErrorNote>{error}</ErrorNote>

      {/* Stays in view while scrolling; the layout says how tall its bottom bar is. */}
      <div className="sticky z-10 pt-2" style={{ bottom: 'calc(var(--holdings-bottom, 72px) + env(safe-area-inset-bottom))' }}>
        <PrimaryButton className="w-full shadow-lg" disabled={saving} onClick={save}>
          {saving ? 'Saving…' : answered === total ? 'Save check' : `Save check (${answered}/${total} answered)`}
        </PrimaryButton>
      </div>
    </div>
  )
}
