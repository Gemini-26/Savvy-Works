// Credential Vault — the only way in or out of the vault tables.
//
// Every call needs a signed-in, active admin who is an IT admin
// (credential_vault_it_admins) — since 2026-12-07 nobody else can open it.
// The vault lists everyone with a login: admins, technicians and team members
// who were given one. Opening the vault ("unlock")
// also needs that admin's own password, checked against the login system;
// it returns a 10-minute vault token that the other actions need. Changes are
// reserved for IT admins (credential_vault_it_admins); other admins can only
// send a change request. Everything is written to credential_vault_access_log.
//
// Actions (POST JSON { action, ... }):
//   status                                   who am I, am I IT, pending requests (no password needed)
//   unlock          { password }             check password, log "viewed", return token + data
//   load            { token }                re-read entries / requests / log
//   reveal          { token, entryId | requestId }   decrypt one password (logged)
//   save_entry      { token, entryId, username, email, password?, notes, applyToLogin }   IT only
//   request_change  { token, entryId, reason, username?, email?, password? }
//   resolve_request { token, requestId, decision: 'approved'|'rejected', note?, applyToLogin }   IT only
//   lock            { token }                end the vault session early

import { createClient, SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { encryptSecret, decryptSecret, sha256Hex, randomToken, vaultKeyConfigured } from '../_shared/vaultCrypto.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const supabaseUrl    = Deno.env.get('SUPABASE_URL') ?? ''
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const anonKey        = Deno.env.get('SUPABASE_ANON_KEY') ?? ''

const SESSION_MINUTES   = 10
const MAX_WRONG         = 5      // wrong passwords before a lock-out
const LOCKOUT_MINUTES   = 15
const VAULT_LINK        = '/users/credentials'

const db = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
})

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

class HttpError extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

type Caller = {
  authUserId: string
  email: string
  profileId: string
  companyId: string
  fullName: string
  isItAdmin: boolean
}

const clean = (v: unknown, max = 300) => {
  if (typeof v !== 'string') return null
  const t = v.trim()
  return t ? t.slice(0, max) : null
}

// ── Who is calling ──────────────────────────────────────────────────────────
async function loadCaller(authHeader: string | null): Promise<Caller> {
  if (!authHeader) throw new HttpError(401, 'Unauthorized')
  const { data: { user }, error } = await db.auth.getUser(authHeader.replace('Bearer ', ''))
  if (error || !user) throw new HttpError(401, 'Unauthorized')

  const { data: profile } = await db
    .from('profiles')
    .select('id, company_id, role, is_active, full_name')
    .eq('auth_user_id', user.id)
    .maybeSingle()
  if (!profile || profile.role !== 'admin' || profile.is_active === false || !profile.company_id) {
    throw new HttpError(403, 'Only admins can open the Credential Vault.')
  }

  const { data: it } = await db
    .from('credential_vault_it_admins')
    .select('profile_id')
    .eq('profile_id', profile.id)
    .eq('company_id', profile.company_id)
    .maybeSingle()

  return {
    authUserId: user.id,
    email: user.email ?? '',
    profileId: profile.id,
    companyId: profile.company_id,
    fullName: profile.full_name || 'An admin',
    isItAdmin: !!it,
  }
}

async function log(caller: Caller, event: string, extra: { entryId?: string | null, entryName?: string | null, detail?: string | null, userAgent?: string | null } = {}) {
  const { error } = await db.from('credential_vault_access_log').insert({
    company_id: caller.companyId,
    profile_id: caller.profileId,
    actor_name: caller.fullName,
    event,
    entry_id:   extra.entryId ?? null,
    entry_name: extra.entryName ?? null,
    detail:     extra.detail ?? null,
    user_agent: extra.userAgent ?? null,
  })
  if (error) console.error('vault log failed', error.message)
}

