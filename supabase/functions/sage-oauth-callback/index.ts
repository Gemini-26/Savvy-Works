// Sage sends the admin's browser here after they sign in to their Sage
// Account (with MFA) from Settings › General Settings › Sage Accounting ›
// Connect Sage. This URL is the "Callback URL" registered with Sage:
//   https://<project>.supabase.co/functions/v1/sage-oauth-callback
//
// No Supabase login comes with a browser redirect, so this function is public
// (verify_jwt = false). It trusts nothing in the request except a `state` it
// created itself moments earlier for a signed-in admin (single use, 15 min).
// It swaps Sage's one-time code for tokens, saves them server-side, and sends
// the browser back to the Sage settings tab.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { finishConnect, SAGE_APP_URL, SageAuthError } from '../_shared/sageOAuth.ts'

const db = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', {
  auth: { autoRefreshToken: false, persistSession: false },
})

function backToApp(result: 'connected' | 'error', message?: string) {
  const url = new URL(`${SAGE_APP_URL}/settings/general`)
  url.searchParams.set('tab', 'sage')
  url.searchParams.set('sage', result)
  if (message) url.searchParams.set('sage_msg', message.slice(0, 300))
  return new Response(null, { status: 302, headers: { Location: url.toString(), 'Cache-Control': 'no-store' } })
}

Deno.serve(async (req) => {
  if (req.method !== 'GET') return new Response('Method not allowed', { status: 405 })
  const q = new URL(req.url).searchParams
  const state = q.get('state') ?? ''
  const code = q.get('code') ?? ''

  if (q.get('error')) {
    // The person cancelled, or Sage refused the request.
    if (state) await db.from('sage_oauth_states').delete().eq('state', state)
    return backToApp('error', `Sage said: ${q.get('error_description') || q.get('error')}`)
  }
  if (!state || !code) return backToApp('error', 'Sage came back without a sign-in code. Press Connect Sage again.')

  try {
    const r = await finishConnect(db, state, code)
    await db.from('sage_sync_log').insert({
      company_id: r.companyId, action: 'connect', ok: true,
      message: `Connected to Sage with ${r.name}'s Sage Account.${r.hasRefresh ? '' : ' Sage did not send a refresh token, so this login will need repeating when it expires.'}`,
      profile_id: r.profileId, actor_name: r.name,
    })
    return backToApp('connected')
  } catch (e) {
    const msg = e instanceof SageAuthError ? e.message : 'Something went wrong while finishing the Sage sign-in.'
    console.error('sage oauth callback', (e as Error).message)
    return backToApp('error', msg)
  }
})
