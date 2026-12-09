import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { emailConfigured, sendEmail } from '../_shared/sendEmail.ts'
import { splitEmails } from '../_shared/emails.ts'
import { loadCompanyBrand } from '../_shared/emailLayout.ts'
import { buildOnRouteEmail } from '../_shared/jobEmails.ts'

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

// Only statuses worth telling the customer about get an email here —
// keep this in sync with CUSTOMER_NOTIFIED_STATUSES in
// src/shared/constants/appointmentStatuses.js.
const MESSAGES: Record<string, typeof buildOnRouteEmail> = {
  on_route: buildOnRouteEmail,
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    if (!serviceRoleKey || !supabaseUrl || !emailConfigured()) {
      return new Response(JSON.stringify({ error: 'Server misconfigured' }), {
        status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const authHeader = req.headers.get('Authorization')
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const { data: { user: caller }, error: callerError } = await adminClient.auth.getUser(
      authHeader.replace('Bearer ', '')
    )
    if (callerError || !caller) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const { data: callerProfile, error: callerProfileError } = await adminClient
      .from('profiles')
      .select('id, company_id, full_name')
      .eq('auth_user_id', caller.id)
      .maybeSingle()

    if (callerProfileError || !callerProfile?.company_id) {
      return new Response(JSON.stringify({ error: 'Your account is not linked to a company.' }), {
        status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const { appointment_id, status } = await req.json()
    if (!appointment_id || !status) {
      return new Response(JSON.stringify({ error: 'appointment_id and status are required' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const messageFor = MESSAGES[status]
    if (!messageFor) {
      // Not a customer-facing status — nothing to send, not an error.
      return new Response(JSON.stringify({ ok: true, skipped: true }), {
        status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // Scoped to the caller's own company, same tenant-isolation guard as
    // send-invoice-receipt, since this runs with the service-role key.
    const { data: appt, error: apptError } = await adminClient
      .from('appointments')
      .select('id, company_id, appointment_assignments ( profiles ( full_name ) ), jobs ( title, job_ref, job_type, site_address, site_city, site_postcode, alert_by_email, contact_name, contact_email, customers ( customer_name, email ) )')
      .eq('id', appointment_id)
      .eq('company_id', callerProfile.company_id)
      .maybeSingle()

    if (apptError || !appt) {
      return new Response(JSON.stringify({ error: 'Appointment not found' }), {
        status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // Same rule as the booking email: only customers whose job has
    // "Alert Customer - By Email" ticked get emailed.
    if (!appt.jobs?.alert_by_email) {
      return new Response(JSON.stringify({ ok: true, skipped: true, reason: 'Alert Customer by email is not ticked on this job' }), {
        status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // May hold several addresses separated by commas — everyone listed gets it.
    const recipientEmail = splitEmails(appt.jobs?.contact_email || appt.jobs?.customers?.email).join(', ')
    if (!recipientEmail) {
      // No email on file for this customer — nothing we can do, but not a hard failure.
      return new Response(JSON.stringify({ ok: true, skipped: true, reason: 'no customer email on file' }), {
        status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const customerName = appt.jobs?.contact_name || appt.jobs?.customers?.customer_name || 'there'
    // deno-lint-ignore no-explicit-any
    const technicians = (appt.appointment_assignments ?? []).map((a: any) => a.profiles?.full_name).filter(Boolean)
    const company = await loadCompanyBrand(adminClient, callerProfile.company_id)
    const { subject, html } = messageFor({ job: appt.jobs, customerName, technicians, company })

    const sent = await sendEmail({ fromName: company.name, to: recipientEmail, subject, html })

    if (!sent.ok) {
      return new Response(JSON.stringify({ error: sent.error }), {
        status: sent.status, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    return new Response(JSON.stringify({ ok: true, sent_to: recipientEmail }), {
      status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })

  } catch (err) {
    console.error('notify-customer-status: unexpected error', err)
    return new Response(JSON.stringify({ error: err.message ?? 'Unexpected error' }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})
