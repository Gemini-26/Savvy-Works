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

async function updateVaultPassword(
  caller: { id: string, company_id: string, full_name: string | null },
  profileId: string,
  newPassword: string,
) {
  let { data: entry } = await adminClient
    .from('credential_vault_entries')
    .select('id, full_name, notes')
    .eq('profile_id', profileId)
    .eq('company_id', caller.company_id)
    .maybeSingle()
  // Everyone with a login belongs in the vault: make their entry now.
  if (!entry) {
    const { data: p } = await adminClient
      .from('profiles')
      .select('id, full_name, email, former_team_member_id')
      .eq('id', profileId)
      .maybeSingle()
    if (!p) return
    const { data: created, error: insErr } = await adminClient.from('credential_vault_entries').insert({
      company_id: caller.company_id,
      profile_id: p.id,
      former_team_member_id: p.former_team_member_id,
      full_name: p.full_name || p.email || 'Unnamed',
      username: p.email,
      email: p.email,
      created_by: caller.id,
      updated_by: caller.id,
    }).select('id, full_name, notes').single()
    if (insErr) throw new Error(insErr.message)
    entry = created
  }

  const canEncrypt = vaultKeyConfigured()
  // Drop the automatic "no password" note once there is one; keep IT's own notes.
  const autoNote = !!entry.notes && /not on record|No password chosen|Password not saved/i.test(entry.notes)
  const { error } = await adminClient.from('credential_vault_entries').update(canEncrypt
    ? { password_cipher: await encryptSecret(newPassword, entry.id), ...(autoNote ? { notes: null } : {}), password_set_at: new Date().toISOString(), updated_at: new Date().toISOString(), updated_by: caller.id }
    : { password_cipher: null, password_set_at: null, notes: 'Password changed on the user page while the vault key was not set — not on record.', updated_at: new Date().toISOString(), updated_by: caller.id },
  ).eq('id', entry.id)
  if (error) throw new Error(error.message)

  await adminClient.from('credential_vault_access_log').insert({
    company_id: caller.company_id,
    profile_id: caller.id,
    actor_name: caller.full_name,
    event: 'password_changed_elsewhere',
    entry_id: entry.id,
    entry_name: entry.full_name,
    detail: 'Change Password on the user page',
  })

  const { data: itAdmins } = await adminClient
    .from('credential_vault_it_admins')
    .select('profile_id')
    .eq('company_id', caller.company_id)
  const recipients = (itAdmins ?? []).map(r => r.profile_id).filter(id => id !== caller.id)
  if (recipients.length) {
    await adminClient.from('notifications').insert(recipients.map(user_id => ({
      company_id: caller.company_id,
      user_id,
      title: 'Credential Vault password changed',
      body: `${caller.full_name || 'An admin'} changed ${entry.full_name}'s password on their user page. The vault now holds the new one.`,
      link: '/users/credentials',
    })))
  }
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

    // Only admins may change another user's password
    const { data: callerProfile, error: callerProfileError } = await adminClient
      .from('profiles')
      .select('id, role, company_id, full_name')
      .eq('auth_user_id', caller.id)
      .maybeSingle()

    if (callerProfileError || !callerProfile || callerProfile.role !== 'admin') {
      return new Response(JSON.stringify({ error: 'Only admins can change passwords' }), {
        status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const { profileId, newPassword } = await req.json()

    if (!profileId || !newPassword) {
      return new Response(JSON.stringify({ error: 'profileId and newPassword are required' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }
    if (newPassword.length < 8) {
      return new Response(JSON.stringify({ error: 'Password must be at least 8 characters' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // Look up the target profile and make sure it's in the caller's company
    const { data: targetProfile, error: targetError } = await adminClient
      .from('profiles')
      .select('id, auth_user_id, company_id')
      .eq('id', profileId)
      .maybeSingle()

    if (targetError || !targetProfile) {
      return new Response(JSON.stringify({ error: 'User not found' }), {
        status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }
    if (targetProfile.company_id !== callerProfile.company_id) {
      return new Response(JSON.stringify({ error: 'Not authorized for this user' }), {
        status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const { error: updateError } = await adminClient.auth.admin.updateUserById(
      targetProfile.auth_user_id,
      { password: newPassword }
    )

    if (updateError) {
      console.error('updateUserById error:', JSON.stringify(updateError, Object.getOwnPropertyNames(updateError)))
      return new Response(JSON.stringify({ error: updateError.message || 'Failed to update password' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // Keep the Credential Vault in step: if this person has a vault entry,
    // it gets the new password, the change is logged, and IT is told.
    // Best effort: the password change itself has already worked.
    try {
      await updateVaultPassword(callerProfile, profileId, newPassword)
    } catch (err) {
      console.error('Credential Vault update failed:', (err as Error).message)
    }

    // Auto-resolve any pending password change request for this profile
    await adminClient
      .from('password_change_requests')
      .update({ status: 'completed', resolved_by: callerProfile.id, resolved_at: new Date().toISOString() })
      .eq('profile_id', profileId)
      .eq('status', 'pending')

    // Let the user know their password was changed. Inserted with the
    // service-role key (no auth.uid() session), so company_id must be set
    // explicitly — the set_company_id_on_insert trigger can't derive it here.
    await adminClient.from('notifications').insert([{
      company_id: targetProfile.company_id,
      user_id: profileId,
      title: 'Password changed',
      body: 'An admin changed your password.',
      link: '/profile',
    }])

    return new Response(JSON.stringify({ success: true }), {
      status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })

  } catch (err) {
    console.error('Unexpected error:', err)
    return new Response(JSON.stringify({ error: err.message ?? 'Unexpected error' }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})
