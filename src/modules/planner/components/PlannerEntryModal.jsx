import { useState } from 'react'
import { useProfiles } from '../../../shared/hooks/useProfiles'
import { plannerPeople } from '../plannerPeople'
import { toDateStr } from '../../../shared/utils/formatDate'
import { createPlannerEntry, updatePlannerEntry, deletePlannerEntry, isAllDay } from '../services/plannerEntryService'

const REASONS = ['Annual leave', 'Sick leave', 'Family responsibility leave', 'Unpaid leave', 'Public holiday', 'Other']

const inputCls = 'w-full px-3 py-2 text-sm rounded border border-gray-300 focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white'

const timeOf = iso => new Date(iso).toTimeString().slice(0, 5)

// Local date + time to an instant (see toISO in AppointmentModal).
function toISO(dateStr, timeStr) {
  const [y, m, d] = dateStr.split('-').map(Number)
  const [hh, mm]  = timeStr.split(':').map(Number)
  return new Date(y, m - 1, d, hh, mm).toISOString()
}

function Field({ label, required, children }) {
  return (
    <label className="block">
      <span className="block text-xs font-medium text-gray-500 mb-1">
        {label}{required && <span className="text-red-500 ml-0.5">*</span>}
      </span>
      {children}
    </label>
  )
}

