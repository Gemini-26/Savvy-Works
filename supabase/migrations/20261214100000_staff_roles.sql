-- One role list for both divisions. Admins add roles with "+" (New User form
-- for Plumbing and Holdings, My staff for the Holdings Admin) and type the
-- name themselves.
--
-- profiles.role stays the ACCESS LEVEL that RLS and the app read. A role is a
-- name plus one access level of its division:
--   plumbing: technician (technician app), admin (office app), viewer (read only)
--   holdings: driver (driver app), admin (Holdings Admin app)
-- so a new role never needs new permissions.
--
-- Replaces 20261214090000_holdings_roles (same day, never used by the live
-- app): its roles keep their ids and move into staff_roles.

create table if not exists public.staff_roles (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies(id) on delete cascade,
  division    text not null check (division in ('plumbing', 'holdings')),
  name        text not null check (length(trim(name)) between 1 and 60),
  access      text not null,
  created_by  uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  constraint staff_roles_access_for_division check (
    (division = 'plumbing' and access in ('technician', 'admin', 'viewer'))
    or (division = 'holdings' and access in ('driver', 'admin'))
  )
);

create unique index if not exists staff_roles_company_division_name
  on public.staff_roles (company_id, division, lower(trim(name)));

alter table public.staff_roles enable row level security;

drop policy if exists staff_roles_select on public.staff_roles;
create policy staff_roles_select on public.staff_roles
  for select to authenticated
  using (company_id = get_my_company_id());

alter table public.profiles
  add column if not exists staff_role_id uuid references public.staff_roles(id) on delete set null;

-- ── Move the Holdings roles across (same ids) ─────────────
do $$
begin
  if to_regclass('public.holdings_roles') is not null then
    insert into public.staff_roles (id, company_id, division, name, access, created_by, created_at)
    select id, company_id, 'holdings', name, access, created_by, created_at from public.holdings_roles
    on conflict do nothing;

    if exists (select 1 from information_schema.columns
               where table_schema = 'public' and table_name = 'profiles' and column_name = 'holdings_role_id') then
      execute 'update public.profiles set staff_role_id = holdings_role_id where holdings_role_id is not null and staff_role_id is null';
    end if;
  end if;
end $$;

drop trigger if exists profiles_holdings_role_sync on public.profiles;
drop function if exists public.profiles_holdings_role_sync();
drop function if exists public.holdings_add_role(text, text);
drop function if exists public.holdings_set_staff_role(uuid, uuid);
alter table public.profiles drop column if exists holdings_role_id;
drop table if exists public.holdings_roles;

-- Holdings starting roles (in case 20261214090000 never ran) + Plumbing's.
insert into public.staff_roles (company_id, division, name, access)
select c.id, r.division, r.name, r.access
from public.companies c
cross join (values
  ('holdings', 'Driver',         'driver'),
  ('holdings', 'Holdings Admin', 'admin'),
  ('plumbing', 'Technician',     'technician'),
  ('plumbing', 'Admin',          'admin'),
  ('plumbing', 'Viewer',         'viewer')
) as r(division, name, access)
on conflict do nothing;

-- Holdings people without a role name get the matching starting one.
-- (Plumbing people show their access level until someone picks a role.)
update public.profiles p
set staff_role_id = sr.id
from public.staff_roles sr
where p.division = 'holdings'
  and p.staff_role_id is null
  and sr.company_id = p.company_id
  and sr.division = 'holdings'
  and sr.name = case p.role when 'admin' then 'Holdings Admin' when 'driver' then 'Driver' end;

-- Keep the role name honest when the access level or division is changed some
-- other way (Department & Login, Log-in type): a role that no longer fits is
-- dropped, and a Holdings person is given the first role with their access.
create or replace function public.profiles_staff_role_sync()
returns trigger
language plpgsql
set search_path to 'public'
as $$
declare
  v_role staff_roles;
