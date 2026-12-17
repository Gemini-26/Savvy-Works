import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, ArrowUp, ArrowDown, Plus, Pencil, EyeOff, Eye, ListChecks } from 'lucide-react'
import { saveChecklistItem, swapChecklistItems } from '../services/fleetService'
import { RATINGS } from '../fleet'
import useChecklist from '../useChecklist'
import { Sheet, Field, inputCls, PrimaryButton, ErrorNote, SuccessNote, Loading } from '../components/ui'
import { HOLDINGS } from '../../../shared/division'

const PARTS = [
  { id: 'both', label: 'Both', present: true, condition: true },
  { id: 'present', label: 'Is it there?', present: true, condition: false },
  { id: 'condition', label: 'Condition', present: false, condition: true },
]

const partOf = item => (item.asks_present && item.asks_condition ? 'both' : item.asks_present ? 'present' : 'condition')

function PartTags({ item }) {
  return (
    <span className="flex flex-wrap gap-1">
      {item.asks_present && <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-semibold text-gray-700">Is it there? (Yes / No)</span>}
      {item.asks_condition && <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-semibold text-gray-700">Condition ({RATINGS.map(r => r.label).join(' / ')})</span>}
    </span>
  )
}

// Add or rename an item, and choose which part of the check asks it.
function ItemSheet({ item, onClose, onSaved }) {
  const [label, setLabel] = useState(item?.label || '')
  const [part, setPart] = useState(item ? partOf(item) : 'both')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function save() {
    if (!label.trim()) { setError('Give the item a name, e.g. Data plate.'); return }
    const p = PARTS.find(x => x.id === part)
    setSaving(true)
    setError('')
    try {
      await saveChecklistItem({ id: item?.id, label: label.trim(), asks_present: p.present, asks_condition: p.condition })
      onSaved(item ? 'Item saved.' : `"${label.trim()}" added to the checklist.`)
    } catch (err) {
      setError(err.message || 'Could not save the item.')
      setSaving(false)
    }
  }

  return (
    <Sheet
      title={item ? 'Edit item' : 'Add item'}
      onClose={onClose}
      footer={<PrimaryButton className="w-full" disabled={saving} onClick={save}>{saving ? 'Saving…' : item ? 'Save item' : 'Add to checklist'}</PrimaryButton>}
    >
      <Field label="Item name" hint={item ? 'Renaming keeps the answers on older checks.' : undefined}>
        <input value={label} onChange={e => setLabel(e.target.value)} maxLength={60} className={inputCls} placeholder="e.g. Data plate" autoFocus={!item} />
      </Field>
      <Field label="Ask the driver">
        <div className="grid grid-cols-3 gap-2">
          {PARTS.map(p => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPart(p.id)}
              className={`rounded-xl border px-2 py-2.5 text-sm font-semibold ${part === p.id ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-gray-200 text-gray-700'}`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </Field>
      <p className="text-xs text-gray-500">
        <b>Is it there?</b> asks Yes / No. <b>Condition</b> asks Good / Fair / Poor / N/A.
        A "No" or a "Poor" counts as an issue and puts the trailer on the Repairs list.
      </p>
      <ErrorNote>{error}</ErrorNote>
    </Sheet>
  )
}

// The Holdings Admin's checklist: the questions drivers answer on every
// weekly trailer check. Add, rename, reorder, hide. Items are never deleted,
// so older checks still show what was answered.
export default function HoldingsChecklistPage() {
  const { items, loaded, error, reload } = useChecklist()
  const [editing, setEditing] = useState(null) // item, or 'new'
  const [notice, setNotice] = useState('')
  const [actionError, setActionError] = useState('')
  const [busy, setBusy] = useState('')

  const active = items.filter(i => i.is_active)
  const hidden = items.filter(i => !i.is_active)

  async function run(id, fn, done) {
    setBusy(id)
    setActionError('')
    setNotice('')
    try {
      await fn()
      await reload()
      if (done) setNotice(done)
    } catch (err) {
      setActionError(err.message || 'Could not save.')
    } finally {
      setBusy('')
    }
  }

  const move = (index, dir) => run(active[index].id, () => swapChecklistItems(active[index], active[index + dir]))
  const setShown = (item, is_active) => run(item.id, () => saveChecklistItem({ id: item.id, is_active }),
    is_active ? `"${item.label}" is back on the checklist.` : `"${item.label}" is hidden. Older checks still show it.`)

  if (!loaded) return <Loading />

  const counts = { present: active.filter(i => i.asks_present).length, condition: active.filter(i => i.asks_condition).length }

  return (
    <div className="p-4 lg:p-8 space-y-4 max-w-3xl">
      <Link to="/trailers" className="inline-flex items-center gap-1 text-sm font-semibold text-gray-600 hover:text-gray-900">
        <ArrowLeft size={16} /> Trailers
      </Link>

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-black text-gray-900"><ListChecks size={24} style={{ color: HOLDINGS.blue }} /> Checklist</h1>
          <p className="text-sm text-gray-500">
            What drivers answer on every weekly trailer check: {counts.present} "Is it there?" and {counts.condition} condition questions.
          </p>
        </div>
        <PrimaryButton onClick={() => setEditing('new')} className="py-2.5"><Plus size={16} /> Add item</PrimaryButton>
      </div>

      <ErrorNote>{error}</ErrorNote>
      <ErrorNote>{actionError}</ErrorNote>
      <SuccessNote>{notice}</SuccessNote>

      <section className="bg-white rounded-2xl border border-gray-200 overflow-hidden divide-y divide-gray-100">
        {active.length === 0 && <p className="p-4 text-sm text-gray-500">No items on the checklist. Add one.</p>}
        {active.map((item, n) => (
          <div key={item.id} className="flex items-center gap-2 px-3 py-2.5">
            <div className="flex flex-col">
              <button type="button" disabled={n === 0 || !!busy} onClick={() => move(n, -1)} className="p-1 rounded text-gray-500 hover:bg-gray-100 disabled:opacity-25" aria-label={`Move ${item.label} up`}>
                <ArrowUp size={15} />
              </button>
              <button type="button" disabled={n === active.length - 1 || !!busy} onClick={() => move(n, 1)} className="p-1 rounded text-gray-500 hover:bg-gray-100 disabled:opacity-25" aria-label={`Move ${item.label} down`}>
                <ArrowDown size={15} />
              </button>
            </div>
            <div className="flex-1 min-w-0 space-y-1">
              <p className="text-sm font-bold text-gray-900 truncate">{item.label}</p>
              <PartTags item={item} />
            </div>
            <button type="button" disabled={!!busy} onClick={() => setEditing(item)} className="p-2 rounded-lg text-gray-500 hover:bg-gray-100 hover:text-gray-900" aria-label={`Edit ${item.label}`} title="Rename / change">
              <Pencil size={16} />
            </button>
            <button type="button" disabled={!!busy} onClick={() => setShown(item, false)} className="p-2 rounded-lg text-gray-500 hover:bg-gray-100 hover:text-gray-900" aria-label={`Hide ${item.label}`} title="Hide from the checklist">
              <EyeOff size={16} />
            </button>
          </div>
        ))}
      </section>

      {hidden.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-bold text-gray-900">Hidden items</h2>
          <p className="text-xs text-gray-500">Not asked any more. Older checks still show their answers.</p>
          <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden divide-y divide-gray-100">
            {hidden.map(item => (
              <div key={item.id} className="flex items-center gap-2 px-4 py-2.5">
                <p className="flex-1 min-w-0 text-sm font-semibold text-gray-500 line-through truncate">{item.label}</p>
                <button
                  type="button"
                  disabled={!!busy}
                  onClick={() => setShown(item, true)}
                  className="inline-flex items-center gap-1 rounded-full border border-gray-300 px-3 py-1 text-xs font-semibold text-gray-800 hover:bg-gray-50"
                >
                  <Eye size={13} /> Show again
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      <p className="text-xs text-gray-500">
        Changes apply to the next check a driver starts. Drivers who already have a check open should go back and start it again.
      </p>

      {editing && (
        <ItemSheet
          item={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={msg => { setEditing(null); setNotice(msg); reload() }}
        />
      )}
    </div>
  )
}
