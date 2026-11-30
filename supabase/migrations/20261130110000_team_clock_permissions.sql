-- ──────────────────────────────────────────────────────────────
-- TEAM CLOCK PERMISSIONS — what a technician may do to the team
-- members (no login) on the floating clock button, set by an admin in
-- General Settings › Technician App:
--
--   Team Leaders (users who were never team members)
--     teamClockInLeaders   true | false          default true
--     teamClockOutLeaders  'all' | 'own' | 'none' default 'own'
--
--   Users who used to be team members (profiles.former_team_member_id)
--     teamClockInFormer    true | false          default true
--     teamClockOutFormer   'own' | 'none'        default 'none'
--     They can NEVER clock out someone another person clocked in: an
--     'all' saved here is read as 'none'.
--
--   'own' = only people they clocked in themselves.
--
-- Until now any signed-in person could clock any team member out.
-- The screens follow the same rules; this makes the database refuse
-- it too. Admins and the scheduled 17:00 clock-out (no auth.uid())
-- are never limited. The defaults here MUST match
-- src/modules/settings/settingsDefaults.js (a saved settings row only
-- holds values that differ from the defaults).
--
-- Only these two guard functions change; everything else in them is
-- the same as 20261102090000 / 20261103090000.
-- ──────────────────────────────────────────────────────────────

-- What the signed-in person may do: p_action 'clock_in' returns
-- 'yes' | 'no'; 'clock_out' returns 'all' | 'own' | 'none'.
create or replace function my_team_clock_permission(p_action text)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_profile profiles%rowtype;
  v_app     jsonb;
  v_former  boolean;
  v_val     text;
begin
  if auth.uid() is null then
    return case when p_action = 'clock_in' then 'yes' else 'all' end;
  end if;

  select * into v_profile from profiles where auth_user_id = auth.uid() limit 1;
  if v_profile.id is null then
    return case when p_action = 'clock_in' then 'no' else 'none' end;
  end if;
  if v_profile.role = 'admin' then
    return case when p_action = 'clock_in' then 'yes' else 'all' end;
  end if;

  v_former := v_profile.former_team_member_id is not null;
  select settings->'technicianApp' into v_app
    from company_settings where company_id = v_profile.company_id;

  if p_action = 'clock_in' then
    v_val := v_app->>(case when v_former then 'teamClockInFormer' else 'teamClockInLeaders' end);
    return case when v_val = 'false' then 'no' else 'yes' end;
  end if;

  if v_former then
    v_val := v_app->>'teamClockOutFormer';
    return case when v_val = 'own' then 'own' else 'none' end;
  end if;
  v_val := v_app->>'teamClockOutLeaders';
  return case when v_val in ('all', 'none') then v_val else 'own' end;
end;
$$;

revoke all on function my_team_clock_permission(text) from public, anon;
grant execute on function my_team_clock_permission(text) to authenticated;

-- ── Clock-in: server time, who tapped, and are they allowed ───
create or replace function guard_team_member_shift_insert()
returns trigger
language plpgsql
security definer
as $$
declare
  v_is_admin boolean := auth.uid() is null or get_my_role() = 'admin';
  v_me       uuid;
begin
  select id into v_me from profiles where auth_user_id = auth.uid() limit 1;
  new.clocked_in_by := coalesce(v_me, new.clocked_in_by);
  new.site_label    := nullif(btrim(new.site_label), '');

  if not v_is_admin then
    if my_team_clock_permission('clock_in') <> 'yes' then
      raise exception 'You are not allowed to clock in team members';
    end if;
    -- Always "now", and never created already closed.
    new.clock_in  := now();
    new.clock_out := null;
    new.clocked_out_by    := null;
    new.original_clock_in  := null;
    new.original_clock_out := null;
  end if;

  if new.mode = 'drop_off' and new.job_id is null and new.site_label is null then
    raise exception 'Pick or type the job site you are dropping them at';
  end if;
  return new;
end;
$$;

-- ── Changes: only a clock-out for everyone but admins ─────────
create or replace function guard_team_member_shift_update()
returns trigger
language plpgsql
security definer
as $$
declare
  v_is_admin boolean := auth.uid() is null or get_my_role() = 'admin';
  v_me       uuid;
  v_rule     text;
begin
  select id into v_me from profiles where auth_user_id = auth.uid() limit 1;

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
    if new.clock_out is not null then
      v_rule := my_team_clock_permission('clock_out');
      if v_rule = 'none' then
        raise exception 'You are not allowed to clock out team members';
      elsif v_rule = 'own' and old.clocked_in_by is distinct from v_me then
        raise exception 'You can only clock out people you clocked in';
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
