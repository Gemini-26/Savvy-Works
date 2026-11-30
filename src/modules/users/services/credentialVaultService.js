import { supabase } from '../../../lib/supabase'

// Everything about the Credential Vault goes through the `credential-vault`
// edge function: the vault tables cannot be read from the browser at all.
// After a correct password the function hands back a 10-minute vault token;
// the page keeps it in memory only (never in storage) and sends it with
// every other call.
async function callVault(action, payload = {}) {
  const { data: { session } } = await supabase.auth.getSession()
  const token = session?.access_token
  if (!token) throw new Error('Not logged in')

  const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/credential-vault`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
    },
    body: JSON.stringify({ action, ...payload }),
  })
  let json = {}
  try { json = await res.json() } catch { /* non-JSON body */ }
  if (!res.ok) {
    const err = new Error(json.error || json.message || (res.status === 404
      ? 'The Credential Vault is not switched on yet (its server function is not deployed).'
      : `Server error ${res.status}`))
    err.status = res.status
    throw err
  }
  return json
}

export const vaultStatus = () => callVault('status')
export const unlockVault = (password) => callVault('unlock', { password })
export const loadVault = (token) => callVault('load', { token })
export const lockVault = (token) => callVault('lock', { token })
export const revealPassword = (token, entryId) => callVault('reveal', { token, entryId })
export const revealProposedPassword = (token, requestId) => callVault('reveal', { token, requestId })
export const saveVaultEntry = (token, entry) => callVault('save_entry', { token, ...entry })
export const requestVaultChange = (token, request) => callVault('request_change', { token, ...request })
export const resolveVaultRequest = (token, requestId, decision, { note, applyToLogin } = {}) =>
  callVault('resolve_request', { token, requestId, decision, note, applyToLogin })
