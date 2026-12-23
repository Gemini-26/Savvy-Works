// Xero sends the admin's browser here after they approve Savvy Works from
// Settings › General Settings › Xero › Connect Xero. This is the "Redirect
// URI" registered at developer.xero.com:
//   https://<project>.supabase.co/functions/v1/xero-oauth-callback
//
// No Supabase login comes with a browser redirect, so this function is public
// (verify_jwt = false). It trusts nothing except a `state` that the `xero`
// function created moments earlier for a signed-in admin (single use, 15 min).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { finishConnect, XERO_APP_URL, XeroAuthError } from '../_shared/xeroOAuth.ts'

const db = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', {
  auth: { autoRefreshToken: false, persistSession: false },
})

function backToApp(result: 'connected' | 'cancelled' | 'error', message?: string) {
  const url = new URL(`${XERO_APP_URL}/settings/general`)
  url.searchParams.set('tab', 'xero')
  url.searchParams.set('xero', result)
  if (message) url.searchParams.set('xero_msg', message.slice(0, 300))
  return new Response(null, { status: 302, headers: { Location: url.toString(), 'Cache-Control': 'no-store' } })
}

Deno.serve(async (req) => {
  if (req.method !== 'GET') return new Response('Method not allowed', { status: 405 })
  const q = new URL(req.url).searchParams
  const state = q.get('state') ?? ''
  const code = q.get('code') ?? ''

  if (q.get('error')) {
    if (state) await db.from('xero_oauth_states').delete().eq('state', state)
    // The text in the address is not trusted: anyone can write such a link.
    return backToApp(q.get('error') === 'access_denied' ? 'cancelled' : 'error')
  }
  if (!state || !code) return backToApp('error')

  try {
    const r = await finishConnect(db, state, code)
    await db.from('xero_sync_log').insert({
      company_id: r.companyId, action: 'connect', ok: true,
      message: `${r.name} connected Xero.`, profile_id: r.profileId, actor_name: r.name,
    })
    return backToApp('connected')
  } catch (e) {
    console.error('xero oauth callback', (e as Error).message)
    return backToApp('error', e instanceof XeroAuthError ? e.message : 'Something went wrong while finishing the Xero sign-in. Try again.')
  }
})
