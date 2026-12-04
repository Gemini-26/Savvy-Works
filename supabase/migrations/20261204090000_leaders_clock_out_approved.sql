-- ──────────────────────────────────────────────────────────────
-- TEAM LEADERS CLOCK OUT THE PEOPLE THEY APPROVED
--
-- With userClockOutLeaders = 'own' (General Settings › Clock-in
-- Button › Clocking other users), a Team Leader could only clock out
-- shifts they clocked in themselves (work_shifts.clocked_in_by). A
-- worker who clocked in with the leader's approval (clock_in_requests,
-- 20261201120000) clocked themselves in, so the leader could see them
-- on the clock button but not clock them out.
--
-- 'own' now also covers shifts that came from a clock-in request this
-- person approved (sent to them, or decided by them). 'all' and 'none'
-- are unchanged; admins and the 17:00 clock-out are never limited.
--
-- The old two-argument can_clock_out_user_shift stays (same rule as
-- before) in case anything else calls it; the policy and the guard
-- now use the three-argument one. The guard below is the live
-- 20261201090000 version with only that call changed.
-- ──────────────────────────────────────────────────────────────

create or replace function can_clock_out_user_shift(p_shift uuid, p_technician uuid, p_clocked_in_by uuid)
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
  if v_rule = 'all' then return true; end if;
  if v_rule <> 'own' then return false; end if;
  return p_clocked_in_by = v_me
      or exists (
        select 1 from clock_in_requests r
         where r.shift_id = p_shift
           and r.status = 'completed'
           and (r.leader_id = v_me or r.decided_by = v_me)
      );
end;
$$;

revoke all on function can_clock_out_user_shift(uuid, uuid, uuid) from public, anon;
grant execute on function can_clock_out_user_shift(uuid, uuid, uuid) to authenticated;

drop policy if exists "work_shifts_clock_out_others" on work_shifts;
create policy "work_shifts_clock_out_others"
  on work_shifts for update
  using (
    company_id = get_my_company_id()
    and clock_out is null
    and can_clock_out_user_shift(id, technician_id, clocked_in_by)
  )
  with check (
    company_id = get_my_company_id()
    and can_clock_out_user_shift(id, technician_id, clocked_in_by)
  );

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
    if not can_clock_out_user_shift(old.id, old.technician_id, old.clocked_in_by) then
      raise exception 'You are not allowed to clock this person out';
    end if;
    new := old;
    new.clock_out      := now();
    new.clocked_out_by := v_me;
  end if;
  return new;
end;
$$;

-- ──────────────────────────────────────────────────────────────
-- DONE.
-- ──────────────────────────────────────────────────────────────
