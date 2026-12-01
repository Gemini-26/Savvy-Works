-- ──────────────────────────────────────────────────────────────
-- APPROVED CLOCK-IN FOR TEAM MEMBERS (2026-12-01)
--
-- A team member with their own log-in (profiles.former_team_member_id)
-- clocks in like this:
--   1. takes a selfie (stored in the private face-checks bucket; no face
--      matching for now) and picks the Team Leader they're working with
--      -> request_clock_in(): a 'pending' request; the app notifies the leader
--   2. the leader (or any admin, from the office) approves or rejects
--      -> decide_clock_in(): approving issues a 4-digit code + QR token on
--         the approver's screen (a leader_clock_codes row, 30 minutes)
--   3. the team member types the code or scans the QR
--      -> complete_clock_in(): only now is a work_shifts row made, with
--         clock_in = when they first tapped Clock In (requested_at), plus a
--         clock_checks row (ok / far / no_gps ...) for the Clock-in Review
--         page, comparing their location with the approver's.
-- Rejected = not clocked in; they can ask again. No time limit on the
-- leader's answer; the code lasts 30 minutes (approve again for a new
-- one). Nobody writes the table directly — only these functions.
--
-- Needs 20261201100000_leader_clock_codes.sql (leader_clock_codes,
-- clock_checks, leader_code_settings).
-- ──────────────────────────────────────────────────────────────

create table if not exists clock_in_requests (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid not null references companies(id) on delete cascade,
  worker_id       uuid not null references profiles(id) on delete cascade,
  leader_id       uuid not null references profiles(id) on delete cascade,
  status          text not null default 'pending'
                    check (status in ('pending', 'approved', 'rejected', 'completed', 'cancelled')),
  requested_at    timestamptz not null default now(),
  lat             double precision,
  lng             double precision,
  accuracy        real,
  selfie_path     text,
  decided_by      uuid references profiles(id) on delete set null,
  decided_by_name text,
  decided_at      timestamptz,
  code_id         uuid references leader_clock_codes(id) on delete set null,
  shift_id        uuid references work_shifts(id) on delete set null,
  completed_at    timestamptz,
  created_at      timestamptz not null default now()
);

-- One open request per team member at a time.
create unique index if not exists clock_in_requests_one_open_idx
  on clock_in_requests (worker_id) where status in ('pending', 'approved');
create index if not exists clock_in_requests_leader_idx on clock_in_requests (leader_id, status);
create index if not exists clock_in_requests_company_idx on clock_in_requests (company_id, status, requested_at desc);

alter table clock_in_requests enable row level security;

-- Read: your own requests, the ones sent to you, or (admins) everyone's.
drop policy if exists clock_in_requests_select on clock_in_requests;
create policy clock_in_requests_select on clock_in_requests
  for select to authenticated
  using (
    company_id = get_my_company_id()
    and (
      get_my_role() = 'admin'
      or worker_id in (select id from profiles where auth_user_id = auth.uid())
      or leader_id in (select id from profiles where auth_user_id = auth.uid())
    )
  );

revoke all on clock_in_requests from anon;
revoke insert, update, delete on clock_in_requests from authenticated;
grant select on clock_in_requests to authenticated;


-- ── The clock-in time guard: let complete_clock_in keep the tap time ──
-- Same as before, plus the "approved clock-in" branch at the top of INSERT.
create or replace function public.guard_work_shift_times()
 returns trigger
 language plpgsql
 security definer
as $function$
declare
  v_is_admin boolean := auth.uid() is null or get_my_role() = 'admin';
