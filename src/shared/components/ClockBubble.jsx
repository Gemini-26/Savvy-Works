import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Clock, X, MapPin, MapPinOff, UserPlus, Truck, Users, QrCode, HardHat } from 'lucide-react'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { useLocationTracking } from '../../hooks/useLocationTracking'
import { fetchActiveShift, clockInForWork, clockOutForWork, onWorkShiftChange, fetchClockedInUsers, clockOutUserForWork } from '../services/workShiftService'
import { fetchOpenTeamShifts, clockInTeamMembers, clockOutTeamMember, onTeamShiftChange } from '../services/teamShiftService'
import { useClockProof } from '../hooks/useClockProof'
import { fetchFaceEnrolment } from '../services/faceService'
import { preloadFaceEngine } from '../utils/faceEngine'
import SelectTeamModal from '../../modules/technician/components/SelectTeamModal'
import JobSitePicker from './JobSitePicker'
import { useFloatingBubble } from '../hooks/useFloatingBubble'
import ClockedInColumns from './ClockedInColumns'
import ClockInNotice from './ClockInNotice'
import RefreshButton from './RefreshButton'
import { useSettings } from '../../modules/settings/settingsStore'
import { canClockInCasuals, isOwnCasualShift, teamClockRules, canClockOutTeamShift, userClockRules, canClockOutUserShift } from '../utils/teamClockRules'
import LeaderCodeModal from './LeaderCodeModal'
import { useLeaderCheck } from '../hooks/useLeaderCheck'
import { useApprovedClockIn } from '../hooks/useApprovedClockIn'
import { useClockOutSelfie } from '../hooks/useClockOutSelfie'
import { setClockOutSelfie, setTeamShiftSelfie, uploadClockSelfie } from '../services/clockRequestService'
import { usePersonPhotos } from '../hooks/usePersonPhotos'
import { useClockRequests } from '../hooks/useClockRequests'
import { needsLeaderCode, canShowLeaderCode } from '../utils/clockCheck'
import { recordClockCheck } from '../services/clockCheckService'
import { getCurrentFix } from '../utils/geo'

function formatElapsed(ms) {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(totalSeconds / 3600)
  const m = Math.floor((totalSeconds % 3600) / 60)
  const s = totalSeconds % 60
  const pad = n => String(n).padStart(2, '0')
  return `${pad(h)}:${pad(m)}:${pad(s)}`
}


