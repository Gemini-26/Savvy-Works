import { useState } from 'react'
import { X } from 'lucide-react'
import { formatCurrency } from '../../../shared/utils/formatCurrency'
import { voidEntry } from '../service'
import { presets } from '../utils/periods'

export const inputCls = 'w-full px-3 py-2 text-sm rounded border border-gray-300 focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white'

const TONES = {
  primary: 'bg-blue-600 text-white hover:bg-blue-700',
  plain: 'border border-gray-300 text-gray-700 bg-white hover:bg-gray-50',
  danger: 'bg-red-600 text-white hover:bg-red-700',
}
export function Button({ tone = 'plain', className = '', ...props }) {
  return <button type="button" {...props} className={`px-4 py-2 rounded text-sm font-semibold disabled:opacity-50 transition-colors ${TONES[tone]} ${className}`} />
}

export function Field({ label, hint, children }) {
  return (
    <label className="block">
      <span className="block text-xs font-medium text-gray-500 mb-1">{label}</span>
      {children}
      {hint && <span className="block text-xs text-gray-400 mt-1">{hint}</span>}
    </label>
  )
}

export function ErrorBox({ children }) {
  return children ? <div role="alert" className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded">{children}</div> : null
}

// A form in a pop-up. onSubmit may throw: the message is shown and it stays open.
export function FormModal({ title, submitLabel = 'Save', tone = 'primary', onSubmit, onClose, wide = false, disabled = false, children }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  async function submit(e) {
    e.preventDefault()
    e.stopPropagation()
    if (busy) return
    setBusy(true)
    setError(null)
    try { await onSubmit() } catch (err) { setError(err.message || 'Could not save'); setBusy(false) }
  }
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 overflow-y-auto p-4">
      <form onSubmit={submit} role="dialog" aria-label={typeof title === "string" ? title : undefined} className={`bg-white rounded-xl shadow-xl w-full my-8 p-6 space-y-4 ${wide ? 'max-w-3xl' : 'max-w-lg'}`}>
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-gray-900">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="text-gray-400 hover:text-gray-600"><X size={20} /></button>
        </div>
        {children}
        <ErrorBox>{error}</ErrorBox>
        <div className="flex justify-end gap-2 pt-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" tone={tone} disabled={busy || disabled}>{busy ? 'Saving…' : submitLabel}</Button>
        </div>
      </form>
    </div>
  )
}

export function VoidModal({ type, id, what, onClose, onDone }) {
  const [reason, setReason] = useState('')
  return (
    <FormModal title={`Void ${what}?`} submitLabel="Void it" tone="danger" onClose={onClose}
      onSubmit={async () => { await voidEntry(type, id, reason); onDone() }}>
      <p className="text-sm text-gray-600">It stays in the list, crossed out, but no longer counts in any total. This cannot be undone.</p>
      <Field label="Reason"><input required autoFocus value={reason} onChange={e => setReason(e.target.value)} className={inputCls} placeholder="e.g. Wrong amount entered" /></Field>
    </FormModal>
  )
}

export function Stat({ label, value, note, tone = 'text-gray-900' }) {
  return (
    <div className="bg-white border border-gray-200 rounded-xl p-4">
      <p className="text-xs font-medium text-gray-500">{label}</p>
      <p className={`text-xl font-bold mt-1 tabular-nums ${tone}`}>{formatCurrency(value)}</p>
      {note && <p className="text-xs text-gray-400 mt-1">{note}</p>}
    </div>
  )
}

// columns: [{ label, render(row), money?, total? }]
export function DataTable({ columns, rows, rowKey = r => r.id, isVoid = r => !!r.voided_at, totals, empty = 'Nothing here yet.' }) {
  if (!rows.length) return <div className="bg-white border border-gray-200 rounded-xl p-8 text-center text-sm text-gray-400">{empty}</div>
  const align = c => (c.money ? 'text-right tabular-nums whitespace-nowrap' : 'text-left')
  return (
    <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-xs font-semibold text-gray-400 uppercase tracking-wider border-b border-gray-100 bg-gray-50">
            {columns.map((c, i) => <th key={i} className={`px-4 py-3 ${align(c)}`}>{c.label}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-50">
          {rows.map((r, i) => (
            <tr key={rowKey(r, i)} className={isVoid(r) ? 'text-gray-400 line-through' : 'text-gray-700'}>
              {columns.map((c, j) => <td key={j} className={`px-4 py-3 ${align(c)}`}>{c.render(r)}</td>)}
            </tr>
          ))}
        </tbody>
        {totals && (
          <tfoot>
            <tr className="border-t border-gray-200 font-bold text-gray-900 bg-gray-50">
              {totals.map((t, i) => <td key={i} className={`px-4 py-3 ${align(columns[i])}`}>{t}</td>)}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  )
}

export function DateRange({ value, onChange, extra = [] }) {
  return (
    <div className="flex items-end gap-2 flex-wrap">
      <Field label="From"><input type="date" value={value.from} onChange={e => e.target.value && onChange({ ...value, from: e.target.value })} className={inputCls} /></Field>
      <Field label="To"><input type="date" value={value.to} onChange={e => e.target.value && onChange({ ...value, to: e.target.value })} className={inputCls} /></Field>
      {[...extra, ...presets()].map(p => {
        const on = p.from === value.from && p.to === value.to
        return (
          <button key={p.label} type="button" onClick={() => onChange({ from: p.from, to: p.to })}
            className={`px-3 py-2 rounded text-xs font-medium border transition-colors ${on ? 'bg-blue-50 border-blue-300 text-blue-700' : 'border-gray-200 text-gray-600 hover:bg-gray-50'}`}>
            {p.label}
          </button>
        )
      })}
    </div>
  )
}
