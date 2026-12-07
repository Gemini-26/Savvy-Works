import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

// Admins: move a person to the other division (Plumbing <-> Holdings) and/or
// change their role and login email, in one step.
//
//   body: { profileId, division?, role?, newEmail?, signOut? }
//
// The login email is changed on the auth account (confirmed straight away, no
// email is sent), on the profile and in the Credential Vault. With signOut
// (the default) every current sign-in of theirs ends, so their phone goes back
// to the login page and they sign in again on the new division's tab.
// Passwords are changed separately by the change-password function.

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const supabaseUrl    = Deno.env.get('SUPABASE_URL') ?? ''
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''

const adminClient = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
})

const DIVISIONS = ['plumbing', 'holdings']
const ROLES_BY_DIVISION: Record<string, string[]> = {
  plumbing: ['technician', 'admin', 'viewer'],
  holdings: ['driver', 'technician', 'admin'],
}
const DIVISION_NAMES: Record<string, string> = { plumbing: 'Savvy Civils & Plumbing', holdings: 'Savvy Holdings' }

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  try {
    if (!serviceRoleKey || !supabaseUrl) return reply({ error: 'Server misconfigured' }, 500)

    const authHeader = req.headers.get('Authorization')
    if (!authHeader) return reply({ error: 'Unauthorized' }, 401)
    const { data: { user: caller }, error: callerError } = await adminClient.auth.getUser(authHeader.replace('Bearer ', ''))
    if (callerError || !caller) return reply({ error: 'Unauthorized' }, 401)

    const { data: callerProfile } = await adminClient
      .from('profiles')
      .select('id, role, company_id, full_name')
      .eq('auth_user_id', caller.id)
      .maybeSingle()
    if (!callerProfile || callerProfile.role !== 'admin') return reply({ error: 'Only admins can change logins' }, 403)

    const body = await req.json()
    const profileId: string = body.profileId
    const signOut = body.signOut !== false
    if (!profileId) return reply({ error: 'profileId is required' }, 400)

    const { data: target } = await adminClient
      .from('profiles')
      .select('id, auth_user_id, company_id, full_name, email, role, division')
      .eq('id', profileId)
      .maybeSingle()
    if (!target) return reply({ error: 'User not found' }, 404)
    if (target.company_id !== callerProfile.company_id) return reply({ error: 'Not authorized for this user' }, 403)
    if (!target.auth_user_id) return reply({ error: 'This person has no login.' }, 400)
    if (target.id === callerProfile.id) return reply({ error: 'You cannot move your own login. Ask another admin.' }, 400)

    const division: string = body.division ?? target.division
    const role: string = body.role ?? target.role
    const newEmail: string | null = typeof body.newEmail === 'string' && body.newEmail.trim()
      ? body.newEmail.trim().toLowerCase()
      : null

    if (!DIVISIONS.includes(division)) return reply({ error: 'Choose Plumbing or Holdings.' }, 400)
    if (!ROLES_BY_DIVISION[division].includes(role)) {
      return reply({ error: `"${role}" is not a role in ${DIVISION_NAMES[division]}.` }, 400)
    }
    if (newEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) return reply({ error: 'That login email does not look right.' }, 400)

    const emailChanges = !!newEmail && newEmail !== (target.email ?? '').toLowerCase()
    const divisionChanges = division !== target.division
    const roleChanges = role !== target.role
    if (!emailChanges && !divisionChanges && !roleChanges) return reply({ error: 'Nothing to change.' }, 400)

    // 1. Login email on the auth account first: if it is taken, nothing else changes.
    if (emailChanges) {
      const { error } = await adminClient.auth.admin.updateUserById(target.auth_user_id, { email: newEmail!, email_confirm: true })
      if (error) {
        const msg = /already|registered|exists/i.test(error.message) ? `${newEmail} is already someone else's login.` : error.message
        return reply({ error: msg }, 400)
      }
    }

    // 2. The profile. The acting-user header lets the profile audit log say which admin did it.
    const actingClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
      global: { headers: { 'x-acting-user-id': caller.id } },
    })
    const { error: profileError } = await actingClient
      .from('profiles')
      .update({ division, role, ...(emailChanges ? { email: newEmail } : {}) })
      .eq('id', target.id)
    if (profileError) {
      // Put the old login email back so the two never disagree.
      if (emailChanges && target.email) {
        await adminClient.auth.admin.updateUserById(target.auth_user_id, { email: target.email, email_confirm: true })
      }
      return reply({ error: profileError.message }, 400)
    }

    // 3. Credential Vault: the username/email of their entry (best effort).
    if (emailChanges) {
      try {
        const { data: entry } = await adminClient
          .from('credential_vault_entries')
          .select('id, full_name')
          .eq('profile_id', target.id)
          .eq('company_id', target.company_id)
          .maybeSingle()
        if (entry) {
          await adminClient.from('credential_vault_entries')
            .update({ username: newEmail, email: newEmail, updated_at: new Date().toISOString(), updated_by: callerProfile.id })
            .eq('id', entry.id)
          await adminClient.from('credential_vault_access_log').insert({
            company_id: target.company_id,
            profile_id: callerProfile.id,
            actor_name: callerProfile.full_name,
            event: 'entry_updated',
            entry_id: entry.id,
            entry_name: entry.full_name,
            detail: `Login changed from ${target.email ?? '—'} to ${newEmail} on the user page`,
          })
        }
      } catch (err) {
        console.error('Credential Vault update failed:', (err as Error).message)
      }
    }

    // 4. End their sign-ins so the next start shows the login page.
    let sessionsEnded = 0
    if (signOut) {
      const { data, error } = await adminClient.rpc('admin_end_user_sessions', { p_auth_user_id: target.auth_user_id })
      if (error) console.error('End sessions failed:', error.message)
      else sessionsEnded = data ?? 0
    }

    // 5. A clean bell in the new division: everything from their old one is
    //    marked read (kept, not deleted, so their history is still there).
    if (divisionChanges) {
      const { error } = await adminClient
        .from('notifications')
        .update({ is_read: true })
        .eq('user_id', target.id)
        .eq('is_read', false)
      if (error) console.error('Marking old notifications read failed:', error.message)
    }

    // 6. Tell them (they see it after signing in again).
    const parts: string[] = []
    if (divisionChanges) parts.push(`You now use the ${DIVISION_NAMES[division]} app. Sign in on the ${division === 'holdings' ? 'Holdings' : 'Civils & Plumbing'} tab.`)
    if (emailChanges) parts.push(`Your login email is now ${newEmail}.`)
    if (roleChanges && !divisionChanges) parts.push(`Your role is now ${role}.`)
    await adminClient.from('notifications').insert([{
      company_id: target.company_id,
      user_id: target.id,
      title: divisionChanges ? `Moved to ${DIVISION_NAMES[division]}` : 'Your login changed',
      body: parts.join(' '),
      link: '/profile',
    }])

    return reply({ success: true, division, role, email: emailChanges ? newEmail : target.email, sessionsEnded })
  } catch (err) {
    console.error('Unexpected error:', err)
    return reply({ error: (err as Error).message ?? 'Unexpected error' }, 500)
  }
})
