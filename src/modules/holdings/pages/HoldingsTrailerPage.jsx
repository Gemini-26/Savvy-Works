import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, ClipboardCheck, Truck, Pencil, MapPin, ChevronRight, History, AlertTriangle, Building2, FilePen } from 'lucide-react'
import { fetchTrailer, fetchInspections, fetchTrailerEvents, fetchChangeLog, fetchClient } from '../services/fleetService'
import { isPending } from '../changeLog'
import ChangeLogList from '../components/ChangeLogList'
import ClientSheet from '../components/ClientSheet'
import { checkStatus, describeLocation, trailerName, inspectionProblems, formatDay, STATUSES } from '../fleet'
import { StatusPill, CheckPill, PrimaryButton, DarkButton, Loading, ErrorNote, SuccessNote } from '../components/ui'
import MoveTrailerSheet from '../components/MoveTrailerSheet'
import TrailerFormSheet from '../components/TrailerFormSheet'
import { HOLDINGS } from '../../../shared/division'

function Detail({ label, value }) {
  return (
    <div className="min-w-0">
      <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400">{label}</p>
      <p className="text-sm font-semibold text-gray-900 truncate">{value || '—'}</p>
    </div>
  )
}

function describeEvent(e) {
  const parts = []
  if (e.from_location !== e.to_location) parts.push(`${describeLocation(e.from_location)} → ${describeLocation(e.to_location)}`)
  if (e.from_status !== e.to_status) parts.push(`${STATUSES[e.from_status]?.label || e.from_status} → ${STATUSES[e.to_status]?.label || e.to_status}`)
  if (e.from_label !== e.to_label) parts.push(`${e.from_label || 'no name'} → ${e.to_label || 'no name'}`)
  return parts.join(' · ') || 'Updated'
}

