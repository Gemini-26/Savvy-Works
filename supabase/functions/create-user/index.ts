import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { encryptSecret, vaultKeyConfigured } from '../_shared/vaultCrypto.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const supabaseUrl    = Deno.env.get('SUPABASE_URL') ?? ''
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''

const adminClient = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
})

// Records every new login in the Credential Vault (password encrypted; null
// when the admin chose "set it later", because then the password sent here is
// a throwaway). For "Make user" it also links the new profile to the team
// member it came from.
async function saveLoginToVault(o: {
  companyId: string, createdBy: string, createdByName: string | null, authUserId: string, teamMemberId: string | null,
  fullName: string, email: string, password: string | null,
}) {
  const { data: profile } = await adminClient
    .from('profiles')
    .select('id')
    .eq('auth_user_id', o.authUserId)
    .maybeSingle()
  if (!profile) throw new Error('profile not found')

  let tm: { id: string } | null = null
  if (o.teamMemberId) {
    const { data } = await adminClient
      .from('team_members')
      .select('id, company_id')
      .eq('id', o.teamMemberId)
      .maybeSingle()
    if (!data || data.company_id !== o.companyId) throw new Error('team member not in this company')
    tm = data
    const { error: linkErr } = await adminClient
      .from('profiles')
      .update({ former_team_member_id: tm.id })
      .eq('id', profile.id)
    if (linkErr) console.error('former_team_member_id link failed:', linkErr.message)
  }
  const where = tm ? '"Make user"' : '"New User"'

  const entryId = crypto.randomUUID()
  const storePassword = !!o.password && vaultKeyConfigured()
  const { error: vaultErr } = await adminClient.from('credential_vault_entries').insert({
    id: entryId,
    company_id: o.companyId,
    profile_id: profile.id,
    former_team_member_id: tm?.id ?? null,
    full_name: o.fullName,
    username: o.email,
    email: o.email,
    password_cipher: storePassword ? await encryptSecret(o.password!, entryId) : null,
    password_set_at: storePassword ? new Date().toISOString() : null,
    notes: o.password
      ? (storePassword ? null : 'Password not saved — the vault key was not set on the server at the time.')
      : `No password chosen at ${where} ("set it later").`,
    created_by: o.createdBy,
    updated_by: o.createdBy,
  })
  if (vaultErr) throw new Error(vaultErr.message)

  await adminClient.from('credential_vault_access_log').insert({
    company_id: o.companyId,
    profile_id: o.createdBy,
    actor_name: o.createdByName,
    event: 'entry_added',
    entry_id: entryId,
    entry_name: o.fullName,
    detail: storePassword ? `saved at ${where}, with password` : `saved at ${where}, no password`,
  })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    if (!serviceRoleKey || !supabaseUrl) {
      return new Response(JSON.stringify({ error: 'Server misconfigured' }), {
        status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const authHeader = req.headers.get('Authorization')
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // Verify the caller is logged in
    const { data: { user: caller }, error: callerError } = await adminClient.auth.getUser(
      authHeader.replace('Bearer ', '')
    )
    if (callerError || !caller) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // Only admins may create new users
    const { data: callerProfile, error: callerProfileError } = await adminClient
      .from('profiles')
      .select('id, company_id, role, full_name, division')
      .eq('auth_user_id', caller.id)
      .maybeSingle()

    if (callerProfileError || !callerProfile || callerProfile.role !== 'admin') {
      return new Response(JSON.stringify({ error: 'Only admins can create users' }), {
        status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const { email, password, full_name, role, phone, color, former_team_member_id, vault_password, division } = await req.json()

    if (!email || !password || !full_name) {
      return new Response(JSON.stringify({ error: 'email, password and full_name are required' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // A Holdings admin (Holdings › My staff) may only add Savvy Holdings logins,
    // as Driver or Holdings Admin, and never convert Plumbing team members.
    if (callerProfile.division === 'holdings') {
      if ((division !== undefined && division !== 'holdings') || former_team_member_id) {
        return new Response(JSON.stringify({ error: 'Holdings admins can only add Savvy Holdings logins.' }), {
          status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }
      if (!['driver', 'admin'].includes(role)) {
        return new Response(JSON.stringify({ error: 'Pick a Holdings role (Driver or Holdings Admin access).' }), {
          status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }
    }

    // Drivers are Savvy Holdings only (the database refuses a Plumbing driver).
    const allowedRoles = ['admin', 'manager', 'technician', 'viewer', 'driver']
    const newDivision = callerProfile.division === 'holdings' ? 'holdings' : (division ?? (role === 'driver' ? 'holdings' : 'plumbing'))
    if (!['plumbing', 'holdings'].includes(newDivision) || (role === 'driver' && newDivision !== 'holdings')) {
      return new Response(JSON.stringify({ error: 'Drivers can only be in Savvy Holdings.' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }
    if (role !== undefined && !allowedRoles.includes(role)) {
      return new Response(JSON.stringify({ error: 'Invalid role' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // Step 1: create the auth user
    console.log('Creating auth user:', email)
    const { data: authData, error: authError } = await adminClient.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    })

    if (authError) {
      console.error('Auth createUser error:', JSON.stringify(authError, Object.getOwnPropertyNames(authError)))
      return new Response(JSON.stringify({ error: authError.message || JSON.stringify(authError) }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const newUserId = authData.user.id

    // Step 2: create the profile row directly (no trigger needed), inheriting the caller's company_id.
    // This client tells the database which admin is acting, so the profile audit
    // log can say who created the profile (the service key alone has no person
    // attached). The database only trusts this header on service-key requests.
    const actingClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
      global: { headers: { 'x-acting-user-id': caller.id } },
    })
    const { error: profileError } = await actingClient
      .from('profiles')
      .insert({
        auth_user_id: newUserId,
        email,
        full_name,
        role:       role  ?? 'technician',
        division:   newDivision,
        phone:      phone ?? null,
        color:      color ?? '#3B82F6',
        is_active:  true,
        company_id: callerProfile?.company_id ?? null,
      })

    if (profileError) {
      console.error('Profile insert error:', JSON.stringify(profileError, Object.getOwnPropertyNames(profileError)))
      // Roll back: delete the auth user we just created so we don't leave orphans
      await adminClient.auth.admin.deleteUser(newUserId)
      return new Response(JSON.stringify({ error: profileError.message || 'Failed to create profile' }), {
        status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // Save the new login in the Credential Vault (IT only can see it). For a
    // team member being turned into a user ("Make user") also link the profile
    // to their team member record; there the password is only kept when the
    // admin typed one (vault_password), not a "set it later" throwaway.
    // Best effort — the user exists now, so nothing here may undo that.
    const converting = typeof former_team_member_id === 'string' && !!former_team_member_id
    try {
      await saveLoginToVault({
        companyId: callerProfile.company_id,
        createdBy: callerProfile.id,
        createdByName: callerProfile.full_name ?? null,
        authUserId: newUserId,
        teamMemberId: converting ? former_team_member_id : null,
        fullName: full_name,
        email,
        password: !converting || vault_password === true ? password : null,
      })
    } catch (err) {
      console.error('Credential Vault save failed:', (err as Error).message)
    }

    console.log('User created successfully:', newUserId)
    return new Response(JSON.stringify({ id: newUserId }), {
      status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })

  } catch (err) {
    console.error('Unexpected error:', err)
    return new Response(JSON.stringify({ error: err.message ?? 'Unexpected error' }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})
