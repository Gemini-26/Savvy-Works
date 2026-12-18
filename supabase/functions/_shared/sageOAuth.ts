// Sage Accounting (South Africa): which Sage server we talk to, and the
// OAuth 2.0 (Sage Account / Sage ID) login that is replacing Basic Auth.
//
// Shared by the `sage` function (makes the API calls) and the
// `sage-oauth-callback` function (where Sage sends the admin back after they
// sign in). Function secrets:
//   SAGE_API_BASE        https://resellers.accounting.sageone.co.za/api/2.0.0 for
//                        the sandbox; https://accounting.sageone.co.za/api/2.0.0
//                        (the default) for live
//   SAGE_CLIENT_ID       from Sage, once they set up our OAuth client
//   SAGE_CLIENT_SECRET   from Sage (Web application type). Left empty = PKCE.
//   optional overrides:  SAGE_ID_BASE, SAGE_AUDIENCE, SAGE_SCOPE,
//                        SAGE_REDIRECT_URI, SAGE_APP_URL, SAGE_REFRESH_AUDIENCE
//
// Taken from Sage's "Let's Get Started – OAuth" guide (2025): authorize at
// https://id.sage.com/authorize, tokens from https://id.sage.com/oauth/token,
// audience sbca-za-prd/PUBLIC-API-RESELLERS (sandbox) or sbca-za-prd/PUBLIC-API
// (live), scope "openid profile email" + offline_access for a refresh token,
// refresh tokens rotate, and the token goes in "Authorization: Bearer …"
// while the apikey stays in the URL.

// deno-lint-ignore no-explicit-any
type Db = any

const env = (k: string) => (Deno.env.get(k) ?? '').trim()

export const SAGE_API_BASE = (env('SAGE_API_BASE') || 'https://accounting.sageone.co.za/api/2.0.0').replace(/\/+$/, '')
export const SAGE_API_HOST = new URL(SAGE_API_BASE).host
export const SAGE_IS_SANDBOX = SAGE_API_HOST.startsWith('resellers.')

const SAGE_ID_BASE = (env('SAGE_ID_BASE') || 'https://id.sage.com').replace(/\/+$/, '')
const SAGE_CLIENT_ID = env('SAGE_CLIENT_ID')
const SAGE_CLIENT_SECRET = env('SAGE_CLIENT_SECRET')
const SAGE_AUDIENCE = env('SAGE_AUDIENCE') || (SAGE_IS_SANDBOX ? 'sbca-za-prd/PUBLIC-API-RESELLERS' : 'sbca-za-prd/PUBLIC-API')
const SAGE_SCOPE = env('SAGE_SCOPE') || 'openid profile email offline_access'
// Sage's guide: a refresh-token request adds this second audience.
const SAGE_REFRESH_AUDIENCE = env('SAGE_REFRESH_AUDIENCE') ||
  `${SAGE_AUDIENCE}, https://sage-cid-prod.sageidprod.auth0app.com/userinfo`
export const SAGE_REDIRECT_URI = env('SAGE_REDIRECT_URI') ||
  `${env('SUPABASE_URL').replace(/\/+$/, '')}/functions/v1/sage-oauth-callback`
export const SAGE_APP_URL = (env('SAGE_APP_URL') || 'https://works.savvyplumbing.co.za').replace(/\/+$/, '')

export const STATE_TTL_MINUTES = 15

export const oauthConfigured = () => !!SAGE_CLIENT_ID
const usePkce = () => !SAGE_CLIENT_SECRET

// The Sage login needs doing (again) by an admin: never connected, refresh
// token refused, etc. The `sage` function turns this into a 412.
export class SageAuthError extends Error {}