// In-app notification (+ phone/browser pop-up through send-push), best effort.
async function notify(caller: Caller, authHeader: string, userIds: string[], title: string, body: string) {
  const ids = [...new Set(userIds)].filter(Boolean)
  if (ids.length === 0) return
  const { data, error } = await db
    .from('notifications')
    .insert(ids.map(user_id => ({ company_id: caller.companyId, user_id, title, body, link: VAULT_LINK })))
    .select('id')
  if (error) { console.error('notify failed', error.message); return }
  try {
    await fetch(`${supabaseUrl}/functions/v1/send-push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: authHeader, apikey: anonKey },
      body: JSON.stringify({ notification_ids: (data ?? []).map(r => r.id) }),
    })
  } catch (err) {
    console.error('send-push failed', (err as Error).message)
  }
}

async function itAdminIds(companyId: string): Promise<string[]> {
  const { data } = await db
    .from('credential_vault_it_admins')
    .select('profile_id, profiles!inner(is_active)')
    .eq('company_id', companyId)
  return (data ?? [])
    .filter((r: any) => r.profiles?.is_active !== false)
    .map((r: any) => r.profile_id)
}

// ── Password check against the login system ─────────────────────────────────
async function passwordIsCorrect(email: string, password: string): Promise<boolean> {
  const res = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: anonKey },
    body: JSON.stringify({ email, password }),
  })
  if (!res.ok) return false
  // A correct password starts a new login session; end that one straight away
  // so the check leaves nothing behind.
  try {
    const { access_token } = await res.json()
    if (access_token) {
      await fetch(`${supabaseUrl}/auth/v1/logout?scope=local`, {
        method: 'POST',
        headers: { apikey: anonKey, Authorization: `Bearer ${access_token}` },
      })
    }
  } catch (_) { /* the check itself already passed */ }
  return true
}

async function wrongPasswordsSinceLastView(caller: Caller): Promise<number> {
  const since = new Date(Date.now() - LOCKOUT_MINUTES * 60_000).toISOString()
  const { data: lastView } = await db
    .from('credential_vault_access_log')
    .select('created_at')
    .eq('profile_id', caller.profileId)
    .eq('event', 'viewed')
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  const from = lastView?.created_at ?? since
  const { count } = await db
    .from('credential_vault_access_log')
    .select('id', { count: 'exact', head: true })
    .eq('profile_id', caller.profileId)
    .eq('event', 'wrong_password')
    .gt('created_at', from)
  return count ?? 0
}

// ── Vault sessions ──────────────────────────────────────────────────────────
async function startSession(caller: Caller) {
  await db.from('credential_vault_sessions').delete().lt('expires_at', new Date().toISOString())
  const token = randomToken()
  const expiresAt = new Date(Date.now() + SESSION_MINUTES * 60_000).toISOString()
  const { error } = await db.from('credential_vault_sessions').insert({
    token_hash: await sha256Hex(token),
    profile_id: caller.profileId,
    company_id: caller.companyId,
    expires_at: expiresAt,
  })
  if (error) throw new Error(error.message)
  return { token, expiresAt }
}

// Checks the token and slides its expiry another 10 minutes.
async function requireSession(caller: Caller, token: unknown): Promise<string> {
  if (typeof token !== 'string' || !token) throw new HttpError(401, 'The vault is locked. Type your password again.')
  const hash = await sha256Hex(token)
  const { data } = await db
    .from('credential_vault_sessions')
    .select('profile_id, company_id, expires_at')
    .eq('token_hash', hash)
    .maybeSingle()
  if (!data || data.profile_id !== caller.profileId || data.company_id !== caller.companyId
      || new Date(data.expires_at).getTime() < Date.now()) {
    throw new HttpError(401, 'The vault locked itself. Type your password again.')
  }
  const expiresAt = new Date(Date.now() + SESSION_MINUTES * 60_000).toISOString()
  await db.from('credential_vault_sessions').update({ expires_at: expiresAt }).eq('token_hash', hash)
  return expiresAt
}

// ── Data ────────────────────────────────────────────────────────────────────
// Everyone with a login gets an entry (admins, technicians, team members who
// were given a login). People added before their login went through the
// vault have no password on record: the login system keeps only a one-way
// hash, so IT fills it in (or sets a new one) with Edit.
async function syncEveryone(caller: Caller) {
  const { data: people } = await db
    .from('profiles')
    .select('id, full_name, email, former_team_member_id')
    .eq('company_id', caller.companyId)
    .not('auth_user_id', 'is', null)
  if (!people?.length) return
  const { data: existing } = await db
    .from('credential_vault_entries')
    .select('profile_id')
    .eq('company_id', caller.companyId)
  const have = new Set((existing ?? []).map(e => e.profile_id))
  const missing = people.filter(p => !have.has(p.id))
  if (!missing.length) return
  await db.from('credential_vault_entries').insert(missing.map(p => ({
    company_id: caller.companyId,
    profile_id: p.id,
    former_team_member_id: p.former_team_member_id,
    full_name: p.full_name || p.email || 'Unnamed',
    username: p.email,
    email: p.email,
    notes: 'Added automatically — password not on record.',
  })))
}

async function loadEverything(caller: Caller) {
  const [{ data: entries }, { data: requests }, { data: logRows }, itIds] = await Promise.all([
    db.from('credential_vault_entries')
      .select('id, profile_id, former_team_member_id, full_name, username, email, password_cipher, password_set_at, notes, created_at, updated_at, updated_by')
      .eq('company_id', caller.companyId)
      .order('full_name'),
    (() => {
      let q = db.from('credential_vault_change_requests')
        .select('id, entry_id, requested_by, requested_at, reason, proposed_username, proposed_email, proposed_password_cipher, status, resolved_by, resolved_at, resolution_note')
        .eq('company_id', caller.companyId)
        .order('requested_at', { ascending: false })
        .limit(100)
      if (!caller.isItAdmin) q = q.eq('requested_by', caller.profileId)
      return q
    })(),
    db.from('credential_vault_access_log')
      .select('id, profile_id, actor_name, event, entry_id, entry_name, detail, created_at')
      .eq('company_id', caller.companyId)
      .order('created_at', { ascending: false })
      .limit(300),
    itAdminIds(caller.companyId),
  ])

  const profileIds = new Set<string>()
  for (const e of entries ?? []) { if (e.profile_id) profileIds.add(e.profile_id); if (e.updated_by) profileIds.add(e.updated_by) }
  for (const r of requests ?? []) { if (r.requested_by) profileIds.add(r.requested_by); if (r.resolved_by) profileIds.add(r.resolved_by) }
  for (const id of itIds) profileIds.add(id)

  const { data: people } = profileIds.size
    ? await db.from('profiles').select('id, full_name, email, role, is_active, avatar_url, color, former_team_member_id, division').in('id', [...profileIds])
    : { data: [] as any[] }
  const byId = new Map((people ?? []).map(p => [p.id, p]))
  const entryName = new Map((entries ?? []).map(e => [e.id, e.full_name]))

  return {
    isItAdmin: caller.isItAdmin,
    itAdmins: itIds.map(id => byId.get(id)?.full_name).filter(Boolean),
    keyConfigured: vaultKeyConfigured(),
    entries: (entries ?? []).map(({ password_cipher, ...e }) => {
      const p = e.profile_id ? byId.get(e.profile_id) : null
      return {
        ...e,
        has_password: !!password_cipher,
        login_email: p?.email ?? null,
        role: p?.role ?? null,
        // Which list they sit in on the page: former team members are
        // "team_member" whatever their role, everyone else by role.
        group: (e.former_team_member_id || p?.former_team_member_id) ? 'team_member' : (p?.role ?? 'removed'),
        division: p?.division ?? null,
        is_active: p?.is_active ?? null,
        avatar_url: p?.avatar_url ?? null,
        color: p?.color ?? null,
        updated_by_name: e.updated_by ? byId.get(e.updated_by)?.full_name ?? null : null,
      }
    }),
    requests: (requests ?? []).map(({ proposed_password_cipher, ...r }) => ({
      ...r,
      has_proposed_password: !!proposed_password_cipher,
      entry_name: entryName.get(r.entry_id) ?? null,
      requested_by_name: r.requested_by ? byId.get(r.requested_by)?.full_name ?? null : null,
      resolved_by_name: r.resolved_by ? byId.get(r.resolved_by)?.full_name ?? null : null,
    })),
    log: logRows ?? [],
  }
}

async function getEntry(caller: Caller, entryId: unknown) {
  if (typeof entryId !== 'string') throw new HttpError(400, 'entryId is required')
  const { data } = await db
    .from('credential_vault_entries')
    .select('*')
    .eq('id', entryId)
    .eq('company_id', caller.companyId)
    .maybeSingle()
  if (!data) throw new HttpError(404, 'That vault entry was not found.')
  return data
}

function requireIt(caller: Caller) {
  if (!caller.isItAdmin) {
    throw new HttpError(403, 'Only your IT department can make changes. Use "Request your IT department to make changes".')
  }
}

// Writes new values to an entry and (optionally) to the person's real login.
// Returns a short description of what changed, for the log.
async function applyChange(
  caller: Caller,
  entry: any,
  change: { username?: string | null, email?: string | null, password?: string | null, notes?: string | null, notesGiven?: boolean },
  applyToLogin: boolean,
): Promise<string> {
  const changed: string[] = []
  const update: Record<string, unknown> = { updated_at: new Date().toISOString(), updated_by: caller.profileId }

  if (change.username !== undefined && change.username !== entry.username) { update.username = change.username; changed.push('username') }
  if (change.email !== undefined && change.email !== entry.email) {
    if (change.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(change.email)) throw new HttpError(400, 'That email address does not look right.')
    update.email = change.email; changed.push('email')
  }
  if (change.notesGiven && change.notes !== entry.notes) { update.notes = change.notes; changed.push('notes') }
  if (change.password) {
    if (change.password.length < 8) throw new HttpError(400, 'Passwords must be at least 8 characters.')
    update.password_cipher = await encryptSecret(change.password, entry.id)
    update.password_set_at = new Date().toISOString()
    changed.push('password')
    // Drop the automatic "no password" note once there is one.
    if (!('notes' in update) && entry.notes && /not on record|No password chosen|Password not saved/i.test(entry.notes)) {
      update.notes = null
    }
  }

  // Real login first: if the login system refuses, the vault must not claim
  // a password that does not work.
  const loginChanged: string[] = []
  if (applyToLogin && entry.profile_id && (change.password || (changed.includes('email') && change.email))) {
    const { data: target } = await db
      .from('profiles')
      .select('id, auth_user_id, company_id')
      .eq('id', entry.profile_id)
      .maybeSingle()
    if (!target?.auth_user_id || target.company_id !== caller.companyId) {
      throw new HttpError(400, 'This person has no login to update.')
    }
    const authUpdate: Record<string, unknown> = {}
    if (change.password) { authUpdate.password = change.password; loginChanged.push('password') }
    if (changed.includes('email') && change.email) { authUpdate.email = change.email; authUpdate.email_confirm = true; loginChanged.push('email') }
    const { error: authErr } = await db.auth.admin.updateUserById(target.auth_user_id, authUpdate)
    if (authErr) throw new HttpError(400, `Their login could not be updated: ${authErr.message}`)
    if (authUpdate.email) {
      const acting = createClient(supabaseUrl, serviceRoleKey, {
        auth: { autoRefreshToken: false, persistSession: false },
        global: { headers: { 'x-acting-user-id': caller.authUserId } },
      })
      await acting.from('profiles').update({ email: change.email }).eq('id', target.id)
    }
  }

  if (changed.length === 0) return 'nothing changed'
  const { error } = await db.from('credential_vault_entries').update(update).eq('id', entry.id)
  if (error) throw new Error(error.message)
  return `changed ${changed.join(', ')}` + (loginChanged.length ? ` (login ${loginChanged.join(' + ')} updated too)` : ' (vault record only)')
}

// ── Capture a password at sign-in ────────────────────────────────────────────
// The caller proves who they are with their own freshly-issued token; the
// password is the one they just signed in with, so it is known to be correct.
// Saved encrypted to their own vault entry only. Best effort: a failure here
// must never affect their login, so it always answers 200.
async function captureOwnLogin(authHeader: string | null, password: string): Promise<Response> {
  try {
    if (!authHeader || !password || !vaultKeyConfigured()) return json({ ok: false })
    const { data: { user }, error } = await db.auth.getUser(authHeader.replace('Bearer ', ''))
    if (error || !user) return json({ ok: false })

    const { data: profile } = await db
      .from('profiles')
      .select('id, company_id, full_name, email, former_team_member_id, is_active')
      .eq('auth_user_id', user.id)
      .maybeSingle()
    if (!profile || !profile.company_id || profile.is_active === false) return json({ ok: false })

    const { data: entry } = await db
      .from('credential_vault_entries')
      .select('id, password_cipher, notes')
      .eq('profile_id', profile.id)
      .eq('company_id', profile.company_id)
      .maybeSingle()

    if (!entry) {
      const id = crypto.randomUUID()
      await db.from('credential_vault_entries').insert({
        id,
        company_id: profile.company_id,
        profile_id: profile.id,
        former_team_member_id: profile.former_team_member_id,
        full_name: profile.full_name || profile.email || 'Unnamed',
        username: profile.email,
        email: profile.email,
        password_cipher: await encryptSecret(password, id),
        password_set_at: new Date().toISOString(),
      })
      return json({ ok: true })
    }

    // Only rewrite when the stored password is missing or has changed, so a
    // daily login does not keep resetting "password saved" to today.
    let same = false
    if (entry.password_cipher) {
      try { same = (await decryptSecret(entry.password_cipher, entry.id)) === password } catch { same = false }
    }
    if (same) return json({ ok: true })

    const autoNote = !!entry.notes && /not on record|No password chosen|Password not saved/i.test(entry.notes)
    await db.from('credential_vault_entries').update({
      password_cipher: await encryptSecret(password, entry.id),
      password_set_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      ...(autoNote ? { notes: null } : {}),
    }).eq('id', entry.id)
    return json({ ok: true })
  } catch (err) {
    console.error('vault capture failed', (err as Error).message)
    return json({ ok: false })
  }
}

// ── Handler ─────────────────────────────────────────────────────────────────
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)

  try {
    if (!supabaseUrl || !serviceRoleKey || !anonKey) return json({ error: 'Server misconfigured' }, 500)

    const authHeader = req.headers.get('Authorization')
    const body = await req.json().catch(() => ({}))
    const action = body?.action

    // "capture": called by the app right after any user signs in, with that
    // user's own token and the password they just logged in with. It saves the
    // password (encrypted) to their vault entry so IT can see it, creating the
    // entry if they did not have one. Any active user may call it for their own
    // login only — no admin, no vault session, and it writes nothing to the
    // access log (that log is for the vault UI, and a login happens too often).
    if (action === 'capture') {
      return await captureOwnLogin(authHeader, typeof body.password === 'string' ? body.password : '')
    }

    const caller = await loadCaller(authHeader)
    const userAgent = clean(req.headers.get('user-agent'), 300)

    // Only IT may open the vault. "status" still answers, so the page can say so.
    if (action !== 'status' && !caller.isItAdmin) {
      throw new HttpError(403, 'Only IT can open the Credential Vault.')
    }

    if (action === 'status') {
      let pending = 0
      if (caller.isItAdmin) {
        const { count } = await db
          .from('credential_vault_change_requests')
          .select('id', { count: 'exact', head: true })
          .eq('company_id', caller.companyId)
          .eq('status', 'pending')
        pending = count ?? 0
      }
      const lockedOut = (await wrongPasswordsSinceLastView(caller)) >= MAX_WRONG
      return json({ isAdmin: true, isItAdmin: caller.isItAdmin, pendingRequests: pending, lockedOut, keyConfigured: vaultKeyConfigured() })
    }

    if (action === 'unlock') {
      const password = typeof body.password === 'string' ? body.password : ''
      if (!password) throw new HttpError(400, 'Type your password.')

      if ((await wrongPasswordsSinceLastView(caller)) >= MAX_WRONG) {
        throw new HttpError(429, `Too many wrong passwords. The vault is locked for you for ${LOCKOUT_MINUTES} minutes.`)
      }

      if (!(await passwordIsCorrect(caller.email, password))) {
        await log(caller, 'wrong_password', { userAgent })
        const wrong = await wrongPasswordsSinceLastView(caller)
        if (wrong >= MAX_WRONG) {
          await log(caller, 'locked_out', { detail: `${wrong} wrong passwords`, userAgent })
          await notify(caller, authHeader!, await itAdminIds(caller.companyId),
            'Credential Vault locked',
            `${caller.fullName} typed a wrong password ${wrong} times. The vault is locked for them for ${LOCKOUT_MINUTES} minutes.`)
          throw new HttpError(429, `Too many wrong passwords. The vault is locked for you for ${LOCKOUT_MINUTES} minutes.`)
        }
        throw new HttpError(401, `That password is not right. ${MAX_WRONG - wrong} tries left.`)
      }

      await syncEveryone(caller)
      const session = await startSession(caller)
      await log(caller, 'viewed', { userAgent })
      return json({ ...session, ...(await loadEverything(caller)) })
    }

    // Everything below needs an unlocked vault.
    const expiresAt = await requireSession(caller, body.token)

    if (action === 'load') {
      await syncEveryone(caller)   // people added since the vault was opened
      return json({ expiresAt, ...(await loadEverything(caller)) })
    }

    if (action === 'lock') {
      await db.from('credential_vault_sessions').delete().eq('token_hash', await sha256Hex(body.token))
      return json({ ok: true })
    }

    if (action === 'reveal') {
      if (body.requestId) {
        requireIt(caller)
        const { data: r } = await db
          .from('credential_vault_change_requests')
          .select('id, entry_id, proposed_password_cipher')
          .eq('id', body.requestId)
          .eq('company_id', caller.companyId)
          .maybeSingle()
        if (!r?.proposed_password_cipher) throw new HttpError(404, 'No proposed password on that request.')
        const entry = await getEntry(caller, r.entry_id)
        await log(caller, 'password_revealed', { entryId: entry.id, entryName: entry.full_name, detail: 'proposed password on a change request', userAgent })
        return json({ expiresAt, password: await decryptSecret(r.proposed_password_cipher, r.id) })
      }
      const entry = await getEntry(caller, body.entryId)
      if (!entry.password_cipher) throw new HttpError(404, 'No password is on record for this person.')
      const password = await decryptSecret(entry.password_cipher, entry.id)
      await log(caller, 'password_revealed', { entryId: entry.id, entryName: entry.full_name, detail: clean(body.reason, 60) ?? undefined, userAgent })
      return json({ expiresAt, password })
    }

    if (action === 'save_entry') {
      requireIt(caller)
      const entry = await getEntry(caller, body.entryId)
      const detail = await applyChange(caller, entry, {
        username: clean(body.username, 200),
        email: clean(body.email, 200)?.toLowerCase() ?? null,
        password: typeof body.password === 'string' && body.password ? body.password : null,
        notes: clean(body.notes, 2000),
        notesGiven: 'notes' in body,
      }, !!body.applyToLogin)
      await log(caller, 'entry_updated', { entryId: entry.id, entryName: entry.full_name, detail, userAgent })
      return json({ expiresAt, ...(await loadEverything(caller)) })
    }

    if (action === 'request_change') {
      const entry = await getEntry(caller, body.entryId)
      const reason = clean(body.reason, 2000)
      if (!reason) throw new HttpError(400, 'Say what needs to change and why.')
      const password = typeof body.password === 'string' && body.password ? body.password : null
      if (password && password.length < 8) throw new HttpError(400, 'Passwords must be at least 8 characters.')
      const email = clean(body.email, 200)?.toLowerCase() ?? null
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'That email address does not look right.')

      const id = crypto.randomUUID()
      const { error } = await db.from('credential_vault_change_requests').insert({
        id,
        company_id: caller.companyId,
        entry_id: entry.id,
        requested_by: caller.profileId,
        reason,
        proposed_username: clean(body.username, 200),
        proposed_email: email,
        proposed_password_cipher: password ? await encryptSecret(password, id) : null,
      })
      if (error) throw new Error(error.message)

      await log(caller, 'request_sent', { entryId: entry.id, entryName: entry.full_name, detail: reason.slice(0, 300), userAgent })
      await notify(caller, authHeader!, (await itAdminIds(caller.companyId)).filter(pid => pid !== caller.profileId),
        'Credential Vault change requested',
        `${caller.fullName} asks to change ${entry.full_name}'s login details: ${reason.slice(0, 140)}`)
      return json({ expiresAt, ...(await loadEverything(caller)) })
    }

    if (action === 'resolve_request') {
      requireIt(caller)
      const decision = body.decision
      if (decision !== 'approved' && decision !== 'rejected') throw new HttpError(400, 'decision must be approved or rejected')
      const { data: r } = await db
        .from('credential_vault_change_requests')
        .select('*')
        .eq('id', body.requestId)
        .eq('company_id', caller.companyId)
        .maybeSingle()
      if (!r) throw new HttpError(404, 'That request was not found.')
      if (r.status !== 'pending') throw new HttpError(409, `That request was already ${r.status}.`)
      const entry = await getEntry(caller, r.entry_id)
      const note = clean(body.note, 1000)

      let detail = note ?? ''
      if (decision === 'approved') {
        const password = r.proposed_password_cipher ? await decryptSecret(r.proposed_password_cipher, r.id) : null
        const changed = await applyChange(caller, entry, {
          username: r.proposed_username ?? undefined,
          email: r.proposed_email ?? undefined,
          password,
        }, !!body.applyToLogin)
        detail = [changed, note].filter(Boolean).join(' — ')
      }

      // Only flip a still-pending request (two IT admins clicking at once).
      const { data: updated, error } = await db.from('credential_vault_change_requests').update({
        status: decision,
        resolved_by: caller.profileId,
        resolved_at: new Date().toISOString(),
        resolution_note: note,
        proposed_password_cipher: null,   // no reason to keep a copy once decided
      }).eq('id', r.id).eq('status', 'pending').select('id')
      if (error) throw new Error(error.message)
      if (!updated?.length) throw new HttpError(409, 'That request was decided by someone else a moment ago.')

      await log(caller, decision === 'approved' ? 'request_approved' : 'request_rejected',
        { entryId: entry.id, entryName: entry.full_name, detail: detail || null, userAgent })
      if (r.requested_by && r.requested_by !== caller.profileId) {
        await notify(caller, authHeader!, [r.requested_by],
          decision === 'approved' ? 'Credential Vault change approved' : 'Credential Vault change rejected',
          `IT ${decision} your request for ${entry.full_name}${note ? `: ${note.slice(0, 140)}` : '.'}`)
      }
      return json({ expiresAt, ...(await loadEverything(caller)) })
    }

    return json({ error: 'Unknown action' }, 400)
  } catch (err) {
    if (err instanceof HttpError) return json({ error: err.message }, err.status)
    console.error('credential-vault error', (err as Error).message)
    return json({ error: (err as Error).message ?? 'Unexpected error' }, 500)
  }
})
