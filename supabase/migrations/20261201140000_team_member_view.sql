-- ──────────────────────────────────────────────────────────────
-- TEAM MEMBER VIEW + TEAM LEADER CLOCK-IN SELFIES (2026-12-01)
--
--  * When a Team Leader clocks team members in ("Clock-in Team member" /
--    "Drop-off"), they take a photo of each person on their own phone:
--    team_member_shifts.in_selfie_path, set through set_team_shift_selfie().
--    A team member who clocks themselves out of it adds a clock-out selfie
--    (out_selfie_path) the same way.
--  * A team member with a log-in may clock themselves out of a clock-in a
--    Team Leader did for them (the guard used to refuse all former team
--    members).
--  * No double clock-ins: a Team Leader can't clock in someone already
--    clocked in on their own phone, and a team member can't clock in on their
--    own phone (or ask for approval) while a Team Leader's clock-in is open.
--  * team_clock_review(): every Team Leader clock-in, for Clock-in Review.
-- ──────────────────────────────────────────────────────────────

alter table team_member_shifts add column if not exists in_selfie_path  text;
alter table team_member_shifts add column if not exists out_selfie_path text;


-- ── Insert guard: same as before + no doubles + selfies added later ──
create or replace function public.guard_team_member_shift_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
declare
  v_is_admin boolean := auth.uid() is null or get_my_role() = 'admin';
  v_me       uuid;
  v_name     text;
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
$function$;


-- ── Update guard: same as before + own clock-out + selfie step ──
create or replace function public.guard_team_member_shift_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
declare
  v_is_admin boolean := auth.uid() is null or get_my_role() = 'admin';
  v_me       uuid;
  v_rule     text;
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
$function$;


