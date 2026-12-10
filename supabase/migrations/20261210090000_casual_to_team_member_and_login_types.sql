-- 1. Log-in types when a team member gets a log-in ("Create Log-in"):
--      Team Member -> role technician + profiles.former_team_member_id
--                     (the Team Member view and the assistant clock rules,
--                     exactly as before)
--      Technician  -> role technician + profiles.past_team_member_id
--                     (a full technician; the link only keeps their old
--                     clock-ins and on-site hours on their user page, and no
--                     clock rule reads it)
--      Admin       -> role admin + former_team_member_id (as before)
--    Only an admin may set or change the link, like former_team_member_id.
--
-- 2. make_casual_team_member: turns a casual into a regular team member, and
--    folds their other casual records (a new one is made each time a casual
--    is clocked in by name) into it, so all their hours sit on one record.

alter table public.profiles
  add column if not exists past_team_member_id uuid references public.team_members(id) on delete set null;

create unique index if not exists profiles_past_team_member_id_key
  on public.profiles (past_team_member_id)
  where past_team_member_id is not null;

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
  or new.division              is distinct from old.division then
    raise exception 'Only an admin can change a role, company, email, login link, team member link, division or active status.'
      using errcode = '42501';
  end if;

  return new;
end;
$function$;

create or replace function public.make_casual_team_member(
  p_keep uuid,
  p_merge uuid[] default '{}',
  p_full_name text default null,
  p_role_title text default null,
  p_phone text default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_company uuid;
  v_keep team_members%rowtype;
  v_merge uuid[];
  v_shifts int := 0;
  v_onsite int := 0;
begin
  if coalesce(get_my_role(), '') <> 'admin' then
    raise exception 'Only an admin can make a casual a team member.' using errcode = '42501';
  end if;

  select company_id into v_company from profiles where auth_user_id = auth.uid();
  select * into v_keep from team_members where id = p_keep;
  if v_keep.id is null or v_keep.company_id is distinct from v_company then
    raise exception 'Casual not found.';
  end if;

  -- Only other casual records in the same company are folded in.
  select coalesce(array_agg(id), '{}') into v_merge
    from team_members
   where id = any(coalesce(p_merge, '{}'))
     and id <> p_keep
     and is_casual
     and company_id = v_company;

  if array_length(v_merge, 1) is not null then
    update team_member_shifts set team_member_id = p_keep where team_member_id = any(v_merge);
    get diagnostics v_shifts = row_count;

    -- The same visit can't list one person twice.
    delete from assignment_team_members a
     where a.team_member_id = any(v_merge)
       and exists (select 1 from assignment_team_members k
                    where k.assignment_id = a.assignment_id and k.team_member_id = p_keep);
    delete from assignment_team_members a
     where a.team_member_id = any(v_merge)
       and a.id <> (select min(b.id::text)::uuid from assignment_team_members b
                     where b.assignment_id = a.assignment_id and b.team_member_id = any(v_merge));
    update assignment_team_members set team_member_id = p_keep where team_member_id = any(v_merge);
    get diagnostics v_onsite = row_count;

    update face_checks     set team_member_id = p_keep where team_member_id = any(v_merge);
    update face_templates  set team_member_id = p_keep where team_member_id = any(v_merge);

    update team_members
       set is_active = false,
           full_name = left(full_name, 80) || ' (merged into team member)'
     where id = any(v_merge);
  end if;

  update team_members
     set is_casual  = false,
         is_active  = true,
         full_name  = coalesce(nullif(trim(p_full_name), ''), full_name),
         role_title = coalesce(nullif(trim(p_role_title), ''), role_title),
         phone      = coalesce(nullif(trim(p_phone), ''), phone)
   where id = p_keep;

  return jsonb_build_object('merged_records', coalesce(array_length(v_merge, 1), 0),
                            'moved_clock_ins', v_shifts,
                            'moved_on_site', v_onsite);
end;
$function$;

revoke all on function public.make_casual_team_member(uuid, uuid[], text, text, text) from public, anon;
grant execute on function public.make_casual_team_member(uuid, uuid[], text, text, text) to authenticated;
