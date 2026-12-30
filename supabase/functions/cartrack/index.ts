// Vehicle Tracking: the only place Savvy Works talks to Cartrack's Fleet API.
// VIEW-ONLY on purpose: it makes one GET request, /vehicles/status, and must
// never call anything that changes the Cartrack account.
//
// Every call needs a signed-in, active admin of the Civils & Plumbing division.
//
// Secrets: CARTRACK_USERNAME, CARTRACK_PASSWORD (Cartrack's API password).
// There is one Cartrack account, so once a second company exists the function
// refuses to run until CARTRACK_COMPANY_ID says whose vehicles these are.
//
// Docs: https://developer.cartrack.com/docs/fleet-api/vehicle-status

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { type Position, toPositions } from './status.ts'

const STATUS_URL = 'https://fleetapi-za.cartrack.com/rest/vehicles/status'
// Cartrack allows 60 calls a minute. Everyone watching the map shares an answer.
const CACHE_MS = 20_000

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const db = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', {
  auth: { autoRefreshToken: false, persistSession: false },
})

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
}

class HttpError extends Error {
  status: number
  code?: string
  constructor(status: number, message: string, code?: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

async function checkCaller(authHeader: string | null) {
  if (!authHeader) throw new HttpError(401, 'Unauthorized')
  const { data: { user }, error } = await db.auth.getUser(authHeader.replace('Bearer ', ''))
  if (error || !user) throw new HttpError(401, 'Unauthorized')
  const { data: profile } = await db.from('profiles')
    .select('company_id, role, is_active, division').eq('auth_user_id', user.id).maybeSingle()
  if (!profile || profile.role !== 'admin' || profile.is_active === false || !profile.company_id
      || (profile.division && profile.division !== 'plumbing')) {
    throw new HttpError(403, 'Only Civils & Plumbing admins can see vehicle tracking.')
  }

  const owner = Deno.env.get('CARTRACK_COMPANY_ID')
  if (owner) {
    if (owner !== profile.company_id) throw new HttpError(403, 'Vehicle tracking is not set up for your company.')
    return
  }
  const { count, error: countError } = await db.from('companies').select('id', { count: 'exact', head: true })
  if (countError || count !== 1) throw new HttpError(403, 'Vehicle tracking needs CARTRACK_COMPANY_ID to be set first.')
}

type Answer = { vehicles: Position[], fetchedAt: string }
let cached: Answer | null = null
let running: Promise<Answer> | null = null
let waitUntil = 0

async function askCartrack(username: string, password: string): Promise<Answer> {
  if (Date.now() < waitUntil) throw new HttpError(429, 'Cartrack asked us to slow down. Trying again shortly.')
  let res: Response
  try {
    res = await fetch(STATUS_URL, {
      headers: { Accept: 'application/json', Authorization: `Basic ${btoa(`${username}:${password}`)}` },
      signal: AbortSignal.timeout(15_000),
    })
  } catch {
    throw new HttpError(502, 'Cartrack did not answer. Trying again shortly.')
  }
  if (!res.ok) {
    await res.body?.cancel()
    console.error('cartrack answered', res.status)
    if (res.status === 401) {
      throw new HttpError(502, 'Cartrack refused the saved username or password. Ask Cartrack for a new API password, then save it again.', 'login_refused')
    }
    if (res.status === 403) {
      throw new HttpError(502, 'The saved Cartrack login is not allowed to see vehicle status. Ask Cartrack to allow it.', 'login_refused')
    }
    if (res.status === 429) {
      waitUntil = Date.now() + Math.min(Number(res.headers.get('Retry-After')) || 60, 300) * 1000
      throw new HttpError(429, 'Cartrack asked us to slow down. Trying again shortly.')
    }
    throw new HttpError(502, `Cartrack has a problem on its side (${res.status}). Trying again shortly.`)
  }
  let vehicles: Position[]
  try {
    vehicles = toPositions(await res.json())
  } catch (err) {
    console.error('cartrack answer not understood', err instanceof Error ? err.message : err)
    throw new HttpError(502, 'Cartrack sent an answer Savvy Works does not understand.')
  }
  return { vehicles, fetchedAt: new Date().toISOString() }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  try {
    await checkCaller(req.headers.get('Authorization'))
    const username = Deno.env.get('CARTRACK_USERNAME')?.trim()
    const password = Deno.env.get('CARTRACK_PASSWORD')?.trim()
    if (!username || !password) return json({ configured: false, vehicles: [], fetchedAt: null })

    if (!cached || Date.now() - new Date(cached.fetchedAt).getTime() > CACHE_MS) {
      running ??= askCartrack(username, password).finally(() => { running = null })
      cached = await running
    }
    return json({ configured: true, ...cached })
  } catch (err) {
    if (err instanceof HttpError) return json({ error: err.message, code: err.code }, err.status)
    console.error('cartrack failed', err instanceof Error ? err.message : err)
    return json({ error: 'Vehicle tracking had a problem. Please try again.' }, 500)
  }
})
