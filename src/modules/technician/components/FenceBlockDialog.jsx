import { MapPinOff, Navigation } from 'lucide-react'
import { fenceBlockMessage } from '../../../shared/utils/geoCheck'
import { directionsUrl } from '../../../shared/utils/mapLinks'
import { isSitePinConfirmed } from '../../../shared/utils/siteLocation'

// The pop-up a technician gets each time a clock-in is refused because they
// are outside the job's geo-fence (or their location is off / too vague).
//   check    { status, distance, fence } — see clockInFenceCheck / parseFenceError
//   job      the visit's job, for "Take me there"
//   onRetry  check the location again
export default function FenceBlockDialog({ check, job, busy, onRetry, onClose }) {
  const { title, text } = fenceBlockMessage(check)
  const showDirections = check.status === 'outside' && isSitePinConfirmed(job)

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4" role="alertdialog" aria-modal="true">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden">
        <div className="bg-red-600 text-white px-5 py-4 flex items-center gap-3">
          <MapPinOff size={22} className="shrink-0" />
          <h2 className="text-base font-bold">{title}</h2>
        </div>
        <div className="px-5 py-4 space-y-3">
          <p className="text-sm text-gray-700">{text}</p>
          <p className="text-xs text-gray-400">Clock-in stays locked until you are inside the job site's radius.</p>
        </div>
        <div className="px-5 pb-5 space-y-2">
          {showDirections && (
            <a href={directionsUrl({ lat: job.site_lat, lng: job.site_lng })} target="_blank" rel="noopener noreferrer"
              className="flex items-center justify-center gap-2 w-full border border-blue-600 text-blue-600 text-sm font-semibold py-2.5 rounded-lg">
              <Navigation size={16} /> Take me there
            </a>
          )}
          <div className="flex gap-3">
            <button type="button" disabled={busy} onClick={onRetry}
              className="flex-1 bg-blue-600 text-white text-sm font-semibold py-2.5 rounded-lg disabled:opacity-50">
              {busy ? 'Checking…' : 'Try again'}
            </button>
            <button type="button" onClick={onClose}
              className="px-4 py-2.5 rounded-lg text-sm font-medium border border-gray-300 text-gray-600">
              OK
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
