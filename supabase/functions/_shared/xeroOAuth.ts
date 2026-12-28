// Xero's OAuth 2.0 sign-in (standard authorization code flow), shared by the
// `xero` function (API calls) and `xero-oauth-callback` (where Xero sends the
// admin back after they approve). Function secrets:
//   XERO_CLIENT_ID, XERO_CLIENT_SECRET   from the app at developer.xero.com
//   XERO_REDIRECT_URI, XERO_APP_URL      optional overrides
//
// From developer.xero.com/documentation/guides/oauth2/auth-flow: access tokens
// last 30 minutes; refresh tokens last 60 days and rotate on every use, but
// the previous one keeps working for a 30-minute grace period.

// deno-lint-ignore no-explicit-any
type Db = any

const env = (k: string) => (Deno.env.get(k) ?? '').trim()

const CLIENT_ID = env('XERO_CLIENT_ID')
const CLIENT_SECRET = env('XERO_CLIENT_SECRET')
export const XERO_REDIRECT_URI = env('XERO_REDIRECT_URI') ||
  `${env('SUPABASE_URL').replace(/\/+$/, '')}/functions/v1/xero-oauth-callback`
export const XERO_APP_URL = (env('XERO_APP_URL') || 'https://works.savvyplumbing.co.za').replace(/\/+$/, '')

// Only what sending invoices and recording payments needs: no bank
// transactions or reports. Someone who connected before payments were added
// has a sign-in without accounting.payments until they press Reconnect.
const SCOPE = 'offline_access accounting.invoices accounting.payments accounting.contacts accounting.settings.read'
const STATE_TTL_MINUTES = 15

export const xeroSecrets = () => ({ clientId: !!CLIENT_ID, clientSecret: !!CLIENT_SECRET })
const configured = () => !!(CLIENT_ID && CLIENT_SECRET)

// An admin has to connect (again). The `xero` function turns this into a 412.
export class XeroAuthError extends Error {}

const NOT_CONFIGURED = 'Xero is not set up yet: XERO_CLIENT_ID and XERO_CLIENT_SECRET still need to be saved in Supabase (Edge Functions › Secrets).'

export async function buildAuthorizeUrl(db: Db, companyId: string, profileId: string) {
  if (!configured()) throw new XeroAuthError(NOT_CONFIGURED)
  const cutoff = new Date(Date.now() - STATE_TTL_MINUTES * 60_000).toISOString()
  await db.from('xero_oauth_states').delete().lt('created_at', cutoff)

  const state = [...crypto.getRandomValues(new Uint8Array(32))].map(b => b.toString(16).padStart(2, '0')).join('')
  const { error } = await db.from('xero_oauth_states').insert({ state, company_id: companyId, profile_id: profileId })
  if (error) throw new Error(error.message)

  const url = new URL('https://login.xero.com/identity/connect/authorize')
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('client_id', CLIENT_ID)
  url.searchParams.set('redirect_uri', XERO_REDIRECT_URI)
  url.searchParams.set('scope', SCOPE)
  url.searchParams.set('state', state)
  return url.toString()
}

type TokenReply = { access_token?: string, refresh_token?: string, expires_in?: number, scope?: string, error?: string, error_description?: string }

