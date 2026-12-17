import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, Truck, Building2, ChevronRight } from 'lucide-react'
import { markChangesSeen } from '../services/fleetService'
import { fieldLabel, formatValue, isPending, entryLink, formatWhen } from '../changeLog'
import { HOLDINGS } from '../../../shared/division'

// A list of detail changes (who changed what, old -> new). Changes a driver
// made that the manager hasn't looked at yet are highlighted; the manager
// marks them seen. showWhat: name the trailer/client and link to it (for
// lists that mix trailers and clients, e.g. the dashboard).
export default function ChangeLogList({ entries, isManager = false, showWhat = false, onChanged, empty = 'No changes yet.' }) {
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')

  async function seen(ids) {
    setBusy(ids?.length === 1 ? ids[0] : 'all')
    setError('')
    try {
      await markChangesSeen(ids)
      onChanged?.()
    } catch (err) {
      setError(err.message || 'Could not mark as seen.')
    } finally {
      setBusy('')
    }
  }

  if (!entries.length) return <p className="text-sm text-gray-500">{empty}</p>

  const pending = entries.filter(isPending)

  return (
    <div className="space-y-2">
      {error && <p className="text-xs font-semibold text-red-700">{error}</p>}
      {isManager && pending.length > 1 && (
        <button
          type="button"
          disabled={!!busy}
          onClick={() => seen(pending.map(e => e.id))}
          className="text-xs font-semibold text-blue-700 hover:underline disabled:opacity-50"
        >
          Mark all {pending.length} as seen
        </button>
      )}
      {entries.map(e => {
        const waiting = isPending(e)
        const to = showWhat ? entryLink(e) : null
        const Icon = e.entity === 'client' ? Building2 : Truck
        return (
          <div
            key={e.id}
            className={`rounded-xl border p-3 text-xs ${waiting ? 'bg-blue-50' : 'border-gray-200 bg-white'}`}
            style={waiting ? { borderColor: HOLDINGS.blue, borderLeftWidth: 4 } : undefined}
          >
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1 space-y-1">
                {showWhat && (
                  <p className="flex items-center gap-1 text-sm font-bold text-gray-900 min-w-0">
                    <Icon size={14} className="shrink-0 text-gray-500" />
                    {to
                      ? <Link to={to} className="truncate hover:underline">{e.entity_name || (e.entity === 'client' ? 'Client' : 'Trailer')}</Link>
                      : <span className="truncate">{e.entity_name}</span>}
                    {to && <ChevronRight size={14} className="shrink-0 text-gray-400" />}
                  </p>
                )}
                <ul className="space-y-0.5">
                  {(e.changes || []).map(c => (
                    <li key={c.field} className="text-gray-800">
                      <span className="font-semibold">{fieldLabel(c.field)}:</span>{' '}
                      <span className="text-gray-500 line-through">{formatValue(c.field, c.from)}</span>{' '}
                      → <span className="font-semibold">{formatValue(c.field, c.to)}</span>
                    </li>
                  ))}
                </ul>
                <p className="text-gray-500">
                  {formatWhen(e.created_at)} · {e.done_by_name || 'Unknown'}
                  {e.needs_review && e.reviewed_at && <> · seen by {e.reviewed_by_name || 'a manager'}</>}
                </p>
              </div>
              {waiting && (
                isManager ? (
                  <button
                    type="button"
                    disabled={!!busy}
                    onClick={() => seen([e.id])}
                    className="shrink-0 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold disabled:opacity-50"
                    style={{ background: HOLDINGS.black, color: '#ffffff' }}
                  >
                    <Check size={12} /> {busy === e.id ? 'Saving…' : 'Mark seen'}
                  </button>
                ) : (
                  <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-blue-800">
                    Sent to admin
                  </span>
                )
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}
