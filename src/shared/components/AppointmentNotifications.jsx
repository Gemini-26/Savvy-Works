import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, Loader, Pause, ThumbsDown, ThumbsUp } from 'lucide-react'
import { fetchAppointmentFeed } from '../services/appointmentFeedService'
import { formatTime, toDateStr } from '../utils/formatDate'

const REFRESH_MS = 60_000

const LOOK = {
  accepted:      { icon: Check,      bg: '#65a30d' },
  on_route:      { icon: Loader,     bg: '#d97706' },
  on_site:       { icon: Loader,     bg: '#1e4b87' },
  completed:     { icon: ThumbsUp,   bg: '#16a34a' },
  declined:      { icon: ThumbsDown, bg: '#dc2626' },
  cancelled:     { icon: ThumbsDown, bg: '#dc2626' },
  abandoned:     { icon: ThumbsDown, bg: '#dc2626' },
  no_access:     { icon: ThumbsDown, bg: '#dc2626' },
}
const DEFAULT_LOOK = { icon: Pause, bg: '#64748b' }

// "22/12/2026 11:16"
function stamp(value) {
  return `${toDateStr(new Date(value)).split('-').reverse().join('/')} ${formatTime(value)}`
}

export default function AppointmentNotifications() {
  const [events, setEvents] = useState(null)
  const [failed, setFailed] = useState(false)

  // Keeps itself current while the dashboard is open; a background tab waits
  // until it is looked at again.
  useEffect(() => {
    let active = true
    const load = () => {
      if (document.hidden) return
      fetchAppointmentFeed()
        .then(rows => { if (active) { setEvents(rows); setFailed(false) } })
        .catch(() => { if (active) setFailed(true) })
    }
    load()
    const timer = setInterval(load, REFRESH_MS)
    document.addEventListener('visibilitychange', load)
    return () => {
      active = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', load)
    }
  }, [])

  return (
    <section className="bg-white rounded-xl border border-gray-200 overflow-hidden">
      <h2 className="px-5 py-4 border-b-2 border-blue-600 text-sm font-bold uppercase tracking-wide text-gray-900">
        Appointment Notifications
      </h2>

      {!events ? (
        <div className="p-8 text-center text-gray-400 text-sm">
          {failed ? "Couldn't load — refresh to try again" : 'Loading…'}
        </div>
      ) : events.length === 0 ? (
        <div className="p-8 text-center text-gray-500 text-sm">
          Nothing yet. Updates show here when technicians accept, travel to, arrive at or complete a job.
        </div>
      ) : (
        <ul className="divide-y divide-gray-100 max-h-[640px] overflow-y-auto">
          {events.map(event => {
            const { icon: Icon, bg } = LOOK[event.status] ?? DEFAULT_LOOK
            return (
              <li key={event.id}>
                <Link to={`/jobs/${event.jobId}`} className="flex items-center gap-3 px-5 py-3 hover:bg-gray-50 transition-colors">
                  <span
                    className="w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0"
                    style={{ backgroundColor: bg, color: '#fff' }}
                  >
                    <Icon size={18} aria-hidden="true" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-gray-900">
                      Appointment for {event.jobRef} - {event.label} @ {stamp(event.at)}
                    </span>
                    <span className="block text-sm text-gray-500">{event.text}</span>
                  </span>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
