// Contact email boxes take several addresses separated by commas, e.g.
// "accounts@acme.co.za, john@acme.co.za". Semicolons (Outlook's habit) are
// accepted too and turned into commas when saved. Server-side copy:
// supabase/functions/_shared/emails.ts — keep the two in step.

const EMAIL_RE = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/

export const splitEmails = value =>
  String(value ?? '').split(/[,;]/).map(s => s.trim()).filter(Boolean)

// The entries that aren't email addresses, so the box can say which.
export const invalidEmails = value => splitEmails(value).filter(e => !EMAIL_RE.test(e))

// "a@x.com ;b@y.com," -> "a@x.com, b@y.com"
export const normalizeEmails = value => splitEmails(value).join(', ')

// For places that only take one address (e.g. PayFast).
export const firstEmail = value => splitEmails(value)[0] ?? ''