// One trailer: its numbers, where it is, its last check and its history.
// Drivers and managers both use this. Both can edit the details (drivers
// the numbers, type, size, notes and the client's contact details); every
// change is logged and the manager sees drivers' changes highlighted.
export default function HoldingsTrailerPage({ profile }) {
  const { id } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const isManager = profile?.role === 'admin'
  const [trailer, setTrailer] = useState(null)
  const [checks, setChecks] = useState([])
  const [events, setEvents] = useState([])
  const [changes, setChanges] = useState([])
  const [client, setClient] = useState(null)
  const [editingClient, setEditingClient] = useState(false)
  const [error, setError] = useState('')
  const [moving, setMoving] = useState(false)
  const [editing, setEditing] = useState(false)
  const [notice, setNotice] = useState(location.state?.notice || '')

  const load = useCallback(() => {
    Promise.all([fetchTrailer(id), fetchInspections(id), fetchTrailerEvents(id), fetchChangeLog({ trailerId: id })])
      .then(async ([t, c, e, log]) => {
        if (!t) setError('Trailer not found.')
        // Changes to its client show here too (drivers have no client page).
        const [cl, clientLog] = t?.client_id
          ? await Promise.all([fetchClient(t.client_id), fetchChangeLog({ clientId: t.client_id, limit: 20 })])
          : [null, []]
        setTrailer(t)
        setChecks(c)
        setEvents(e)
        setClient(cl)
        setChanges([...log, ...clientLog].sort((a, b) => b.created_at.localeCompare(a.created_at)))
      })
      .catch(err => setError(err.message || 'Could not load the trailer.'))
  }, [id])

  useEffect(() => { load() }, [load])

  if (error) return <div className="p-4"><ErrorNote>{error}</ErrorNote></div>
  if (!trailer) return <Loading />

  const status = checkStatus(trailer)
  const pendingChanges = changes.filter(isPending).length
  const problems = inspectionProblems(trailer.last_present, trailer.last_condition)

  return (
    <div className="p-4 space-y-4">
      <button type="button" onClick={() => navigate(-1)} className="flex items-center gap-1 text-sm font-semibold text-gray-600">
        <ArrowLeft size={16} /> Back
      </button>

      <SuccessNote>{notice}</SuccessNote>

      {isManager && pendingChanges > 0 && (
        <a href="#changes" className="flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-semibold" style={{ background: HOLDINGS.blue, color: '#ffffff' }}>
          <FilePen size={16} /> {pendingChanges} change{pendingChanges === 1 ? '' : 's'} by drivers to check
          <ChevronRight size={16} className="ml-auto" />
        </a>
      )}

      {/* Header */}
      <section className="rounded-2xl p-4 space-y-3" style={{ background: HOLDINGS.black }}>
        <div className="flex items-start gap-3">
          <span className="w-14 h-14 rounded-xl flex flex-col items-center justify-center shrink-0 leading-none" style={{ background: HOLDINGS.blue, color: '#ffffff' }}>
            <span className="text-[9px] font-bold tracking-wider">NO.</span>
            <span className="text-lg font-black">{trailer.serial_no || '—'}</span>
          </span>
          <div className="min-w-0 flex-1">
            <h1 className="text-lg font-bold leading-tight" style={{ color: '#ffffff' }}>{trailerName(trailer)}</h1>
            <p className="flex items-center gap-1 text-sm mt-0.5" style={{ color: 'rgba(255,255,255,0.7)' }}>
              <MapPin size={13} /> {describeLocation(trailer.location)}
            </p>
            <div className="flex flex-wrap gap-1.5 mt-2">
              <StatusPill status={trailer.status} />
              <CheckPill trailer={trailer} onDark />
              {!trailer.is_active && <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-semibold text-gray-700">Retired</span>}
            </div>
          </div>
        </div>
        <p className="text-xs" style={{ color: status.due ? '#ffffff' : 'rgba(255,255,255,0.6)' }}>{status.text}</p>
      </section>

      {/* Actions */}
      <div className="grid grid-cols-2 gap-2">
        <PrimaryButton onClick={() => navigate(`/trailers/${trailer.id}/check`)}>
          <ClipboardCheck size={18} /> Weekly check
        </PrimaryButton>
        <DarkButton onClick={() => setMoving(true)}>
          <Truck size={18} /> Move trailer
        </DarkButton>
      </div>
      <div className={`grid gap-2 ${!isManager && client ? 'grid-cols-2' : 'grid-cols-1'}`}>
        <button type="button" onClick={() => setEditing(true)} className="flex items-center justify-center gap-2 rounded-xl border border-gray-300 bg-white py-2.5 text-sm font-semibold text-gray-800">
          <Pencil size={15} /> Edit trailer details
        </button>
        {!isManager && client && (
          <button type="button" onClick={() => setEditingClient(true)} className="flex items-center justify-center gap-2 rounded-xl border border-gray-300 bg-white py-2.5 text-sm font-semibold text-gray-800">
            <Building2 size={15} /> Edit client details
          </button>
        )}
      </div>

      {/* Numbers */}
      <section className="bg-white rounded-2xl border border-gray-200 p-4 grid grid-cols-2 gap-x-4 gap-y-3">
        <Detail label="Serial no." value={trailer.serial_no} />
        <Detail label="Tracker ref" value={trailer.tracker_ref} />
        <Detail label="Tracker serial" value={trailer.tracker_serial} />
        <Detail label="Licence reg" value={trailer.license_reg} />
        <Detail label="Type" value={trailer.trailer_type} />
        <Detail label="Size" value={trailer.trailer_size} />
        <div className="col-span-2">
          <Detail
            label="Client"
            value={trailer.client_name
              ? (isManager
                ? <Link to={`/clients/${trailer.client_id}`} className="text-blue-700 hover:underline">{trailer.client_name}{trailer.client_insured === false ? ' · not insured' : ''}</Link>
                : `${trailer.client_name}${trailer.client_insured === false ? ' · not insured' : ''}`)
              : 'Not linked to a client'}
          />
        </div>
        {!isManager && client && (client.contact_name || client.phone || client.email) && (
          <div className="col-span-2">
            <Detail label="Client contact" value={[client.contact_name, client.phone, client.email].filter(Boolean).join(' · ')} />
          </div>
        )}
        {trailer.notes && <div className="col-span-2"><Detail label="Notes" value={trailer.notes} /></div>}
      </section>

      {/* Latest check */}
      <section className="bg-white rounded-2xl border border-gray-200 p-4 space-y-2">
        <h2 className="text-sm font-bold text-gray-900">Latest check</h2>
        {!trailer.last_inspection_id ? (
          <p className="text-sm text-gray-500">This trailer has never been checked.</p>
        ) : (
          <>
            <p className="text-xs text-gray-500">{formatDay(trailer.last_inspected_on)} · {trailer.last_inspector_name || 'Unknown'}</p>
            {problems.length === 0 ? (
              <p className="text-sm font-semibold" style={{ color: '#0a70a5' }}>No problems found.</p>
            ) : (
              <ul className="flex flex-wrap gap-1.5">
                {problems.map(p => (
                  <li key={p.key} className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold" style={{ background: HOLDINGS.black, color: '#ffffff' }}>
                    <AlertTriangle size={11} style={{ color: HOLDINGS.blue }} /> {p.label}
                  </li>
                ))}
              </ul>
            )}
            {trailer.last_comment && <p className="text-sm text-gray-700 italic">“{trailer.last_comment}”</p>}
          </>
        )}
      </section>

      {/* History */}
      <section className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
        <h2 className="flex items-center gap-2 text-sm font-bold text-gray-900 px-4 pt-4 pb-2"><History size={15} /> Check history</h2>
        {checks.length === 0 && <p className="px-4 pb-4 text-sm text-gray-500">No checks yet.</p>}
        <div className="divide-y divide-gray-100">
          {checks.map(c => (
            <Link key={c.id} to={`/trailers/${trailer.id}/checks/${c.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-gray-50">
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-gray-900">{formatDay(c.inspected_on)}</p>
                <p className="text-xs text-gray-500 truncate">
                  {c.inspector_name || 'Unknown'}{c.imported ? ' · from the spreadsheet' : ''}
                </p>
              </div>
              <span className="text-xs font-semibold text-gray-700">{c.issues_count ? `${c.issues_count} issue${c.issues_count === 1 ? '' : 's'}` : 'All good'}</span>
              <ChevronRight size={16} className="text-gray-400" />
            </Link>
          ))}
        </div>
      </section>

      {events.length > 0 && (
        <section className="bg-white rounded-2xl border border-gray-200 p-4 space-y-2">
          <h2 className="text-sm font-bold text-gray-900">Moves</h2>
          {events.map(e => (
            <div key={e.id} className="text-xs">
              <p className="font-semibold text-gray-800">{describeEvent(e)}</p>
              {e.note && <p className="text-gray-600 italic">{e.note}</p>}
              <p className="text-gray-500">{new Date(e.created_at).toLocaleString('en-ZA', { dateStyle: 'medium', timeStyle: 'short' })} · {e.done_by_name || 'System'}</p>
            </div>
          ))}
        </section>
      )}

      <section id="changes" className="bg-white rounded-2xl border border-gray-200 p-4 space-y-2 scroll-mt-20">
        <h2 className="flex items-center gap-2 text-sm font-bold text-gray-900"><FilePen size={15} /> Changes to the details</h2>
        <p className="text-xs text-gray-500">Who changed what on this trailer{client ? ' and its client' : ''}.{isManager ? ' Changes by drivers are highlighted until you mark them seen.' : ''}</p>
        <ChangeLogList entries={changes} isManager={isManager} onChanged={load} empty="Nobody has changed the details in the app yet." />
      </section>

      {moving && (
        <MoveTrailerSheet
          trailer={trailer}
          onClose={() => setMoving(false)}
          onMoved={() => { setMoving(false); setNotice('Trailer moved.'); load() }}
        />
      )}
      {editing && (
        <TrailerFormSheet
          trailer={trailer}
          driver={!isManager}
          onClose={() => setEditing(false)}
          onSaved={() => { setEditing(false); setNotice(isManager ? 'Trailer saved.' : 'Trailer saved. The Holdings Admin can see what you changed.'); load() }}
        />
      )}
      {editingClient && client && (
        <ClientSheet
          client={client}
          driver
          onClose={() => setEditingClient(false)}
          onSaved={() => { setEditingClient(false); setNotice('Client saved. The Holdings Admin can see what you changed.'); load() }}
        />
      )}
    </div>
  )
}
