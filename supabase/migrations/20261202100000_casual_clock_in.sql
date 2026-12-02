-- ──────────────────────────────────────────────────────────────
-- CLOCK-IN CASUAL
--
-- The clock button (and the Team Member app's home) gets its own
-- "Clock-in Casual" option. General Settings › Clock-in Button says
-- who gets it (technicianApp.casualClockInRoles, any of 'admin',
-- 'technician', 'teamMember'; default all three).
--
-- Casuals are team_members with is_casual. Until now the database
-- only let someone clock a team member in when "can clock in team
-- members" allowed them, so with "Former team members can clock in
-- team members" switched off, team members could never clock in a
-- casual. Now: anyone allowed to clock in casuals may clock a CASUAL
-- in, and clock out a casual THEY clocked in, whatever the team
-- member rules say. Everything else in the two guards is unchanged
-- from 20261201140000. Admins and the 17:00 auto clock-out are never
-- limited. The default here MUST match src/modules/settings/settingsDefaults.js.
-- ──────────────────────────────────────────────────────────────

-- May the signed-in person clock in casuals?
create or replace function my_casual_clock_permission()
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_profile profiles%rowtype;
  v_roles   jsonb;
begin
  if auth.uid() is null then return true; end if;
  select * into v_profile from profiles where auth_user_id = auth.uid() and is_active limit 1;
  if v_profile.id is null then return false; end if;
  if v_profile.role = 'admin' then return true; end if;

  select settings->'technicianApp'->'casualClockInRoles' into v_roles
    from company_settings where company_id = v_profile.company_id;
  if v_roles is null or jsonb_typeof(v_roles) <> 'array' then return true; end if;
  return v_roles ? (case when v_profile.former_team_member_id is not null then 'teamMember' else 'technician' end);
end;
$$;

revoke all on function my_casual_clock_permission() from public, anon;
grant execute on function my_casual_clock_permission() to authenticated;

create or replace function guard_team_member_shift_insert()
returns trigger
language plpgsql
security definer
as $$
declare
  v_is_admin boolean := auth.uid() is null or get_my_role() = 'admin';
  v_me       uuid;
  v_name     text;
begin
  select id into v_me from profiles where auth_user_id = auth.uid() limit 1;
  new.clocked_in_by := coalesce(v_me, new.clocked_in_by);
  new.site_label    := nullif(btrim(new.site_label), '');

  if not v_is_admin then
    if my_team_clock_permission('clock_in') <> 'yes'
       and not (
         my_casual_clock_permission()
         and exists (select 1 from team_members where id = new.team_member_id and is_casual)
       ) then
      raise exception 'You are not allowed to clock in team members';
    end if;
    -- Always "now", and never created already closed.
    new.clock_in  := now();
    new.clock_out := null;
    new.clocked_out_by    := null;
    new.original_clock_in  := null;
    new.original_clock_out := null;
  end if;

  -- Selfies are added afterwards, through set_team_shift_selfie().
  new.in_selfie_path  := null;
  new.out_selfie_path := null;

  -- Someone with their own log-in who already clocked in on their own phone.
  select p.full_name into v_name
    from profiles p
    join work_shifts w on w.technician_id = p.id and w.clock_out is null
   where p.former_team_member_id = new.team_member_id
   limit 1;
  if v_name is not null then
    raise exception '% is already clocked in on their own phone', btrim(v_name);
  end if;

  if new.mode = 'drop_off' and new.job_id is null and new.site_label is null then
    raise exception 'Pick or type the job site you are dropping them at';
  end if;
  return new;
end;
$$;

create or replace function guard_team_member_shift_update()
returns trigger
language plpgsql
security definer
as $$
declare
  v_is_admin boolean := auth.uid() is null or get_my_role() = 'admin';
  v_me       uuid;
  v_rule     text;
  v_own_casual boolean;
begin
  select id into v_me from profiles where auth_user_id = auth.uid() limit 1;

  -- set_team_shift_selfie() only adds a picture (it checks who may).
  if coalesce(current_setting('savvy.team_selfie', true), '') = 'on' then
    new := old;
    new.in_selfie_path  := coalesce(nullif(current_setting('savvy.team_selfie_in', true), ''), old.in_selfie_path);
    new.out_selfie_path := coalesce(nullif(current_setting('savvy.team_selfie_out', true), ''), old.out_selfie_path);
    return new;
  end if;

  if not v_is_admin then
    if old.clock_out is not null then
      raise exception 'Only an admin can change a recorded clock-out time';
    end if;
    -- Everything except the clock-out is fixed once recorded.
    new.company_id     := old.company_id;
    new.team_member_id := old.team_member_id;
    new.clock_in       := old.clock_in;
    new.mode           := old.mode;
    new.job_id         := old.job_id;
    new.site_label     := old.site_label;
    new.clocked_in_by  := old.clocked_in_by;
    new.in_lat         := old.in_lat;
    new.in_lng         := old.in_lng;
    new.original_clock_in  := old.original_clock_in;
    new.original_clock_out := old.original_clock_out;
    if coalesce(current_setting('savvy.team_selfie', true), '') <> 'on' then
      new.in_selfie_path  := old.in_selfie_path;
      new.out_selfie_path := old.out_selfie_path;
    end if;
    if new.clock_out is not null and exists (
      -- A team member with a log-in clocking themselves out.
      select 1 from profiles where id = v_me and former_team_member_id = old.team_member_id
    ) then
      new.clock_out      := now();
      new.clocked_out_by := v_me;
    elsif new.clock_out is not null then
      -- A casual this person clocked in, if they may clock in casuals.
      v_own_casual := old.clocked_in_by = v_me
        and my_casual_clock_permission()
        and exists (select 1 from team_members where id = old.team_member_id and is_casual);
      if not coalesce(v_own_casual, false) then
        v_rule := my_team_clock_permission('clock_out');
        if v_rule = 'none' then
          raise exception 'You are not allowed to clock out team members';
        elsif v_rule = 'own' and old.clocked_in_by is distinct from v_me then
          raise exception 'You can only clock out people you clocked in';
        end if;
      end if;
      new.clock_out      := now();
      new.clocked_out_by := v_me;
    else
      new.clocked_out_by := old.clocked_out_by;
    end if;
    return new;
  end if;

  -- Admin correcting a recorded time: keep the first value.
  if old.clock_in is distinct from new.clock_in and old.original_clock_in is null then
    new.original_clock_in := old.clock_in;
  end if;
  if old.clock_out is not null and new.clock_out is distinct from old.clock_out
     and old.original_clock_out is null then
    new.original_clock_out := old.clock_out;
  end if;
  -- An admin's own clock-out (empty -> time) is stamped like anyone's.
  if old.clock_out is null and new.clock_out is not null and new.clocked_out_by is null then
    new.clocked_out_by := v_me;
  end if;
  return new;
end;
$$;

-- ──────────────────────────────────────────────────────────────
-- DONE.
-- ──────────────────────────────────────────────────────────────
