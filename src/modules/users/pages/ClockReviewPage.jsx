import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronLeft, ChevronRight, MapPin, QrCode, Keyboard, Smartphone, Ban, UserCheck } from 'lucide-react'
import PageContainer from '../../../shared/components/PageContainer.jsx'
import PageHeader from '../../../shared/components/PageHeader'
import EmptyState from '../../../shared/components/EmptyState'
import { fetchClockReview, fetchTeamClockReview, markClockReviewed } from '../../../shared/services/clockCheckService'
import { fetchFaceCheckPhotoUrls } from '../../../shared/services/faceService'
import { CLOCK_CHECK_STATUS, inStatusOf, shiftLight } from '../../../shared/utils/clockCheck'
import { FACE_STATUS } from '../../../shared/utils/faceCheck'
import { formatDistance } from '../../../shared/utils/geo'
import { formatTime, formatDateLong, toDateStr } from '../../../shared/utils/formatDate'

const LIGHT = {
  green: { dot: 'bg-emerald-500', chip: 'bg-emerald-50 text-emerald-800 border-emerald-200', card: 'border-gray-200' },
  amber: { dot: 'bg-amber-400',   chip: 'bg-amber-50 text-amber-800 border-amber-200',       card: 'border-amber-300' },
  red:   { dot: 'bg-red-500',     chip: 'bg-red-50 text-red-700 border-red-200',             card: 'border-red-300' },
  gray:  { dot: 'bg-gray-300',    chip: 'bg-gray-50 text-gray-600 border-gray-200',          card: 'border-gray-200' },
}

const METHOD = {
  qr:           { icon: QrCode,     label: 'Scanned QR' },
  typed:        { icon: Keyboard,   label: 'Typed code' },
  none:         { icon: Ban,        label: 'No code' },
  leader_phone: { icon: Smartphone, label: 'On leader\'s phone' },
}

const FILTERS = [
  { id: 'look',    label: 'Needs a look' },
  { id: 'workers', label: 'Team members & casuals' },
  { id: 'all',     label: 'Everyone' },
]

function dayBounds(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number)
  return { from: new Date(y, m - 1, d).toISOString(), to: new Date(y, m - 1, d + 1).toISOString() }
}

function shiftDay(dateStr, delta) {
  const [y, m, d] = dateStr.split('-').map(Number)
  return toDateStr(new Date(y, m - 1, d + delta))
}

