// Calls to Xero's Accounting API for one company, with its saved sign-in.

import { bearerToken } from './xeroOAuth.ts'
import { describeXeroFailure } from '../xero/payload.ts'

// deno-lint-ignore no-explicit-any
type Db = any

const API = 'https://api.xero.com/api.xro/2.0/'

// Xero answered, but not with a 2xx.
export class XeroError extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

// No usable answer: Xero may or may not have done it.
export class XeroUnreachable extends Error {}

type Options = {
  query?: Record<string, string>, body?: unknown, tenantId?: string, headers?: Record<string, string>, timeoutMs?: number,
}

export async function xeroCall(db: Db, companyId: string, method: 'GET' | 'PUT', target: string, o: Options = {}) {
  const token = await bearerToken(db, companyId)
  const url = new URL(target, API)
  for (const [k, v] of Object.entries(o.query ?? {})) url.searchParams.set(k, v)
  const timeoutMs = o.timeoutMs ?? 30_000
  let res: Response, text: string
  try {
    res = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`, Accept: 'application/json',
        ...(o.tenantId ? { 'Xero-tenant-id': o.tenantId } : {}),
        ...(o.body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...o.headers,
      },
      body: o.body === undefined ? undefined : JSON.stringify(o.body),
      signal: AbortSignal.timeout(timeoutMs),
    })
    text = await res.text()
  } catch (e) {
    throw new XeroUnreachable(`Could not reach Xero (${(e as Error).name === 'TimeoutError' ? `no answer in ${timeoutMs / 1000} seconds` : (e as Error).message}).`)
  }
  if (!res.ok) throw new XeroError(res.status, describeXeroFailure(res.status, text, res.headers.get('X-Rate-Limit-Problem')))
  try { return JSON.parse(text) } catch { throw new XeroUnreachable('Xero sent an answer that could not be read.') }
}
