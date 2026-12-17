import { useEffect, useState } from 'react'
import { ArrowDown } from 'lucide-react'
import { fetchClients, moveTrailer, resolveClientChoice } from '../services/fleetService'
import { STATUSES } from '../fleet'
import { Sheet, Field, inputCls, PrimaryButton, ErrorNote } from './ui'
import TrailerClientFields from './TrailerClientFields'

// Move a trailer: to a client's site, back to the property ("40"), the
// impound or the workshop. The driver says where it was moved FROM (filled
// in from the register, change it if the register was wrong) and TO.
// Drivers and managers can both do this; the database logs every move.
export default function MoveTrailerSheet({ trailer, onClose, onMoved }) {
  const [clients, setClients] = useState([])
  const [form, setForm] = useState({
    status: trailer.status || 'deployed',
    client_id: trailer.client_id || '',
    label: trailer.label || '',
    moved_from: trailer.location || '',
    moved_to: '',
    new_client_name: '',
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => { fetchClients().then(setClients).catch(() => {}) }, [])

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))

  function pickStatus(status) {
    setForm(f => ({
      ...f,
      status,
      // Back at the property: no client, and the usual "40" site.
      ...(status === 'vacant' ? { client_id: '', label: '', moved_to: f.moved_to.trim() ? f.moved_to : '40' } : {}),
    }))
  }

  async function save() {
    if (form.status === 'deployed' && !form.label.trim() && !form.client_id) {
      setError('Say which client the trailer is with.')
      return
    }
    if (!form.moved_from.trim()) {
      setError('Say where the trailer was moved from.')
      return
    }
    if (!form.moved_to.trim()) {
      setError('Say where the trailer was moved to.')
      return
    }
    setSaving(true)
    setError('')
    try {
      const client_id = form.status === 'vacant' ? null : await resolveClientChoice(form)
      await moveTrailer(trailer.id, {
        status: form.status,
        client_id,
        label: form.label.trim() || null,
        moved_from: form.moved_from.trim(),
        moved_to: form.moved_to.trim(),
      })
      onMoved?.()
    } catch (err) {
      setError(err.message || 'Could not move the trailer.')
      setSaving(false)
    }
  }

  return (
    <Sheet
      title="Move trailer"
      onClose={onClose}
      footer={<PrimaryButton className="w-full" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save move'}</PrimaryButton>}
    >
      <Field label="Where is it now?">
        <div className="grid grid-cols-2 gap-2">
          {Object.entries(STATUSES).map(([id, s]) => (
            <button
              key={id}
              type="button"
              onClick={() => pickStatus(id)}
              className={`rounded-xl border px-3 py-2.5 text-sm font-semibold ${form.status === id ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-gray-200 text-gray-700'}`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </Field>

      {form.status === 'deployed' && (
        <>
          <TrailerClientFields
            clients={clients}
            value={form}
            onChange={patch => setForm(f => ({ ...f, ...patch }))}
            labelHint='As you call it, e.g. "CLIENT NAME 1". The client is the name without its number.'
          />
        </>
      )}

      <div className="rounded-xl border border-gray-200 bg-gray-50 p-3 space-y-3">
        <Field label="Moved from" hint="Where you picked it up. Filled in from the register: change it if it was somewhere else.">
          <input value={form.moved_from} onChange={e => set('moved_from', e.target.value)} className={inputCls} placeholder="e.g. Main Rd" />
        </Field>
        <div className="flex justify-center text-gray-400" aria-hidden="true"><ArrowDown size={18} /></div>
        <Field label="Moved to" hint='Road or site where it is now. "40" is the Savvy property.'>
          <input value={form.moved_to} onChange={e => set('moved_to', e.target.value)} className={inputCls} placeholder="e.g. Witkoppen Rd" />
        </Field>
      </div>

      <ErrorNote>{error}</ErrorNote>
    </Sheet>
  )
}