// Google Maps directions between the two phones, so an admin can see the gap.
// A clock-in a Team Leader did for someone: no code, so no traffic light —
// who did it, where the leader's phone was, and the photos.
function TeamClockCard({ row, photos }) {
  const pics = [
    { key: 'in', label: 'Photo by leader', url: photos[row.in_selfie], path: row.in_selfie },
    { key: 'out', label: 'Clock-out selfie', url: photos[row.out_selfie], path: row.out_selfie },
  ]
  const where = [row.job_ref, row.site_label].filter(Boolean).join(' · ')
  const link = mapsLink(row.in_lat, row.in_lng)
  return (
    <div className={`bg-white rounded-xl border p-3 sm:p-4 ${row.in_selfie ? 'border-gray-200' : 'border-amber-300'}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <div className="min-w-0">
          {row.profile_id
            ? <Link to={`/users/${row.profile_id}`} className="text-sm font-semibold text-gray-900 hover:underline">{row.full_name?.trim()}</Link>
            : <Link to={`/users/team/${row.team_member_id}`} className="text-sm font-semibold text-gray-900 hover:underline">{row.full_name?.trim()}</Link>}
          <span className="ml-2 text-xs text-gray-500">{row.is_casual ? 'Casual' : (row.role_title || 'Team member')}{row.profile_id ? ' · has log-in' : ''}</span>
        </div>
        <span className="text-xs text-gray-600 tabular-nums">
          {formatTime(row.clock_in)} – {row.clock_out ? formatTime(row.clock_out) : 'still in'}
          {row.auto_clocked_out && <span className="ml-1 text-gray-400">(auto 17:00)</span>}
        </span>
      </div>
      <p className="text-xs text-gray-600 mt-1">
        Clocked in by <b>{row.clocked_in_by_name?.trim() || 'a Team Leader'}</b>
        {row.mode === 'drop_off' ? ' (drop-off)' : ''}
        {where ? ` · ${where}` : ''}
        {row.clocked_out_by_name ? <> · out by <b>{row.clocked_out_by_name.trim()}</b></> : ''}
        {link && <> · <a href={link} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline">leader's phone on map</a></>}
      </p>
      {!row.in_selfie && <p className="text-xs text-amber-700 mt-1">No photo of the person was taken (clocked in before photos were required, or the upload failed).</p>}
      <div className="flex gap-2 flex-wrap mt-2">
        {pics.filter(p => p.path).map(p => (
          <div key={p.key} className="text-center">
            {p.url ? (
              <a href={p.url} target="_blank" rel="noreferrer">
                <img src={p.url} alt={`${p.label}: ${row.full_name}`} className="w-16 h-16 rounded-lg object-cover bg-gray-100" />
              </a>
            ) : (
              <div className="w-16 h-16 rounded-lg bg-gray-100 text-gray-400 text-[10px] flex items-center justify-center px-1">No photo</div>
            )}
            <span className="block mt-0.5 text-[10px] font-semibold text-gray-600">{p.label}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

function mapsLink(lat, lng, lLat, lLng) {
  if (lat == null) return null
  if (lLat == null) return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`
  return `https://www.google.com/maps/dir/?api=1&origin=${lat},${lng}&destination=${lLat},${lLng}&travelmode=walking`
}

function CheckLine({ title, status, method, leaderName, distance, allowed, link, skipReason }) {
  if (!status) return null
  const s = CLOCK_CHECK_STATUS[status] || { light: 'gray', label: status, text: '' }
  const m = METHOD[method]
  const MethodIcon = m?.icon
  return (
    <div className="text-xs space-y-0.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-semibold text-gray-700 w-16 shrink-0">{title}</span>
        <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-semibold ${LIGHT[s.light].chip}`}>
          <span className={`w-1.5 h-1.5 rounded-full ${LIGHT[s.light].dot}`} />{s.label}
        </span>
        {m && (
          <span className="inline-flex items-center gap-1 text-gray-500">
            <MethodIcon size={12} />{m.label}
          </span>
        )}
        {leaderName && <span className="text-gray-500">· {leaderName}</span>}
        {distance != null && (
          <span className={status === 'far' ? 'text-red-700 font-semibold' : 'text-gray-500'}>
            · {formatDistance(distance)} apart{allowed ? ` (allowed ${formatDistance(allowed)})` : ''}
          </span>
        )}
        {link && (
          <a href={link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-blue-600 hover:underline">
            <MapPin size={11} /> Map
          </a>
        )}
      </div>
      <p className="text-gray-500 pl-[4.4rem]">
        {s.text}{skipReason === 'no_leader' ? ' They said their Team Leader wasn\'t there.' : ''}
      </p>
    </div>
  )
}

export function ShiftCard({ row, photos, onReviewed }) {
  const [note, setNote] = useState(row.review_note || '')
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const light = shiftLight(row)
  const inStatus = inStatusOf(row)

  async function save() {
    setBusy(true)
    setError(null)
    try {
      await markClockReviewed(row.shift_id, note)
      setOpen(false)
      await onReviewed()
    } catch (err) {
      setError(err.message || 'Could not save')
    } finally {
      setBusy(false)
    }
  }

  // Face checks (status from face matching) plus the plain selfies team
  // members take when they clock in (with their request) and clock out.
  const selfies = [
    { key: 'in', label: 'In', status: row.face_in_status, url: photos[row.face_in_photo] },
    { key: 'out', label: 'Out', status: row.face_out_status, url: photos[row.face_out_photo] },
    { key: 'in-selfie', label: 'Clock-in', status: row.in_selfie ? 'photo' : null, url: photos[row.in_selfie] },
    { key: 'out-selfie', label: 'Clock-out', status: row.out_selfie ? 'photo' : null, url: photos[row.out_selfie] },
  ].filter(x => x.status)

  return (
    <div className={`bg-white rounded-xl border p-3 sm:p-4 ${LIGHT[light].card}`}>
      <div className="flex items-start gap-3">
        <span className={`mt-1.5 w-3 h-3 rounded-full shrink-0 ${LIGHT[light].dot}`} title={light} />
        <div className="flex-1 min-w-0 space-y-2">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <div className="min-w-0">
              <Link to={`/users/${row.profile_id}`} className="text-sm font-semibold text-gray-900 hover:underline">{row.full_name || 'User'}</Link>
              <span className="ml-2 text-xs text-gray-500">{row.is_worker ? (row.role_title || 'Team member') : 'Team Leader'}</span>
            </div>
            <span className="text-xs text-gray-600 tabular-nums">
              {formatTime(row.clock_in)} – {row.clock_out ? formatTime(row.clock_out) : 'still in'}
              {row.auto_clocked_out && <span className="ml-1 text-gray-400">(auto 17:00)</span>}
            </span>
          </div>

          {(row.clocked_in_by_name || row.clocked_out_by_name) && (
            <p className="text-xs text-gray-500">
              {row.clocked_in_by_name && <>Clocked in by <b>{row.clocked_in_by_name}</b>. </>}
              {row.clocked_out_by_name && <>Clocked out by <b>{row.clocked_out_by_name}</b>.</>}
            </p>
          )}

          {inStatus ? (
            <CheckLine
              title="Clock-in"
              status={inStatus}
              method={row.in_method}
              leaderName={row.in_leader_name}
              distance={row.in_distance}
              allowed={row.in_allowed}
              link={mapsLink(row.in_lat, row.in_lng, row.in_leader_lat, row.in_leader_lng)}
              skipReason={row.in_skip_reason}
            />
          ) : (
            <p className="text-xs text-gray-400">Team Leader: no code needed.</p>
          )}
          {row.requested_at && (
            <p className="text-xs text-gray-600">
              Tapped Clock In at <b>{formatTime(row.requested_at)}</b>
              {row.approved_by_name && <> · approved by <b>{row.approved_by_name}</b>{row.approved_at ? ` at ${formatTime(row.approved_at)}` : ''}</>}
              {row.clock_code && <> · code <span className="font-mono font-semibold tracking-wider">{row.clock_code}</span></>}
            </p>
          )}
          <CheckLine
            title="Clock-out"
            status={row.out_status}
            method={row.out_method === 'none' ? null : row.out_method}
            leaderName={row.out_leader_name}
            distance={row.out_distance}
            link={mapsLink(row.out_lat, row.out_lng)}
          />

          {selfies.length > 0 && (
            <div className="flex gap-2 flex-wrap">
              {selfies.map(s => {
                const f = FACE_STATUS[s.status]
                return (
                  <div key={s.key} className="text-center">
                    {s.url ? (
                      <a href={s.url} target="_blank" rel="noreferrer">
                        <img src={s.url} alt={`${s.label} selfie of ${row.full_name}`} className="w-16 h-16 rounded-lg object-cover bg-gray-100" />
                      </a>
                    ) : (
                      <div className="w-16 h-16 rounded-lg bg-gray-100 text-gray-400 text-[10px] flex items-center justify-center px-1">No photo</div>
                    )}
                    <span className={`block mt-0.5 text-[10px] font-semibold ${s.status === 'photo' ? 'text-gray-600' : s.status === 'mismatch' ? 'text-red-700' : s.status === 'match' ? 'text-emerald-700' : 'text-amber-700'}`}>
                      {s.status === 'photo' ? `${s.label} selfie` : `${s.label}: ${f?.label || s.status}`}
                    </span>
                  </div>
                )
              })}
            </div>
          )}

          {row.reviewed_at && !open ? (
            <p className="text-xs text-emerald-700">
              ✓ Reviewed by {row.reviewed_by_name || 'an admin'}{row.review_note ? `: “${row.review_note}”` : ''}
              <button type="button" onClick={() => setOpen(true)} className="ml-2 text-blue-600 hover:underline">Edit</button>
            </p>
          ) : open ? (
            <div className="space-y-2">
              <input
                value={note}
                onChange={e => setNote(e.target.value)}
                placeholder="Note (optional), e.g. spoke to Lee — they were on site"
                className="w-full px-3 py-1.5 text-sm rounded-lg border border-gray-300 focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
              {error && <p className="text-xs text-red-600">{error}</p>}
              <div className="flex gap-2">
                <button type="button" disabled={busy} onClick={save} className="bg-blue-600 text-white text-xs font-semibold px-3 py-1.5 rounded-lg disabled:opacity-50">
                  {busy ? 'Saving…' : 'Mark reviewed'}
                </button>
                <button type="button" onClick={() => setOpen(false)} className="text-xs text-gray-600 px-3 py-1.5 border border-gray-300 rounded-lg">Cancel</button>
              </div>
            </div>
          ) : light !== 'green' && (
            <button type="button" onClick={() => setOpen(true)} className="text-xs font-semibold text-blue-600 hover:underline">
              Mark reviewed…
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

// Users › Clock-in Review: every day shift with its leader-code check, GPS
// distance and selfies, one traffic light each. Flag only — this page is
// where the flags land.
export default function ClockReviewPage() {
  const [day, setDay] = useState(() => toDateStr(new Date()))
  const [filter, setFilter] = useState('look')
  const [rows, setRows] = useState([])
  const [teamRows, setTeamRows] = useState([])   // clock-ins a Team Leader did for someone
  const [photos, setPhotos] = useState({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const [reloadKey, setReloadKey] = useState(0)
  const load = useCallback(() => setReloadKey(k => k + 1), [])

  useEffect(() => {
    let cancelled = false
    const { from, to } = dayBounds(day)
    Promise.all([fetchClockReview(from, to), fetchTeamClockReview(from, to).catch(() => [])])
      .then(([data, team]) => {
        if (cancelled) return
        setRows(data)
        setTeamRows(team)
        setError(null)
        fetchFaceCheckPhotoUrls([
          ...data.flatMap(r => [r.face_in_photo, r.face_out_photo, r.in_selfie, r.out_selfie]),
          ...team.flatMap(r => [r.in_selfie, r.out_selfie]),
        ])
          .then(urls => { if (!cancelled) setPhotos(urls) })
          .catch(() => {})
      })
      .catch(err => {
        if (cancelled) return
        setError(/clock_review|does not exist|PGRST202/i.test(err.message || '') || err.code === 'PGRST202'
          ? 'The Clock-in Review is not set up in the database yet (migration 20261201100000).'
          : err.message || 'Could not load the clock-ins')
        setRows([])
      })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [day, reloadKey])

  function changeDay(next) {
    if (!next || next === day) return
    setLoading(true)
    setDay(next)
  }

  const counts = useMemo(() => {
    const c = { green: 0, amber: 0, red: 0, gray: 0 }
    for (const r of rows) c[shiftLight(r)]++
    return c
  }, [rows])

  const shown = rows.filter(r => {
    if (filter === 'all') return true
    if (filter === 'workers') return r.is_worker
    const light = shiftLight(r)
    return (light === 'red' || light === 'amber') && !r.reviewed_at
  })

  const isToday = day === toDateStr(new Date())

  return (
    <PageContainer>
      <PageHeader
        title="Clock-in Review"
        subtitle="Did people really clock in with their Team Leader? Each day shift gets a light from the leader code, the distance between the two phones and the selfie. Nothing here ever stopped anyone clocking in."
      />

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg mt-4">{error}</div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => changeDay(shiftDay(day, -1))} className="p-1.5 rounded-lg border border-gray-300 text-gray-600" aria-label="Previous day">
            <ChevronLeft size={16} />
          </button>
          <input
            type="date"
            value={day}
            max={toDateStr(new Date())}
            onChange={e => changeDay(e.target.value)}
            className="px-2 py-1.5 text-sm rounded-lg border border-gray-300"
          />
          <button type="button" disabled={isToday} onClick={() => changeDay(shiftDay(day, 1))} className="p-1.5 rounded-lg border border-gray-300 text-gray-600 disabled:opacity-40" aria-label="Next day">
            <ChevronRight size={16} />
          </button>
        </div>
        <span className="text-sm text-gray-600">{formatDateLong(dayBounds(day).from)}</span>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {FILTERS.map(f => (
          <button
            key={f.id}
            type="button"
            onClick={() => setFilter(f.id)}
            className={`text-xs font-semibold px-3 py-1.5 rounded-full border ${filter === f.id ? 'bg-gray-900 text-white border-gray-900' : 'border-gray-300 text-gray-600'}`}
          >
            {f.label}
          </button>
        ))}
        <span className="ml-auto flex items-center gap-3 text-xs text-gray-600">
          <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-red-500" />{counts.red}</span>
          <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-amber-400" />{counts.amber}</span>
          <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />{counts.green}</span>
        </span>
      </div>

      <div className="mt-4 space-y-3">
        {loading ? (
          <p className="text-sm text-gray-400">Loading…</p>
        ) : shown.length === 0 ? (
          <EmptyState
            title={filter === 'look' ? 'Nothing to look at' : 'No clock-ins'}
            description={filter === 'look'
              ? (rows.length ? 'Every clock-in this day is green or already reviewed.' : 'Nobody clocked in this day.')
              : 'Nobody clocked in this day.'}
          />
        ) : (
          shown.map(r => <ShiftCard key={r.shift_id} row={r} photos={photos} onReviewed={load} />)
        )}
      </div>

      {!loading && teamRows.length > 0 && (
        <div className="mt-8">
          <h2 className="flex items-center gap-2 text-base font-bold text-gray-900"><UserCheck size={18} /> Clocked in by a Team Leader ({teamRows.length})</h2>
          <p className="text-xs text-gray-500 mt-0.5 mb-3">
            Clock-ins a Team Leader did for someone on their own phone ("Clock-in Team member" / "Drop-off"), with the photo they took of each person.
          </p>
          <div className="space-y-3">
            {teamRows.map(r => <TeamClockCard key={r.shift_id} row={r} photos={photos} />)}
          </div>
        </div>
      )}
    </PageContainer>
  )
}