begin
  if new.staff_role_id is not null then
    select * into v_role from staff_roles where id = new.staff_role_id;
    if not found or v_role.division is distinct from new.division or v_role.access is distinct from new.role then
      new.staff_role_id := null;
    end if;
  end if;
  if new.staff_role_id is null and new.division = 'holdings' and new.role in ('driver', 'admin') then
    select id into new.staff_role_id from staff_roles
    where company_id = new.company_id and division = 'holdings' and access = new.role
    order by created_at, name
    limit 1;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_staff_role_sync on public.profiles;
create trigger profiles_staff_role_sync
  before insert or update of role, division, staff_role_id on public.profiles
  for each row execute function public.profiles_staff_role_sync();

-- Non-admins may not change their own role name either.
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
  or new.staff_role_id         is distinct from old.staff_role_id then
    raise exception 'Only an admin can change a role, company, email, login link, team member link, division or active status.'
      using errcode = '42501';
  end if;

  return new;
end;
$function$;

-- "+": add a role to a division. Returns the new (or same-named existing) role.
create or replace function public.add_staff_role(p_division text, p_name text, p_access text)
returns public.staff_roles
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_company uuid := get_my_company_id();
  v_name    text := regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_row     staff_roles;
begin
  if coalesce(get_my_role(), '') <> 'admin' then
    raise exception 'Only an admin can add a role.' using errcode = '42501';
  end if;
  if p_division not in ('plumbing', 'holdings') then
    raise exception 'Unknown division.' using errcode = '22023';
  end if;
  if v_name = '' then
    raise exception 'Type a name for the role.' using errcode = '22023';
  end if;
  if length(v_name) > 60 then
    raise exception 'Keep the role name under 60 characters.' using errcode = '22023';
  end if;
  if not ((p_division = 'plumbing' and p_access in ('technician', 'admin', 'viewer'))
       or (p_division = 'holdings' and p_access in ('driver', 'admin'))) then
    raise exception 'Pick what people with this role can use.' using errcode = '22023';
  end if;

  select * into v_row from staff_roles
  where company_id = v_company and division = p_division and lower(trim(name)) = lower(v_name);
  if found then
    if v_row.access <> p_access then
      raise exception '"%" already exists with different access. Pick it from the list, or use another name.', v_row.name
        using errcode = '23505';
    end if;
    return v_row;
  end if;

  insert into staff_roles (company_id, division, name, access, created_by)
  values (v_company, p_division, v_name, p_access, (select id from profiles where auth_user_id = auth.uid() limit 1))
  returning * into v_row;
  return v_row;
end;
$$;

-- Give someone a role (and with it the role's access level). The role must be
-- from the person's own division.
create or replace function public.set_staff_role(p_profile uuid, p_role uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_company uuid := get_my_company_id();
  v_target  profiles;
  v_role    staff_roles;
begin
  if coalesce(get_my_role(), '') <> 'admin' then
    raise exception 'Only an admin can change a role.' using errcode = '42501';
  end if;

  select * into v_target from profiles where id = p_profile and company_id = v_company;
  if not found then
    raise exception 'That person was not found.' using errcode = '42501';
  end if;

  select * into v_role from staff_roles where id = p_role and company_id = v_company;
  if not found then
    raise exception 'That role no longer exists.' using errcode = '22023';
  end if;
  if v_role.division <> v_target.division then
    raise exception '"%" is a % role, but this person is in %.', v_role.name,
      initcap(v_role.division), initcap(v_target.division) using errcode = '22023';
  end if;

  -- Nobody locks themselves out of the admin app.
  if v_target.auth_user_id = auth.uid() and v_role.access <> 'admin' then
    raise exception 'You can''t take away your own admin access. Ask another admin.' using errcode = '42501';
  end if;

  update profiles set role = v_role.access, staff_role_id = v_role.id where id = p_profile;
end;
$$;

revoke all on function public.add_staff_role(text, text, text) from public, anon;
revoke all on function public.set_staff_role(uuid, uuid) from public, anon;
grant execute on function public.add_staff_role(text, text, text) to authenticated;
grant execute on function public.set_staff_role(uuid, uuid) to authenticated;
