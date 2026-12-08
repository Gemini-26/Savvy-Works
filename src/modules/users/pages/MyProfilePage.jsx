import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Mail, Phone, Building2, Pencil, Clock, Palette, FolderOpen, ChevronRight } from 'lucide-react'
import PageContainer from '../../../shared/components/PageContainer.jsx'
import ThemePicker from '../../../shared/components/ThemePicker'
import PolicyCard from '../../policies/components/PolicyCard'
import VehicleProfileCard from '../../items/components/vehicles/VehicleProfileCard'
import ToolCheckProfileCard from '../../items/components/toolchecks/ToolCheckProfileCard'
import { fetchActiveShift, clockInForWork, clockOutForWork, fetchShiftHistory, onWorkShiftChange } from '../../../shared/services/workShiftService'
import { formatTime, formatDateTime, formatDate, toDateStr } from '../../../shared/utils/formatDate'
import ClockHoursSummary from '../../../shared/components/ClockHoursSummary'
import BackgroundAccessCard from '../../../shared/components/BackgroundAccessCard'
import AvatarUploader from '../../../shared/components/AvatarUploader'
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

export default function MyProfilePage({ profile }) {
  const [shift, setShift] = useState(null)
  const [history, setHistory] = useState([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const { method: clockMethod, askProof, recordProof, askApprovedClockInProof, proofDialog } = useClockProof()
  // Workers scan their Team Leader's code (General Settings › Clock-in Button).
  const { askLeaderCode, recordLeaderCheck, leaderDialog } = useLeaderCheck()
  // Team members clock in with their Team Leader's approval + code.
  const { startApprovedClockIn, approvalDialog } = useApprovedClockIn()
  const { askClockOutSelfie, clockOutSelfieDialog } = useClockOutSelfie()
  const needCode = needsLeaderCode(profile, useSettings().technicianApp)

  function loadHistory(profileId) {
    return fetchShiftHistory(profileId, 200).then(setHistory)
  }

  useEffect(() => {
    if (!profile?.id) return
    Promise.all([
      fetchActiveShift(profile.id).then(setShift),
      loadHistory(profile.id),
    ]).finally(() => setLoading(false))
  }, [profile?.id])

  useEffect(() => {
    if (!profile?.id) return
    return onWorkShiftChange(() => {
      fetchActiveShift(profile.id).then(setShift)
      loadHistory(profile.id)
    })
  }, [profile?.id])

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
      await loadHistory(profile.id)
    } finally {
      setBusy(false)
    }
  }

  if (!profile) {
    return (
      <PageContainer>
        <p className="text-sm text-gray-400">Loading…</p>
      </PageContainer>
    )
  }

  const historyByDay = history.reduce((acc, s) => {
    const key = toDateStr(s.clock_in)
    acc[key] = acc[key] || []
    acc[key].push(s)
    return acc
  }, {})
  const historyDays = Object.keys(historyByDay).sort((a, b) => b.localeCompare(a))

  return (
    <PageContainer>
      <div>
        <h1 className="text-2xl font-bold text-gray-900">My Profile</h1>
        <p className="text-sm text-gray-500 mt-0.5">Your account details</p>
      </div>

      <div className="bg-white rounded-xl border border-gray-200 p-6 max-w-lg space-y-5">
        <AvatarUploader profile={profile} size={72}>
          <p className="text-lg font-bold text-gray-900">{profile.full_name}</p>
          <p className="text-sm text-gray-500 capitalize">{profile.role}</p>
        </AvatarUploader>

        <div className="space-y-2 pt-2 border-t border-gray-100">
          {profile.email && (
            <p className="flex items-center gap-2 text-sm text-gray-600">
              <Mail size={14} className="text-gray-400" /> {profile.email}
            </p>
          )}
          {profile.phone && (
            <p className="flex items-center gap-2 text-sm text-gray-600">
              <Phone size={14} className="text-gray-400" /> {profile.phone}
            </p>
          )}
          {profile.companies?.name && (
            <p className="flex items-center gap-2 text-sm text-gray-600">
              <Building2 size={14} className="text-gray-400" /> {profile.companies.name}
            </p>
          )}
        </div>

        <Link
          to={`/users/${profile.id}`}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-600 hover:text-blue-700 pt-2"
        >
          <Pencil size={14} /> Edit profile
        </Link>
      </div>

      <Link
        to="/profile/documents"
        className="bg-white rounded-xl border border-gray-200 p-6 max-w-lg flex items-center gap-3 hover:border-blue-300 transition-colors"
      >
        <FolderOpen size={20} className="text-amber-500 shrink-0" />
        <div className="flex-1 min-w-0">
          <p className="text-sm font-bold text-gray-900">My Documents</p>
          <p className="text-xs text-gray-500">ID, driver's licence, photos and videos</p>
        </div>
        <ChevronRight size={16} className="text-gray-400 shrink-0" />
      </Link>

      <PolicyCard profile={profile} className="p-6 max-w-lg" />

      <VehicleProfileCard profile={profile} className="p-6 max-w-lg" />
      <ToolCheckProfileCard profile={profile} className="p-6 max-w-lg" />

      <div className="bg-white rounded-xl border border-gray-200 p-6 max-w-lg space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-gray-900">
          <Palette size={16} /> Appearance
        </div>
        <ThemePicker />
        <p className="text-xs text-gray-400">Saved on this device only.</p>
      </div>

      <div className="bg-white rounded-xl border border-gray-200 p-6 max-w-lg space-y-3">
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
              onClick={handleClockOut}
              className="bg-red-600 text-white text-sm font-semibold px-4 py-2 rounded-lg disabled:opacity-50"
            >
              Clock Out
            </button>
          </>
        ) : (
          <button
            disabled={busy}
            onClick={handleClockIn}
            className="bg-blue-600 text-white text-sm font-semibold px-4 py-2 rounded-lg disabled:opacity-50"
          >
            Clock In
          </button>
        )}
      </div>

      {/* Native app only — renders nothing in a browser tab. */}
      <BackgroundAccessCard className="max-w-lg" />

      <div className="bg-white rounded-xl border border-gray-200 p-6 max-w-lg space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-gray-900">
          <Clock size={16} /> Hours Summary
        </div>
        {loading ? (
          <p className="text-sm text-gray-400">Loading…</p>
        ) : (
          <ClockHoursSummary shifts={history} />
        )}
      </div>

      <div className="bg-white rounded-xl border border-gray-200 p-6 max-w-lg space-y-3">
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

      {proofDialog}
      {leaderDialog}
      {approvalDialog}
      {clockOutSelfieDialog}
    </PageContainer>
  )
}
