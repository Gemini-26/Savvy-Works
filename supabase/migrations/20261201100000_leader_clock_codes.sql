-- ──────────────────────────────────────────────────────────────
-- LEADER CODE CLOCK-IN (scan the Team Leader's QR) + CLOCK CHECKS
--
-- Everyone now clocks themselves in on their own phone, team members
-- and casuals included. To show they really were with their Team
-- Leader, a worker (a user who used to be a team member) scans a QR
-- code on the leader's phone — or types the 4-digit code under it.
-- The code changes every minute and is issued by the database, so it
-- can't be worked out in advance. When the leader's phone shows the
-- code it also sends where it is, and the worker's phone sends where
-- it is at clock-in: the database compares the two.
--
-- FLAG ONLY: nothing here ever stops a clock-in. Every check gets a
-- status, and an admin reviews the red and amber ones on the Clock-in
-- Review page (clock_review). Status → light:
--
--   ok            green  valid code, worker close to the leader
--   leader_phone  green  clocked in/out on the leader's own phone
--   far           red    valid code but too far from the leader
--   bad_code      red    code wrong, expired, or their own
--   no_code       red    clocked in without scanning a code
--   late          red    the check came in long after the clock event
--   no_gps        amber  the worker's phone gave no location
--   leader_no_gps amber  the leader's phone gave no location
--   low_accuracy  amber  a location was too rough to compare
--   leader_unknown grey  clock-out: no recent leader location to compare
--
-- A worker's shift with no check at all shows as red "missing" on the
-- review page (that's how a skipped or bypassed check shows up).
--
-- Settings (company_settings.settings.technicianApp), defaults MUST
-- match src/modules/settings/settingsDefaults.js:
--   leaderCodeOn        true   ask workers for the leader's code
--   leaderCodeDistance  150    metres allowed between worker and leader
--
-- Also: face_record_check_for_user — the selfie taken on a Team
-- Leader's phone when they clock someone in or out there ("Clock-in a
-- user"), recorded against that person.
-- ──────────────────────────────────────────────────────────────

-- ── Codes a Team Leader's phone shows ─────────────────────────
create table if not exists leader_clock_codes (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references companies(id) on delete cascade,
  leader_id   uuid not null references profiles(id) on delete cascade,
  code        text not null,                 -- 4 digits, typed
  token       text not null unique,          -- long, inside the QR
  lat         double precision,
  lng         double precision,
  accuracy    real,
  issued_at   timestamptz not null default now(),
  expires_at  timestamptz not null
);
create index if not exists leader_clock_codes_lookup_idx on leader_clock_codes (company_id, code, expires_at);
create index if not exists leader_clock_codes_leader_idx on leader_clock_codes (leader_id, issued_at desc);

-- Nobody reads or writes this table directly: only through the
-- functions below (RLS on, no policies).
alter table leader_clock_codes enable row level security;

-- ── One check per clock-in and per clock-out ──────────────────
create table if not exists clock_checks (
  id               uuid primary key default gen_random_uuid(),
  company_id       uuid not null references companies(id) on delete cascade,
  shift_id         uuid not null references work_shifts(id) on delete cascade,
  kind             text not null check (kind in ('in', 'out')),
  profile_id       uuid not null references profiles(id) on delete cascade,   -- the worker
  method           text not null check (method in ('qr', 'typed', 'none', 'leader_phone')),
  leader_id        uuid references profiles(id) on delete set null,
  leader_name      text,
  lat              double precision,
  lng              double precision,
  accuracy         real,
  leader_lat       double precision,
  leader_lng       double precision,
  leader_accuracy  real,
  leader_fix_at    timestamptz,
  distance_m       real,
  allowed_m        real,
  status           text not null check (status in (
                     'ok', 'leader_phone', 'far', 'bad_code', 'no_code', 'late',
                     'no_gps', 'leader_no_gps', 'low_accuracy', 'leader_unknown')),
  skip_reason      text,
  recorded_by      uuid,
  flagged          boolean generated always as (status in ('far', 'bad_code', 'no_code', 'late')) stored,
  created_at       timestamptz not null default now(),
  unique (shift_id, kind)
);
create index if not exists clock_checks_company_idx on clock_checks (company_id, created_at desc);

alter table clock_checks enable row level security;

drop policy if exists "clock_checks_select_admin" on clock_checks;
create policy "clock_checks_select_admin"
  on clock_checks for select
  using (company_id = get_my_company_id() and get_my_role() = 'admin');

-- ── An admin's "Mark reviewed" on a shift ─────────────────────
create table if not exists clock_check_reviews (
  shift_id          uuid primary key references work_shifts(id) on delete cascade,
  company_id        uuid not null references companies(id) on delete cascade,
  reviewed_by       uuid,
  reviewed_by_name  text,
  reviewed_at       timestamptz not null default now(),
  note              text
);

alter table clock_check_reviews enable row level security;

drop policy if exists "clock_check_reviews_select_admin" on clock_check_reviews;
create policy "clock_check_reviews_select_admin"
  on clock_check_reviews for select
  using (company_id = get_my_company_id() and get_my_role() = 'admin');

-- ── Settings ──────────────────────────────────────────────────
create or replace function leader_code_settings(p_company uuid, out o_on boolean, out o_distance integer)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_app jsonb;
begin
  select settings->'technicianApp' into v_app from company_settings where company_id = p_company;
  o_on := case when jsonb_typeof(v_app->'leaderCodeOn') = 'boolean' then (v_app->>'leaderCodeOn')::boolean else true end;
  o_distance := case
    when jsonb_typeof(v_app->'leaderCodeDistance') = 'number'
      then greatest(25, least(5000, round((v_app->>'leaderCodeDistance')::numeric)::integer))
    else 150
  end;
end;
$$;

-- ── Leader: get a fresh code to show ──────────────────────────
-- Any active user who was never a team member counts as a Team
-- Leader here. Each call makes a new code, good for 90 seconds (the
-- phone asks for a new one every 60). Pass the phone's location.
create or replace function leader_issue_clock_code(
  p_lat      double precision default null,
  p_lng      double precision default null,
  p_accuracy real             default null,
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
  v_me  profiles%rowtype;
  v_try integer := 0;
begin
  select * into v_me from profiles where auth_user_id = auth.uid() and is_active limit 1;
  if v_me.id is null then
    raise exception 'Not signed in';
  end if;
  if v_me.former_team_member_id is not null then
    raise exception 'Only Team Leaders can show a clock-in code';
  end if;

  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    p_lat := null; p_lng := null; p_accuracy := null;
  end if;

  -- Old codes are only needed for a week (the checks keep their own copy).
  delete from leader_clock_codes
   where company_id = v_me.company_id and expires_at < now() - interval '7 days';

  -- A code nobody else in the company is showing right now.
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
  o_expires_at := now() + interval '90 seconds';

  insert into leader_clock_codes (company_id, leader_id, code, token, lat, lng, accuracy, expires_at)
  values (v_me.company_id, v_me.id, o_code, o_token, p_lat, p_lng, p_accuracy, o_expires_at);
end;
$$;

-- ── Record the check for a clock-in or clock-out ──────────────
-- Called right after the shift row is written:
--   * by the worker, on their own shift: p_method 'qr' (p_code = the
--     QR's token), 'typed' (p_code = the 4 digits) or 'none' (no code;
--     p_skip_reason says why). For 'out' the method is ignored and
--     their location is compared with their leader's latest one.
--   * by the Team Leader who clocked them in / out on the leader's own
--     phone ("Clock-in a user"): method becomes 'leader_phone'.
-- Never blocks anything: the clock event has already happened.
create or replace function record_clock_check(
  p_shift_id    uuid,
  p_kind        text,
  p_method      text             default 'none',
  p_code        text             default null,
  p_lat         double precision default null,
  p_lng         double precision default null,
  p_accuracy    real             default null,
  p_skip_reason text             default null,
  out o_status      text,
  out o_distance    real,
  out o_leader_name text
)
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_me      profiles%rowtype;
  v_shift   work_shifts%rowtype;
  v_set     record;
  v_when    timestamptz;
  v_code    leader_clock_codes%rowtype;
  v_leader  uuid;
  v_llat    double precision;
  v_llng    double precision;
  v_lacc    real;
  v_lat_at  timestamptz;
  v_allowed real;
  v_dist    double precision;
begin
  select * into v_me from profiles where auth_user_id = auth.uid() and is_active limit 1;
  if v_me.id is null then
    raise exception 'Not signed in';
  end if;
  if p_kind is null or p_kind not in ('in', 'out') then
    raise exception 'Unknown check type';
  end if;

  select * into v_shift from work_shifts where id = p_shift_id and company_id = v_me.company_id;
  if v_shift.id is null then
    raise exception 'Shift not found';
  end if;
  v_when := case when p_kind = 'in' then v_shift.clock_in else v_shift.clock_out end;
  if v_when is null then
    raise exception 'That shift is not clocked out yet';
  end if;

  -- Who may record it: the worker themselves, or the leader who did
  -- the clock-in / clock-out on their own phone.
  if v_shift.technician_id = v_me.id then
    if p_method is null or p_method not in ('qr', 'typed', 'none') then
      p_method := 'none';
    end if;
  elsif v_me.former_team_member_id is null and (
          (p_kind = 'in'  and v_shift.clocked_in_by  = v_me.id) or
          (p_kind = 'out' and v_shift.clocked_out_by = v_me.id)) then
    p_method := 'leader_phone';
  else
    raise exception 'That shift is not yours';
  end if;

  if exists (select 1 from clock_checks where shift_id = p_shift_id and kind = p_kind) then
    raise exception 'Already recorded';
  end if;

  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    p_lat := null; p_lng := null; p_accuracy := null;
  end if;

  select * into v_set from leader_code_settings(v_me.company_id);
  v_allowed := v_set.o_distance;

  if now() - v_when > interval '5 minutes' then
    o_status := 'late';
  elsif p_method = 'leader_phone' then
    v_leader := v_me.id;
    o_status := 'leader_phone';
  elsif p_kind = 'in' then
    if p_method = 'none' then
      o_status := 'no_code';
    else
      select * into v_code
        from leader_clock_codes
       where company_id = v_me.company_id
         and leader_id <> v_me.id
         and ((p_method = 'qr' and token = btrim(coalesce(p_code, '')))
           or (p_method = 'typed' and code = btrim(coalesce(p_code, ''))))
         and issued_at <= now() + interval '5 seconds'
         and expires_at >= now() - interval '30 seconds'
       order by issued_at desc
       limit 1;
      if v_code.id is null then
        o_status := 'bad_code';
      else
        v_leader := v_code.leader_id;
        v_llat := v_code.lat; v_llng := v_code.lng; v_lacc := v_code.accuracy; v_lat_at := v_code.issued_at;
      end if;
    end if;
  else
    -- Clock-out on their own phone: compare with the leader who
    -- confirmed the clock-in, wherever that leader was last seen in
    -- the past 30 minutes (a code they showed, or their live location).
    select leader_id into v_leader from clock_checks where shift_id = p_shift_id and kind = 'in';
    if v_leader is null and v_shift.clocked_in_by is not null and v_shift.clocked_in_by <> v_shift.technician_id then
      v_leader := v_shift.clocked_in_by;
    end if;
    if v_leader is not null then
      select f.lat, f.lng, f.acc, f.at into v_llat, v_llng, v_lacc, v_lat_at
        from (
          select c.lat, c.lng, c.accuracy as acc, c.issued_at as at
            from leader_clock_codes c
           where c.leader_id = v_leader and c.lat is not null and c.issued_at > now() - interval '30 minutes'
          union all
          select w.last_lat, w.last_lng, null::real, w.last_location_at
            from work_shifts w
           where w.technician_id = v_leader and w.last_lat is not null and w.last_location_at > now() - interval '30 minutes'
        ) f
       order by f.at desc
       limit 1;
    end if;
    if v_leader is null or v_llat is null then
      o_status := case when p_lat is null then 'no_gps' else 'leader_unknown' end;
    end if;
  end if;

  -- Compare the two locations (when nothing above has decided yet).
  if o_status is null then
    if p_lat is null then
      o_status := 'no_gps';
    elsif v_llat is null then
      o_status := 'leader_no_gps';
    else
      v_dist := geo_distance_m(p_lat, p_lng, v_llat, v_llng);
      if coalesce(p_accuracy, 0) > 250 or coalesce(v_lacc, 0) > 250 then
        o_status := 'low_accuracy';
      elsif v_dist > v_allowed + least(coalesce(p_accuracy, 0), 100) + least(coalesce(v_lacc, 0), 100) then
        o_status := 'far';
      else
        o_status := 'ok';
      end if;
    end if;
  end if;

  if v_leader is not null then
    select full_name into o_leader_name from profiles where id = v_leader;
  end if;
  o_distance := v_dist;

  insert into clock_checks (
    company_id, shift_id, kind, profile_id, method, leader_id, leader_name,
    lat, lng, accuracy, leader_lat, leader_lng, leader_accuracy, leader_fix_at,
    distance_m, allowed_m, status, skip_reason, recorded_by
  ) values (
    v_me.company_id, p_shift_id, p_kind, v_shift.technician_id, p_method, v_leader, o_leader_name,
    p_lat, p_lng, p_accuracy,
    case when p_method = 'leader_phone' then p_lat else v_llat end,
    case when p_method = 'leader_phone' then p_lng else v_llng end,
    case when p_method = 'leader_phone' then p_accuracy else v_lacc end,
    case when p_method = 'leader_phone' then now() else v_lat_at end,
    o_distance, v_allowed, o_status, nullif(btrim(coalesce(p_skip_reason, '')), ''), v_me.id
  );
end;
$$;

-- ── Selfie taken on the leader's phone for someone else ───────
-- Same verdict as face_record_check, for a shift the caller clocked
-- in (shift_in) or out (shift_out) on behalf of another user, within
-- 10 minutes of doing it.
create or replace function face_record_check_for_user(
  p_kind        text,
  p_shift_id    uuid,
  p_descriptor  jsonb   default null,
  p_photo_path  text    default null,
  p_liveness    boolean default null,
  p_skip_reason text    default null,
  out o_check_id uuid,
  out o_status   text,
  out o_distance real
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me       profiles%rowtype;
  v_shift    work_shifts%rowtype;
  v_enrolled boolean;
begin
  select * into v_me from profiles where auth_user_id = auth.uid() and is_active limit 1;
  if v_me.id is null then
    raise exception 'Not signed in';
  end if;
  if p_kind is null or p_kind not in ('shift_in', 'shift_out') then
    raise exception 'Unknown check type';
  end if;
  if p_photo_path is not null and p_photo_path not like v_me.company_id::text || '/%' then
    raise exception 'Invalid photo path';
  end if;

  select * into v_shift from work_shifts where id = p_shift_id and company_id = v_me.company_id;
  if v_shift.id is null or v_shift.technician_id = v_me.id or not (
       (p_kind = 'shift_in'  and v_shift.clocked_in_by  = v_me.id and v_shift.clock_in  > now() - interval '10 minutes') or
       (p_kind = 'shift_out' and v_shift.clocked_out_by = v_me.id and v_shift.clock_out > now() - interval '10 minutes')) then
    raise exception 'You did not just clock this person in or out';
  end if;

  select exists (select 1 from face_templates where profile_id = v_shift.technician_id) into v_enrolled;

  if not v_enrolled then
    o_status := 'not_enrolled';
  elsif p_descriptor is null then
    o_status := 'skipped';
  else
    o_distance := face_best_distance(face_to_vector(p_descriptor), v_shift.technician_id, null);
    o_status := case when o_distance <= face_match_threshold() then 'match' else 'mismatch' end;
  end if;

  insert into face_checks (
    company_id, kind, profile_id, shift_id, status, distance, liveness, skip_reason,
    photo_path, recorded_by, recorded_by_name
  ) values (
    v_me.company_id, p_kind, v_shift.technician_id, p_shift_id, o_status, o_distance, p_liveness,
    nullif(btrim(coalesce(p_skip_reason, '')), ''), p_photo_path, v_me.id, coalesce(v_me.full_name, 'Unknown')
  )
  returning id into o_check_id;
end;
$$;

-- ── Admin: the Clock-in Review page ───────────────────────────
-- Every day shift that started in [p_from, p_to), with its clock-in
-- and clock-out checks, selfie results and review.
create or replace function clock_review(p_from timestamptz, p_to timestamptz)
returns table (
  shift_id          uuid,
  profile_id        uuid,
  full_name         text,
  avatar_url        text,
  is_worker         boolean,
  role_title        text,
  clock_in          timestamptz,
  clock_out         timestamptz,
  auto_clocked_out  boolean,
  clocked_in_by_name  text,
  clocked_out_by_name text,
  in_status         text,
  in_method         text,
  in_leader_name    text,
  in_distance       real,
  in_allowed        real,
  in_lat            double precision,
  in_lng            double precision,
  in_leader_lat     double precision,
  in_leader_lng     double precision,
  in_skip_reason    text,
  out_status        text,
  out_method        text,
  out_leader_name   text,
  out_distance      real,
  out_lat           double precision,
  out_lng           double precision,
  face_in_status    text,
  face_in_photo     text,
  face_out_status   text,
  face_out_photo    text,
  reviewed_at       timestamptz,
  reviewed_by_name  text,
  review_note       text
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
  select
    w.id, p.id, p.full_name, p.avatar_url,
    (p.former_team_member_id is not null),
    tm.role_title,
    w.clock_in, w.clock_out, coalesce(w.auto_clocked_out, false),
    bi.full_name, bo.full_name,
    ci.status, ci.method, ci.leader_name, ci.distance_m, ci.allowed_m,
    ci.lat, ci.lng, ci.leader_lat, ci.leader_lng, ci.skip_reason,
    co.status, co.method, co.leader_name, co.distance_m, co.lat, co.lng,
    fi.status, fi.photo_path, fo.status, fo.photo_path,
    r.reviewed_at, r.reviewed_by_name, r.note
  from work_shifts w
  join profiles p on p.id = w.technician_id
  left join team_members tm on tm.id = p.former_team_member_id
  left join profiles bi on bi.id = w.clocked_in_by and w.clocked_in_by <> w.technician_id
  left join profiles bo on bo.id = w.clocked_out_by and w.clocked_out_by <> w.technician_id
  left join clock_checks ci on ci.shift_id = w.id and ci.kind = 'in'
  left join clock_checks co on co.shift_id = w.id and co.kind = 'out'
  left join lateral (
    select f.status, f.photo_path from face_checks f
     where f.shift_id = w.id and f.kind = 'shift_in' order by f.created_at desc limit 1
  ) fi on true
  left join lateral (
    select f.status, f.photo_path from face_checks f
     where f.shift_id = w.id and f.kind = 'shift_out' order by f.created_at desc limit 1
  ) fo on true
  left join clock_check_reviews r on r.shift_id = w.id
  where w.company_id = v_company
    and w.clock_in >= p_from
    and w.clock_in <  p_to
  order by w.clock_in desc;
end;
$$;

-- Mark a shift's checks as looked at (again to change the note).
create or replace function clock_review_mark(p_shift_id uuid, p_note text default null)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_me profiles%rowtype;
begin
  select * into v_me from profiles where auth_user_id = auth.uid() and is_active limit 1;
  if v_me.id is null or v_me.role is distinct from 'admin' then
    raise exception 'Admins only';
  end if;
  if not exists (select 1 from work_shifts where id = p_shift_id and company_id = v_me.company_id) then
    raise exception 'Shift not found';
  end if;

  insert into clock_check_reviews (shift_id, company_id, reviewed_by, reviewed_by_name, reviewed_at, note)
  values (p_shift_id, v_me.company_id, v_me.id, v_me.full_name, now(), nullif(btrim(coalesce(p_note, '')), ''))
  on conflict (shift_id) do update
    set reviewed_by = excluded.reviewed_by,
        reviewed_by_name = excluded.reviewed_by_name,
        reviewed_at = excluded.reviewed_at,
        note = excluded.note;
end;
$$;

revoke all on function leader_code_settings(uuid) from public, anon, authenticated;
revoke all on function leader_issue_clock_code(double precision, double precision, real) from public, anon;
revoke all on function record_clock_check(uuid, text, text, text, double precision, double precision, real, text) from public, anon;
revoke all on function face_record_check_for_user(text, uuid, jsonb, text, boolean, text) from public, anon;
revoke all on function clock_review(timestamptz, timestamptz) from public, anon;
revoke all on function clock_review_mark(uuid, text) from public, anon;
grant execute on function leader_issue_clock_code(double precision, double precision, real) to authenticated;
grant execute on function record_clock_check(uuid, text, text, text, double precision, double precision, real, text) to authenticated;
grant execute on function face_record_check_for_user(text, uuid, jsonb, text, boolean, text) to authenticated;
grant execute on function clock_review(timestamptz, timestamptz) to authenticated;
grant execute on function clock_review_mark(uuid, text) to authenticated;
