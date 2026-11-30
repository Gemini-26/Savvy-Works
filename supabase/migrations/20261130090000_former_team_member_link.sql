-- Team member -> user conversion, 2026-11-30
--
-- When an admin turns a team member (no login) into an app user ("Make user"
-- on Active Team Members), the new profile remembers which team member record
-- it came from. That lets:
--   - the person's old On-Site Log (team member clock-ins and on-site
--     sessions) show on their user page, and
--   - the floating clock button list them under "Assistants / Labourers /
--     Painters / Tillers" with their old job title, instead of "Team Leaders".
--
-- One team member record can belong to at most one profile. Only admins may
-- set or change the link.

alter table public.profiles
  add column if not exists former_team_member_id uuid references public.team_members(id) on delete set null;

create unique index if not exists profiles_former_team_member_id_key
  on public.profiles (former_team_member_id)
  where former_team_member_id is not null;

-- Same guard as before, with the new link added to the admin-only columns.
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
  or new.former_team_member_id is distinct from old.former_team_member_id then
    raise exception 'Only an admin can change a role, company, email, login link, team member link or active status.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

-- Siphamandla Mantengu was converted with "Make user" on 2026-11-30, before
-- this link existed. Matched on name + company, and only while the team member
-- record is the deactivated one the conversion left behind.
update public.profiles p
   set former_team_member_id = tm.id
  from public.team_members tm
 where p.id = '65977db8-b857-4ba3-96cd-50762b965afe'
   and tm.id = '5d2740f3-d453-43c7-953f-cb67fa18ab34'
   and tm.company_id = p.company_id
   and tm.is_active = false
   and p.former_team_member_id is null;
