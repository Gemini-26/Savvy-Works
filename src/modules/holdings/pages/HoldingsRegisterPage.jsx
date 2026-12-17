import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Plus, Download, Search, ListChecks } from 'lucide-react'
import { fetchTrailers } from '../services/fleetService'
import {
  checkStatus, describeLocation, trailerName, inspectionProblems, formatDay, matchesSearch,
  RATINGS, STATUSES, checklistParts,
} from '../fleet'
import useChecklist from '../useChecklist'
import { StatusPill, CheckPill, TrailerCard, PrimaryButton, Loading, ErrorNote, inputCls } from '../components/ui'
import TrailerFormSheet from '../components/TrailerFormSheet'
import { HOLDINGS } from '../../../shared/division'

const FILTERS = [
  { id: 'all',      label: 'All' },
  { id: 'due',      label: 'Check due' },
  { id: 'repairs',  label: 'Need repairs' },
  { id: 'deployed', label: 'At client' },
  { id: 'vacant',   label: 'Vacant' },
  { id: 'impound',  label: 'Impounded' },
  { id: 'workshop', label: 'Workshop' },
  { id: 'unlinked', label: 'No client record' },
  { id: 'retired',  label: 'Retired' },
]

function applyFilter(list, filter) {
  switch (filter) {
    case 'due':      return list.filter(t => t.is_active && checkStatus(t).due)
    case 'repairs':  return list.filter(t => t.is_active && inspectionProblems(t.last_present, t.last_condition).length)
    case 'unlinked': return list.filter(t => t.is_active && t.status === 'deployed' && !t.client_id)
    case 'retired':  return list.filter(t => !t.is_active)
    case 'all':      return list.filter(t => t.is_active)
    default:         return list.filter(t => t.is_active && t.status === filter)
  }
}

// Same columns as the old spreadsheet (with today's checklist items), so it
// can still be opened in Excel.
function exportCsv(trailers, checklistItems) {
  const { present: PRESENT_ITEMS, condition: CONDITION_ITEMS } = checklistParts(checklistItems)
  const ratingLabel = v => RATINGS.find(r => r.value === v)?.label || ''
  const yesNo = v => (v === true ? 'Yes' : v === false ? 'No' : '')
  const head = [
    'TRAILER CLIENT', 'CLIENT RECORD', 'STATUS', 'LOCATION', 'LICENSE REG NO', 'TRAILER SERIAL NO', 'TRACKER SERIAL NO', 'TRACKER REFERENCE NO',
    'TRAILER TYPE', 'TRAILER SIZE',
    ...PRESENT_ITEMS.map(i => `${i.label.toUpperCase()} (PRESENT)`),
    ...CONDITION_ITEMS.map(i => `${i.label.toUpperCase()} (CONDITION)`),
    'INSPECTED BY', 'INSPECTION DATE', 'COMMENT',
  ]
  const rows = trailers.map(t => [
    trailerName(t), t.client_name || '', STATUSES[t.status]?.label || t.status, t.location || '', t.license_reg || '', t.serial_no || '',
    t.tracker_serial || '', t.tracker_ref || '', t.trailer_type || '', t.trailer_size || '',
    ...PRESENT_ITEMS.map(i => yesNo(t.last_present?.[i.key])),
    ...CONDITION_ITEMS.map(i => ratingLabel(t.last_condition?.[i.key])),
    t.last_inspector_name || '', t.last_inspected_on || '', t.last_comment || '',
  ])
  const cell = v => `"${String(v ?? '').replace(/"/g, '""')}"`
  const csv = '﻿' + [head, ...rows].map(r => r.map(cell).join(',')).join('\r\n')
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `Savvy Holdings fleet register ${new Date().toISOString().slice(0, 10)}.csv`
  a.click()
  URL.revokeObjectURL(url)
}

