import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, ShieldCheck, ShieldOff, Pencil, Phone, Mail, User, MapPin, ChevronRight, Tag, Search, FilePen } from 'lucide-react'
import { fetchClient, fetchClientTrailers, fetchClients, updateTrailer, resolveClientChoice, fetchChangeLog } from '../services/fleetService'
import { isPending } from '../changeLog'
import ChangeLogList from '../components/ChangeLogList'
import { checkStatus, describeLocation, trailerName, trailerIds, ownClientNameFromLabel, matchesSearch } from '../fleet'
import { Sheet, PrimaryButton, ErrorNote, Loading, StatCard, StatusPill, CheckPill, inputCls } from '../components/ui'
import ClientSheet from '../components/ClientSheet'
import TrailerClientFields from '../components/TrailerClientFields'
import { HOLDINGS } from '../../../shared/division'

const byName = (a, b) => trailerName(a).localeCompare(trailerName(b), undefined, { numeric: true })

// Change one trailer's name or client from the client page. "Give it its own
// client" splits a trailer off a grouped client (SPUR 5 TAWNY CREEK out of
// SPUR into SPUR TAWNY CREEK).
function TrailerClientSheet({ trailer, client, onClose, onSaved }) {
  const [clients, setClients] = useState([])
  const [form, setForm] = useState({ label: trailer.label || '', client_id: trailer.client_id || '', new_client_name: '' })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => { fetchClients().then(setClients).catch(() => {}) }, [])

  const ownName = ownClientNameFromLabel(form.label)
  const ownClient = clients.find(c => c.name.trim().toUpperCase() === ownName)
  const canSplit = ownName && ownName !== client.name.trim().toUpperCase()

  function splitOff() {
    setForm(f => ownClient
      ? { ...f, client_id: ownClient.id, new_client_name: '' }
      : { ...f, client_id: 'new', new_client_name: ownName })
  }

  async function save() {
    if (form.client_id === 'new' && !form.new_client_name.trim()) { setError('Give the new client a name.'); return }
    setSaving(true)
    setError('')
    try {
      const client_id = await resolveClientChoice(form)
      await updateTrailer(trailer.id, { label: form.label.trim() || null, client_id })
      onSaved()
    } catch (err) {
      setError(err.message || 'Could not save the trailer.')
      setSaving(false)
    }
  }

  return (
    <Sheet
      title={`Trailer ${trailer.serial_no ? `#${trailer.serial_no}` : ''}`}
      onClose={onClose}
      footer={<PrimaryButton className="w-full" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save'}</PrimaryButton>}
    >
      <p className="text-xs text-gray-500">{trailerIds(trailer)} · {describeLocation(trailer.location)}</p>
      <TrailerClientFields
        clients={clients}
        value={form}
        onChange={patch => setForm(f => ({ ...f, ...patch }))}
        autoFill={false}
        labelHint="The trailer's own name, e.g. its branch or site."
      />
      {canSplit && (
        <button
          type="button"
          onClick={splitOff}
          className="w-full rounded-xl border border-dashed border-blue-400 bg-blue-50 px-3 py-2.5 text-left text-sm text-blue-800 hover:bg-blue-100"
        >
          <span className="font-bold">Give it its own client:</span> {ownName}
          <span className="block text-xs text-blue-700">
            {ownClient ? 'That client already exists; the trailer moves to it.' : 'Adds the client and moves this trailer to it. The rest stay with ' + client.name + '.'}
          </span>
        </button>
      )}
      <ErrorNote>{error}</ErrorNote>
    </Sheet>
  )
}

// One client: their details and each of their trailers by its own name, so a
// grouped client (SPUR, EFF, THE BED CENTRE…) still shows every branch/site.
export default function HoldingsClientPage() {
  const { id } = useParams()
  const [client, setClient] = useState(null)
  const [trailers, setTrailers] = useState(null)
  const [error, setError] = useState('')
  const [term, setTerm] = useState('')
  const [editingClient, setEditingClient] = useState(false)
  const [editingTrailer, setEditingTrailer] = useState(null)
  const [changes, setChanges] = useState([])

  const load = useCallback(() => {
    Promise.all([fetchClient(id), fetchClientTrailers(id), fetchChangeLog({ clientId: id })])
      .then(([c, t, log]) => {
        if (!c) throw new Error('This client was not found.')
        setClient(c)
        setTrailers(t.sort(byName))
        setChanges(log)
      })
      .catch(err => setError(err.message || 'Could not load the client.'))
  }, [id])
  useEffect(() => { load() }, [load])

  const shown = useMemo(() => (trailers || []).filter(t => matchesSearch(t, term)), [trailers, term])
  const due = (trailers || []).filter(t => checkStatus(t).due).length
  const issues = (trailers || []).filter(t => (t.last_issues_count || 0) > 0).length
  const pendingChanges = changes.filter(isPending).length

  if (error) return <div className="p-4 lg:p-8"><ErrorNote>{error}</ErrorNote></div>
  if (!client || !trailers) return <Loading />

  return (
    <div className="p-4 lg:p-8 space-y-4">
      <Link to="/clients" className="inline-flex items-center gap-1 text-sm font-semibold text-gray-600 hover:text-gray-900">
        <ArrowLeft size={16} /> Clients
      </Link>

      <div className="rounded-2xl p-5 text-white" style={{ background: HOLDINGS.black }}>
        <div className="flex items-start gap-3">
          <span className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0" style={{ background: HOLDINGS.blue, color: '#fff' }}>
            {client.insured ? <ShieldCheck size={22} /> : <ShieldOff size={22} />}
          </span>
          <div className="flex-1 min-w-0">
            <h1 className="text-xl font-black leading-tight break-words">{client.name}</h1>
            <p className="text-sm" style={{ color: client.insured ? HOLDINGS.blue : '#ffffff' }}>
              {client.insured ? 'Insured' : <b>Not insured</b>}
              {!client.is_active && ' · No longer a client'}
            </p>
          </div>
          <button type="button" onClick={() => setEditingClient(true)} className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1.5 text-xs font-bold text-gray-900">
            <Pencil size={13} /> Edit
          </button>
        </div>
        {(client.contact_name || client.phone || client.email) && (
          <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-sm text-gray-300">
            {client.contact_name && <span className="inline-flex items-center gap-1"><User size={14} /> {client.contact_name}</span>}
            {client.phone && <a href={`tel:${client.phone}`} className="inline-flex items-center gap-1 hover:text-white"><Phone size={14} /> {client.phone}</a>}
            {client.email && <a href={`mailto:${client.email}`} className="inline-flex items-center gap-1 hover:text-white"><Mail size={14} /> {client.email}</a>}
          </div>
        )}
        {client.notes && <p className="mt-3 text-xs text-gray-400">{client.notes}</p>}
      </div>

      {pendingChanges > 0 && (
        <a href="#changes" className="flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-semibold" style={{ background: HOLDINGS.blue, color: '#ffffff' }}>
          <FilePen size={16} /> A driver changed this client's details: {pendingChanges} change{pendingChanges === 1 ? '' : 's'} to check
          <ChevronRight size={16} className="ml-auto shrink-0" />
        </a>
      )}

      <div className="grid grid-cols-3 gap-3">
        <StatCard label="Trailers" value={trailers.length} dark />
        <StatCard label="Check due" value={due} />
        <StatCard label="With issues" value={issues} />
      </div>

      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-base font-black text-gray-900">Trailers</h2>
          <p className="text-xs text-gray-500">Each trailer by its own name. Tap <Tag size={11} className="inline" /> to rename one or give it its own client.</p>
        </div>
        {trailers.length > 6 && (
          <div className="relative w-full sm:w-64">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input value={term} onChange={e => setTerm(e.target.value)} placeholder="Search these trailers" className={`${inputCls} pl-9 py-2`} />
          </div>
        )}
      </div>

      {trailers.length === 0 && (
        <p className="rounded-2xl border border-dashed border-gray-300 p-6 text-center text-sm text-gray-500">No trailers with this client right now.</p>
      )}

      <div className="space-y-2">
        {shown.map(t => (
          <div key={t.id} className="flex items-stretch gap-2">
            <Link to={`/trailers/${t.id}`} className="flex-1 min-w-0 flex items-center gap-3 bg-white rounded-2xl border border-gray-200 p-3.5 hover:bg-gray-50">
              <span className="w-12 h-12 rounded-xl flex flex-col items-center justify-center shrink-0 leading-none" style={{ background: HOLDINGS.black, color: '#fff' }}>
                <span className="text-[9px] font-semibold tracking-wider" style={{ color: HOLDINGS.blue }}>NO.</span>
                <span className="text-sm font-black">{t.serial_no || '—'}</span>
              </span>
              <span className="flex-1 min-w-0">
                <span className="flex items-center gap-2 min-w-0">
                  <span className="text-sm font-bold text-gray-900 truncate">{trailerName(t)}</span>
                  <StatusPill status={t.status} />
                </span>
                <span className="flex items-center gap-1 text-xs text-gray-500 truncate">
                  <MapPin size={12} className="shrink-0" /> {describeLocation(t.location)}
                </span>
                <span className="block text-[11px] text-gray-400 truncate">{[t.tracker_ref, t.tracker_serial].filter(Boolean).join(' · ')}</span>
              </span>
              <span className="flex flex-col items-end gap-1 shrink-0">
                <CheckPill trailer={t} />
                <ChevronRight size={16} className="text-gray-400" />
              </span>
            </Link>
            <button
              type="button"
              onClick={() => setEditingTrailer(t)}
              className="shrink-0 w-11 rounded-2xl border border-gray-200 bg-white flex items-center justify-center text-gray-500 hover:bg-gray-50 hover:text-gray-900"
              aria-label={`Rename ${trailerName(t)} or change its client`}
              title="Rename or change client"
            >
              <Tag size={16} />
            </button>
          </div>
        ))}
        {trailers.length > 0 && shown.length === 0 && <p className="p-4 text-center text-sm text-gray-500">No trailers match.</p>}
      </div>

      {changes.length > 0 && (
        <section id="changes" className="bg-white rounded-2xl border border-gray-200 p-4 space-y-2 scroll-mt-20">
          <h2 className="flex items-center gap-2 text-sm font-bold text-gray-900"><FilePen size={15} /> Changes to the details</h2>
          <p className="text-xs text-gray-500">Who changed what on this client. Changes by drivers are highlighted until you mark them seen.</p>
          <ChangeLogList entries={changes} isManager onChanged={load} />
        </section>
      )}

      {editingClient && (
        <ClientSheet client={client} onClose={() => setEditingClient(false)} onSaved={() => { setEditingClient(false); load() }} />
      )}
      {editingTrailer && (
        <TrailerClientSheet
          trailer={editingTrailer}
          client={client}
          onClose={() => setEditingTrailer(null)}
          onSaved={() => { setEditingTrailer(null); load() }}
        />
      )}
    </div>
  )
}
