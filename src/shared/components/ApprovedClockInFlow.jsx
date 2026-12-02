import { useEffect, useRef, useState } from 'react'
import { X, Search, Loader2, CheckCircle2, XCircle, ChevronLeft } from 'lucide-react'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import Avatar from './Avatar'
import SelfieCapture from './SelfieCapture'
import LeaderCodeScanModal from './LeaderCodeScanModal'
import { getCurrentFix } from '../utils/geo'
import {
  uploadClockSelfie, fetchTeamLeaders, requestClockIn, cancelClockInRequest,
  fetchMyOpenRequest, fetchClockInRequest, completeClockIn,
} from '../services/clockRequestService'

const POLL_MS = 4000

function Shell({ title, onClose, onBack, children }) {
  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm max-h-[94vh] flex flex-col">
        <div className="flex items-center gap-2 px-5 py-3 border-b border-gray-100 shrink-0">
          {onBack && (
            <button type="button" onClick={onBack} className="text-gray-400 hover:text-gray-600 -ml-1" aria-label="Back"><ChevronLeft size={20} /></button>
          )}
          <h2 className="flex-1 text-base font-bold text-gray-900">{title}</h2>
          <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-600" aria-label="Close"><X size={18} /></button>
        </div>
        <div className="px-5 py-4 space-y-3 overflow-y-auto">{children}</div>
      </div>
    </div>
  )
}

