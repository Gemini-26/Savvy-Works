import { useEffect, useState } from 'react'
import { fetchClients, createTrailer, updateTrailer } from '../services/fleetService'
import { STATUSES, TRAILER_TYPES, TRAILER_SIZES } from '../fleet'
import { Sheet, Field, inputCls, PrimaryButton, ErrorNote } from './ui'

const EMPTY = {
  serial_no: '', tracker_serial: '', tracker_ref: '', license_reg: '',
  label: '', client_id: '', status: 'vacant', location: '40',
  trailer_type: 'Eyelid', trailer_size: '3m x 6m', notes: '', is_active: true,
}

// Managers: add a trailer, or edit all of a trailer's details.
export default function TrailerFormSheet({ trailer, onClose, onSaved }) {
  const editing = !!trailer?.id
  const [clients, setClients] = useState([])
  const [form, setForm] = useState(() => {
    if (!editing) return EMPTY
    const f = { ...EMPTY }
    for (const k of Object.keys(EMPTY)) if (trailer[k] != null) f[k] = trailer[k]
    return f
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => { fetchClients().then(setClients).catch(() => {}) }, [])

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))

  async function save() {
    if (!form.serial_no.trim() && !form.tracker_ref.trim()) {
      setError('Give at least the trailer serial number or the tracker reference.')
      return
    }
    setSaving(true)
    setError('')
    try {
      const fields = { ...form, client_id: form.client_id || null }
      for (const k of Object.keys(fields)) if (typeof fields[k] === 'string') fields[k] = fields[k].trim()
      if (editing) {
        await updateTrailer(trailer.id, fields)
        onSaved?.(trailer.id)
      } else {
        const { id } = await createTrailer(fields)
        onSaved?.(id)
      }
    } catch (err) {
      setError(err.message || 'Could not save the trailer.')
      setSaving(false)
    }
  }

  return (
    <Sheet
      title={editing ? 'Edit trailer' : 'Add trailer'}
      onClose={onClose}
      footer={<PrimaryButton className="w-full" disabled={saving} onClick={save}>{saving ? 'Saving…' : editing ? 'Save changes' : 'Add trailer'}</PrimaryButton>}
    >
      <p className="text-xs text-gray-500">
        Licence numbers are shared between trailers, so each trailer is told apart by its serial number and tracker numbers.
      </p>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Trailer serial no.">
          <input value={form.serial_no} onChange={e => set('serial_no', e.target.value)} className={inputCls} placeholder="94" />
        </Field>
        <Field label="Tracker reference">
          <input value={form.tracker_ref} onChange={e => set('tracker_ref', e.target.value)} className={inputCls} placeholder="SAV0094" />
        </Field>
        <Field label="Tracker serial no.">
          <input value={form.tracker_serial} onChange={e => set('tracker_serial', e.target.value)} className={inputCls} placeholder="BZ059393" />
        </Field>
        <Field label="Licence reg no.">
          <input value={form.license_reg} onChange={e => set('license_reg', e.target.value)} className={inputCls} placeholder="FY 38 FH GP" />
        </Field>
        <Field label="Type">
          <select value={form.trailer_type} onChange={e => set('trailer_type', e.target.value)} className={inputCls}>
            {TRAILER_TYPES.map(t => <option key={t}>{t}</option>)}
          </select>
        </Field>
        <Field label="Size">
          <select value={form.trailer_size} onChange={e => set('trailer_size', e.target.value)} className={inputCls}>
            {TRAILER_SIZES.map(t => <option key={t}>{t}</option>)}
          </select>
        </Field>
      </div>

      <Field label="Status">
        <select value={form.status} onChange={e => set('status', e.target.value)} className={inputCls}>
          {Object.entries(STATUSES).map(([id, s]) => <option key={id} value={id}>{s.label}</option>)}
        </select>
      </Field>
      <Field label="Client">
        <select value={form.client_id || ''} onChange={e => set('client_id', e.target.value)} className={inputCls}>
          <option value="">— Not linked to a client —</option>
          {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </Field>
      <Field label="Trailer name" hint='As the drivers call it, e.g. "CLIENT NAME 1".'>
        <input value={form.label || ''} onChange={e => set('label', e.target.value)} className={inputCls} />
      </Field>
      <Field label="Location" hint='"40" is the Savvy property.'>
        <input value={form.location || ''} onChange={e => set('location', e.target.value)} className={inputCls} />
      </Field>
      <Field label="Notes">
        <textarea value={form.notes || ''} onChange={e => set('notes', e.target.value)} rows={2} className={inputCls} />
      </Field>
      {editing && (
        <label className="flex items-center gap-2 text-sm text-gray-700">
          <input type="checkbox" checked={!form.is_active} onChange={e => set('is_active', !e.target.checked)} />
          Retired (sold or scrapped): hide it from the lists
        </label>
      )}

      <ErrorNote>{error}</ErrorNote>
    </Sheet>
  )
}
