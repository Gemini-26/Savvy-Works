-- ──────────────────────────────────────────────────────────────
-- TEAM LEADERS CLOCK OTHER USERS IN AND OUT
--
-- Until now a person with a login could only clock THEMSELVES in and
-- out (work_shifts_insert_own / work_shifts_update_own_or_admin). Now
-- a Team Leader (a user who was never a team member) may also clock
-- other active users in and out from the floating clock button —
-- including users who used to be team members — as set by an admin in
-- General Settings › Technician App:
--
--   userClockInLeaders   'all'    any active user, former team members too
--                        'former' only users who used to be team members
--                        'none'   nobody                    default 'all'
--   userClockOutLeaders  'all' | 'own' | 'none'             default 'own'
--                        ('own' = only shifts they clocked in themselves)
--
-- Former team members themselves can't clock other users in or out.
-- Admins and the scheduled 17:00 clock-out (no auth.uid()) are never
-- limited. The defaults here MUST match
-- src/modules/settings/settingsDefaults.js (a saved settings row only
-- holds values that differ from the defaults).
--
-- work_shifts.clocked_in_by records who tapped the clock-in (their
-- own id on a normal clock-in). Not a foreign key: work_shifts already
-- has two FKs to profiles, and a third would force every embed to be
-- re-hinted (see 20260929100000).
-- ──────────────────────────────────────────────────────────────

alter table work_shifts add column if not exists clocked_in_by uuid;

-- What the signed-in person may do to OTHER users' day shifts:
--   p_action 'clock_in'  → 'all' | 'former' | 'none'
--   p_action 'clock_out' → 'all' | 'own' | 'none'
create or replace function my_user_clock_permission(p_action text)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_profile profiles%rowtype;
  v_val     text;
begin
  if auth.uid() is null then return 'all'; end if;

  select * into v_profile from profiles where auth_user_id = auth.uid() and is_active limit 1;
  if v_profile.id is null then return 'none'; end if;
  if v_profile.role = 'admin' then return 'all'; end if;
  if v_profile.former_team_member_id is not null then return 'none'; end if;

  if p_action = 'clock_in' then
    select settings->'technicianApp'->>'userClockInLeaders' into v_val
      from company_settings where company_id = v_profile.company_id;
    return case when v_val in ('former', 'none') then v_val else 'all' end;
  end if;

  select settings->'technicianApp'->>'userClockOutLeaders' into v_val
    from company_settings where company_id = v_profile.company_id;
  return case when v_val in ('all', 'none') then v_val else 'own' end;
end;
$$;

-- May the signed-in person clock this other user in?
create or replace function can_clock_in_user(p_target uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_me     profiles%rowtype;
  v_target profiles%rowtype;
  v_rule   text;
begin
  select * into v_me from profiles where auth_user_id = auth.uid() and is_active limit 1;
  if v_me.id is null or p_target is null or p_target = v_me.id then return false; end if;

  select * into v_target from profiles where id = p_target;
  if v_target.id is null or not v_target.is_active or v_target.company_id is distinct from v_me.company_id then
    return false;
  end if;

  v_rule := my_user_clock_permission('clock_in');
  return v_rule = 'all' or (v_rule = 'former' and v_target.former_team_member_id is not null);
end;
$$;

-- May the signed-in person clock out this other user's open shift?
create or replace function can_clock_out_user_shift(p_technician uuid, p_clocked_in_by uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_me   uuid;
  v_rule text;
begin
  select id into v_me from profiles where auth_user_id = auth.uid() and is_active limit 1;
  if v_me is null or p_technician = v_me then return false; end if;
  v_rule := my_user_clock_permission('clock_out');
  return v_rule = 'all' or (v_rule = 'own' and p_clocked_in_by = v_me);
end;
$$;

revoke all on function my_user_clock_permission(text) from public, anon;
revoke all on function can_clock_in_user(uuid) from public, anon;
revoke all on function can_clock_out_user_shift(uuid, uuid) from public, anon;
grant execute on function my_user_clock_permission(text) to authenticated;
grant execute on function can_clock_in_user(uuid) to authenticated;
grant execute on function can_clock_out_user_shift(uuid, uuid) to authenticated;

-- ── Row access: clocking someone else in / out ────────────────
drop policy if exists "work_shifts_insert_for_others" on work_shifts;
create policy "work_shifts_insert_for_others"
  on work_shifts for insert
  with check (
    company_id = get_my_company_id()
    and can_clock_in_user(technician_id)
  );

drop policy if exists "work_shifts_clock_out_others" on work_shifts;
create policy "work_shifts_clock_out_others"
  on work_shifts for update
  using (
    company_id = get_my_company_id()
    and clock_out is null
    and can_clock_out_user_shift(technician_id, clocked_in_by)
  )
  with check (
    company_id = get_my_company_id()
    and can_clock_out_user_shift(technician_id, clocked_in_by)
  );

-- ── Guard: who clocked in, and nothing but a clock-out on ─────
-- ── someone else's shift                                  ─────
-- Runs before trg_guard_work_shift_times (triggers fire in name
-- order), which still stamps the server's now() on clock-in/out.
create or replace function guard_work_shift_for_others()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_is_admin boolean := auth.uid() is null or get_my_role() = 'admin';
  v_me       uuid;
  v_name     text;
begin
  select id into v_me from profiles where auth_user_id = auth.uid() limit 1;

  if tg_op = 'INSERT' then
    new.clocked_in_by := coalesce(v_me, new.clocked_in_by);
    if v_me is null or new.technician_id is distinct from v_me then
      if new.clock_out is null and exists (
        select 1 from work_shifts where technician_id = new.technician_id and clock_out is null
      ) then
        select full_name into v_name from profiles where id = new.technician_id;
        raise exception '% is already clocked in', coalesce(v_name, 'They');
      end if;
      if not v_is_admin then
        if not can_clock_in_user(new.technician_id) then
          raise exception 'You are not allowed to clock this person in';
        end if;
        -- Their location comes from their own phone, never this one.
        new.last_lat := null;
        new.last_lng := null;
        new.last_location_at := null;
      end if;
    end if;
    return new;
  end if;

  if v_is_admin then return new; end if;

  -- Never re-pointed, by anyone but an admin.
  new.company_id    := old.company_id;
  new.technician_id := old.technician_id;
  new.clocked_in_by := old.clocked_in_by;

  if old.technician_id is distinct from v_me then
    -- Someone else's shift: the only change allowed is clocking it out.
    if old.clock_out is not null then
      raise exception 'Only an admin can change a recorded clock-out time';
    end if;
    if new.clock_out is null then
      raise exception 'You can only clock this person out';
    end if;
    if not can_clock_out_user_shift(old.technician_id, old.clocked_in_by) then
      raise exception 'You are not allowed to clock this person out';
    end if;
    new := old;
    new.clock_out      := now();
    new.clocked_out_by := v_me;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_work_shift_for_others on work_shifts;
create trigger trg_guard_work_shift_for_others
  before insert or update on work_shifts
  for each row execute function guard_work_shift_for_others();

-- ──────────────────────────────────────────────────────────────
-- DONE.
-- ──────────────────────────────────────────────────────────────
