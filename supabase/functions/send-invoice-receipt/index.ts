import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { emailConfigured, sendEmail } from '../_shared/sendEmail.ts'
import { splitEmails } from '../_shared/emails.ts'
import { buildInvoiceEmail, loadInvoiceEmailCompany } from '../_shared/invoiceEmail.ts'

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

    const { invoice_id, pdf_base64 } = await req.json()
    if (!invoice_id || !pdf_base64) {
      return new Response(JSON.stringify({ error: 'invoice_id and pdf_base64 are required' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // Scoped to the caller's own company — same tenant-isolation guard as
    // create-payfast-payment, since this runs with the service-role key.
    const { data: invoice, error: invoiceError } = await adminClient
      .from('invoices')
      .select('id, invoice_ref, title, total, subtotal, tax_total, issue_date, due_date, paid_at, payment_status, payment_method, company_id, customers ( customer_name, email )')
      .eq('id', invoice_id)
      .eq('company_id', callerProfile.company_id)
      .maybeSingle()

    if (invoiceError || !invoice) {
      return new Response(JSON.stringify({ error: 'Invoice not found' }), {
        status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // May hold several addresses separated by commas — everyone listed gets it.
    const recipientEmail = splitEmails(invoice.customers?.email).join(', ')
    if (!recipientEmail) {
      return new Response(JSON.stringify({ error: 'This customer has no email address on file.' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const customerName = invoice.customers?.customer_name || 'there'
    const company = await loadInvoiceEmailCompany(adminClient, callerProfile.company_id)
    const { subject, html } = buildInvoiceEmail({ invoice, customerName, company })

    const sent = await sendEmail({
      fromName: company.name,
      to: recipientEmail,
      subject,
      html,
      attachments: [{
        filename: `${invoice.invoice_ref || 'invoice'}.pdf`,
        contentBase64: pdf_base64,
        contentType: 'application/pdf',
      }],
    })

    if (!sent.ok) {
      return new Response(JSON.stringify({ error: sent.error }), {
        status: sent.status, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    await adminClient.from('invoice_events').insert({
      company_id: callerProfile.company_id,
      invoice_id: invoice.id,
      event_type: 'link_sent_email',
      actor_id: callerProfile.id,
      actor_name: callerProfile.full_name,
      detail: `Receipt emailed to ${recipientEmail}`,
    })

    return new Response(JSON.stringify({ ok: true }), {
      status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })

  } catch (err) {
    console.error('send-invoice-receipt: unexpected error', err)
    return new Response(JSON.stringify({ error: err.message ?? 'Unexpected error' }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})
