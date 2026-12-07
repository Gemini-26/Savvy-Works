import { useEffect, useState } from 'react'
import { fetchClients, moveTrailer } from '../services/fleetService'
import { STATUSES } from '../fleet'
import { Sheet, Field, inputCls, PrimaryButton, ErrorNote } from './ui'

// Move a trailer: to a client's site, back to the property ("40"), the
// impound or the workshop. Drivers and managers can both do this; the
// database logs every move.
export default function MoveTrailerSheet({ trailer, onClose, onMoved }) {
  const [clients, setClients] = useState([])
  const [form, setForm] = useState({
    status: trailer.status || 'deployed',
    client_id: trailer.client_id || '',
    label: trailer.label || '',
    location: trailer.location || '',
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
      ...(status === 'vacant' ? { client_id: '', label: '', location: f.location && f.location !== trailer.location ? f.location : '40' } : {}),
    }))
  }

  function pickClient(id) {
    const client = clients.find(c => c.id === id)
    setForm(f => ({ ...f, client_id: id, label: f.label || client?.name || '' }))
  }

  async function save() {
    if (form.status === 'deployed' && !form.label.trim() && !form.client_id) {
      setError('Say which client the trailer is with.')
      return
    }
    if (!form.location.trim()) {
      setError('Say where the trailer is now.')
      return
    }
    setSaving(true)
    setError('')
    try {
      await moveTrailer(trailer.id, {
        status: form.status,
        client_id: form.client_id || null,
        label: form.label.trim() || null,
        location: form.location.trim(),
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
          <Field label="Client" hint="Not in the list? Type the name below; a manager can link it later.">
            <select value={form.client_id} onChange={e => pickClient(e.target.value)} className={inputCls}>
              <option value="">— Not linked to a client —</option>
              {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <Field label="Trailer name" hint='As you call it, e.g. "CLIENT NAME 1".'>
            <input value={form.label} onChange={e => set('label', e.target.value)} className={inputCls} placeholder="Client name and number" />
          </Field>
        </>
      )}

      <Field label="Location" hint='Road or site. "40" is the Savvy property.'>
        <input value={form.location} onChange={e => set('location', e.target.value)} className={inputCls} placeholder="e.g. Witkoppen Rd" />
      </Field>

      <ErrorNote>{error}</ErrorNote>
    </Sheet>
  )
}
