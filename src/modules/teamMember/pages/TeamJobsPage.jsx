import { useEffect, useState } from 'react'
import { Briefcase, MapPin, ChevronDown } from 'lucide-react'
import { fetchMyJobs } from '../services/teamMemberAppService'
import { formatDate } from '../../../shared/utils/formatDate'

const STATUS = {
  new: 'New', assigned: 'Assigned', scheduled: 'Scheduled', in_progress: 'In progress', on_hold: 'On hold',
  pending_confirmation: 'Pending confirmation', completed: 'Completed', invoiced: 'Invoiced', cancelled: 'Cancelled',
}

// Jobs (view only): the jobs they've been clocked in on, or logged onto on site.
export default function TeamJobsPage({ profile }) {
  const [jobs, setJobs] = useState(null)
  const [error, setError] = useState(null)
  const [openId, setOpenId] = useState(null)

  useEffect(() => {
    if (!profile?.id) return
    let stopped = false
    fetchMyJobs(profile)
      .then(j => { if (!stopped) setJobs(j) })
      .catch(err => { if (!stopped) setError(err.message || 'Could not load your jobs') })
    return () => { stopped = true }
  }, [profile])

  return (
    <div className="p-4 space-y-4">
      <h1 className="text-lg font-bold text-gray-900 flex items-center gap-2"><Briefcase size={18} /> Jobs</h1>
      <p className="text-xs text-gray-500">Jobs you've worked on. View only — your Team Leader updates the job.</p>

      {error && <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-3 py-2 rounded-lg">{error}</div>}

      {!jobs ? (
        <p className="text-sm text-gray-400">Loading…</p>
      ) : jobs.length === 0 ? (
        <p className="text-sm text-gray-400">No jobs yet. Jobs appear here once a Team Leader clocks you in on a job number.</p>
      ) : (
        <div className="space-y-2">
          {jobs.map(j => {
            const open = openId === j.id
            const site = [j.site_address, j.site_city].filter(Boolean).join(', ')
            return (
              <div key={j.id} className="bg-white rounded-xl border border-gray-200">
                <button type="button" onClick={() => setOpenId(open ? null : j.id)} className="w-full text-left p-4 flex items-start gap-3">
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-semibold text-gray-500">{j.job_ref}</p>
                    <p className="text-sm font-semibold text-gray-900">{j.title || 'Job'}</p>
                    {site && <p className="text-xs text-gray-500 truncate">{site}</p>}
                  </div>
                  <span className="text-[11px] font-semibold text-gray-600 bg-gray-100 rounded-full px-2 py-0.5 shrink-0">{STATUS[j.status] || j.status}</span>
                  <ChevronDown size={16} className={`text-gray-400 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
                </button>
                {open && (
                  <div className="px-4 pb-4 text-sm text-gray-700 space-y-1.5 border-t border-gray-100 pt-3">
                    {j.customers?.customer_name && <p><span className="text-gray-500">Customer:</span> {j.customers.customer_name}</p>}
                    {j.job_type && <p><span className="text-gray-500">Type:</span> {j.job_type}</p>}
                    {(j.scheduled_for || j.start_date) && <p><span className="text-gray-500">Date:</span> {formatDate(j.scheduled_for || j.start_date)}</p>}
                    {j.lastSeen && <p><span className="text-gray-500">You were last on it:</span> {formatDate(j.lastSeen)}</p>}
                    {site && (
                      <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(site)}`} target="_blank" rel="noreferrer"
                        className="inline-flex items-center gap-1 text-blue-600 font-semibold text-sm">
                        <MapPin size={14} /> Open in Maps
                      </a>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