export default function ClockBubble() {
  const { profile, isAdmin } = useCurrentUser()
  const [shift, setShift] = useState(null)
  const [loaded, setLoaded] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  // Everyone on the team who is clocked in, company-wide. What the bubble
  // SHOWS is narrower (see teamShifts below); the full set is only used to
  // grey out already-clocked-in people in the picker.
  const [openTeamShifts, setOpenTeamShifts] = useState([])
  const [teamModal, setTeamModal] = useState(null)       // null | 'with' | 'dropoff'
  const [teamJob, setTeamJob] = useState(null)         // the job number they are clocked in on
  const [teamBusy, setTeamBusy] = useState(false)
  const [teamError, setTeamError] = useState(null)
  const [teamNote, setTeamNote] = useState(null)         // { tone: 'green' | 'amber', text }
  const [outBusyId, setOutBusyId] = useState(null)       // key of the person being clocked out
  const [showMyCode, setShowMyCode] = useState(false)    // Team Leader's QR up
  const {
    attachButton, style: bubbleStyle, placement, moved: bubbleMoved, dragging,
    resetPosition, consumeDragClick, handlers: dragHandlers,
  } = useFloatingBubble({ panelWidth: 460 })
  const techView = useSettings().technicianApp
  // The clock-in notice (General Settings › Clock-in Button): shown before
  // every clock-in from this button; the clock-in only goes ahead after
  // "I understand". Holds the action waiting on that answer.
  const [noticeFor, setNoticeFor] = useState(null)
  const withNotice = action => {
    if (techView.clockNoticeOn && techView.clockNotice?.trim()) setNoticeFor(() => action)
    else action()
  }
  // Everyone clocked in on their own login (team leaders, and users who used
  // to be team members), company-wide.
  const [openUserShifts, setOpenUserShifts] = useState([])

  useEffect(() => {
    if (!profile?.id) return
    fetchActiveShift(profile.id).then(setShift).finally(() => setLoaded(true))
  }, [profile?.id])

  useEffect(() => {
    if (!profile?.id) return
    return onWorkShiftChange(() => {
      fetchActiveShift(profile.id).then(setShift)
    })
  }, [profile?.id])

  useEffect(() => {
    if (!profile?.id) return
    const refresh = () => fetchOpenTeamShifts().then(setOpenTeamShifts).catch(() => {})
    refresh()
    return onTeamShiftChange(refresh)
  }, [profile?.id])

  // Other people clock themselves in on their own phones, which this one
  // hears nothing about — so look again every minute, and on our own changes.
  useEffect(() => {
    if (!profile?.id) return
    const refresh = () => fetchClockedInUsers().then(setOpenUserShifts).catch(() => {})
    refresh()
    const timer = setInterval(refresh, 60_000)
    const off = onWorkShiftChange(refresh)
    return () => { clearInterval(timer); off() }
  }, [profile?.id])

  // The database can close a clock behind the app's back (the automatic 17:00
  // clock-out, an admin closing a shift) and a phone that was asleep misses the
  // live signal — so look again whenever the app comes back to the front.
  useEffect(() => {
    if (!profile?.id) return
    function onVisible() {
      if (document.hidden) return
      fetchActiveShift(profile.id).then(setShift).catch(() => {})
      fetchOpenTeamShifts().then(setOpenTeamShifts).catch(() => {})
      fetchClockedInUsers().then(setOpenUserShifts).catch(() => {})
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [profile?.id])

  // Someone else may have clocked a team member in or out since this phone
  // last looked — catch up whenever the panel is opened.
  useEffect(() => {
    if (!open || !profile?.id) return
    fetchOpenTeamShifts().then(setOpenTeamShifts).catch(() => {})
    fetchClockedInUsers().then(setOpenUserShifts).catch(() => {})
  }, [open, profile?.id])

  // Who this person sees as clocked in. Admins see everyone; what a technician
  // sees is set in General Settings › Clock-in Button (default: everyone).
  const seeAllLeaders = isAdmin || techView.clockLeaders !== 'own'
  const seeAllAssistants = isAdmin || techView.clockAssistants !== 'own'
  // What they may do to team members (General Settings › Clock-in Button).
  const teamRules = teamClockRules(profile, isAdmin, techView)
  // "Clock-in Casual" (General Settings › Clock-in Button › Who can clock in casuals).
  const mayClockCasuals = canClockInCasuals(profile, techView)
  // ...and to other users (people with a login) — Team Leaders only.
  const userRules = userClockRules(profile, isAdmin, techView)

  // Team members (no login), clocked in by a technician.
  const teamShifts = seeAllAssistants ? openTeamShifts : openTeamShifts.filter(t => t.clocked_in_by === profile?.id)

  // Clock-in requests this person answers (Team Leaders and admins), and the
  // people who clocked in with their approval. Workers never answer any.
  const {
    count: requestCount, section: requestSection, dialogs: requestDialogs, approvedShifts,
  } = useClockRequests(needsLeaderCode(profile, techView) ? null : profile, isAdmin)

  const roleLabel = r => (r === 'admin' ? 'Admin' : r === 'viewer' ? 'Office' : r === 'driver' ? 'Driver' : 'Technician')
  const leaders = []
  const assistants = []
  for (const w of openUserShifts) {
    const p = w.profiles
    if (!p) continue
    const isMe = p.id === profile?.id
    // People this leader approved (clock-in request) or clocked in themselves
    // are always theirs to see, whatever "Who is clocked in" is set to.
    const approved = Object.prototype.hasOwnProperty.call(approvedShifts, w.id)
    const mine = approved || (!!w.clocked_in_by && w.clocked_in_by === profile?.id)
    const person = {
      key: `u-${w.id}`, name: p.full_name || 'User', clockIn: w.clock_in, isMe,
      approvedByMe: approved,
      userShift: w,
      canClockOut: canClockOutUserShift(userRules, w, profile?.id, approved),
    }
    if (p.former_team_member_id) {
      if (seeAllAssistants || isMe || mine) assistants.push({ ...person, sub: p.former_team_member?.role_title || 'Assistant' })
    } else if (seeAllLeaders || isMe || mine) {
      leaders.push({ ...person, sub: roleLabel(p.role) })
    }
  }
  for (const t of teamShifts) {
    assistants.push({
      key: `t-${t.id}`,
      name: t.team_members?.full_name || 'Team member',
      sub: t.team_members?.role_title || (t.team_members?.is_casual ? 'Casual' : 'Team member'),
      clockIn: t.clock_in,
      place: (t.mode === 'drop_off' || t.site_label) ? `${t.mode === 'drop_off' ? 'Drop-off' : 'Job'}${t.site_label ? `: ${t.site_label}` : ''}` : null,
      teamShift: t,
      canClockOut: canClockOutTeamShift(teamRules, t, profile?.id) || isOwnCasualShift(t, profile?.id, mayClockCasuals),
    })
  }
  assistants.sort((a, b) => new Date(a.clockIn) - new Date(b.clockIn))
  const clockedInCount = leaders.length + assistants.length

  const ticking = !!shift || clockedInCount > 0
  useEffect(() => {
    if (!ticking) return
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [ticking])

  const location = useLocationTracking(shift?.id ?? null)
  const { method: clockMethod, askProof, recordProof, askApprovedClockInProof, proofDialog } = useClockProof()
  const { askLeaderCode, recordLeaderCheck, leaderDialog } = useLeaderCheck()
  // Workers scan their Team Leader's code; Team Leaders show theirs
  // (General Settings › Clock-in Button › Leader code).
  const needCode = needsLeaderCode(profile, techView)
  const showCodeButton = canShowLeaderCode(profile, techView)
  // Team members clock in with their Team Leader's approval + code
  // (useApprovedClockIn); Team Leaders and admins answer those requests.
  const { startApprovedClockIn, approvalDialog } = useApprovedClockIn()
  const { askClockOutSelfie, clockOutSelfieDialog } = useClockOutSelfie()
  const { askPersonPhotos, personPhotosDialog } = usePersonPhotos()

  // Anyone who clocks in with their face gets the face models fetched quietly
  // ahead of time, so the first clock-in of the day doesn't wait on them.
  useEffect(() => {
    if (!profile?.id) return
    fetchFaceEnrolment()
      .then(e => { if (e.profileIds.has(profile.id)) preloadFaceEngine() })
      .catch(() => {})
  }, [profile?.id])

  if (!profile?.id || !loaded) return null
  // Who gets the button at all (General Settings › Clock-in Button).
  const buttonRoles = techView.clockButtonRoles
  if (Array.isArray(buttonRoles) && !buttonRoles.includes(profile.role || 'technician')) return null

  async function handleClockIn() {
    if (needCode) {
      // Selfie -> pick Team Leader -> approved -> code. Clocked in only at the end.
      // With facial recognition the face check comes first; its picture is the selfie.
      const pre = await askApprovedClockInProof()
      if (!pre) return
      const shiftId = await startApprovedClockIn({ selfie: pre.face?.photo })
      if (shiftId && pre.face) recordProof('shift_in', { method: 'face', face: pre.face }, { shiftId })
      if (shiftId) {
        setShift(await fetchActiveShift(profile.id))
        setNow(Date.now())
      }
      return
    }
    setBusy(true)
    try {
      // Start the GPS now so it's ready by the time they've scanned.
      const fix = needCode ? getCurrentFix() : null
      const face = await askProof('shift_in')
      if (!face) return
      const proof = needCode ? await askLeaderCode() : null
      if (needCode && !proof) return
      const s = await clockInForWork(profile.id)
      setShift(s)
      setNow(Date.now())
      recordProof('shift_in', face, { shiftId: s.id })
      if (needCode) recordLeaderCheck(s.id, 'in', proof, fix)
    } finally {
      setBusy(false)
    }
  }

  async function handleClockOut() {
    setBusy(true)
    try {
      const fix = needCode ? getCurrentFix() : null
      // Team members on "Photo only" keep their clock-out selfie on the shift;
      // everyone else proves it the way General Settings › Clock-in Button says.
      const selfieOut = needCode && clockMethod === 'photo'
      const outSelfie = selfieOut ? await askClockOutSelfie() : null
      if (selfieOut && !outSelfie) return
      const face = selfieOut ? null : await askProof('shift_out')
      if (!selfieOut && !face) return
      await clockOutForWork(shift.id)
      if (selfieOut) setClockOutSelfie(shift.id, outSelfie).catch(() => {})
      else recordProof('shift_out', face, { shiftId: shift.id })
      if (needCode) recordLeaderCheck(shift.id, 'out', { method: 'none' }, fix, { quiet: true })
      setShift(null)
      setOpen(false)
    } finally {
      setBusy(false)
    }
  }

  function openTeamModal(kind) {
    setTeamError(null)
    setTeamNote(null)
    setTeamJob(null)
    setTeamModal(kind)
  }

  function closeTeamModal() {
    if (teamBusy) return
    setTeamModal(null)
    setTeamJob(null)
    setTeamError(null)
  }

  async function handleTeamClockIn(ids, _faceChecks, people = []) {
    const dropOff = teamModal === 'dropoff'
    const casual = teamModal === 'casual'
    if (!teamJob) {
      setTeamError(dropOff
        ? 'Pick or type the job site you are dropping them at.'
        : 'Pick or type the job number you are clocking them in on.')
      return
    }
    // A photo of each person first; cancelling clocks nobody in.
    const photos = await askPersonPhotos(ids.map(id => people.find(p => p.id === id) || { id, full_name: 'Team member' }))
    if (!photos) return
    setTeamBusy(true)
    setTeamError(null)
    try {
      const paths = {}
      await Promise.all(ids.map(async id => { paths[id] = await uploadClockSelfie(photos[id], 'team-clock-ins') }))
      const { done, shifts = [], failed } = await clockInTeamMembers(ids, {
        mode: dropOff ? 'drop_off' : 'with_technician',
        job: teamJob,
      })
      await Promise.all(shifts.map(s => setTeamShiftSelfie(s.id, 'in', paths[s.teamMemberId]).catch(() => {})))
      if (done.length > 0) {
        const where = ` ${dropOff ? 'at' : 'on'} ${teamJob.job_ref || teamJob.site_text || 'the job'}`
        const who = `${done.length} ${casual ? 'casual' : 'team member'}${done.length === 1 ? '' : 's'}`
        setTeamNote(failed.length > 0
          ? { tone: 'amber', text: `${who} clocked in${where}. ${failed.length} could not be: ${failed[0].message}.` }
          : { tone: 'green', text: `${who} clocked in${where}.` })
        setTeamModal(null)
        setTeamJob(null)
      } else {
        setTeamError(failed[0]?.message || 'Could not clock them in.')
      }
    } catch (err) {
      setTeamError(err.message || 'Could not clock them in.')
    } finally {
      setTeamBusy(false)
    }
  }

  async function handleUserClockOut(person) {
    setOutBusyId(person.key)
    setTeamNote(null)
    try {
      const fix = getCurrentFix()
      await clockOutUserForWork(person.userShift.id)
      fix.then(where => recordClockCheck(person.userShift.id, 'out', { method: 'leader_phone' }, where))
      setTeamNote({ tone: 'green', text: `${person.name} clocked out.` })
    } catch (err) {
      setTeamNote({ tone: 'amber', text: err.message || 'Could not clock them out.' })
    } finally {
      fetchClockedInUsers().then(setOpenUserShifts).catch(() => {})
      setOutBusyId(null)
    }
  }

  function handlePersonClockOut(person) {
    if (person.teamShift) handleTeamClockOut(person.teamShift, person.key)
    else if (person.userShift) handleUserClockOut(person)
  }

  async function handleTeamClockOut(t, key) {
    setOutBusyId(key)
    setTeamNote(null)
    try {
      await clockOutTeamMember(t.id)
      setTeamNote({ tone: 'green', text: `${t.team_members?.full_name || 'Team member'} clocked out.` })
    } catch (err) {
      setTeamNote({ tone: 'amber', text: err.message || 'Could not clock them out.' })
      fetchOpenTeamShifts().then(setOpenTeamShifts).catch(() => {})
    } finally {
      setOutBusyId(null)
    }
  }

  const elapsed = shift ? formatElapsed(now - new Date(shift.clock_in).getTime()) : null
  // In the picker: the people this person can see are greyed out as clocked in.
  // With "Ones they clocked in" (General Settings), another technician's
  // clocked-in people are left out of the picker too, so they stay unseen.
  const clockedInTeamIds = new Set(teamShifts.map(t => t.team_member_id))
  const hiddenTeamIds = new Set(
    openTeamShifts.map(t => t.team_member_id).filter(id => !clockedInTeamIds.has(id)),
  )
  // Team members with their own log-in who already clocked in on their own
  // phone: greyed out in the team picker, so nobody is clocked in twice.
  const pickerDisabledIds = new Set(clockedInTeamIds)
  for (const w of openUserShifts) {
    const formerId = w.profiles?.former_team_member_id
    if (formerId) { pickerDisabledIds.add(formerId); hiddenTeamIds.delete(formerId) }
  }

  return (
    <div className="fixed z-[9997] select-none" style={bubbleStyle}>
      <div className="relative">
      {open && (
        <div
          className={`absolute ${placement.above ? 'bottom-full mb-2' : 'top-full mt-2'} bg-white border border-gray-200 rounded-xl shadow-xl p-4 overflow-y-auto`}
          style={{ left: placement.offsetX, width: placement.width, maxHeight: placement.maxHeight }}
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-gray-900 uppercase tracking-wide">Work Shift</span>
            <div className="flex items-center gap-3">
              <RefreshButton label="Refresh" className="text-[11px] font-semibold text-blue-600 disabled:opacity-60" />
              <button onClick={() => setOpen(false)} className="text-gray-400 hover:text-gray-600" aria-label="Close">
                <X size={14} />
              </button>
            </div>
          </div>
          {shift ? (
            <>
              <p className="text-2xl font-mono font-bold text-gray-900 tabular-nums mb-1">{elapsed}</p>
              <p className="text-xs text-gray-500 mb-3">
                Clocked in at {new Date(shift.clock_in).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </p>

              <div className="flex items-center justify-between mb-1 py-1.5 border-t border-b border-gray-100">
                <span className="flex items-center gap-1.5 text-xs font-medium text-gray-700">
                  {location.enabled ? <MapPin size={13} className="text-emerald-600" /> : <MapPinOff size={13} className="text-gray-400" />}
                  Share my location
                </span>
                <button
                  role="switch"
                  aria-checked={location.enabled}
                  onClick={() => location.toggle(!location.enabled)}
                  className={`relative w-9 h-5 rounded-full transition-colors flex-shrink-0 ${location.enabled ? 'bg-emerald-500' : 'bg-gray-300'}`}
                >
                  <span className={`absolute top-0.5 left-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${location.enabled ? 'translate-x-4' : ''}`} />
                </button>
              </div>
              {location.enabled && (
                <p className={`text-[11px] mb-3 ${location.status === 'denied' ? 'text-red-600' : location.status === 'granted' ? 'text-emerald-600' : 'text-gray-400'}`}>
                  {location.status === 'requesting' && (location.isNative ? 'Waiting for permission…' : 'Waiting for browser permission…')}
                  {location.status === 'granted' && 'Sharing your live location.'}
                  {location.status === 'reconnecting' && 'Reconnecting GPS…'}
                  {location.status === 'denied' && (location.isNative
                    ? 'Blocked — allow Location for Savvy Works in your phone’s app settings, then toggle off/on.'
                    : "Blocked — allow location in your browser's site settings, then toggle off/on.")}
                  {location.status === 'unsupported' && 'Location isn’t available on this device/browser.'}
                </p>
              )}
              {/* Tracking is running but only survives while the app is on
                  screen — the "all the time" grant lives behind a disclosure
                  screen on the Profile page, so point there rather than
                  prompting from inside a toggle. */}
              {location.enabled && location.isNative && location.status === 'granted' && !location.backgroundReady && (
                <Link
                  to="/profile"
                  onClick={() => setOpen(false)}
                  className="block text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1.5 mb-3"
                >
                  Stops when your screen locks — finish setup under Profile → Background Access.
                </Link>
              )}
              {!location.enabled && <div className="mb-3" />}

              <button
                disabled={busy}
                onClick={handleClockOut}
                className="w-full bg-red-600 text-white text-sm font-semibold py-2 rounded-lg disabled:opacity-50"
              >
                Clock Out
              </button>
            </>
          ) : (
            <>
              <p className="text-xs text-gray-500 mb-3">Not clocked in.</p>
              <button
                disabled={busy}
                onClick={() => withNotice(handleClockIn)}
                className="w-full bg-blue-600 text-white text-sm font-semibold py-2 rounded-lg disabled:opacity-50"
              >
                Clock In
              </button>
              {needCode && (
                <p className="mt-1.5 text-[11px] text-gray-500">Take a selfie and pick your Team Leader. Once they approve, enter the code on their phone.</p>
              )}
            </>
          )}

          {requestSection}

          {/* Team Leaders show a code their workers scan when they clock in. */}
          {showCodeButton && (
            <button
              type="button"
              onClick={() => setShowMyCode(true)}
              className="mt-2 w-full flex items-center justify-center gap-2 bg-gray-900 text-white text-xs font-semibold py-2 rounded-lg"
            >
              <QrCode size={14} /> My clock-in code (for my team)
            </button>
          )}

          {/* Team members have no login, so the person holding the phone
              clocks them in and out. */}
          {(teamRules.canClockIn || mayClockCasuals || teamNote) && (
          <div className="mt-3 pt-3 border-t border-gray-100 space-y-2">
            <span className="block text-xs font-bold text-gray-900 uppercase tracking-wide">Team</span>
            {teamRules.canClockIn && (
              <>
                <button
                  type="button"
                  onClick={() => withNotice(() => openTeamModal('with'))}
                  className="w-full flex items-center justify-center gap-2 bg-blue-50 border border-blue-200 text-blue-700 text-xs font-semibold py-2 rounded-lg"
                >
                  <UserPlus size={14} /> Clock-in Team member
                </button>
                <button
                  type="button"
                  onClick={() => withNotice(() => openTeamModal('dropoff'))}
                  className="w-full flex items-center justify-center gap-2 bg-blue-50 border border-blue-200 text-blue-700 text-xs font-semibold py-2 rounded-lg"
                >
                  <Truck size={14} /> Drop-off and clock-in Team member
                </button>
              </>
            )}
            {mayClockCasuals && (
              <button
                type="button"
                onClick={() => withNotice(() => openTeamModal('casual'))}
                className="w-full flex items-center justify-center gap-2 bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold py-2 rounded-lg"
              >
                <HardHat size={14} /> Clock-in Casual
              </button>
            )}
            {teamNote && (
              <p className={`text-[11px] ${teamNote.tone === 'green' ? 'text-emerald-700' : 'text-amber-700'}`}>{teamNote.text}</p>
            )}

          </div>
          )}

          <div className="mt-3 pt-3 border-t border-gray-100">
            <span className="block text-xs font-bold text-gray-900 uppercase tracking-wide mb-2">
              Clocked in now ({clockedInCount})
            </span>
            <ClockedInColumns
              leaders={leaders}
              assistants={assistants}
              now={now}
              onClockOut={handlePersonClockOut}
              outBusyId={outBusyId}
            />
          </div>

          <p className="mt-3 pt-2 border-t border-gray-100 text-[10px] text-gray-400 leading-snug">
            In the way? Drag the clock button anywhere on the screen.
            {bubbleMoved && (
              <button type="button" onClick={resetPosition} className="ml-1 text-blue-600 font-semibold">
                Put it back
              </button>
            )}
          </p>
        </div>
      )}

      <button
        ref={attachButton}
        {...dragHandlers}
        onClick={() => { if (!consumeDragClick()) setOpen(o => !o) }}
        style={{ touchAction: 'none' }}
        title="Tap to open · drag to move"
        className={`flex items-center gap-2 rounded-full shadow-lg px-3 py-2.5 font-mono text-sm font-semibold transition-colors
          ${dragging ? 'cursor-grabbing ring-2 ring-blue-400 scale-105' : 'cursor-grab'}
          ${shift ? 'bg-emerald-600 text-white' : 'bg-white text-gray-600 border border-gray-200'}`}
      >
        <Clock size={16} className={shift ? 'animate-pulse' : ''} />
        {shift ? elapsed : 'Clock In'}
        {requestCount > 0 && (
          <span className="flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-bold" title={`${requestCount} clock-in request${requestCount === 1 ? '' : 's'} to answer`}>
            {requestCount}
          </span>
        )}
        {clockedInCount > 0 && (
          <span
            className={`flex items-center gap-1 text-xs ${shift ? 'text-emerald-100' : 'text-blue-600'}`}
            title={`${clockedInCount} ${clockedInCount === 1 ? 'person' : 'people'} clocked in`}
          >
            <Users size={13} />{clockedInCount}
          </span>
        )}
      </button>
      </div>

      {teamModal && (
        <SelectTeamModal
          heading={teamModal === 'dropoff' ? 'Drop-off and clock-in' : teamModal === 'casual' ? 'Clock-in Casual' : 'Clock-in Team member'}
          intro={teamModal === 'dropoff'
            ? 'Pick who you are dropping off, and the job site below (or add one that is not listed). They are clocked in at that site from now.'
            : teamModal === 'casual'
              ? 'Pick the casual (or add a new one), and the job number they are working on below. They are clocked in from now until they are clocked out.'
              : 'Pick who is with you, and the job number they are working on below (or add one that is not listed). They are clocked in from now until they are clocked out.'}
          casualOnly={teamModal === 'casual'}
          confirmLabel={n => (n > 0
            ? `${teamModal === 'dropoff' ? 'Drop off & clock in' : 'Clock in'} ${n} ${teamModal === 'casual' ? 'casual' : 'team member'}${n === 1 ? '' : 's'}`
            : teamModal === 'casual' ? 'Pick a casual' : 'Pick a team member')}
          busyLabel="Clocking in…"
          busy={teamBusy}
          disabledIds={pickerDisabledIds}
          hiddenIds={hiddenTeamIds}
          requireSelection
          confirmDisabled={!teamJob}
          onConfirm={handleTeamClockIn}
          onClose={closeTeamModal}
        >
          <JobSitePicker
            value={teamJob}
            onChange={setTeamJob}
            label={teamModal === 'dropoff' ? 'Drop-off job site' : 'Job number'}
            addLabel={teamModal === 'dropoff' ? 'New drop-off job site' : 'New job number'}
          />
          {teamError && (
            <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-3 py-2 rounded">{teamError}</div>
          )}
        </SelectTeamModal>
      )}
      {proofDialog}
      {leaderDialog}
      {approvalDialog}
      {clockOutSelfieDialog}
      {personPhotosDialog}
      {requestDialogs}
      {showMyCode && <LeaderCodeModal onClose={() => setShowMyCode(false)} />}
      {noticeFor && (
        <ClockInNotice
          text={techView.clockNotice}
          onCancel={() => setNoticeFor(null)}
          onContinue={() => { const action = noticeFor; setNoticeFor(null); action() }}
        />
      )}
    </div>
  )
}
