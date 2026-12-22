import { supabase } from '../../lib/supabase'
import { APPOINTMENT_STATUS_META } from '../constants/appointmentStatuses'

// The dashboard's Appointment Notifications, read from the job activity log
// (every status change is already written there with its time and person).
const FEED_ACTIONS = [
  'technician_accepted',
  'technician_declined',
  'technician_status_update',
  'job_completed_by_technician',
  'appointment_cancelled',
]

const STATUS_BY_LABEL = Object.fromEntries(
  Object.entries(APPOINTMENT_STATUS_META).map(([key, meta]) => [meta.label, key]),
)

export function statusFromActivity({ action, detail }) {
  switch (action) {
    case 'technician_accepted':         return 'accepted'
    case 'technician_declined':         return 'declined'
    case 'job_completed_by_technician': return 'completed'
    case 'appointment_cancelled':       return 'cancelled'
    // Logged by updateAppointmentStatus as: Name set "Job title" to On Route
    case 'technician_status_update':    return STATUS_BY_LABEL[detail?.match(/" to ([^"]+)$/)?.[1]] ?? null
    default:                            return null
  }
}

const SENTENCES = {
  accepted:      (who, customer) => `${who} accepted the appointment for ${customer}.`,
  declined:      (who, customer) => `${who} declined the appointment for ${customer}.`,
  on_route:      (who, customer) => `${who} on route for ${customer}.`,
  on_site:       (who, customer) => `${who} on site for ${customer}.`,
  completed:     (who, customer) => `${who} completed appointment at ${customer}.`,
  cancelled:     (who, customer) => `Appointment has been cancelled by ${who} for ${customer}.`,
  no_access:     (who, customer) => `${who} could not get access at ${customer}.`,
  on_hold:       (who, customer) => `${who} put the appointment on hold for ${customer}.`,
  awaiting_auth: (who, customer) => `${who} is waiting for authorisation for ${customer}.`,
  follow_on:     (who, customer) => `${who} needs a follow-on visit for ${customer}.`,
  abandoned:     (who, customer) => `${who} abandoned the appointment for ${customer}.`,
}

export function describeAppointmentEvent({ status, who, byAdmin, customer }) {
  // An admin setting a status from the office isn't the one on the road.
  if (byAdmin && (status === 'on_route' || status === 'on_site')) {
    return `Marked ${APPOINTMENT_STATUS_META[status].label} by ${who} for ${customer}.`
  }
  const sentence = SENTENCES[status]
  return sentence
    ? sentence(who, customer)
    : `Set to ${APPOINTMENT_STATUS_META[status].label} by ${who} for ${customer}.`
}

export async function fetchAppointmentFeed(limit = 20) {
  const { data, error } = await supabase
    .from('job_activity')
    .select('id, action, detail, actor_name, created_at, job_id, profiles(role), jobs!inner(job_ref, title, archived_at, customers(customer_name))')
    .in('action', FEED_ACTIONS)
    .is('jobs.archived_at', null)
    .order('created_at', { ascending: false })
    .limit(limit)
  if (error) throw error

  return (data || []).flatMap(row => {
    const status = statusFromActivity(row)
    if (!status) return []
    return [{
      id: row.id,
      jobId: row.job_id,
      jobRef: row.jobs.job_ref || row.jobs.title || 'job',
      status,
      label: APPOINTMENT_STATUS_META[status].label,
      at: row.created_at,
      text: describeAppointmentEvent({
        status,
        who: row.actor_name || 'Someone',
        byAdmin: row.profiles?.role === 'admin',
        customer: row.jobs.customers?.customer_name || row.jobs.title || 'the customer',
      }),
    }]
  })
}
