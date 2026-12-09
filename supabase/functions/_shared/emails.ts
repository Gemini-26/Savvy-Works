// Contact email fields can hold several addresses separated by commas
// ("accounts@acme.co.za, john@acme.co.za"). Same rules as the app's
// src/shared/utils/emails.js — keep the two in step.

const EMAIL_RE = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/

export function splitEmails(value: string | string[] | null | undefined): string[] {
  const parts = Array.isArray(value) ? value : String(value ?? '').split(/[,;]/)
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of parts) {
    const e = raw.trim()
    if (!EMAIL_RE.test(e) || seen.has(e.toLowerCase())) continue
    seen.add(e.toLowerCase())
    out.push(e)
  }
  return out
}

// For places that only take one address (e.g. PayFast's email_address).
export const firstEmail = (value: string | null | undefined) => splitEmails(value)[0] ?? ''
