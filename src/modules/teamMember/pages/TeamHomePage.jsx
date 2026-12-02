import { useEffect, useState } from 'react'
import { Clock, MapPin, MapPinOff, UserCheck, Hourglass } from 'lucide-react'
import { fetchActiveShift, clockInForWork, clockOutForWork, onWorkShiftChange } from '../../../shared/services/workShiftService'
import { clockOutTeamMember, onTeamShiftChange } from '../../../shared/services/teamShiftService'
import { fetchMyOpenRequest, setClockOutSelfie, setTeamShiftSelfie } from '../../../shared/services/clockRequestService'
import { fetchMyOpenTeamShift, fetchMyClockIns, teamPlace } from '../services/teamMemberAppService'
import { useApprovedClockIn } from '../../../shared/hooks/useApprovedClockIn'
import { useClockOutSelfie } from '../../../shared/hooks/useClockOutSelfie'
import { useClockProof } from '../../../shared/hooks/useClockProof'
import { canClockInCasuals } from '../../../shared/utils/teamClockRules'
import TeamCasualsCard from '../components/TeamCasualsCard'
import { useLocationTracking } from '../../../hooks/useLocationTracking'
import BackgroundAccessCard from '../../../shared/components/BackgroundAccessCard'
import { needsLeaderCode } from '../../../shared/utils/clockCheck'
import { useSettings } from '../../settings/settingsStore'
import { formatTime } from '../../../shared/utils/formatDate'

function elapsed(fromIso, now) {
  const s = Math.max(0, Math.floor((now - new Date(fromIso).getTime()) / 1000))
  const pad = n => String(n).padStart(2, '0')
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`
}

function hoursText(ms) {
  const m = Math.max(0, Math.round(ms / 60000))
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`
}

const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.toISOString() }

