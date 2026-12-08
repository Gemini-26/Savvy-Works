import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, Check } from 'lucide-react'
import SignaturePad from '../../../../shared/components/SignaturePad'
import { todayIso } from '../../vehicleChecklist'
import { ANNEXURE_TEXT, buildToolCheckItems, groupByList, isCounted } from '../../toolCheck'
import { fetchPersonTools, fetchPersonVehicles, fetchLastSerials, createToolCheck } from '../../services/toolCheckService'

// The admin counts the tools in one person's Tools list(s) and signs as
// "Checked by". The person then signs the annexure here and now, or later
// on their phone.
export default function ToolCheckForm({ person, onBack, onSaved, onOpenTools }) {
  const [tools, setTools] = useState([])
  const [vehicles, setVehicles] = useState([])
  const [vehicleId, setVehicleId] = useState('')
  const [loading, setLoading] = useState(true)
  const [checkDate, setCheckDate] = useState(todayIso())
  const [answers, setAnswers] = useState({})
  const [openExtra, setOpenExtra] = useState({})
  const [adminSignature, setAdminSignature] = useState(null)
  const [signsNow, setSignsNow] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [missing, setMissing] = useState(new Set())

  useEffect(() => {
    let live = true
    Promise.all([fetchPersonTools(person.id), fetchPersonVehicles(person.id), fetchLastSerials(person.id)])
      .then(([t, v, serials]) => {
        if (!live) return
        setTools(t)
        setVehicles(v)
        setVehicleId(v[0]?.id || '')
        const start = {}
        for (const tool of t) {
          const serial = serials[tool.key] || serials[`asset:${tool.asset_id}`] || tool.serial_number || ''
          if (serial) start[tool.key] = { serial }
        }
        setAnswers(start)
      })
      .catch(err => live && setError(err.message || 'Could not load the tools'))
      .finally(() => live && setLoading(false))
    return () => { live = false }
  }, [person.id])

  const counted = tools.filter(t => isCounted(answers[t.key])).length
  const short = useMemo(() => tools.filter(t => isCounted(answers[t.key]) && Number(answers[t.key].actual) < t.expected_qty), [tools, answers])
  const groups = useMemo(() => groupByList(tools), [tools])
  const firstName = person.full_name?.split(' ')[0] || 'They'

  function setAnswer(key, patch) {
    setAnswers(a => ({ ...a, [key]: { ...a[key], ...patch } }))
    if (missing.has(key)) setMissing(m => { const n = new Set(m); n.delete(key); return n })
  }

  function markRestPresent() {
    setAnswers(a => {
      const next = { ...a }
      for (const t of tools) if (!isCounted(next[t.key])) next[t.key] = { ...next[t.key], actual: t.expected_qty }
      return next
    })
    setMissing(new Set())
  }

  async function save() {
    setError(null)
    const notDone = tools.filter(t => !isCounted(answers[t.key])).map(t => t.key)
    if (notDone.length) {
      setMissing(new Set(notDone))
      setError(`${notDone.length} tool${notDone.length === 1 ? ' still needs' : 's still need'} a count — they're marked in red.`)
      document.getElementById(`tool-${notDone[0]}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      return
    }
    if (!checkDate || checkDate > todayIso()) { setError('Choose the date of the check (not in the future).'); return }
    if (!adminSignature) { setError('Sign as "Checked by" before saving.'); return }

    setSaving(true)
    try {
      const saved = await createToolCheck({
        person,
        vehicle: vehicles.find(v => v.id === vehicleId) || null,
        checkDate, adminSignature,
        items: buildToolCheckItems(tools, answers),
        annexureText: ANNEXURE_TEXT,
        notify: !signsNow,
      })
      onSaved(saved, { signNow: signsNow })
    } catch (err) {
      setError(err.message || 'Could not save the check.')
    } finally {
      setSaving(false)
    }
  }

  const input = 'w-full px-2.5 py-1.5 text-sm rounded-lg border border-gray-200'

  return (
    <div className="space-y-4">
      <button onClick={onBack} className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700">
        <ArrowLeft size={16} /> Back
      </button>

      <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
        <div>
          <p className="text-base font-bold text-gray-900">New tool check · {person.full_name}</p>
          <p className="text-xs text-gray-500">Count the tools on {firstName}'s Tools list. Anything below the expected number is marked short.</p>
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          <label className="block">
            <span className="text-xs font-medium text-gray-500">Date of check</span>
            <input type="date" value={checkDate} max={todayIso()} onChange={e => setCheckDate(e.target.value)}
              className="mt-1 w-full px-3 py-2 text-sm rounded-lg border border-gray-200" />
          </label>
          <label className="block">
            <span className="text-xs font-medium text-gray-500">Vehicle</span>
            <select value={vehicleId} onChange={e => setVehicleId(e.target.value)}
              className="mt-1 w-full px-3 py-2 text-sm rounded-lg border border-gray-200">
              <option value="">— No vehicle —</option>
              {vehicles.map(v => <option key={v.id} value={v.id}>{v.registration}{v.vehicle_code ? ` · ${v.vehicle_code}` : ''}</option>)}
            </select>
          </label>
        </div>
        {tools.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className={`text-xs font-medium px-2.5 py-1 rounded-full ${counted === tools.length ? 'bg-green-50 text-green-700' : 'bg-gray-100 text-gray-600'}`}>
              Counted {counted}/{tools.length}
            </span>
            {short.length > 0 && <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-red-50 text-red-700">{short.length} short</span>}
          </div>
        )}
      </div>

      {loading ? <p className="text-sm text-gray-400">Loading {firstName}'s tools…</p> : tools.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-2">
          <p className="text-sm text-gray-600">{person.full_name} has no tools on a Tools list yet. Add their tools under the Tools tab first.</p>
          {onOpenTools && <button onClick={onOpenTools} className="text-sm font-semibold text-blue-600 hover:text-blue-700">Go to the Tools tab</button>}
        </div>
      ) : groups.map((group, gi) => (
        <div key={group.title || 'tools'} className="bg-white rounded-xl border border-gray-200">
          <div className="px-4 pt-3 pb-2 flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide">{group.title || 'All tools'}</p>
            {gi === 0 && (
              <button type="button" onClick={markRestPresent} className="text-xs font-medium text-blue-600 hover:text-blue-700">Mark the rest all there</button>
            )}
          </div>
          <div className="hidden sm:flex px-4 pb-1 text-[11px] font-semibold text-gray-400 uppercase tracking-wide gap-3">
            <span className="flex-1">Product name</span><span className="w-14 text-center">Expected</span><span className="w-[7.5rem] text-center">Actual</span>
          </div>
          <div className="divide-y divide-gray-100">
            {group.items.map(t => {
              const a = answers[t.key] || {}
              const done = isCounted(a)
              const isShort = done && Number(a.actual) < t.expected_qty
              const isMissing = missing.has(t.key)
              const showExtra = openExtra[t.key] || a.note || isShort
              return (
                <div key={t.key} id={`tool-${t.key}`} className={`px-4 py-2.5 ${isMissing ? 'bg-red-50' : isShort ? 'bg-red-50/60' : ''}`}>
                  <div className="flex items-center gap-3">
                    <span className={`flex-1 min-w-0 text-sm ${isMissing ? 'text-red-700 font-medium' : 'text-gray-800'}`}>
                      {t.name}
                      {a.serial && !showExtra && <span className="block text-xs text-gray-400">S/N {a.serial}</span>}
                    </span>
                    <span className="w-14 text-center text-sm text-gray-500 tabular-nums" title="Expected">
                      <span className="sm:hidden text-xs">Exp </span>{t.expected_qty}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <input type="number" inputMode="numeric" min="0" value={a.actual ?? ''} aria-label={`Actual count of ${t.name}`}
                        onChange={e => setAnswer(t.key, { actual: e.target.value })}
                        className={`w-16 px-2 py-1.5 text-sm text-center rounded-lg border tabular-nums ${isShort ? 'border-red-300 text-red-700 font-semibold' : 'border-gray-200'}`} />
                      <button type="button" title="All there" onClick={() => setAnswer(t.key, { actual: t.expected_qty })}
                        aria-pressed={done && !isShort}
                        className={`p-1.5 rounded-lg border ${done && !isShort ? 'bg-green-600 border-green-600 text-white' : 'border-gray-200 text-gray-500'}`}>
                        <Check size={15} />
                      </button>
                    </div>
                  </div>
                  {isShort && <p className="text-xs font-medium text-red-700 mt-1">Short by {t.expected_qty - Number(a.actual)}</p>}
                  {showExtra ? (
                    <div className="mt-2 grid sm:grid-cols-2 gap-2">
                      <input value={a.serial || ''} onChange={e => setAnswer(t.key, { serial: e.target.value })} placeholder="Serial number" className={input} />
                      <input value={a.note || ''} onChange={e => setAnswer(t.key, { note: e.target.value })}
                        placeholder={isShort ? 'Notes — what happened to it?' : 'Notes'} className={input} />
                    </div>
                  ) : (
                    <button type="button" onClick={() => setOpenExtra(o => ({ ...o, [t.key]: true }))}
                      className="mt-1 text-xs text-gray-400 hover:text-blue-600">+ Serial number / notes</button>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      ))}

      {tools.length > 0 && (
        <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-4">
          <div className="space-y-2">
            <p className="text-sm font-bold text-gray-900">Checked by — your signature</p>
            <SignaturePad onChange={setAdminSignature} />
          </div>

          <div className="space-y-2 pt-3 border-t border-gray-100">
            <p className="text-sm font-bold text-gray-900">Annexure — {person.full_name} signs</p>
            <div className="flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-2">
                <input type="radio" checked={signsNow} onChange={() => setSignsNow(true)} /> Sign here now, after saving
              </label>
              <label className="flex items-center gap-2">
                <input type="radio" checked={!signsNow} onChange={() => setSignsNow(false)} /> Sign later on their phone
              </label>
            </div>
            <p className="text-xs text-gray-500">
              {signsNow
                ? `After you save, hand the screen to ${firstName}: they read the annexure, add any comments and sign.`
                : `${firstName} gets a notification and signs from Tools & Vehicle › Tool check.`}
            </p>
          </div>
        </div>
      )}

      {error && <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg">{error}</div>}

      {tools.length > 0 && (
        <div className="flex justify-end gap-2 pb-6">
          <button onClick={onBack} className="px-4 py-2 rounded-lg text-sm font-medium border border-gray-200 text-gray-600">Cancel</button>
          <button disabled={saving} onClick={save} className="px-5 py-2 rounded-lg text-sm font-semibold bg-blue-600 text-white disabled:opacity-50">
            {saving ? 'Saving…' : 'Save tool check'}
          </button>
        </div>
      )}
    </div>
  )
}
