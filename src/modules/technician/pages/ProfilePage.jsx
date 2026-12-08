import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { LogOut, Clock, MapPin, KeyRound, Palette, FolderOpen, ChevronRight } from 'lucide-react'
import { supabase } from '../../../lib/supabase'
import { fetchActiveShift, clockInForWork, clockOutForWork, fetchShiftHistory, onWorkShiftChange } from '../../../shared/services/workShiftService'
import { fetchOnSiteHistory } from '../services/technicianService'
import { requestPasswordChange, fetchPendingPasswordRequest } from '../../users/services/profileService'
import ConfirmDialog from '../../../shared/components/ConfirmDialog'
import ClockHoursSummary from '../../../shared/components/ClockHoursSummary'
import OnSiteSessionsList from '../../../shared/components/OnSiteSessionsList'
import BackgroundAccessCard from '../../../shared/components/BackgroundAccessCard'
import ThemePicker from '../../../shared/components/ThemePicker'
import AvatarUploader from '../../../shared/components/AvatarUploader'
import { forgetThisDevice } from '../../../shared/services/pushService'
import PolicyCard from '../../policies/components/PolicyCard'
import VehicleProfileCard from '../../items/components/vehicles/VehicleProfileCard'
import ToolCheckProfileCard from '../../items/components/toolchecks/ToolCheckProfileCard'
import { formatTime, formatDateTime, formatDate, toDateStr } from '../../../shared/utils/formatDate'
import { describeOnSiteCrew } from '../../../shared/utils/shiftSummary'
import { useClockProof } from '../../../shared/hooks/useClockProof'
import { useLeaderCheck } from '../../../shared/hooks/useLeaderCheck'
import { needsLeaderCode } from '../../../shared/utils/clockCheck'
import { useApprovedClockIn } from '../../../shared/hooks/useApprovedClockIn'
import { useClockOutSelfie } from '../../../shared/hooks/useClockOutSelfie'
import { setClockOutSelfie } from '../../../shared/services/clockRequestService'
import { getCurrentFix } from '../../../shared/utils/geo'
import { useSettings } from '../../settings/settingsStore'

function formatDuration(ms) {
  const totalMinutes = Math.round(ms / 60000)
  const h = Math.floor(totalMinutes / 60)
  const m = totalMinutes % 60
  return h > 0 ? `${h}h ${m}m` : `${m}m`
}