// The team member's clock-in steps (see useApprovedClockIn).
export default function ApprovedClockInFlow({ initialSelfie = null, onDone, onClose }) {
  const { profile } = useCurrentUser()
  const [step, setStep] = useState('loading')   // loading | selfie | leader | sending | waiting | rejected | code
  const [request, setRequest] = useState(null)
  const [selfie, setSelfie] = useState(initialSelfie)
  const [leaders, setLeaders] = useState(null)
  const [query, setQuery] = useState('')
  const [error, setError] = useState(null)
  const [lastRejected, setLastRejected] = useState(null)
  const [codeBusy, setCodeBusy] = useState(false)
  const fixRef = useRef(null)
  const onCloseRef = useRef(onClose)
  useEffect(() => { onCloseRef.current = onClose })

  // Resume an earlier request, if there is one. A selfie handed in (from the
  // face check) skips straight to picking the Team Leader.
  const firstStep = initialSelfie ? 'leader' : 'selfie'
  useEffect(() => {
    if (!profile?.id) return
    fetchMyOpenRequest(profile.id)
      .then(r => {
        if (r?.status === 'approved') { setRequest(r); setStep('code') }
        else if (r?.status === 'pending') { setRequest(r); setStep('waiting') }
        else { if (r?.status === 'rejected') setLastRejected(r); setStep(firstStep) }
      })
      .catch(() => setStep(firstStep))
  }, [profile?.id, firstStep])

  useEffect(() => {
    if (step === 'leader' && !leaders) fetchTeamLeaders(profile?.id).then(setLeaders).catch(err => setError(err.message))
  }, [step, leaders, profile?.id])

  // Waiting: look for the answer every few seconds.
  useEffect(() => {
    if (step !== 'waiting' || !request?.id) return
    let stopped = false
    const look = async () => {
      try {
        const r = await fetchClockInRequest(request.id)
        if (stopped || !r) return
        if (r.status === 'approved') { setRequest(r); setStep('code') }
        else if (r.status === 'rejected') { setRequest(r); setStep('rejected') }
        else if (r.status === 'cancelled') onCloseRef.current()
      } catch { /* try again next round */ }
    }
    const timer = setInterval(look, POLL_MS)
    return () => { stopped = true; clearInterval(timer) }
  }, [step, request?.id])

  // A fresh location for comparing with the approver's phone.
  useEffect(() => {
    if (step === 'code' || step === 'leader') getCurrentFix().then(f => { if (f) fixRef.current = f })
  }, [step])

  async function sendTo(leader) {
    setError(null)
    setStep('sending')
    try {
      const fix = fixRef.current || await getCurrentFix({ timeout: 5000 })
      const selfiePath = await uploadClockSelfie(selfie)
      await requestClockIn({ leader, me: profile, fix, selfiePath })
      setRequest(await fetchMyOpenRequest(profile.id))
      setStep('waiting')
    } catch (err) {
      setError(err.message || 'Could not send it. Check your signal and try again.')
      setStep('leader')
    }
  }

  async function cancelRequest() {
    if (request?.id) await cancelClockInRequest(request.id).catch(() => {})
    onClose()
  }

  async function submitCode(proof) {
    setCodeBusy(true)
    setError(null)
    try {
      const fix = fixRef.current || await getCurrentFix({ timeout: 4000 })
      const { shiftId } = await completeClockIn(request.id, proof, fix)
      onDone(shiftId)
    } catch (err) {
      setError(err.message || 'That did not work. Try again.')
    } finally {
      setCodeBusy(false)
    }
  }

  const approver = request?.decided_by_name || request?.leader?.full_name || 'your Team Leader'

  if (step === 'code') {
    return (
      <LeaderCodeScanModal
        title={`Enter ${approver.trim()}'s code`}
        hint={`${approver.trim()} approved your clock-in. Scan the QR code on their phone, or type the 4 numbers under it.`}
        error={error}
        busy={codeBusy}
        onResult={submitCode}
        onClose={onClose}
      />
    )
  }

  if (step === 'loading') {
    return <Shell title="Clock in" onClose={onClose}><p className="text-sm text-gray-500 flex items-center gap-2"><Loader2 size={15} className="animate-spin" /> One moment…</p></Shell>
  }

  if (step === 'selfie') {
    return (
      <Shell title="Clock in — take a selfie" onClose={onClose}>
        {lastRejected && (
          <p className="text-xs bg-amber-50 border border-amber-200 text-amber-800 rounded-lg px-3 py-2">
            Your last request was rejected by {(lastRejected.decided_by_name || 'your Team Leader').trim()}. You can ask again.
          </p>
        )}
        <p className="text-sm text-gray-600">Take a clear photo of your face. Your Team Leader then approves your clock-in.</p>
        <SelfieCapture onChange={setSelfie} />
        <button type="button" disabled={!selfie} onClick={() => setStep('leader')}
          className="w-full bg-gray-900 text-white text-sm font-semibold py-2.5 rounded-lg disabled:opacity-40">
          Next — pick your Team Leader
        </button>
      </Shell>
    )
  }

  if (step === 'leader' || step === 'sending') {
    const list = (leaders || []).filter(l => !query || l.full_name?.toLowerCase().includes(query.toLowerCase()))
    return (
      <Shell title="Who are you working with?" onClose={onClose} onBack={step === 'leader' ? () => setStep('selfie') : null}>
        <p className="text-sm text-gray-600">Pick the Team Leader you are going with today. They get a message to approve your clock-in.</p>
        <div className="relative">
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search name" className="w-full pl-8 pr-3 py-2 text-sm rounded-lg border border-gray-300 focus:outline-none focus:ring-2 focus:ring-blue-500" />
        </div>
        {error && <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-3 py-2 rounded">{error}</div>}
        {step === 'sending' ? (
          <p className="text-sm text-gray-500 flex items-center gap-2 py-4"><Loader2 size={15} className="animate-spin" /> Sending your request…</p>
        ) : !leaders ? (
          <p className="text-sm text-gray-400">Loading…</p>
        ) : (
          <div className="space-y-1.5 max-h-[50vh] overflow-y-auto">
            {list.map(l => (
              <button key={l.id} type="button" onClick={() => sendTo(l)}
                className="w-full flex items-center gap-3 text-left rounded-lg border border-gray-200 px-3 py-2.5 hover:border-blue-400 hover:bg-blue-50">
                <Avatar name={l.full_name} color={l.color} url={l.avatar_url} size={32} />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-gray-900 truncate">{l.full_name?.trim()}</span>
                  <span className="block text-xs text-gray-500">{l.role === 'admin' ? 'Admin' : 'Team Leader'}</span>
                </span>
              </button>
            ))}
            {list.length === 0 && <p className="text-sm text-gray-400">Nobody by that name.</p>}
          </div>
        )}
      </Shell>
    )
  }

  if (step === 'rejected') {
    return (
      <Shell title="Clock-in rejected" onClose={onClose}>
        <div className="flex flex-col items-center text-center gap-2 py-2">
          <XCircle size={40} className="text-red-500" />
          <p className="text-sm text-gray-700"><b>{approver.trim()}</b> rejected your clock-in request. You are not clocked in.</p>
        </div>
        <button type="button" onClick={() => { setSelfie(null); setLastRejected(null); setStep('selfie') }}
          className="w-full bg-blue-600 text-white text-sm font-semibold py-2.5 rounded-lg">Ask again</button>
      </Shell>
    )
  }

  // waiting
  return (
    <Shell title="Waiting for approval" onClose={onClose}>
      <div className="flex flex-col items-center text-center gap-3 py-3">
        <Loader2 size={36} className="animate-spin text-blue-600" />
        <p className="text-sm text-gray-700">
          Waiting for <b>{(request?.leader?.full_name || 'your Team Leader').trim()}</b> to approve your clock-in.
        </p>
        <p className="text-xs text-gray-500">
          You are not clocked in yet. Once they approve, enter the code on their phone. You can close this — tap Clock In again to carry on.
        </p>
      </div>
      <div className="flex gap-2">
        <button type="button" onClick={onClose} className="flex-1 border border-gray-300 text-gray-700 text-sm font-semibold py-2 rounded-lg">Close</button>
        <button type="button" onClick={cancelRequest} className="flex-1 border border-red-200 text-red-600 text-sm font-semibold py-2 rounded-lg">Cancel request</button>
      </div>
      <p className="text-[11px] text-gray-400 flex items-center gap-1"><CheckCircle2 size={12} /> An admin in the office can also approve it.</p>
    </Shell>
  )
}
