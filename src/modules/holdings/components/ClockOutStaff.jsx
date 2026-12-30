import { useState } from 'react'
import { LogOut } from 'lucide-react'
import { clockOutUserForWork, notifyWorkShiftChanged } from '../../../shared/services/workShiftService'
import { ErrorNote } from './ui'

// The Holdings manager clocks a person out, with a confirm step, like the
// Plumbing admins do on Live Users. The screen refreshes through the
// "work shift changed" event that clockOutUserForWork sends.
export default function ClockOutStaff({ person }) {
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const firstName = person.full_name?.trim().split(/\s+/)[0] || 'them'

  async function handleClockOut() {
    setBusy(true)
    setError('')
    try {
      await clockOutUserForWork(person.openShift.id)
      setConfirming(false)
    } catch (err) {
      setError(err.message || 'Could not clock them out.')
      // They may have clocked out already: show how things stand now.
      notifyWorkShiftChanged()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-2">
      {confirming ? (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3 space-y-2">
          <p className="text-sm font-semibold text-red-700">Clock out {firstName} now?</p>
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => setConfirming(false)}
              className="flex-1 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-semibold text-gray-700 disabled:opacity-50">
              Cancel
            </button>
            <button type="button" disabled={busy} onClick={handleClockOut}
              className="flex-1 rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">
              {busy ? 'Clocking out…' : 'Yes, clock out'}
            </button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setConfirming(true)}
          className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-red-200 px-3 py-2 text-sm font-semibold text-red-600 hover:bg-red-50">
          <LogOut size={15} /> Clock out
        </button>
      )}
      <ErrorNote>{error}</ErrorNote>
    </div>
  )
}
