-- ──────────────────────────────────────────────────────────────
-- CLOCK-OUT SELFIE + APPROVAL DETAILS ON CLOCK-IN REVIEW (2026-12-01)
--
--  * Team members take a selfie when they clock out, as well as when they
--    clock in. It's stored with the shift: work_shifts.clock_out_selfie_path
--    (private face-checks bucket), set through set_clock_out_selfie() right
--    after they clock out.
--  * complete_clock_in now remembers the code that was actually used (the
--    approval code, or the leader's / an admin's rotating code), as
--    clock_in_requests.used_code.
--  * clock_review() also returns, per shift: when they first tapped Clock In,
--    who approved it and when, the code used, the clock-in selfie and the
--    clock-out selfie.
--
-- Needs 20261201100000 and 20261201120000.
-- ──────────────────────────────────────────────────────────────

alter table work_shifts add column if not exists clock_out_selfie_path text;
-- The 4-digit code used, kept with the request (old codes are cleared out after a week).
alter table clock_in_requests add column if not exists used_code text;

-- ── Clock-out selfie ─────────────────────────────────────────
-- Only on your own shift, only within 15 minutes of clocking out, and only a
-- picture in your own company's folder.
create or replace function set_clock_out_selfie(p_shift_id uuid, p_path text)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_me    profiles%rowtype;
  v_shift work_shifts%rowtype;
begin
  select * into v_me from profiles where auth_user_id = auth.uid() and is_active limit 1;
  if v_me.id is null then
    raise exception 'Not signed in';
  end if;
  select * into v_shift from work_shifts where id = p_shift_id;
  if v_shift.id is null or v_shift.technician_id <> v_me.id then
    raise exception 'Shift not found';
  end if;
  if v_shift.clock_out is null or v_shift.clock_out < now() - interval '15 minutes' then
    raise exception 'The clock-out selfie must be taken when you clock out';
  end if;
  if p_path is null or split_part(p_path, '/', 1) <> v_me.company_id::text then
    raise exception 'That picture could not be used';
  end if;
  update work_shifts set clock_out_selfie_path = p_path where id = v_shift.id;
end;
$$;

revoke all on function set_clock_out_selfie(uuid, text) from public, anon;
grant execute on function set_clock_out_selfie(uuid, text) to authenticated;


-- ── complete_clock_in: same as before, plus remembering the code used ──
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

  v_in := case when v_req.requested_at > now() - interval '12 hours' then v_req.requested_at else now() end;
  perform set_config('savvy.approved_clock_in', 'on', true);
  insert into work_shifts (technician_id, company_id, clock_in)
  values (v_me.id, v_me.company_id, v_in)
  returning id into o_shift_id;
  perform set_config('savvy.approved_clock_in', 'off', true);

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

  -- The code that was actually used (it may be a rotating one, not the approval's).
  update clock_in_requests
     set status = 'completed', shift_id = o_shift_id, completed_at = now(),
         code_id = v_code.id, used_code = v_code.code
   where id = v_req.id;
end;
$$;


-- ── clock_review: same columns as before, plus the approval details ──
drop function if exists clock_review(timestamptz, timestamptz);
create function clock_review(p_from timestamptz, p_to timestamptz)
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
  review_note       text,
  requested_at      timestamptz,
  approved_by_name  text,
  approved_at       timestamptz,
  clock_code        text,
  in_selfie         text,
  out_selfie        text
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
    r.reviewed_at, r.reviewed_by_name, r.note,
    q.requested_at, q.decided_by_name, q.decided_at, coalesce(q.used_code, lc.code), q.selfie_path,
    w.clock_out_selfie_path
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
  left join lateral (
    select cr.requested_at, cr.decided_by_name, cr.decided_at, cr.selfie_path, cr.code_id, cr.used_code
      from clock_in_requests cr
     where cr.shift_id = w.id
     order by cr.completed_at desc nulls last
     limit 1
  ) q on true
  left join leader_clock_codes lc on lc.id = q.code_id
  where w.company_id = v_company
    and w.clock_in >= p_from
    and w.clock_in <  p_to
  order by w.clock_in desc;
end;
$$;

revoke all on function clock_review(timestamptz, timestamptz) from public, anon;
grant execute on function clock_review(timestamptz, timestamptz) to authenticated;