function identityPost(path: string, params: Record<string, string>) {
  return fetch(`https://identity.xero.com/connect/${path}`, {
    method: 'POST',
    headers: {
      Authorization: 'Basic ' + btoa(`${CLIENT_ID}:${CLIENT_SECRET}`),
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: new URLSearchParams(params).toString(),
    signal: AbortSignal.timeout(30_000),
  })
}

async function tokenRequest(params: Record<string, string>) {
  let res: Response
  try {
    res = await identityPost('token', params)
  } catch (e) {
    throw new Error(`Could not reach Xero's sign-in server (${(e as Error).message}).`)
  }
  const body = await res.json().catch(() => ({})) as TokenReply
  // Xero having a bad moment must not read as "sign in again".
  if (res.status >= 500 || res.status === 429) throw new Error(`Xero's sign-in server is having trouble (${res.status}). Try again in a few minutes.`)
  if (!res.ok || !body.access_token || !body.refresh_token) {
    if (body.error === 'invalid_client') {
      throw new XeroAuthError('Xero does not recognise our app keys. Check XERO_CLIENT_ID and XERO_CLIENT_SECRET in Supabase (no spaces, and the newest secret).')
    }
    if (body.error === 'invalid_grant') {
      throw new XeroAuthError('The Xero sign-in has expired or was removed. An admin must press Connect Xero again.')
    }
    throw new XeroAuthError(`Xero refused the sign-in: ${body.error_description || body.error || `HTTP ${res.status}`}.`)
  }
  return {
    access_token: body.access_token,
    refresh_token: body.refresh_token,
    expires_at: new Date(Date.now() + (Number(body.expires_in) || 1800) * 1000).toISOString(),
    ...(body.scope ? { scope: body.scope } : {}),
  }
}

// Xero sent the admin back with ?code=…&state=…
export async function finishConnect(db: Db, state: string, code: string) {
  // Delete-and-return, so one state can only ever be used once.
  const { data: row } = await db.from('xero_oauth_states').delete().eq('state', state).select('*').maybeSingle()
  if (!row) throw new XeroAuthError('This Xero sign-in link is unknown or was already used. Press Connect Xero again.')
  if (Date.now() - new Date(row.created_at).getTime() > STATE_TTL_MINUTES * 60_000) {
    throw new XeroAuthError('The Xero sign-in took longer than 15 minutes. Press Connect Xero again.')
  }
  const tokens = await tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: XERO_REDIRECT_URI })
  const { data: who } = await db.from('profiles').select('full_name').eq('id', row.profile_id).maybeSingle()
  const name = (who?.full_name as string) || 'An admin'
  const { error } = await db.from('xero_oauth_tokens').upsert({
    company_id: row.company_id, scope: SCOPE, ...tokens,
    connected_by: row.profile_id, connected_by_name: name,
    connected_at: new Date().toISOString(), refreshed_at: null,
  }, { onConflict: 'company_id' })
  if (error) throw new Error(error.message)
  return { companyId: row.company_id as string, profileId: row.profile_id as string | null, name }
}

// An access token good for at least another minute, refreshed if needed.
export async function bearerToken(db: Db, companyId: string): Promise<string> {
  if (!configured()) throw new XeroAuthError(NOT_CONFIGURED)
  const load = async () => {
    const { data, error } = await db.from('xero_oauth_tokens').select('*').eq('company_id', companyId).maybeSingle()
    if (error) throw new Error(error.message)
    return data
  }
  const fresh = (r: { expires_at: string }) => new Date(r.expires_at).getTime() > Date.now() + 60_000

  const row = await load()
  if (!row) throw new XeroAuthError('Xero is not connected yet: press Connect Xero in Settings › General Settings › Xero.')
  if (fresh(row)) return row.access_token

  let tokens
  try {
    tokens = await tokenRequest({ grant_type: 'refresh_token', refresh_token: row.refresh_token })
  } catch (e) {
    // Another request may have refreshed a moment ago: use its token.
    const now = await load()
    if (now && now.refresh_token !== row.refresh_token && fresh(now)) return now.access_token
    throw e
  }
  const { error } = await db.from('xero_oauth_tokens')
    .update({ ...tokens, refreshed_at: new Date().toISOString() }).eq('company_id', companyId)
  if (error) throw new Error(`Could not save the renewed Xero sign-in: ${error.message}`)
  return tokens.access_token
}

export async function connectionStatus(db: Db, companyId: string) {
  const { data } = await db.from('xero_oauth_tokens').select('connected_by_name, connected_at, scope').eq('company_id', companyId).maybeSingle()
  return { connected: !!data, connectedBy: data?.connected_by_name ?? null, connectedAt: data?.connected_at ?? null, scope: (data?.scope ?? '') as string }
}

// Forgets the sign-in here and tells Xero to cancel it. Returns whether Xero
// confirmed; our copy is gone either way.
export async function disconnect(db: Db, companyId: string) {
  const { data, error } = await db.from('xero_oauth_tokens').delete().eq('company_id', companyId).select('refresh_token').maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) return true
  try { return (await identityPost('revocation', { token: data.refresh_token })).ok } catch { return false }
}
