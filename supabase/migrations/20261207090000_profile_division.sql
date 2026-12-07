-- Divisions, 2026-12-07
--
-- Savvy Works now serves two divisions:
--   plumbing  – Savvy Civils and Plumbing (everyone so far)
--   holdings  – Savvy Holdings Group
--
-- Each person belongs to one. The login page has a tab per division and only
-- lets a person in through their own division's tab; once signed in, Holdings
-- people get the Holdings app (blue, black and white) instead of the Plumbing
-- one. Only an admin may move someone between divisions.

alter table public.profiles
  add column if not exists division text not null default 'plumbing';

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'profiles_division_check'
       and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_division_check check (division in ('plumbing', 'holdings'));
  end if;
end $$;

-- Same guard as 20261130090000, with the division added to the admin-only columns.
create or replace function public.guard_profile_privileged_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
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
  or new.division              is distinct from old.division then
    raise exception 'Only an admin can change a role, company, email, login link, team member link, division or active status.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;