// The fleet register for the Holdings manager: every trailer, searchable and
// filterable, with add / export. A table on a computer, cards on a phone.
export default function HoldingsRegisterPage() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const filter = params.get('filter') || 'all'
  const clientId = params.get('client') || ''
  const [trailers, setTrailers] = useState(null)
  const [error, setError] = useState('')
  const [term, setTerm] = useState('')
  const [adding, setAdding] = useState(false)
  const checklist = useChecklist()

  const load = useCallback(() => {
    fetchTrailers({ includeInactive: true }).then(setTrailers).catch(err => setError(err.message || 'Could not load the trailers.'))
  }, [])
  useEffect(() => { load() }, [load])

  const shown = useMemo(() => {
    let list = applyFilter(trailers || [], filter)
    if (clientId) list = list.filter(t => t.client_id === clientId)
    return list.filter(t => matchesSearch(t, term))
      .sort((a, b) => (Number(a.serial_no) || 9999) - (Number(b.serial_no) || 9999) || trailerName(a).localeCompare(trailerName(b)))
  }, [trailers, filter, clientId, term])

  const clientName = clientId && trailers?.find(t => t.client_id === clientId)?.client_name

  function setFilter(id) {
    const next = new URLSearchParams(params)
    if (id === 'all') next.delete('filter'); else next.set('filter', id)
    setParams(next, { replace: true })
  }

  return (
    <div className="p-4 lg:p-8 space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-gray-900">Trailers</h1>
          <p className="text-sm text-gray-500">
            {trailers ? `${shown.length} of ${trailers.filter(t => t.is_active).length} trailers` : 'Fleet register'}
            {clientName && <> · client: <b>{clientName}</b> <button type="button" className="text-blue-600 font-semibold" onClick={() => { const n = new URLSearchParams(params); n.delete('client'); setParams(n) }}>(show all)</button></>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={!shown.length}
            onClick={() => exportCsv(shown, checklist.items)}
            className="flex items-center gap-2 rounded-xl border border-gray-300 bg-white px-3 py-2.5 text-sm font-semibold text-gray-800 disabled:opacity-50"
          >
            <Download size={16} /> Excel
          </button>
          <Link
            to="/checklist"
            className="flex items-center gap-2 rounded-xl border border-gray-300 bg-white px-3 py-2.5 text-sm font-semibold text-gray-800 hover:bg-gray-50"
          >
            <ListChecks size={16} /> Checklist
          </Link>
          <PrimaryButton onClick={() => setAdding(true)} className="py-2.5"><Plus size={16} /> Add trailer</PrimaryButton>
        </div>
      </div>

      <div className="relative">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
        <input value={term} onChange={e => setTerm(e.target.value)} placeholder="Search client, road, licence, serial or tracker no." className={`${inputCls} pl-9`} />
      </div>

      <div className="flex gap-2 overflow-x-auto -mx-4 px-4 lg:mx-0 lg:px-0 lg:flex-wrap pb-1">
        {FILTERS.map(f => (
          <button
            key={f.id}
            type="button"
            onClick={() => setFilter(f.id)}
            className="shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold border"
            style={filter === f.id
              ? { background: HOLDINGS.blue, borderColor: HOLDINGS.blue, color: '#ffffff' }
              : { background: '#ffffff', borderColor: '#e5e5e5', color: '#404040' }}
          >
            {f.label}{trailers ? ` (${applyFilter(trailers, f.id).length})` : ''}
          </button>
        ))}
      </div>

      <ErrorNote>{error}</ErrorNote>
      {!trailers && !error && <Loading />}

      {/* Phone: cards */}
      <div className="space-y-2 lg:hidden">
        {shown.map(t => <TrailerCard key={t.id} trailer={t} to={`/trailers/${t.id}`} />)}
      </div>

      {/* Computer: table */}
      {trailers && (
        <div className="hidden lg:block bg-white rounded-2xl border border-gray-200 overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wider" style={{ background: HOLDINGS.black, color: 'rgba(255,255,255,0.75)' }}>
                <th className="px-3 py-2.5 font-bold">No.</th>
                <th className="px-3 py-2.5 font-bold">Trailer / client</th>
                <th className="px-3 py-2.5 font-bold">Location</th>
                <th className="px-3 py-2.5 font-bold">Tracker</th>
                <th className="px-3 py-2.5 font-bold">Licence</th>
                <th className="px-3 py-2.5 font-bold">Type</th>
                <th className="px-3 py-2.5 font-bold">Status</th>
                <th className="px-3 py-2.5 font-bold">Last check</th>
                <th className="px-3 py-2.5 font-bold">Issues</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {shown.map(t => {
                const problems = inspectionProblems(t.last_present, t.last_condition)
                return (
                  <tr key={t.id} onClick={() => navigate(`/trailers/${t.id}`)} className="cursor-pointer hover:bg-blue-50">
                    <td className="px-3 py-2.5 font-black text-gray-900">{t.serial_no || '—'}</td>
                    <td className="px-3 py-2.5">
                      <p className="font-semibold text-gray-900">{trailerName(t)}</p>
                      <p className="text-xs text-gray-500">{t.client_name || (t.status === 'deployed' ? 'No client record' : '')}</p>
                    </td>
                    <td className="px-3 py-2.5 text-gray-700">{describeLocation(t.location)}</td>
                    <td className="px-3 py-2.5 text-xs text-gray-700">{t.tracker_ref || '—'}<br /><span className="text-gray-400">{t.tracker_serial || ''}</span></td>
                    <td className="px-3 py-2.5 text-xs text-gray-700 whitespace-nowrap">{t.license_reg || '—'}</td>
                    <td className="px-3 py-2.5 text-xs text-gray-700">{t.trailer_type}<br /><span className="text-gray-400">{t.trailer_size}</span></td>
                    <td className="px-3 py-2.5"><StatusPill status={t.status} /></td>
                    <td className="px-3 py-2.5 text-xs">
                      <CheckPill trailer={t} />
                      <p className="text-gray-500 mt-0.5">{t.last_inspected_on ? `${formatDay(t.last_inspected_on)} · ${t.last_inspector_name || ''}` : 'Never'}</p>
                    </td>
                    <td className="px-3 py-2.5 text-xs text-gray-700 max-w-[220px]">
                      {problems.length ? problems.map(p => p.label).join(', ') : <span className="text-gray-400">None</span>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {shown.length === 0 && <p className="p-6 text-center text-sm text-gray-500">No trailers match.</p>}
        </div>
      )}

      {adding && (
        <TrailerFormSheet
          onClose={() => setAdding(false)}
          onSaved={id => { setAdding(false); navigate(`/trailers/${id}`, { state: { notice: 'Trailer added.' } }) }}
        />
      )}
    </div>
  )
}
