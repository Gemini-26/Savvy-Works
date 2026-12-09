// One place that actually sends customer emails, used by notify-customer-job,
// notify-customer-status and send-invoice-receipt.
//
// Three ways out, the first whose secrets are all set wins:
//   1. Microsoft 365: sends as a real Outlook mailbox on the company's own
//      domain through Microsoft Graph, so the email lands in that mailbox's
//      Sent Items and customer replies come back to its inbox.
//      Needs MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET and MS_SENDER_EMAIL
//      (an app registration with the Mail.Send application permission).
//      Microsoft is retiring password SMTP sign-in, hence Graph.
//   2. Gmail: sends as a Gmail account over SMTP on port 465 (Supabase blocks
//      ports 25 and 587, not 465), so it shows in that account's Sent folder
//      and replies land in its inbox. Needs GMAIL_USER and GMAIL_APP_PASSWORD
//      (a 16-letter app password; the account needs 2-Step Verification on).
//      Free Gmail allows about 500 recipients a day.
//   3. Resend: RESEND_API_KEY + RECEIPT_FROM_EMAIL, only reaches customers once
//      the sending domain is verified in Resend.

import { SMTPClient } from 'https://deno.land/x/denomailer@1.6.0/mod.ts'
import { splitEmails } from './emails.ts'

export interface EmailAttachment {
  filename: string
  contentBase64: string
  contentType?: string
}

export interface OutgoingEmail {
  /** Display name, e.g. the company name. Microsoft may show the mailbox's own name instead. */
  fromName: string
  /** One address, several separated by commas, or a list — every valid one gets the email. */
  to: string | string[]
  subject: string
  html: string
  attachments?: EmailAttachment[]
}

export type SendResult =
  | { ok: true; via: 'microsoft' | 'gmail' | 'resend' }
  | { ok: false; error: string; status: number }

const msTenantId     = Deno.env.get('MS_TENANT_ID') ?? ''
const msClientId     = Deno.env.get('MS_CLIENT_ID') ?? ''
const msClientSecret = Deno.env.get('MS_CLIENT_SECRET') ?? ''
const msSenderEmail  = (Deno.env.get('MS_SENDER_EMAIL') ?? '').trim()

const resendApiKey   = Deno.env.get('RESEND_API_KEY') ?? ''
// resend.dev's shared sender only delivers to the Resend account's own address.
const resendFrom     = Deno.env.get('RECEIPT_FROM_EMAIL') ?? 'onboarding@resend.dev'
// Only set when someone chose it. With Microsoft the mailbox itself takes
// replies; with Resend the sender is a no-reply address, so replies need a home.
const explicitReplyTo = (Deno.env.get('REPLY_TO_EMAIL') ?? '').trim()
const resendReplyTo   = explicitReplyTo || 'sales@savvyplumbing.co.za'

const gmailUser        = (Deno.env.get('GMAIL_USER') ?? '').trim()
// Google shows app passwords as "abcd efgh ijkl mnop"; the spaces aren't part of it.
const gmailAppPassword = (Deno.env.get('GMAIL_APP_PASSWORD') ?? '').replace(/\s+/g, '')

const useMicrosoft = Boolean(msTenantId && msClientId && msClientSecret && msSenderEmail)
const useGmail     = !useMicrosoft && Boolean(gmailUser && gmailAppPassword)

export function emailConfigured() {
  return useMicrosoft || useGmail || Boolean(resendApiKey)
}

// The email after its recipients have been split into a clean list.
type Prepared = Omit<OutgoingEmail, 'to'> & { to: string[] }

export function sendEmail(email: OutgoingEmail): Promise<SendResult> {
  const to = splitEmails(email.to)
  if (!to.length) {
    return Promise.resolve({ ok: false, status: 400, error: `“${String(email.to)}” isn’t a valid email address.` })
  }
  const prepared: Prepared = { ...email, to }
  if (useMicrosoft) return sendViaMicrosoft(prepared)
  if (useGmail) return sendViaGmail(prepared)
  return sendViaResend(prepared)
}

// ── Gmail (SMTP, port 465) ──────────────────────────────────────────────────

async function sendViaGmail(email: Prepared): Promise<SendResult> {
  const client = new SMTPClient({
    connection: {
      hostname: 'smtp.gmail.com',
      port: 465,
      tls: true,
      auth: { username: gmailUser, password: gmailAppPassword },
    },
  })
  try {
    await client.send({
      // The display name is a header; strip characters that would break it.
      from: `${email.fromName.replace(/["<>\r\n]/g, '')} <${gmailUser}>`,
      to: email.to,
      ...(explicitReplyTo ? { replyTo: explicitReplyTo } : {}),
      subject: email.subject,
      html: email.html,
      attachments: (email.attachments ?? []).map((a) => ({
        filename: a.filename,
        content: a.contentBase64,
        encoding: 'base64' as const,
        contentType: a.contentType ?? 'application/octet-stream',
      })),
    })
    return { ok: true, via: 'gmail' }
  } catch (err) {
    const text = String((err as Error)?.message ?? err)
    console.error('sendEmail: Gmail error', text)
    if (/535|534|Username and Password not accepted|BadCredentials|InvalidSecondFactor|Application-specific password/i.test(text)) {
      return { ok: false, status: 502, error: `Gmail rejected the sign-in for ${gmailUser}. Check GMAIL_APP_PASSWORD is a current app password (not the normal Gmail password) and that 2-Step Verification is on.` }
    }
    if (/550|5\.4\.5|limit|quota/i.test(text)) {
      return { ok: false, status: 502, error: `Gmail refused to send right now (it may have hit its daily sending limit): ${text.split('\n')[0]}` }
    }
    return { ok: false, status: 502, error: `Couldn’t send through Gmail: ${text.split('\n')[0]}` }
  } finally {
    try { await client.close() } catch { /* connection already gone */ }
  }
}

