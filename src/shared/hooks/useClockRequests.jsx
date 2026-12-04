import { useEffect, useRef, useState } from 'react'
import { X, Check, Loader2, KeyRound } from 'lucide-react'
import Avatar from '../components/Avatar'
import { getCurrentFix } from '../utils/geo'
import ApprovedCodeModal from '../components/ApprovedCodeModal'
import { fetchRequestsToAnswer, decideClockIn, fetchMyApprovedShifts } from '../services/clockRequestService'
import { fetchFaceCheckPhotoUrls } from '../services/faceService'

const POLL_MS = 15000
const timeOf = iso => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

// The Team Leader's side of an approved clock-in (see useApprovedClockIn):
// clock-in requests sent to them (admins: everyone's), a pop-up for each new
// one (leaders only), Approve / Reject, and the code to show after approving.
//
//   const { count, section, dialogs } = useClockRequests(profile, isAdmin)
//   count    — requests waiting (for a badge)
//   section  — the list, for the clock button's panel (null when empty)
//   dialogs  — render once, anywhere
//   approvedShifts — { [work_shift id]: approver name } for people who
//                    clocked in with this leader's approval (last 24 hours)
export function useClockRequests(profile, isAdmin) {
  const [requests, setRequests] = useState([])
  const [approvedShifts, setApprovedShifts] = useState({})
  const [deciding, setDeciding] = useState(null)   // the request in the Approve/Reject dialog
  const [shown, setShown] = useState(null)         // { request, code, token, expiresAt }
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [photos, setPhotos] = useState({})
  const seen = useRef(null)

  const [tick, setTick] = useState(0)            // bump to look again now

  useEffect(() => {
    if (!profile?.id) return
    let stopped = false
    async function look() {
      try {
        fetchMyApprovedShifts(profile.id)
          .then(m => { if (!stopped) setApprovedShifts(m) })
          .catch(() => {})
        const rows = await fetchRequestsToAnswer(profile.id, isAdmin)
        if (stopped) return
        setRequests(rows)
        // A new request pops up for a Team Leader (not for admins — they get many).
        const pendingIds = rows.filter(r => r.status === 'pending').map(r => r.id)
        if (seen.current && !isAdmin) {
          const fresh = rows.find(r => r.status === 'pending' && !seen.current.has(r.id))
          if (fresh) setDeciding(d => d || fresh)
        }
        seen.current = new Set([...(seen.current || []), ...pendingIds])
        if (isAdmin) {
          const paths = rows.map(r => r.selfie_path).filter(Boolean)
          if (paths.length) fetchFaceCheckPhotoUrls(paths).then(p => { if (!stopped) setPhotos(p) }).catch(() => {})
        }
      } catch { /* keep the last list */ }
    }
    look()
    const timer = setInterval(look, POLL_MS)
    const onVisible = () => { if (!document.hidden) look() }
    document.addEventListener('visibilitychange', onVisible)
    return () => { stopped = true; clearInterval(timer); document.removeEventListener('visibilitychange', onVisible) }
  }, [profile?.id, isAdmin, tick])

  async function decide(request, approve) {
    setBusy(true)
    setError(null)
    try {
      const fix = approve ? await getCurrentFix({ timeout: 6000 }) : null
      const code = await decideClockIn(request, approve, fix, profile)
      setDeciding(null)
      if (approve && code) setShown({ request, ...code })
      setTick(t => t + 1)
    } catch (err) {
      setError(err.message || 'That did not work')
    } finally {
      setBusy(false)
    }
  }

  const count = requests.filter(r => r.status === 'pending').length
  const name = r => (r.worker?.full_name || 'A team member').trim()
  const job = r => r.worker?.former_team_member?.role_title

  const section = requests.length === 0 ? null : (
    <div className="mt-3 pt-3 border-t border-gray-100 space-y-1.5">
      <span className="block text-xs font-bold text-red-600 uppercase tracking-wide">Clock-in requests ({requests.length})</span>
      {requests.map(r => (
        <div key={r.id} className="flex items-center gap-2 rounded-lg border border-gray-200 px-2 py-1.5">
          <Avatar name={r.worker?.full_name} color={r.worker?.color} url={r.worker?.avatar_url} size={28} />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-gray-900 truncate">{name(r)}</p>
            <p className="text-[10px] text-gray-500 truncate">
              {job(r) ? `${job(r)} · ` : ''}asked {timeOf(r.requested_at)}
              {isAdmin && r.leader?.full_name ? ` · to ${r.leader.full_name.trim()}` : ''}
            </p>
          </div>
          {r.status === 'pending' ? (
            <button type="button" onClick={() => { setError(null); setDeciding(r) }}
              className="text-[11px] font-semibold text-white bg-blue-600 rounded px-2 py-1">Answer</button>
          ) : (
            <button type="button" disabled={busy} onClick={() => decide(r, true)}
              className="flex items-center gap-1 text-[11px] font-semibold text-blue-700 disabled:opacity-50" title="A new code — the old one stops working">
              <KeyRound size={11} /> Show code
            </button>
          )}
        </div>
      ))}
    </div>
  )

  const dialogs = (
    <>
      {deciding && (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/70 p-4" role="alertdialog" aria-modal="true" aria-labelledby="clock-req-title">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3 border-b border-gray-100">
              <h2 id="clock-req-title" className="text-base font-bold text-gray-900">Clock-in request</h2>
              <button type="button" onClick={() => setDeciding(null)} className="text-gray-400 hover:text-gray-600" aria-label="Decide later"><X size={18} /></button>
            </div>
            <div className="px-5 py-5 flex flex-col items-center text-center gap-2">
              {photos[deciding.selfie_path] ? (
                <img src={photos[deciding.selfie_path]} alt={`${name(deciding)}'s selfie`} className="w-24 h-24 rounded-full object-cover border-4 border-blue-500" />
              ) : (
                <Avatar name={deciding.worker?.full_name} color={deciding.worker?.color} url={deciding.worker?.avatar_url} size={72} />
              )}
              <p className="text-base text-gray-900"><b>{name(deciding)}</b> has just clocked in with {isAdmin && deciding.leader_id !== profile?.id ? <b>{deciding.leader?.full_name?.trim() || 'a Team Leader'}</b> : 'you'}.</p>
              <p className="text-xs text-gray-500">{job(deciding) ? `${job(deciding)} · ` : ''}asked at {timeOf(deciding.requested_at)}</p>
              <p className="text-sm font-semibold text-gray-800 mt-1">Approve or reject?</p>
              {error && <div className="w-full bg-red-50 border border-red-200 text-red-700 text-sm px-3 py-2 rounded">{error}</div>}
            </div>
            <div className="flex gap-2 px-5 pb-5">
              <button type="button" disabled={busy} onClick={() => decide(deciding, false)}
                className="flex-1 flex items-center justify-center gap-1.5 border-2 border-red-500 text-red-600 font-bold py-3 rounded-xl disabled:opacity-50">
                <X size={18} /> Reject
              </button>
              <button type="button" disabled={busy} onClick={() => decide(deciding, true)}
                className="flex-1 flex items-center justify-center gap-1.5 bg-emerald-600 text-white font-bold py-3 rounded-xl disabled:opacity-50">
                {busy ? <Loader2 size={18} className="animate-spin" /> : <Check size={18} />} Approve
              </button>
            </div>
          </div>
        </div>
      )}
      {shown && <ApprovedCodeModal shown={shown} name={name(shown.request)} onClose={() => setShown(null)} />}
    </>
  )

  return { count, section, dialogs, approvedShifts }
}