// Home: am I clocked in, who clocked me in and where, and the one button I need.
export default function TeamHomePage({ profile }) {
  const techApp = useSettings().technicianApp
  const [own, setOwn] = useState(null)          // my own clock-in (work_shifts)
  const [team, setTeam] = useState(null)        // a Team Leader's clock-in for me
  const [request, setRequest] = useState(null)  // waiting for approval
  const [today, setToday] = useState([])
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [now, setNow] = useState(() => Date.now())
  const [tick, setTick] = useState(0)
  const { startApprovedClockIn, approvalDialog } = useApprovedClockIn()
  const { askClockOutSelfie, clockOutSelfieDialog } = useClockOutSelfie()
  // Face or photo, as General Settings › Clock-in Button says for team members.
  const { method: clockMethod, askProof, recordProof, askApprovedClockInProof, proofDialog } = useClockProof()
  const location = useLocationTracking(own?.id ?? null)

  useEffect(() => {
    if (!profile?.id) return
    let stopped = false
    async function look() {
      try {
        const [o, t, r, d] = await Promise.all([
          fetchActiveShift(profile.id),
          fetchMyOpenTeamShift(profile.former_team_member_id),
          fetchMyOpenRequest(profile.id).catch(() => null),
          fetchMyClockIns(profile, startOfToday()),
        ])
        if (stopped) return
        setOwn(o); setTeam(t); setRequest(r?.status === 'pending' || r?.status === 'approved' ? r : null); setToday(d)
      } catch (err) {
        if (!stopped) setError(err.message || 'Could not load your clock')
      } finally {
        if (!stopped) setLoaded(true)
      }
    }
    look()
    // A Team Leader may clock me in or out from their phone at any time.
    const timer = setInterval(look, 30000)
    const offWork = onWorkShiftChange(look)
    const offTeam = onTeamShiftChange(look)
    const onVisible = () => { if (!document.hidden) look() }
    document.addEventListener('visibilitychange', onVisible)
    return () => { stopped = true; clearInterval(timer); offWork(); offTeam(); document.removeEventListener('visibilitychange', onVisible) }
  }, [profile, tick])

  const open = own || team
  useEffect(() => {
    if (!open) return
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [open])

  const refresh = () => setTick(t => t + 1)

  async function handleClockIn() {
    setError(null)
    if (needsLeaderCode(profile, techApp)) {
      // (Face check ->) selfie -> pick Team Leader -> approved -> code.
      const pre = await askApprovedClockInProof()
      if (pre) {
        const shiftId = await startApprovedClockIn({ selfie: pre.face?.photo })
        if (shiftId && pre.face) recordProof('shift_in', { method: 'face', face: pre.face }, { shiftId })
      }
    } else {
      const proof = await askProof('shift_in')
      if (proof) {
        setBusy(true)
        try {
          const s = await clockInForWork(profile.id)
          recordProof('shift_in', proof, { shiftId: s.id })
        } catch (err) { setError(err.message) } finally { setBusy(false) }
      }
    }
    refresh()
  }

  async function handleClockOut() {
    setError(null)
    // A Team Leader's clock-in, or "Photo only", takes a selfie; otherwise the face check.
    const selfieOut = !own || clockMethod === 'photo'
    const path = selfieOut ? await askClockOutSelfie() : null
    if (selfieOut && !path) return
    const proof = selfieOut ? null : await askProof('shift_out')
    if (!selfieOut && !proof) return
    setBusy(true)
    try {
      if (own) {
        await clockOutForWork(own.id)
        if (path) await setClockOutSelfie(own.id, path).catch(() => {})
        else recordProof('shift_out', proof, { shiftId: own.id })
      } else if (team) {
        await clockOutTeamMember(team.id)
        await setTeamShiftSelfie(team.id, 'out', path).catch(() => {})
      }
    } catch (err) {
      setError(err.message || 'Could not clock you out')
    } finally {
      setBusy(false)
      refresh()
    }
  }

  const todayMs = today.reduce((sum, s) => sum + ((s.clockOut ? new Date(s.clockOut).getTime() : now) - new Date(s.clockIn).getTime()), 0)
  const firstName = profile?.full_name?.trim().split(/\s+/)[0] || ''

  return (
    <div className="p-4 space-y-4">
      <h1 className="text-lg font-bold text-gray-900">Hi {firstName}</h1>

      <div className={`rounded-2xl border p-5 space-y-4 ${open ? 'bg-emerald-50 border-emerald-200' : 'bg-white border-gray-200'}`}>
        {!loaded ? (
          <p className="text-sm text-gray-400">Loading…</p>
        ) : open ? (
          <>
            <div className="flex items-center gap-2 text-sm font-bold text-emerald-800">
              <Clock size={18} /> You are clocked in
            </div>
            <p className="text-4xl font-mono font-bold text-gray-900 tabular-nums">{elapsed(open.clock_in, now)}</p>
            {team ? (
              <div className="text-sm text-gray-700 space-y-1">
                <p className="flex items-center gap-1.5"><UserCheck size={15} className="text-emerald-700" />
                  Clocked in by <b>{team.clocked_in_by_profile?.full_name?.trim() || 'your Team Leader'}</b> at {formatTime(team.clock_in)}
                </p>
                {teamPlace(team) && <p className="flex items-center gap-1.5"><MapPin size={15} className="text-emerald-700" />{teamPlace(team)}</p>}
              </div>
            ) : (
              <p className="text-sm text-gray-700">Since {formatTime(own.clock_in)}, on your phone.</p>
            )}

            {own && (
              <div className="flex items-center justify-between py-2 border-t border-emerald-200">
                <span className="flex items-center gap-1.5 text-xs font-medium text-gray-700">
                  {location.enabled ? <MapPin size={13} className="text-emerald-600" /> : <MapPinOff size={13} className="text-gray-400" />}
                  Share my location
                </span>
                <button role="switch" aria-checked={location.enabled} onClick={() => location.toggle(!location.enabled)}
                  className={`relative w-9 h-5 rounded-full transition-colors ${location.enabled ? 'bg-emerald-500' : 'bg-gray-300'}`}>
                  <span className={`absolute top-0.5 left-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${location.enabled ? 'translate-x-4' : ''}`} />
                </button>
              </div>
            )}

            <button type="button" disabled={busy} onClick={handleClockOut}
              className="w-full bg-red-600 text-white text-base font-bold py-3.5 rounded-xl disabled:opacity-50">
              Clock Out
            </button>
            <p className="text-[11px] text-gray-500 text-center">You'll take a selfie to clock out.</p>
          </>
        ) : request ? (
          <>
            <div className="flex items-center gap-2 text-sm font-bold text-amber-700"><Hourglass size={18} /> Waiting for approval</div>
            <p className="text-sm text-gray-700">
              {request.status === 'approved'
                ? <><b>{request.decided_by_name?.trim()}</b> approved you. Enter the code on their phone to finish clocking in.</>
                : <>Your request is with <b>{request.leader?.full_name?.trim() || 'your Team Leader'}</b>. You're not clocked in yet.</>}
            </p>
            <button type="button" onClick={handleClockIn} className="w-full bg-blue-600 text-white text-base font-bold py-3.5 rounded-xl">
              {request.status === 'approved' ? 'Enter the code' : 'Open my request'}
            </button>
          </>
        ) : (
          <>
            <div className="flex items-center gap-2 text-sm font-bold text-gray-700"><Clock size={18} /> You are not clocked in</div>
            <button type="button" disabled={busy} onClick={handleClockIn}
              className="w-full bg-emerald-600 text-white text-base font-bold py-3.5 rounded-xl disabled:opacity-50">
              Clock In
            </button>
            <p className="text-[11px] text-gray-500 text-center">
              Take a selfie and pick your Team Leader. Once they approve, enter the code on their phone.
              If your Team Leader clocks you in on their phone, it shows here.
            </p>
          </>
        )}
        {error && <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-3 py-2 rounded-lg">{error}</div>}
      </div>

      <div className="bg-white rounded-xl border border-gray-200 p-4 flex items-center justify-between">
        <span className="text-sm text-gray-600">Hours today</span>
        <span className="text-lg font-bold text-gray-900 tabular-nums">{hoursText(todayMs)}</span>
      </div>

      {/* Clock-in Casual (General Settings › Clock-in Button). */}
      {canClockInCasuals(profile, techApp) && <TeamCasualsCard profile={profile} />}

      {/* Native app only — keeps location going with the screen off. */}
      {own && <BackgroundAccessCard />}

      {approvalDialog}
      {clockOutSelfieDialog}
      {proofDialog}
    </div>
  )
}