function base64Url(bytes: Uint8Array) {
  let bin = ''
  bytes.forEach(b => { bin += String.fromCharCode(b) })
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

const randomToken = () => base64Url(crypto.getRandomValues(new Uint8Array(32)))

async function pkceChallenge(verifier: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  return base64Url(new Uint8Array(digest))
}

// Step 1 of "Connect Sage": remember who asked, and build Sage's login URL.
export async function buildAuthorizeUrl(db: Db, companyId: string, profileId: string) {
  if (!oauthConfigured()) throw new SageAuthError('Sage has not sent our OAuth client ID yet (SAGE_CLIENT_ID).')
  const cutoff = new Date(Date.now() - STATE_TTL_MINUTES * 60_000).toISOString()
  await db.from('sage_oauth_states').delete().lt('created_at', cutoff)

  const state = randomToken()
  const verifier = usePkce() ? randomToken() : null
  const { error } = await db.from('sage_oauth_states').insert({
    state, company_id: companyId, profile_id: profileId, code_verifier: verifier,
  })
  if (error) throw new Error(error.message)

  const url = new URL(`${SAGE_ID_BASE}/authorize`)
  url.searchParams.set('audience', SAGE_AUDIENCE)
  url.searchParams.set('scope', SAGE_SCOPE)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('client_id', SAGE_CLIENT_ID)
  url.searchParams.set('redirect_uri', SAGE_REDIRECT_URI)
  url.searchParams.set('state', state)
  if (verifier) {
    url.searchParams.set('code_challenge', await pkceChallenge(verifier))
    url.searchParams.set('code_challenge_method', 'S256')
  }
  return url.toString()
}

type TokenReply = {
  access_token?: string, refresh_token?: string, expires_in?: number, scope?: string,
  error?: string, error_description?: string,
}

async function tokenRequest(params: Record<string, string>): Promise<TokenReply> {
  const form = new URLSearchParams({ client_id: SAGE_CLIENT_ID, ...params })
  if (SAGE_CLIENT_SECRET) form.set('client_secret', SAGE_CLIENT_SECRET)
  let res: Response
  try {
    res = await fetch(`${SAGE_ID_BASE}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: form.toString(),
      signal: AbortSignal.timeout(30_000),
    })
  } catch (e) {
    throw new Error(`Could not reach Sage's login server (${(e as Error).message}).`)
  }
  const body = await res.json().catch(() => ({})) as TokenReply
  if (!res.ok || !body.access_token) {
    const why = body.error_description || body.error || `HTTP ${res.status}`
    throw new SageAuthError(`Sage refused the login: ${why}.`)
  }
  return body
}

const expiresAt = (t: TokenReply) => new Date(Date.now() + (Number(t.expires_in) || 3600) * 1000).toISOString()

// Step 2: Sage sent the admin back with ?code=…&state=…
export async function finishConnect(db: Db, state: string, code: string) {
  const { data: row } = await db.from('sage_oauth_states').select('*').eq('state', state).maybeSingle()
  if (row) await db.from('sage_oauth_states').delete().eq('state', state)   // one use only
  if (!row) throw new SageAuthError('This Sage sign-in link is unknown or was already used. Press Connect Sage again.')
  if (Date.now() - new Date(row.created_at).getTime() > STATE_TTL_MINUTES * 60_000) {
    throw new SageAuthError('The Sage sign-in took longer than 15 minutes. Press Connect Sage again.')
  }

  const params: Record<string, string> = { grant_type: 'authorization_code', code, redirect_uri: SAGE_REDIRECT_URI }
  if (row.code_verifier) params.code_verifier = row.code_verifier
  const t = await tokenRequest(params)

  const { data: who } = await db.from('profiles').select('full_name').eq('id', row.profile_id).maybeSingle()
  const { error } = await db.from('sage_oauth_tokens').upsert({
    company_id: row.company_id,
    access_token: t.access_token,
    refresh_token: t.refresh_token ?? null,
    expires_at: expiresAt(t),
    scope: t.scope ?? SAGE_SCOPE,
    connected_by: row.profile_id,
    connected_by_name: who?.full_name ?? null,
    connected_at: new Date().toISOString(),
    refreshed_at: null,
  }, { onConflict: 'company_id' })
  if (error) throw new Error(error.message)
  return { companyId: row.company_id as string, profileId: row.profile_id as string | null, name: (who?.full_name as string) ?? 'An admin', hasRefresh: !!t.refresh_token }
}

// A token that is good for at least another minute, refreshing it if needed.
// null = OAuth is not in use (no client ID, or nobody has connected yet).
export async function bearerToken(db: Db, companyId: string): Promise<string | null> {
  if (!oauthConfigured()) return null
  const { data: row } = await db.from('sage_oauth_tokens').select('*').eq('company_id', companyId).maybeSingle()
  if (!row) return null
  if (row.expires_at && new Date(row.expires_at).getTime() > Date.now() + 60_000) return row.access_token

  if (!row.refresh_token) {
    throw new SageAuthError('The Sage login has expired. An admin must press Connect Sage again (ask Sage to switch on refresh tokens so this stops happening).')
  }
  const t = await tokenRequest({
    grant_type: 'refresh_token',
    refresh_token: row.refresh_token,
    scope: SAGE_SCOPE,
    audience: SAGE_REFRESH_AUDIENCE,
  })
  // Refresh tokens rotate: always keep the newest one Sage sends.
  const { error } = await db.from('sage_oauth_tokens').update({
    access_token: t.access_token,
    refresh_token: t.refresh_token ?? row.refresh_token,
    expires_at: expiresAt(t),
    refreshed_at: new Date().toISOString(),
  }).eq('company_id', companyId)
  if (error) console.error('sage token save failed', error.message)
  return t.access_token!
}

export async function oauthStatus(db: Db, companyId: string) {
  if (!oauthConfigured()) return { configured: false, connected: false }
  const { data: row } = await db.from('sage_oauth_tokens')
    .select('connected_by_name, connected_at, expires_at, refreshed_at, refresh_token')
    .eq('company_id', companyId).maybeSingle()
  return {
    configured: true,
    pkce: usePkce(),
    redirectUri: SAGE_REDIRECT_URI,
    connected: !!row,
    connectedBy: row?.connected_by_name ?? null,
    connectedAt: row?.connected_at ?? null,
    canRefresh: !!row?.refresh_token,
  }
}

export async function disconnect(db: Db, companyId: string) {
  const { error } = await db.from('sage_oauth_tokens').delete().eq('company_id', companyId)
  if (error) throw new Error(error.message)
}