-- ── Asking for approval: same as before + refused while team-clocked ──
create or replace function request_clock_in(
  p_leader_id   uuid,
  p_lat         double precision default null,
  p_lng         double precision default null,
  p_accuracy    real             default null,
  p_selfie_path text             default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_me     profiles%rowtype;
  v_leader profiles%rowtype;
  v_id     uuid;
begin
  select * into v_me from profiles where auth_user_id = auth.uid() and is_active limit 1;
  if v_me.id is null then
    raise exception 'Not signed in';
  end if;

  select * into v_leader from profiles where id = p_leader_id;
  if v_leader.id is null or v_leader.company_id <> v_me.company_id or not v_leader.is_active then
    raise exception 'That Team Leader could not be found';
  end if;
  if v_leader.id = v_me.id then
    raise exception 'Pick the Team Leader you are working with, not yourself';
  end if;
  if v_leader.former_team_member_id is not null and v_leader.role <> 'admin' then
    raise exception '% is not a Team Leader', v_leader.full_name;
  end if;

  if exists (select 1 from work_shifts where technician_id = v_me.id and clock_out is null) then
    raise exception 'You are already clocked in';
  end if;
  if v_me.former_team_member_id is not null and exists (
    select 1 from team_member_shifts where team_member_id = v_me.former_team_member_id and clock_out is null
  ) then
    raise exception 'A Team Leader has already clocked you in';
  end if;

  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    p_lat := null; p_lng := null; p_accuracy := null;
  end if;
  if p_selfie_path is not null and split_part(p_selfie_path, '/', 1) <> v_me.company_id::text then
    p_selfie_path := null;
  end if;

  -- Asking again replaces any earlier open request.
  update clock_in_requests set status = 'cancelled'
   where worker_id = v_me.id and status in ('pending', 'approved');

  insert into clock_in_requests (company_id, worker_id, leader_id, lat, lng, accuracy, selfie_path)
  values (v_me.company_id, v_me.id, v_leader.id, p_lat, p_lng, p_accuracy, p_selfie_path)
  returning id into v_id;
  return v_id;
end;
$$;


-- ── Own clock-in refused while a Team Leader's clock-in is open ──
create or replace function guard_work_shift_team_clocked()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_by text;
  v_at timestamptz;
begin
  if new.clock_out is not null then
    return new;
  end if;
  select coalesce(b.full_name, 'a Team Leader'), s.clock_in into v_by, v_at
    from profiles p
    join team_member_shifts s on s.team_member_id = p.former_team_member_id and s.clock_out is null
    left join profiles b on b.id = s.clocked_in_by
   where p.id = new.technician_id
   limit 1;
  if v_at is not null then
    raise exception 'Already clocked in by % at %', btrim(v_by), to_char(v_at at time zone 'Africa/Johannesburg', 'HH24:MI');
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_work_shift_team_clocked on work_shifts;
create trigger trg_guard_work_shift_team_clocked
  before insert on work_shifts
  for each row execute function guard_work_shift_team_clocked();


-- ── Photos for a Team Leader clock-in ────────────────────────
-- 'in': by whoever clocked them in (or an admin), within 15 minutes of it.
-- 'out': by whoever clocked them out (or an admin), within 15 minutes of it.
create or replace function set_team_shift_selfie(p_shift_id uuid, p_kind text, p_path text)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_me    profiles%rowtype;
  v_shift team_member_shifts%rowtype;
begin
  select * into v_me from profiles where auth_user_id = auth.uid() and is_active limit 1;
  if v_me.id is null then
    raise exception 'Not signed in';
  end if;
  select * into v_shift from team_member_shifts where id = p_shift_id;
  if v_shift.id is null or v_shift.company_id <> v_me.company_id then
    raise exception 'Clock-in not found';
  end if;
  if p_path is null or split_part(p_path, '/', 1) <> v_me.company_id::text then
    raise exception 'That picture could not be used';
  end if;

  if p_kind = 'in' then
    if v_me.role <> 'admin' and (v_shift.clocked_in_by is distinct from v_me.id or v_shift.clock_in < now() - interval '15 minutes') then
      raise exception 'Only the person who clocked them in can add this photo, straight away';
    end if;
    perform set_config('savvy.team_selfie_in', p_path, true);
  elsif p_kind = 'out' then
    if v_shift.clock_out is null then
      raise exception 'Not clocked out yet';
    end if;
    if v_me.role <> 'admin' and (v_shift.clocked_out_by is distinct from v_me.id or v_shift.clock_out < now() - interval '15 minutes') then
      raise exception 'Only the person who clocked them out can add this photo, straight away';
    end if;
    perform set_config('savvy.team_selfie_out', p_path, true);
  else
    raise exception 'Unknown photo';
  end if;

  perform set_config('savvy.team_selfie', 'on', true);
  update team_member_shifts set in_selfie_path = in_selfie_path where id = v_shift.id;
  perform set_config('savvy.team_selfie', 'off', true);
  perform set_config('savvy.team_selfie_in', '', true);
  perform set_config('savvy.team_selfie_out', '', true);
end;
$$;

revoke all on function set_team_shift_selfie(uuid, text, text) from public, anon;
grant execute on function set_team_shift_selfie(uuid, text, text) to authenticated;


-- ── Clock-in Review: Team Leader clock-ins ───────────────────
create or replace function team_clock_review(p_from timestamptz, p_to timestamptz)
returns table (
  shift_id            uuid,
  team_member_id      uuid,
  profile_id          uuid,
  full_name           text,
  role_title          text,
  is_casual           boolean,
  mode                text,
  site_label          text,
  job_ref             text,
  clock_in            timestamptz,
  clock_out           timestamptz,
  auto_clocked_out    boolean,
  clocked_in_by_name  text,
  clocked_out_by_name text,
  in_lat              double precision,
  in_lng              double precision,
  in_selfie           text,
  out_selfie          text
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_company uuid := get_my_company_id();
begin
  if v_company is null or get_my_role() is distinct from 'admin' then
    raise exception 'Admins only';
  end if;
  return query
  select s.id, s.team_member_id, lp.id, coalesce(lp.full_name, tm.full_name), tm.role_title, coalesce(tm.is_casual, false),
         s.mode, s.site_label, j.job_ref, s.clock_in, s.clock_out, coalesce(s.auto_clocked_out, false),
         bi.full_name, bo.full_name, s.in_lat, s.in_lng, s.in_selfie_path, s.out_selfie_path
    from team_member_shifts s
    join team_members tm on tm.id = s.team_member_id
    left join profiles lp on lp.former_team_member_id = s.team_member_id
    left join profiles bi on bi.id = s.clocked_in_by
    left join profiles bo on bo.id = s.clocked_out_by
    left join jobs j on j.id = s.job_id
   where s.company_id = v_company
     and s.clock_in >= p_from
     and s.clock_in <  p_to
   order by s.clock_in desc;
end;
$$;

revoke all on function team_clock_review(timestamptz, timestamptz) from public, anon;
grant execute on function team_clock_review(timestamptz, timestamptz) to authenticated;
