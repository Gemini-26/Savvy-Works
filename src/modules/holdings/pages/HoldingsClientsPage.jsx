import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus, Search, ShieldCheck, ShieldOff, Pencil, ChevronRight } from 'lucide-react'
import { fetchClients, fetchTrailers, saveClient } from '../services/fleetService'
import { Sheet, Field, inputCls, PrimaryButton, ErrorNote, Loading } from '../components/ui'
import { HOLDINGS } from '../../../shared/division'

function ClientSheet({ client, onClose, onSaved }) {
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
      await saveClient({ ...form, name: form.name.trim() })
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
      <Field label="Client name"><input value={form.name} onChange={e => set('name', e.target.value)} className={inputCls} /></Field>
      <Field label="Insurance">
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
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Contact person"><input value={form.contact_name} onChange={e => set('contact_name', e.target.value)} className={inputCls} /></Field>
        <Field label="Phone"><input type="tel" value={form.phone} onChange={e => set('phone', e.target.value)} className={inputCls} /></Field>
      </div>
      <Field label="Email"><input type="email" value={form.email} onChange={e => set('email', e.target.value)} className={inputCls} /></Field>
      <Field label="Notes"><textarea rows={2} value={form.notes} onChange={e => set('notes', e.target.value)} className={inputCls} /></Field>
      {client?.id && (
        <label className="flex items-center gap-2 text-sm text-gray-700">
          <input type="checkbox" checked={!form.is_active} onChange={e => set('is_active', !e.target.checked)} />
          No longer a client: hide from the lists
        </label>
      )}
      <ErrorNote>{error}</ErrorNote>
    </Sheet>
  )
}

// The Holdings manager's client list (the old "CLIENT INSURANCE" sheet), with
// how many trailers each client has right now.
export default function HoldingsClientsPage() {
  const [clients, setClients] = useState(null)
  const [counts, setCounts] = useState({})
  const [error, setError] = useState('')
  const [term, setTerm] = useState('')
  const [editing, setEditing] = useState(null) // client, {} for new, null closed

  const load = useCallback(() => {
    Promise.all([fetchClients({ includeInactive: true }), fetchTrailers()])
      .then(([c, t]) => {
        const n = {}
        for (const tr of t) if (tr.client_id) n[tr.client_id] = (n[tr.client_id] || 0) + 1
        setCounts(n)
        setClients(c)
      })
      .catch(err => setError(err.message || 'Could not load the clients.'))
  }, [])
  useEffect(() => { load() }, [load])

  const shown = useMemo(
    () => (clients || []).filter(c => c.is_active && (!term || c.name.toLowerCase().includes(term.toLowerCase()))),
    [clients, term]
  )
  const uninsured = shown.filter(c => !c.insured).length

  return (
    <div className="p-4 lg:p-8 space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-gray-900">Clients</h1>
          <p className="text-sm text-gray-500">{clients ? `${shown.length} clients · ${uninsured} not insured` : 'Who rents trailers'}</p>
        </div>
        <PrimaryButton onClick={() => setEditing({})} className="py-2.5"><Plus size={16} /> Add client</PrimaryButton>
      </div>

      <div className="relative">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
        <input value={term} onChange={e => setTerm(e.target.value)} placeholder="Search clients" className={`${inputCls} pl-9`} />
      </div>

      <ErrorNote>{error}</ErrorNote>
      {!clients && !error && <Loading />}

      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {shown.map(c => (
          <div key={c.id} className="bg-white rounded-2xl border border-gray-200 p-4 flex flex-col gap-3">
            <div className="flex items-start gap-3">
              <span className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style={c.insured ? { background: HOLDINGS.black, color: HOLDINGS.blue } : { background: '#f5f5f5', color: '#0b0b0b' }}>
                {c.insured ? <ShieldCheck size={20} /> : <ShieldOff size={20} />}
              </span>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-bold text-gray-900">{c.name}</p>
                <p className="text-xs text-gray-500">{c.insured ? 'Insured' : <b className="text-gray-900">Not insured</b>}{c.contact_name ? ` · ${c.contact_name}` : ''}</p>
                {c.phone && <p className="text-xs text-gray-500">{c.phone}</p>}
              </div>
              <button type="button" onClick={() => setEditing(c)} className="p-1.5 rounded-full text-gray-400 hover:bg-gray-100" aria-label={`Edit ${c.name}`}>
                <Pencil size={15} />
              </button>
            </div>
            <Link to={`/trailers?client=${c.id}`} className="flex items-center justify-between rounded-xl bg-gray-50 px-3 py-2 text-sm hover:bg-gray-100">
              <span className="font-semibold text-gray-900">{counts[c.id] || 0} trailer{counts[c.id] === 1 ? '' : 's'}</span>
              <ChevronRight size={15} className="text-gray-400" />
            </Link>
          </div>
        ))}
      </div>
      {clients && shown.length === 0 && <p className="p-6 text-center text-sm text-gray-500">No clients match.</p>}

      {editing && (
        <ClientSheet
          client={editing}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); load() }}
        />
      )}
    </div>
  )
}
