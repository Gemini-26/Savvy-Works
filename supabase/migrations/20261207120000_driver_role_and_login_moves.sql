-- Driver role (Savvy Holdings) + moving a person between divisions.
--
-- 1. "driver" is a new role for Holdings trailer drivers. It only exists in
--    Holdings: a Plumbing profile with role driver would land in the office
--    app, so the database refuses that combination.
-- 2. When an admin moves someone to the other division (and usually gives
--    them a new login email), the change-login function ends their current
--    sign-ins so they must sign in again on the new division's tab.
--    admin_end_user_sessions does that; only the service key may call it.

alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles
  add constraint profiles_role_check check (role in ('admin', 'technician', 'viewer', 'driver'));

alter table public.profiles drop constraint if exists profiles_driver_is_holdings;
alter table public.profiles
  add constraint profiles_driver_is_holdings check (role <> 'driver' or division = 'holdings');

create or replace function public.admin_end_user_sessions(p_auth_user_id uuid)
returns integer
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_count integer;
begin
  delete from auth.refresh_tokens where user_id = p_auth_user_id::text;
  delete from auth.sessions where user_id = p_auth_user_id;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.admin_end_user_sessions(uuid) from public, anon, authenticated;
grant execute on function public.admin_end_user_sessions(uuid) to service_role;