begin
  if tg_op = 'INSERT' then
    -- An approved team member clock-in (complete_clock_in) keeps the time
    -- they first tapped Clock In. Only that function sets this flag, for its
    -- own transaction; it can't be set through the API.
    if coalesce(current_setting('savvy.approved_clock_in', true), '') = 'on' then
      new.clock_in := least(coalesce(new.clock_in, now()), now());
      new.clock_out := null;
      new.original_clock_in := null;
      new.original_clock_out := null;
      new.times_adjusted_by := null;
      new.times_adjusted_by_name := null;
      new.times_adjusted_at := null;
      new.adjustment_reason := null;
      return new;
    end if;
    if not v_is_admin then
      new.clock_in  := now();
      new.clock_out := null;
      new.original_clock_in := null;
      new.original_clock_out := null;
      new.times_adjusted_by := null;
      new.times_adjusted_by_name := null;
      new.times_adjusted_at := null;
      new.adjustment_reason := null;
    end if;
    return new;
  end if;

  if not v_is_admin then
    if new.clock_in is distinct from old.clock_in then
      raise exception 'Only an admin can change a recorded clock-in time';
    end if;
    if new.clock_out is distinct from old.clock_out then
      if old.clock_out is not null then
        raise exception 'Only an admin can change a recorded clock-out time';
      end if;
      new.clock_out := now();
    end if;
    new.original_clock_in      := old.original_clock_in;
    new.original_clock_out     := old.original_clock_out;
    new.times_adjusted_by      := old.times_adjusted_by;
    new.times_adjusted_by_name := old.times_adjusted_by_name;
    new.times_adjusted_at      := old.times_adjusted_at;
    new.adjustment_reason      := old.adjustment_reason;
    return new;
  end if;

  if new.clock_out is not null and new.clock_out <= new.clock_in then
    raise exception 'Clock-out must be after clock-in';
  end if;

  if new.clock_in is distinct from old.clock_in and old.original_clock_in is null then
    new.original_clock_in := old.clock_in;
  end if;
  if old.clock_out is not null and new.clock_out is distinct from old.clock_out
     and old.original_clock_out is null then
    new.original_clock_out := old.clock_out;
  end if;

  -- Only a change to an already-recorded time is an adjustment; an
  -- admin's own normal clock-out (empty -> now) is not.
  if auth.uid() is not null
     and (new.clock_in is distinct from old.clock_in
       or (old.clock_out is not null and new.clock_out is distinct from old.clock_out)) then
    select id, full_name into new.times_adjusted_by, new.times_adjusted_by_name
      from profiles where auth_user_id = auth.uid() limit 1;
    new.times_adjusted_at := now();
  end if;

  return new;
end;
$function$;


-- ── 1. Team member asks ──────────────────────────────────────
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