// Add or edit a task / time off. New: pass `kind` and the preset* values.
// Edit: pass `entry`.
export default function PlannerEntryModal({ entry = null, kind, presetPersonId, presetDate, presetStart, presetEnd, onClose, onSaved }) {
  const isEdit = !!entry
  const isTask = (entry?.kind || kind) === 'task'
  const { profiles } = useProfiles()
  // Someone who left the planner since still shows on their own entry.
  const people = profiles.filter(p => p.id === entry?.profile_id || plannerPeople([p]).length > 0)

  const [form, setForm] = useState(() => ({
    profile_id: entry?.profile_id || presetPersonId || '',
    title:      entry?.title || (isTask ? '' : REASONS[0]),
    notes:      entry?.notes || '',
    date:       entry ? toDateStr(entry.start_at) : presetDate,
    end_date:   entry ? toDateStr(entry.end_at) : presetDate,
    all_day:    entry ? isAllDay(entry) : !isTask,
    start_time: entry && !isAllDay(entry) ? timeOf(entry.start_at) : presetStart || '08:00',
    end_time:   entry && !isAllDay(entry) ? timeOf(entry.end_at) : presetEnd || '17:00',
    is_done:    entry?.is_done || false,
  }))
  const [busy,  setBusy]  = useState(false)
  const [error, setError] = useState(null)
  const [confirmDelete, setConfirmDelete] = useState(false)

  function set(field, value) {
    setForm(prev => {
      const next = { ...prev, [field]: value }
      // Moving the first day past the last one takes the last one along.
      if (field === 'date' && next.end_date < value) next.end_date = value
      return next
    })
  }

  async function run(action) {
    setBusy(true)
    setError(null)
    try {
      await action()
      onSaved()
      onClose()
    } catch (err) {
      setError(err.message || 'Something went wrong. Please try again.')
      setBusy(false)
    }
  }

  function handleSave(e) {
    e.preventDefault()
    if (!form.title.trim()) return setError('Type what the task is.')
    const allDay   = !isTask && form.all_day
    const start_at = toISO(form.date, allDay ? '00:00' : form.start_time)
    const end_at   = toISO(isTask ? form.date : form.end_date, allDay ? '23:59' : form.end_time)
    if (new Date(end_at) <= new Date(start_at)) return setError('The end must be after the start.')

    const row = {
      profile_id: form.profile_id,
      title:      form.title.trim(),
      notes:      form.notes.trim() || null,
      start_at,
      end_at,
      is_done:    isTask && form.is_done,
    }
    const person = people.find(p => p.id === form.profile_id)
    run(() => isEdit
      ? updatePlannerEntry(entry, row, person)
      : createPlannerEntry({ ...row, kind }, person))
  }

  const name = isTask ? 'Task' : 'Time Off'
  const reasons = REASONS.includes(form.title) ? REASONS : [form.title, ...REASONS]

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div role="dialog" aria-modal="true" aria-label={`${isEdit ? 'Edit' : 'New'} ${name}`}
        className="bg-white rounded-xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
          <h2 className="text-base font-bold text-gray-900">{isEdit ? 'Edit' : 'New'} {name}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="text-gray-400 hover:text-gray-600 text-xl leading-none">×</button>
        </div>

        <form onSubmit={handleSave} className="px-6 py-5 space-y-4">
          {error && (
            <div role="alert" className="bg-red-50 border border-red-200 text-red-700 text-sm px-3 py-2 rounded">{error}</div>
          )}

          <Field label="Person" required>
            <select required value={form.profile_id} onChange={e => set('profile_id', e.target.value)} className={inputCls}>
              <option value="">Choose a person</option>
              {people.map(p => <option key={p.id} value={p.id}>{p.full_name}</option>)}
            </select>
          </Field>

          {isTask ? (
            <Field label="Task" required>
              <input required autoFocus maxLength={200} value={form.title} onChange={e => set('title', e.target.value)}
                placeholder="e.g. Collect parts from the supplier" className={inputCls} />
            </Field>
          ) : (
            <Field label="Reason" required>
              <select value={form.title} onChange={e => set('title', e.target.value)} className={inputCls}>
                {reasons.map(r => <option key={r}>{r}</option>)}
              </select>
            </Field>
          )}

          {!isTask && (
            <label className="flex items-center gap-2 text-sm text-gray-700">
              <input type="checkbox" checked={form.all_day} onChange={e => set('all_day', e.target.checked)}
                className="w-4 h-4 rounded border-gray-300" />
              Whole day
            </label>
          )}

          <div className="grid grid-cols-2 gap-3">
            <Field label={isTask ? 'Date' : 'First day'} required>
              <input required type="date" value={form.date} onChange={e => set('date', e.target.value)} className={inputCls} />
            </Field>
            {isTask ? <div /> : (
              <Field label="Last day" required>
                <input required type="date" min={form.date} value={form.end_date} onChange={e => set('end_date', e.target.value)} className={inputCls} />
              </Field>
            )}
            {(isTask || !form.all_day) && (
              <>
                <Field label="Start time" required>
                  <input required type="time" value={form.start_time} onChange={e => set('start_time', e.target.value)} className={inputCls} />
                </Field>
                <Field label="End time" required>
                  <input required type="time" value={form.end_time} onChange={e => set('end_time', e.target.value)} className={inputCls} />
                </Field>
              </>
            )}
          </div>

          <Field label="Notes">
            <textarea rows={3} value={form.notes} onChange={e => set('notes', e.target.value)} className={`${inputCls} resize-none`} />
          </Field>

          {isTask && isEdit && (
            <label className="flex items-center gap-2 text-sm text-gray-700">
              <input type="checkbox" checked={form.is_done} onChange={e => set('is_done', e.target.checked)}
                className="w-4 h-4 rounded border-gray-300" />
              Done
            </label>
          )}

          <div className="flex gap-3 pt-2">
            <button type="submit" disabled={busy}
              className="flex-1 bg-blue-600 text-white py-2 rounded text-sm font-semibold hover:bg-blue-700 disabled:opacity-50 transition-colors">
              {busy ? 'Saving…' : isEdit ? 'Save Changes' : `Add ${name}`}
            </button>
            <button type="button" onClick={onClose}
              className="px-4 py-2 rounded text-sm font-medium border border-gray-300 text-gray-600 hover:bg-gray-50 transition-colors">
              Cancel
            </button>
            {isEdit && (
              <button type="button" disabled={busy}
                onClick={() => confirmDelete ? run(() => deletePlannerEntry(entry.id)) : setConfirmDelete(true)}
                className="px-4 py-2 rounded text-sm font-medium bg-red-50 text-red-600 hover:bg-red-100 disabled:opacity-50 transition-colors">
                {confirmDelete ? 'Yes, delete' : 'Delete'}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  )
}
