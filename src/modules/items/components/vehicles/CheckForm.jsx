import { useMemo, useState } from 'react'
import { ArrowLeft, Check, X } from 'lucide-react'
import SignaturePad from '../../../../shared/components/SignaturePad'
import { VEHICLE_CHECKLIST, buildCheckItems, isAnswered, todayIso } from '../../vehicleChecklist'
import { createVehicleCheck } from '../../services/vehicleService'

// The admin fills in the weekly checklist for one vehicle and signs it.
// The driver signs as witness here and now, or later on their own phone.
export default function CheckForm({ vehicle, drivers, onBack, onSaved }) {
  const [checkDate, setCheckDate] = useState(todayIso())
  const [driverId, setDriverId] = useState(vehicle.driver_id || '')
  const [answers, setAnswers] = useState({})
  const [openNotes, setOpenNotes] = useState({})
  const [adminSignature, setAdminSignature] = useState(null)
  const [driverSignsNow, setDriverSignsNow] = useState(true)
  const [driverSignature, setDriverSignature] = useState(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [missing, setMissing] = useState(new Set())

  const progress = useMemo(() => VEHICLE_CHECKLIST.map(s => ({
    key: s.key, title: s.title, total: s.items.length,
    done: s.items.filter(i => isAnswered(i, answers[i.key])).length,
    issues: s.items.filter(i => answers[i.key]?.ok === false).length,
  })), [answers])

  const driverName = drivers.find(d => d.id === driverId)?.full_name

  function setAnswer(key, patch) {
    setAnswers(a => ({ ...a, [key]: { ...a[key], ...patch } }))
    if (missing.has(key)) setMissing(m => { const n = new Set(m); n.delete(key); return n })
    if (patch.ok === false) setOpenNotes(o => ({ ...o, [key]: true }))
  }

  function allYes(section) {
    setAnswers(a => {
      const next = { ...a }
      for (const i of section.items) if (i.kind === 'yes_no' && next[i.key]?.ok == null) next[i.key] = { ...next[i.key], ok: true }
      return next
    })
    setMissing(m => { const n = new Set(m); section.items.forEach(i => i.kind === 'yes_no' && n.delete(i.key)); return n })
  }

  async function save() {
    setError(null)
    const notDone = VEHICLE_CHECKLIST.flatMap(s => s.items).filter(i => !isAnswered(i, answers[i.key])).map(i => i.key)
    if (notDone.length) {
      setMissing(new Set(notDone))
      setError(`${notDone.length} item${notDone.length === 1 ? ' still needs' : 's still need'} an answer — they're marked in red.`)
      document.getElementById(`item-${notDone[0]}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      return
    }
    if (!checkDate || checkDate > todayIso()) { setError('Choose the date of the check (not in the future).'); return }
    if (!adminSignature) { setError('Sign the check before saving.'); return }
    if (driverId && driverSignsNow && !driverSignature) { setError(`${driverName || 'The driver'} must sign as witness, or choose "Sign later on their phone".`); return }

    setSaving(true)
    try {
      const saved = await createVehicleCheck({
        vehicle, checkDate, items: buildCheckItems(answers), driverId: driverId || null,
        adminSignature, driverSignature: driverId && driverSignsNow ? driverSignature : null,
      })
      onSaved(saved)
    } catch (err) {
      setError(err.message || 'Could not save the check.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-4">
      <button onClick={onBack} className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700">
        <ArrowLeft size={16} /> Back
      </button>

      <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
        <div>
          <p className="text-base font-bold text-gray-900">New check · {vehicle.registration}{vehicle.vehicle_code ? ` · ${vehicle.vehicle_code}` : ''}</p>
          <p className="text-xs text-gray-500">{vehicle.name !== vehicle.registration ? vehicle.name : 'Weekly vehicle checklist'}</p>
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          <label className="block">
            <span className="text-xs font-medium text-gray-500">Date of check</span>
            <input type="date" value={checkDate} max={todayIso()} onChange={e => setCheckDate(e.target.value)}
              className="mt-1 w-full px-3 py-2 text-sm rounded-lg border border-gray-200" />
          </label>
          <label className="block">
            <span className="text-xs font-medium text-gray-500">Driver</span>
            <select value={driverId} onChange={e => { setDriverId(e.target.value); setDriverSignature(null) }}
              className="mt-1 w-full px-3 py-2 text-sm rounded-lg border border-gray-200">
              <option value="">— No driver —</option>
              {drivers.map(d => <option key={d.id} value={d.id}>{d.full_name}</option>)}
            </select>
          </label>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {progress.map(p => (
            <button key={p.key} type="button" onClick={() => document.getElementById(`section-${p.key}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
              className={`text-xs font-medium px-2.5 py-1 rounded-full ${p.done === p.total ? (p.issues ? 'bg-red-50 text-red-700' : 'bg-green-50 text-green-700') : 'bg-gray-100 text-gray-600'}`}>
              {p.title} {p.done}/{p.total}{p.issues ? ` · ${p.issues} issue${p.issues === 1 ? '' : 's'}` : ''}
            </button>
          ))}
        </div>
      </div>

      {VEHICLE_CHECKLIST.map(section => (
        <div key={section.key} id={`section-${section.key}`} className="bg-white rounded-xl border border-gray-200 scroll-mt-4">
          <div className="px-4 pt-3 pb-2 flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide">{section.title}</p>
            <button type="button" onClick={() => allYes(section)} className="text-xs font-medium text-blue-600 hover:text-blue-700">
              Mark the rest Yes
            </button>
          </div>
          <div className="divide-y divide-gray-100">
            {section.items.map(item => {
              const a = answers[item.key] || {}
              const isMissing = missing.has(item.key)
              return (
                <div key={item.key} id={`item-${item.key}`} className={`px-4 py-2.5 ${isMissing ? 'bg-red-50' : ''}`}>
                  <div className="flex items-center gap-3">
                    <span className={`flex-1 min-w-0 text-sm ${isMissing ? 'text-red-700 font-medium' : 'text-gray-800'}`}>{item.label}</span>
                    {item.kind === 'number' ? (
                      <div className="flex items-center gap-1.5">
                        <input type="number" inputMode="decimal" min="0" step={item.step} value={a.value ?? ''}
                          onChange={e => setAnswer(item.key, { value: e.target.value })}
                          className="w-28 px-2 py-1.5 text-sm text-right rounded-lg border border-gray-200 tabular-nums" />
                        <span className="text-xs text-gray-500 w-6">{item.unit}</span>
                      </div>
                    ) : (
                      <div className="flex gap-1.5">
                        <button type="button" onClick={() => setAnswer(item.key, { ok: true })} aria-pressed={a.ok === true}
                          className={`flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg border ${a.ok === true ? 'bg-green-600 border-green-600 text-white' : 'border-gray-200 text-gray-600'}`}>
                          <Check size={13} /> Yes
                        </button>
                        <button type="button" onClick={() => setAnswer(item.key, { ok: false })} aria-pressed={a.ok === false}
                          className={`flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg border ${a.ok === false ? 'bg-red-600 border-red-600 text-white' : 'border-gray-200 text-gray-600'}`}>
                          <X size={13} /> No
                        </button>
                      </div>
                    )}
                  </div>
                  {openNotes[item.key] || a.note ? (
                    <input value={a.note || ''} onChange={e => setAnswer(item.key, { note: e.target.value })}
                      placeholder={a.ok === false ? 'What is wrong?' : 'Note'}
                      className="mt-2 w-full px-3 py-1.5 text-sm rounded-lg border border-gray-200" />
                  ) : (
                    <button type="button" onClick={() => setOpenNotes(o => ({ ...o, [item.key]: true }))}
                      className="mt-1 text-xs text-gray-400 hover:text-blue-600">+ Note</button>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      ))}

      <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-4">
        <div className="space-y-2">
          <p className="text-sm font-bold text-gray-900">Checked by — your signature</p>
          <SignaturePad onChange={setAdminSignature} />
        </div>

        {driverId ? (
          <div className="space-y-2 pt-3 border-t border-gray-100">
            <p className="text-sm font-bold text-gray-900">Driver signs as witness — {driverName}</p>
            <div className="flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-2">
                <input type="radio" checked={driverSignsNow} onChange={() => { setDriverSignsNow(true); setDriverSignature(null) }} /> Sign here now
              </label>
              <label className="flex items-center gap-2">
                <input type="radio" checked={!driverSignsNow} onChange={() => setDriverSignsNow(false)} /> Sign later on their phone
              </label>
            </div>
            {driverSignsNow ? (
              <SignaturePad key={driverId} onChange={setDriverSignature} />
            ) : (
              <p className="text-xs text-gray-500">{driverName} gets a notification and signs from Profile › My Vehicle.</p>
            )}
          </div>
        ) : (
          <p className="text-xs text-gray-500 pt-3 border-t border-gray-100">No driver chosen, so nobody signs as witness.</p>
        )}
      </div>

      {error && <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg">{error}</div>}

      <div className="flex justify-end gap-2 pb-6">
        <button onClick={onBack} className="px-4 py-2 rounded-lg text-sm font-medium border border-gray-200 text-gray-600">Cancel</button>
        <button disabled={saving} onClick={save} className="px-5 py-2 rounded-lg text-sm font-semibold bg-blue-600 text-white disabled:opacity-50">
          {saving ? 'Saving…' : 'Save check'}
        </button>
      </div>
    </div>
  )
}