-- ── Team member gives up ─────────────────────────────────────
create or replace function cancel_clock_in_request(p_request_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  update clock_in_requests r set status = 'cancelled'
    from profiles p
   where r.id = p_request_id
     and p.id = r.worker_id and p.auth_user_id = auth.uid()
     and r.status in ('pending', 'approved');
end;
$$;

-- ── 2. Team Leader (or an admin) answers ─────────────────────
-- Approving (or approving again, for a fresh code) returns the code and the
-- QR token to show on the approver's screen.
create or replace function decide_clock_in(
  p_request_id uuid,
  p_approve    boolean,
  p_lat        double precision default null,
  p_lng        double precision default null,
  p_accuracy   real             default null,
  out o_status     text,
  out o_code       text,
  out o_token      text,
  out o_expires_at timestamptz
)
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_me      profiles%rowtype;
  v_req     clock_in_requests%rowtype;
  v_try     integer := 0;
  v_code_id uuid;
begin
  select * into v_me from profiles where auth_user_id = auth.uid() and is_active limit 1;
  if v_me.id is null then
    raise exception 'Not signed in';
  end if;

  select * into v_req from clock_in_requests where id = p_request_id for update;
  if v_req.id is null or v_req.company_id <> v_me.company_id then
    raise exception 'That clock-in request could not be found';
  end if;
  if v_req.leader_id <> v_me.id and v_me.role <> 'admin' then
    raise exception 'Only the Team Leader it was sent to, or an admin, can answer it';
  end if;
  if v_req.status not in ('pending', 'approved') then
    raise exception 'This request was already %', v_req.status;
  end if;

  if not p_approve then
    update clock_in_requests
       set status = 'rejected', decided_by = v_me.id, decided_by_name = v_me.full_name,
           decided_at = now(), code_id = null
     where id = v_req.id;
    o_status := 'rejected';
    return;
  end if;

  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    p_lat := null; p_lng := null; p_accuracy := null;
  end if;

  loop
    o_code := lpad(floor(random() * 10000)::integer::text, 4, '0');
    exit when not exists (
      select 1 from leader_clock_codes
       where company_id = v_me.company_id and code = o_code and expires_at > now() - interval '2 minutes'
    );
    v_try := v_try + 1;
    exit when v_try >= 50;
  end loop;
  o_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  o_expires_at := now() + interval '30 minutes';

  insert into leader_clock_codes (company_id, leader_id, code, token, lat, lng, accuracy, expires_at)
  values (v_me.company_id, v_me.id, o_code, o_token, p_lat, p_lng, p_accuracy, o_expires_at)
  returning id into v_code_id;

  update clock_in_requests
     set status = 'approved', decided_by = v_me.id, decided_by_name = v_me.full_name,
         decided_at = now(), code_id = v_code_id
   where id = v_req.id;
  o_status := 'approved';
end;
$$;

-- ── 3. Team member punches in the code (or scans the QR) ─────
-- Accepts the code from this approval, or a live "My clock-in code" from the
-- same Team Leader or any admin.
create or replace function complete_clock_in(
  p_request_id uuid,
  p_method     text,                          -- 'typed' | 'qr'
  p_code       text,
  p_lat        double precision default null,
  p_lng        double precision default null,
  p_accuracy   real             default null,
  out o_shift_id uuid,
  out o_status   text,
  out o_distance real
)
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_me      profiles%rowtype;
  v_req     clock_in_requests%rowtype;
  v_code    leader_clock_codes%rowtype;
  v_given   text := btrim(coalesce(p_code, ''));
  v_allowed real;
  v_leader  text;
  v_in      timestamptz;
begin
  select * into v_me from profiles where auth_user_id = auth.uid() and is_active limit 1;
  if v_me.id is null then
    raise exception 'Not signed in';
  end if;

  select * into v_req from clock_in_requests where id = p_request_id for update;
  if v_req.id is null or v_req.worker_id <> v_me.id then
    raise exception 'That clock-in request could not be found';
  end if;
  if v_req.status = 'pending' then
    raise exception 'Your Team Leader has not approved it yet';
  end if;
  if v_req.status <> 'approved' then
    raise exception 'This request was %. Ask again.', v_req.status;
  end if;
  if p_method not in ('typed', 'qr') or v_given = '' then
    raise exception 'Type the code or scan the QR code';
  end if;

  select * into v_code from leader_clock_codes c
   where c.company_id = v_me.company_id
     and c.expires_at >= now() - interval '30 seconds'
     and ((p_method = 'qr' and c.token = v_given) or (p_method = 'typed' and c.code = v_given))
     and (c.id = v_req.code_id
          or c.leader_id = v_req.leader_id
          or exists (select 1 from profiles a where a.id = c.leader_id and a.role = 'admin' and a.is_active))
   order by (c.id = v_req.code_id) desc, c.issued_at desc
   limit 1;
  if v_code.id is null then
    raise exception 'That code is not right, or it has expired. Ask your Team Leader to approve again for a new one.';
  end if;

  if exists (select 1 from work_shifts where technician_id = v_me.id and clock_out is null) then
    raise exception 'You are already clocked in';
  end if;

  -- Clocked in from when they first tapped Clock In (unless that was more
  -- than 12 hours ago — then from now).
  v_in := case when v_req.requested_at > now() - interval '12 hours' then v_req.requested_at else now() end;
  perform set_config('savvy.approved_clock_in', 'on', true);
  insert into work_shifts (technician_id, company_id, clock_in)
  values (v_me.id, v_me.company_id, v_in)
  returning id into o_shift_id;
  perform set_config('savvy.approved_clock_in', 'off', true);

  -- How it went, for the Clock-in Review page (flag only).
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    p_lat := null; p_lng := null; p_accuracy := null;
  end if;
  select s.o_distance into v_allowed from leader_code_settings(v_me.company_id) s;
  select full_name into v_leader from profiles where id = v_code.leader_id;

  if p_lat is null then
    o_status := 'no_gps';
  elsif v_code.lat is null then
    o_status := 'leader_no_gps';
  else
    o_distance := (2 * 6371000 * asin(least(1, sqrt(
      power(sin(radians(v_code.lat - p_lat) / 2), 2)
      + cos(radians(p_lat)) * cos(radians(v_code.lat)) * power(sin(radians(v_code.lng - p_lng) / 2), 2)
    ))))::real;
    if coalesce(p_accuracy, 0) > 200 or coalesce(v_code.accuracy, 0) > 200 then
      o_status := 'low_accuracy';
    elsif o_distance > v_allowed then
      o_status := 'far';
    else
      o_status := 'ok';
    end if;
  end if;

  insert into clock_checks (
    company_id, shift_id, kind, profile_id, method, leader_id, leader_name,
    lat, lng, accuracy, leader_lat, leader_lng, leader_accuracy, leader_fix_at,
    distance_m, allowed_m, status, recorded_by
  ) values (
    v_me.company_id, o_shift_id, 'in', v_me.id, p_method, v_code.leader_id, v_leader,
    p_lat, p_lng, p_accuracy, v_code.lat, v_code.lng, v_code.accuracy, v_code.issued_at,
    o_distance, v_allowed, o_status, v_me.id
  );

  update clock_in_requests
     set status = 'completed', shift_id = o_shift_id, completed_at = now()
   where id = v_req.id;
end;
$$;

revoke all on function request_clock_in(uuid, double precision, double precision, real, text) from public, anon;
revoke all on function cancel_clock_in_request(uuid) from public, anon;
revoke all on function decide_clock_in(uuid, boolean, double precision, double precision, real) from public, anon;
revoke all on function complete_clock_in(uuid, text, text, double precision, double precision, real) from public, anon;
grant execute on function request_clock_in(uuid, double precision, double precision, real, text) to authenticated;
grant execute on function cancel_clock_in_request(uuid) to authenticated;
grant execute on function decide_clock_in(uuid, boolean, double precision, double precision, real) to authenticated;
grant execute on function complete_clock_in(uuid, text, text, double precision, double precision, real) to authenticated;
