-- Holdings roles: the Holdings Admin changes their staff's role on "My staff"
-- and can add new roles with "+" (Yard Manager, Mechanic, ...).
--
-- profiles.role stays the ACCESS LEVEL that RLS and the app read
-- ('driver' = Holdings driver app, 'admin' = Holdings Admin app). Each Holdings
-- role carries one of those two, so a new role never needs new permissions:
-- picking a role sets the person's holdings_role_id and their profiles.role.

create table if not exists public.holdings_roles (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies(id) on delete cascade,
  name        text not null check (length(trim(name)) between 1 and 60),
  access      text not null check (access in ('driver', 'admin')),
  created_by  uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now()
);

create unique index if not exists holdings_roles_company_name
  on public.holdings_roles (company_id, lower(trim(name)));

alter table public.holdings_roles enable row level security;

-- Everyone in the company may read the list (names on cards); writes only go
-- through the functions below.
drop policy if exists holdings_roles_select on public.holdings_roles;
create policy holdings_roles_select on public.holdings_roles
  for select to authenticated
  using (company_id = get_my_company_id());

alter table public.profiles
  add column if not exists holdings_role_id uuid references public.holdings_roles(id) on delete set null;

-- The two starting roles, per company.
insert into public.holdings_roles (company_id, name, access)
select c.id, r.name, r.access
from public.companies c
cross join (values ('Driver', 'driver'), ('Holdings Admin', 'admin')) as r(name, access)
on conflict do nothing;

-- Existing Holdings people get the matching starting role.
update public.profiles p
set holdings_role_id = hr.id
from public.holdings_roles hr
where p.division = 'holdings'
  and p.holdings_role_id is null
  and hr.company_id = p.company_id
  and hr.name = case p.role when 'admin' then 'Holdings Admin' when 'driver' then 'Driver' end;

-- Keep the role name honest when the access level or division is changed some
-- other way (Plumbing admins' Department & Login): a role whose access no
-- longer matches, or a person who left Holdings, loses the role name.
create or replace function public.profiles_holdings_role_sync()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  if new.holdings_role_id is not null and (
       new.division is distinct from 'holdings'
    or new.role is distinct from (select access from holdings_roles where id = new.holdings_role_id)
  ) then
    new.holdings_role_id := null;
  end if;
  -- Someone in Holdings without a role name (just moved there, or just
  -- re-levelled): give them the first role with their access level.
  if new.holdings_role_id is null and new.division = 'holdings' and new.role in ('driver', 'admin') then
    select id into new.holdings_role_id from holdings_roles
    where company_id = new.company_id and access = new.role
    order by created_at, name
    limit 1;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_holdings_role_sync on public.profiles;
create trigger profiles_holdings_role_sync
  before insert or update of role, division, holdings_role_id on public.profiles
  for each row execute function public.profiles_holdings_role_sync();

-- Non-admins may not change their own Holdings role either.
create or replace function public.guard_profile_privileged_columns()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  -- No signed-in person (SQL editor, migrations, our own server code).
  if auth.uid() is null then
    return new;
  end if;

  -- Admins may change anything. (Deactivating someone, and the "last admin"
  -- safety, are handled by sync_profile_login_lock.)
  if coalesce(get_my_role(), '') = 'admin' then
    return new;
  end if;

  if new.role                  is distinct from old.role
  or new.company_id            is distinct from old.company_id
  or new.is_active             is distinct from old.is_active
  or new.auth_user_id          is distinct from old.auth_user_id
  or new.email                 is distinct from old.email
  or new.former_team_member_id is distinct from old.former_team_member_id
  or new.past_team_member_id   is distinct from old.past_team_member_id
  or new.division              is distinct from old.division
  or new.holdings_role_id      is distinct from old.holdings_role_id then
    raise exception 'Only an admin can change a role, company, email, login link, team member link, division or active status.'
      using errcode = '42501';
  end if;

  return new;
end;
$function$;

-- "+" on My staff: add a role. Returns the new (or same-named existing) role.
create or replace function public.holdings_add_role(p_name text, p_access text)
returns public.holdings_roles
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_company uuid := get_my_company_id();
  v_name    text := regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_row     holdings_roles;
begin
  if coalesce(get_my_role(), '') <> 'admin' then
    raise exception 'Only an admin can add a role.' using errcode = '42501';
  end if;
  if v_name = '' then
    raise exception 'Type a name for the role.' using errcode = '22023';
  end if;
  if length(v_name) > 60 then
    raise exception 'Keep the role name under 60 characters.' using errcode = '22023';
  end if;
  if p_access not in ('driver', 'admin') then
    raise exception 'Pick what the role can use: the Driver app or the Holdings Admin app.' using errcode = '22023';
  end if;

  select * into v_row from holdings_roles
  where company_id = v_company and lower(trim(name)) = lower(v_name);
  if found then
    if v_row.access <> p_access then
      raise exception '"%" already exists with % access.', v_row.name,
        case v_row.access when 'admin' then 'Holdings Admin' else 'Driver' end using errcode = '23505';
    end if;
    return v_row;
  end if;

  insert into holdings_roles (company_id, name, access, created_by)
  values (v_company, v_name, p_access, (select id from profiles where auth_user_id = auth.uid() limit 1))
  returning * into v_row;
  return v_row;
end;
$$;

-- Change a Holdings staff member's role (and with it their access level).
create or replace function public.holdings_set_staff_role(p_profile uuid, p_role uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_company uuid := get_my_company_id();
  v_target  profiles;
  v_role    holdings_roles;
begin
  if coalesce(get_my_role(), '') <> 'admin' then
    raise exception 'Only an admin can change a role.' using errcode = '42501';
  end if;

  select * into v_target from profiles where id = p_profile and company_id = v_company;
  if not found or v_target.division <> 'holdings' then
    raise exception 'That person is not in Savvy Holdings.' using errcode = '42501';
  end if;

  select * into v_role from holdings_roles where id = p_role and company_id = v_company;
  if not found then
    raise exception 'That role no longer exists.' using errcode = '22023';
  end if;

  -- Nobody locks themselves out of the Holdings Admin app.
  if v_target.auth_user_id = auth.uid() and v_role.access <> 'admin' then
    raise exception 'You can''t take away your own Holdings Admin access. Ask another admin.' using errcode = '42501';
  end if;

  update profiles set role = v_role.access, holdings_role_id = v_role.id where id = p_profile;
end;
$$;

revoke all on function public.holdings_add_role(text, text) from public, anon;
revoke all on function public.holdings_set_staff_role(uuid, uuid) from public, anon;
grant execute on function public.holdings_add_role(text, text) to authenticated;
grant execute on function public.holdings_set_staff_role(uuid, uuid) to authenticated;