// `detailsOnly`: the Team Member view shows clocking and hours on its own
// Home and My Hours tabs, so its Profile tab leaves those parts out.
export default function ProfilePage({ profile, detailsOnly = false }) {
  const navigate = useNavigate()
  const [shift, setShift] = useState(null)
  const [history, setHistory] = useState([])
  const [onSiteHistory, setOnSiteHistory] = useState([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [confirmClockOut, setConfirmClockOut] = useState(false)
  const [pendingPasswordRequest, setPendingPasswordRequest] = useState(null)
  const [requestingPassword, setRequestingPassword] = useState(false)
  const { method: clockMethod, askProof, recordProof, askApprovedClockInProof, proofDialog } = useClockProof()
  // Workers scan their Team Leader's code (General Settings › Clock-in Button).
  const { askLeaderCode, recordLeaderCheck, leaderDialog } = useLeaderCheck()
  // Team members clock in with their Team Leader's approval + code.
  const { startApprovedClockIn, approvalDialog } = useApprovedClockIn()
  const { askClockOutSelfie, clockOutSelfieDialog } = useClockOutSelfie()
  const techApp = useSettings().technicianApp
  const needCode = needsLeaderCode(profile, techApp)

  function loadHistory() {
    return fetchShiftHistory(profile.id, 200).then(setHistory)
  }

  useEffect(() => {
    Promise.all([
      fetchActiveShift(profile.id).then(setShift),
      loadHistory(),
      fetchOnSiteHistory(profile.id).then(setOnSiteHistory),
    ]).finally(() => setLoading(false))
    fetchPendingPasswordRequest(profile.id).then(setPendingPasswordRequest).catch(() => {})
  }, [profile.id])

  useEffect(() => {
    return onWorkShiftChange(() => {
      fetchActiveShift(profile.id).then(setShift)
      loadHistory()
    })
  }, [profile.id])

  async function handleLogout() {
    await forgetThisDevice()
    await supabase.auth.signOut()
  }

  async function handleRequestPasswordChange() {
    setRequestingPassword(true)
    try {
      await requestPasswordChange(profile.id)
      setPendingPasswordRequest({ requested_at: new Date().toISOString() })
    } finally {
      setRequestingPassword(false)
    }
  }

  async function handleClockIn() {
    if (needCode) {
      // Selfie -> pick Team Leader -> approved -> code. Clocked in only at the end.
      // With facial recognition the face check comes first; its picture is the selfie.
      const pre = await askApprovedClockInProof()
      if (!pre) return
      const shiftId = await startApprovedClockIn({ selfie: pre.face?.photo })
      if (shiftId && pre.face) recordProof('shift_in', { method: 'face', face: pre.face }, { shiftId })
      if (shiftId) setShift(await fetchActiveShift(profile.id))
      return
    }
    setBusy(true)
    try {
      const fix = needCode ? getCurrentFix() : null
      const face = await askProof('shift_in')
      if (!face) return
      const proof = needCode ? await askLeaderCode() : null
      if (needCode && !proof) return
      const s = await clockInForWork(profile.id)
      setShift(s)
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
      await loadHistory()
    } finally {
      setBusy(false)
      setConfirmClockOut(false)
    }
  }

  const historyByDay = history.reduce((acc, s) => {
    const key = toDateStr(s.clock_in)
    acc[key] = acc[key] || []
    acc[key].push(s)
    return acc
  }, {})
  const historyDays = Object.keys(historyByDay).sort((a, b) => b.localeCompare(a))

  return (
    <div className="p-4 space-y-4">
      <h1 className="text-lg font-bold text-gray-900">Profile</h1>

      <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
        <AvatarUploader profile={profile} size={64}>
          <p className="text-sm font-bold text-gray-900">{profile?.full_name}</p>
          <p className="text-xs text-gray-500 capitalize">{profile?.role}</p>
        </AvatarUploader>
        <div className="text-sm text-gray-600 space-y-1 pt-2 border-t border-gray-100">
          {profile?.email && <p>{profile.email}</p>}
          {profile?.phone && <p>{profile.phone}</p>}
          {profile?.companies?.name && <p className="text-gray-400">{profile.companies.name}</p>}
        </div>
      </div>

      <Link
        to="/profile/documents"
        className="bg-white rounded-xl border border-gray-200 p-4 flex items-center gap-3 active:bg-gray-50"
      >
        <FolderOpen size={20} className="text-amber-500 shrink-0" />
        <div className="flex-1 min-w-0">
          <p className="text-sm font-bold text-gray-900">My Documents</p>
          <p className="text-xs text-gray-500">ID, driver's licence, photos and videos</p>
        </div>
        <ChevronRight size={16} className="text-gray-400 shrink-0" />
      </Link>

      <PolicyCard profile={profile} className="p-4" />

      {(detailsOnly || !techApp.showTools) && <VehicleProfileCard profile={profile} className="p-4" />}
      {(detailsOnly || !techApp.showTools) && <ToolCheckProfileCard profile={profile} className="p-4" />}

      <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-gray-900">
          <Palette size={16} /> Appearance
        </div>
        <ThemePicker />
        <p className="text-xs text-gray-400">Saved on this device only.</p>
      </div>

      {!detailsOnly && (
      <>
      <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-gray-900">
          <Clock size={16} /> Work Shift
        </div>
        {loading ? (
          <p className="text-sm text-gray-400">Loading…</p>
        ) : shift ? (
          <>
            <p className="text-xs text-gray-500">Clocked in at {formatTime(shift.clock_in)}</p>
            <button
              disabled={busy}
              onClick={() => setConfirmClockOut(true)}
              className="w-full bg-indigo-600 text-white text-sm font-semibold py-2.5 rounded-xl disabled:opacity-50"
            >
              Clock Out for the Day
            </button>
          </>
        ) : (
          <button
            disabled={busy}
            onClick={handleClockIn}
            className="w-full bg-blue-600 text-white text-sm font-semibold py-2.5 rounded-xl disabled:opacity-50"
          >
            Clock In for the Day
          </button>
        )}
      </div>

      {/* Native app only — renders nothing in a browser tab. */}
      <BackgroundAccessCard />

      <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-gray-900">
          <Clock size={16} /> Hours Summary
        </div>
        {loading ? (
          <p className="text-sm text-gray-400">Loading…</p>
        ) : (
          <ClockHoursSummary shifts={history} onSiteSessions={onSiteHistory} />
        )}
      </div>

      <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-gray-900">
          <Clock size={16} /> Clock History
        </div>
        {loading ? (
          <p className="text-sm text-gray-400">Loading…</p>
        ) : historyDays.length === 0 ? (
          <p className="text-sm text-gray-400">No completed shifts yet.</p>
        ) : (
          <div className="space-y-3">
            {historyDays.map(day => {
              const shifts = historyByDay[day]
              const totalMs = shifts.reduce((sum, s) => sum + (new Date(s.clock_out) - new Date(s.clock_in)), 0)
              return (
                <div key={day} className="border-t border-gray-100 pt-2 first:border-t-0 first:pt-0">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-gray-500">{formatDate(day)}</p>
                    <p className="text-xs font-semibold text-gray-700">{formatDuration(totalMs)}</p>
                  </div>
                  {shifts.map(s => (
                    <p key={s.id} className="text-xs text-gray-400">
                      {formatDateTime(s.clock_in)} – {formatDateTime(s.clock_out)}
                      {s.clocked_out_by && s.clocked_out_by !== profile.id && (
                        <span className="text-amber-600"> (clocked out by {s.clocked_out_by_profile?.full_name || 'admin'})</span>
                      )}
                      {s.auto_clocked_out && <span className="text-amber-600"> (clocked out automatically)</span>}
                    </p>
                  ))}
                </div>
              )
            })}
          </div>
        )}
      </div>

      <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-gray-900">
          <MapPin size={16} /> On-Site Sessions ({onSiteHistory.length})
        </div>
        {loading ? (
          <p className="text-sm text-gray-400">Loading…</p>
        ) : (
          <OnSiteSessionsList
            sessions={onSiteHistory}
            pageSize={10}
            renderWith={describeOnSiteCrew}
            onOpenJob={s => s.appointment_id && navigate(`/jobs/${s.appointment_id}`)}
            emptyLabel="No on-site records yet."
          />
        )}
      </div>
      </>
      )}

      {pendingPasswordRequest ? (
        <div className="w-full flex items-center justify-center gap-2 bg-amber-50 border border-amber-200 text-amber-700 text-sm font-semibold py-2.5 rounded-xl">
          <KeyRound size={16} /> Password change requested
        </div>
      ) : (
        <button
          onClick={handleRequestPasswordChange}
          disabled={requestingPassword}
          className="w-full flex items-center justify-center gap-2 bg-white border border-gray-200 text-gray-700 text-sm font-semibold py-2.5 rounded-xl disabled:opacity-50"
        >
          <KeyRound size={16} /> {requestingPassword ? 'Requesting…' : 'Request Password Change'}
        </button>
      )}

      <button
        onClick={handleLogout}
        className="w-full flex items-center justify-center gap-2 bg-white border border-gray-200 text-red-600 text-sm font-semibold py-2.5 rounded-xl"
      >
        <LogOut size={16} /> Log Out
      </button>

      {confirmClockOut && (
        <ConfirmDialog
          title="Clock out for the day?"
          message="This ends your daily work shift record."
          confirmLabel="Clock Out"
          busy={busy}
          onConfirm={handleClockOut}
          onCancel={() => setConfirmClockOut(false)}
        />
      )}

      {proofDialog}
      {leaderDialog}
      {approvalDialog}
      {clockOutSelfieDialog}
    </div>
  )
}
