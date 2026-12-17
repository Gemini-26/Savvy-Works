import { useState } from 'react'
import { saveClient } from '../services/fleetService'
import { Sheet, Field, inputCls, PrimaryButton, ErrorNote } from './ui'
import EmailsInput from '../../../shared/components/EmailsInput'

// Managers: add or edit a client (name, insurance, contact details).
// Drivers (driver): edit an existing client's name and contact details;
// insurance and hiding a client stay with the manager. Every change is
// logged, and a driver's changes are shown to the Holdings Admin.
export default function ClientSheet({ client, onClose, onSaved, driver = false }) {
  const [form, setForm] = useState({
    id: client?.id, name: client?.name || '', insured: client?.insured ?? true,
    contact_name: client?.contact_name || '', phone: client?.phone || '', email: client?.email || '',
    notes: client?.notes || '', is_active: client?.is_active ?? true,
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))

  async function save() {
    if (!form.name.trim()) { setError('Give the client a name.'); return }
    setSaving(true)
    setError('')
    try {
      const fields = { ...form, name: form.name.trim() }
      if (driver) { delete fields.insured; delete fields.is_active }
      await saveClient(fields)
      onSaved()
    } catch (err) {
      setError(err.message || 'Could not save the client.')
      setSaving(false)
    }
  }

  return (
    <Sheet
      title={client?.id ? 'Edit client' : 'Add client'}
      onClose={onClose}
      footer={<PrimaryButton className="w-full" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save client'}</PrimaryButton>}
    >
      {driver && (
        <p className="rounded-xl bg-blue-50 px-3 py-2 text-xs text-blue-800">
          Your changes are saved straight away and shown to the Holdings Admin.
        </p>
      )}
      <Field label="Client name"><input value={form.name} onChange={e => set('name', e.target.value)} className={inputCls} /></Field>
      {!driver && <Field label="Insurance">
        <div className="grid grid-cols-2 gap-2">
          {[true, false].map(v => (
            <button
              key={String(v)}
              type="button"
              onClick={() => set('insured', v)}
              className={`rounded-xl border px-3 py-2.5 text-sm font-semibold ${form.insured === v ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-gray-200 text-gray-700'}`}
            >
              {v ? 'Insured' : 'Not insured'}
            </button>
          ))}
        </div>
      </Field>}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Contact person"><input value={form.contact_name} onChange={e => set('contact_name', e.target.value)} className={inputCls} /></Field>
        <Field label="Phone"><input type="tel" value={form.phone} onChange={e => set('phone', e.target.value)} className={inputCls} /></Field>
      </div>
      <Field label="Email"><EmailsInput value={form.email} onChange={v => set('email', v)} className={inputCls} /></Field>
      <Field label="Notes"><textarea rows={2} value={form.notes} onChange={e => set('notes', e.target.value)} className={inputCls} /></Field>
      {client?.id && !driver && (
        <label className="flex items-center gap-2 text-sm text-gray-700">
          <input type="checkbox" checked={!form.is_active} onChange={e => set('is_active', !e.target.checked)} />
          No longer a client: hide from the lists
        </label>
      )}
      <ErrorNote>{error}</ErrorNote>
    </Sheet>
  )
}