// ── Microsoft Graph ─────────────────────────────────────────────────────────

let cachedToken: { value: string; expiresAt: number } | null = null

async function getGraphToken(): Promise<{ token: string } | { error: string }> {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) {
    return { token: cachedToken.value }
  }
  const resp = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(msTenantId)}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: msClientId,
      client_secret: msClientSecret,
      scope: 'https://graph.microsoft.com/.default',
    }),
  })
  const body = await resp.json().catch(() => ({}))
  if (!resp.ok || !body.access_token) {
    console.error('sendEmail: Microsoft sign-in failed', resp.status, JSON.stringify(body))
    const desc = String(body.error_description ?? body.error ?? '')
    if (/AADSTS7000215|AADSTS7000222/.test(desc)) {
      return { error: 'Microsoft 365 rejected the app’s client secret (wrong or expired). Create a new secret in Microsoft Entra and update MS_CLIENT_SECRET.' }
    }
    if (/AADSTS700016|AADSTS90002/.test(desc)) {
      return { error: 'Microsoft 365 doesn’t recognise the app or tenant ID. Check MS_CLIENT_ID and MS_TENANT_ID.' }
    }
    return { error: `Couldn’t sign in to Microsoft 365 to send the email${desc ? `: ${desc.split('\n')[0]}` : '.'}` }
  }
  cachedToken = { value: body.access_token, expiresAt: Date.now() + Number(body.expires_in ?? 3600) * 1000 }
  return { token: body.access_token }
}

async function sendViaMicrosoft(email: Prepared): Promise<SendResult> {
  const auth = await getGraphToken()
  if ('error' in auth) return { ok: false, error: auth.error, status: 502 }

  const message: Record<string, unknown> = {
    subject: email.subject,
    body: { contentType: 'HTML', content: email.html },
    toRecipients: email.to.map((address) => ({ emailAddress: { address } })),
    from: { emailAddress: { address: msSenderEmail, name: email.fromName } },
  }
  if (explicitReplyTo) {
    message.replyTo = [{ emailAddress: { address: explicitReplyTo } }]
  }
  if (email.attachments?.length) {
    // sendMail takes attachments inline up to ~3 MB each; invoice PDFs are far smaller.
    message.attachments = email.attachments.map((a) => ({
      '@odata.type': '#microsoft.graph.fileAttachment',
      name: a.filename,
      contentType: a.contentType ?? 'application/octet-stream',
      contentBytes: a.contentBase64,
    }))
  }

  const resp = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(msSenderEmail)}/sendMail`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${auth.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message, saveToSentItems: true }),
  })

  if (resp.ok) return { ok: true, via: 'microsoft' }

  const text = await resp.text()
  console.error('sendEmail: Microsoft Graph error', resp.status, text)
  if (resp.status === 401) cachedToken = null
  let code = '', msg = ''
  try { const e = JSON.parse(text)?.error; code = e?.code ?? ''; msg = e?.message ?? '' } catch { /* not JSON */ }
  if (resp.status === 403 || code === 'ErrorAccessDenied') {
    return { ok: false, status: 502, error: `Microsoft 365 won’t let the app send as ${msSenderEmail}. Check the app has the Mail.Send application permission with admin consent granted.` }
  }
  if (code === 'ErrorInvalidUser' || code === 'MailboxNotEnabledForRESTAPI' || resp.status === 404) {
    return { ok: false, status: 502, error: `Microsoft 365 can’t find a mailbox for ${msSenderEmail}. Check MS_SENDER_EMAIL is a real Outlook mailbox with a licence.` }
  }
  return { ok: false, status: 502, error: msg ? `Microsoft 365 refused the email: ${msg}` : `Microsoft 365 refused the email (error ${resp.status}).` }
}

// ── Resend ──────────────────────────────────────────────────────────────────

async function sendViaResend(email: Prepared): Promise<SendResult> {
  const resp = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${resendApiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: `${email.fromName} <${resendFrom}>`,
      reply_to: resendReplyTo,
      to: email.to,
      subject: email.subject,
      html: email.html,
      ...(email.attachments?.length
        ? { attachments: email.attachments.map((a) => ({ filename: a.filename, content: a.contentBase64 })) }
        : {}),
    }),
  })
  if (resp.ok) return { ok: true, via: 'resend' }

  const body = await resp.text()
  console.error('sendEmail: Resend error', resp.status, body)
  // Staff see this on screen, so say what Resend actually objected to.
  let message = ''
  try { message = JSON.parse(body)?.message ?? '' } catch { /* not JSON */ }
  if (/not verified|verify (a|your) domain|testing emails/i.test(message || body)) {
    return { ok: false, status: 502, error: 'The sending domain isn’t verified in Resend yet, so customer emails can’t go out. Add the DNS records Resend lists for the domain, then click Verify there.' }
  }
  return { ok: false, status: 502, error: message ? `The email service refused it: ${message}` : `The email service refused it (error ${resp.status}).` }
}
