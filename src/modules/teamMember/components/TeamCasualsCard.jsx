import { useEffect, useState } from 'react'
import { HardHat } from 'lucide-react'
import SelectTeamModal from '../../technician/components/SelectTeamModal'
import JobSitePicker from '../../../shared/components/JobSitePicker'
import { usePersonPhotos } from '../../../shared/hooks/usePersonPhotos'
import { clockInTeamMembers, clockOutTeamMember, fetchOpenTeamShifts, onTeamShiftChange } from '../../../shared/services/teamShiftService'
import { setTeamShiftSelfie, uploadClockSelfie } from '../../../shared/services/clockRequestService'
import { formatTime } from '../../../shared/utils/formatDate'

// "Clock-in Casual" on the Team Member app's home (team members don't have the
// floating clock button): pick or add a casual, take their photo, pick the
// job — and clock out the casuals you clocked in. Shown only when General
// Settings › Clock-in Button lets team members clock in casuals.
export default function TeamCasualsCard({ profile }) {
  const [mine, setMine] = useState([])          // open casual clock-ins I made
  const [picking, setPicking] = useState(false)
  const [job, setJob] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [note, setNote] = useState(null)
  const [outId, setOutId] = useState(null)
  const { askPersonPhotos, personPhotosDialog } = usePersonPhotos()

  useEffect(() => {
    if (!profile?.id) return
    const look = () => fetchOpenTeamShifts()
      .then(all => setMine(all.filter(t => t.team_members?.is_casual && t.clocked_in_by === profile.id)))
      .catch(() => {})
    look()
    return onTeamShiftChange(look)
  }, [profile?.id])

  function close() {
    if (busy) return
    setPicking(false)
    setJob(null)
    setError(null)
  }

  async function clockIn(ids, _faces, people = []) {
    if (!job) { setError('Pick or type the job number you are clocking them in on.'); return }
    const photos = await askPersonPhotos(ids.map(id => people.find(p => p.id === id) || { id, full_name: 'Casual' }))
    if (!photos) return
    setBusy(true)
    setError(null)
    try {
      const paths = {}
      await Promise.all(ids.map(async id => { paths[id] = await uploadClockSelfie(photos[id], 'team-clock-ins') }))
      const { done, shifts = [], failed } = await clockInTeamMembers(ids, { mode: 'with_technician', job })
      await Promise.all(shifts.map(s => setTeamShiftSelfie(s.id, 'in', paths[s.teamMemberId]).catch(() => {})))
      if (done.length > 0) {
        const who = `${done.length} casual${done.length === 1 ? '' : 's'}`
        setNote(failed.length > 0 ? `${who} clocked in. ${failed.length} could not be: ${failed[0].message}.` : `${who} clocked in.`)
        setPicking(false)
        setJob(null)
      } else {
        setError(failed[0]?.message || 'Could not clock them in.')
      }
    } catch (err) {
      setError(err.message || 'Could not clock them in.')
    } finally {
      setBusy(false)
    }
  }

  async function clockOut(t) {
    setOutId(t.id)
    setNote(null)
    try {
      await clockOutTeamMember(t.id)
      setNote(`${t.team_members?.full_name?.trim() || 'Casual'} clocked out.`)
    } catch (err) {
      setNote(err.message || 'Could not clock them out.')
    } finally {
      setOutId(null)
    }
  }

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
      <div className="flex items-center gap-2 text-sm font-bold text-gray-900"><HardHat size={16} className="text-amber-600" /> Casuals</div>
      <button type="button" onClick={() => { setNote(null); setPicking(true) }}
        className="w-full flex items-center justify-center gap-2 bg-amber-50 border border-amber-200 text-amber-800 text-sm font-semibold py-2.5 rounded-lg">
        <HardHat size={15} /> Clock-in Casual
      </button>
      {mine.length > 0 && (
        <div className="space-y-1.5">
          {mine.map(t => (
            <div key={t.id} className="flex items-center justify-between gap-2 rounded-lg border border-gray-200 px-3 py-2">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-gray-900 truncate">{t.team_members?.full_name?.trim() || 'Casual'}</p>
                <p className="text-[11px] text-gray-500">In {formatTime(t.clock_in)}{t.jobs?.job_ref ? ` · ${t.jobs.job_ref}` : t.site_label ? ` · ${t.site_label}` : ''}</p>
              </div>
              <button type="button" disabled={outId === t.id} onClick={() => clockOut(t)}
                className="text-xs font-semibold text-red-600 disabled:opacity-50 shrink-0">
                {outId === t.id ? 'Clocking out…' : 'Clock out'}
              </button>
            </div>
          ))}
        </div>
      )}
      {note && <p className="text-xs text-gray-600">{note}</p>}

      {picking && (
        <SelectTeamModal
          casualOnly
          heading="Clock-in Casual"
          intro="Pick the casual (or add a new one), and the job number they are working on below. They are clocked in from now until they are clocked out."
          confirmLabel={n => (n > 0 ? `Clock in ${n} casual${n === 1 ? '' : 's'}` : 'Pick a casual')}
          busyLabel="Clocking in…"
          busy={busy}
          disabledIds={new Set(mine.map(t => t.team_member_id))}
          requireSelection
          confirmDisabled={!job}
          onConfirm={clockIn}
          onClose={close}
        >
          <JobSitePicker value={job} onChange={setJob} />
          {error && <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-3 py-2 rounded">{error}</div>}
        </SelectTeamModal>
      )}
      {personPhotosDialog}
    </div>
  )
}
