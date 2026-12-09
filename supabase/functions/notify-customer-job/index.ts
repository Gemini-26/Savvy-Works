import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { emailConfigured, sendEmail } from '../_shared/sendEmail.ts'
import { splitEmails } from '../_shared/emails.ts'
import { loadCompanyBrand } from '../_shared/emailLayout.ts'
import { buildJobBookedEmail } from '../_shared/jobEmails.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const supabaseUrl    = Deno.env.get('SUPABASE_URL') ?? ''
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
// Sending (Microsoft 365 or Resend) and its secrets live in ../_shared/sendEmail.ts.

const adminClient = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
})

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function formatWhen(iso: string | null) {
  if (!iso) return null
  return new Date(iso).toLocaleString('en-ZA', {
    timeZone: 'Africa/Johannesburg',
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  }).replace(/, (\d{2}:\d{2})$/, ' at $1')
}

function formatDay(date: string | null) {
  if (!date) return null
  return new Date(`${date}T12:00:00Z`).toLocaleDateString('en-ZA', {
    timeZone: 'Africa/Johannesburg',
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    if (!serviceRoleKey || !supabaseUrl || !emailConfigured()) {
      return json({ error: 'Server misconfigured' }, 500)
    }

    const authHeader = req.headers.get('Authorization')
    if (!authHeader) return json({ error: 'Unauthorized' }, 401)

    const { data: { user: caller }, error: callerError } = await adminClient.auth.getUser(
      authHeader.replace('Bearer ', '')
    )
    if (callerError || !caller) return json({ error: 'Unauthorized' }, 401)

    const { data: callerProfile, error: callerProfileError } = await adminClient
      .from('profiles')
      .select('id, company_id, full_name')
      .eq('auth_user_id', caller.id)
      .maybeSingle()

    if (callerProfileError || !callerProfile?.company_id) {
      return json({ error: 'Your account is not linked to a company.' }, 403)
    }

    const { job_id } = await req.json()
    if (!job_id) return json({ error: 'job_id is required' }, 400)

    // Scoped to the caller's own company — same tenant-isolation guard as the
    // other email functions, since this runs with the service-role key.
    const { data: job, error: jobError } = await adminClient
      .from('jobs')
      .select(`
        id, job_ref, title, job_type, start_date, scheduled_for, alert_by_email,
        contact_name, contact_email,
        site_address, site_city, site_postcode,
        customers ( customer_name, email )
      `)
      .eq('id', job_id)
      .eq('company_id', callerProfile.company_id)
      .maybeSingle()

    if (jobError || !job) return json({ error: 'Job not found' }, 404)

    // The tickbox on the job is the instruction; a job saved without it never emails.
    if (!job.alert_by_email) {
      return json({ ok: true, skipped: true, reason: 'Alert Customer is not ticked on this job' })
    }

    // May hold several addresses separated by commas — everyone listed gets it.
    const recipientEmail = splitEmails(job.contact_email || job.customers?.email).join(', ')
    if (!recipientEmail) {
      return json({ error: 'This job has no customer email address, so nobody could be alerted.' }, 400)
    }

    const company      = await loadCompanyBrand(adminClient, callerProfile.company_id)
    const customerName = job.contact_name || job.customers?.customer_name || 'there'
    const when         = formatWhen(job.scheduled_for) ?? formatDay(job.start_date)
    const { subject, html } = buildJobBookedEmail({ job, customerName, when, company })

    const sent = await sendEmail({ fromName: company.name, to: recipientEmail, subject, html })

    if (!sent.ok) return json({ error: sent.error }, sent.status)

    return json({ ok: true, sent_to: recipientEmail })

  } catch (err) {
    console.error('notify-customer-job: unexpected error', err)
    return json({ error: err.message ?? 'Unexpected error' }, 500)
  }
})
