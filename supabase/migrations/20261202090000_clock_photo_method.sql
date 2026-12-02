-- ──────────────────────────────────────────────────────────────
-- CLOCK-IN METHOD: FACIAL RECOGNITION OR PHOTO
--
-- General Settings › Clock-in Button now chooses, separately for
-- admins, technicians and team members, how people prove it is them
-- when they clock in or out:
--   'face'  — the face check from 20261029090000 (matched against the
--             face on file, flagged when it doesn't match)
--   'photo' — just a selfie, kept for the office to look at; nothing
--             is matched
-- The choice is made on the screen (technicianApp.clockMethod); this
-- only lets a photo be recorded next to the clock event, in the same
-- face_checks table the Clock-in Review and Face Clock-in pages read,
-- with status 'photo' (never flagged).
-- ──────────────────────────────────────────────────────────────

alter table face_checks drop constraint if exists face_checks_status_check;
alter table face_checks add constraint face_checks_status_check
  check (status in ('match', 'mismatch', 'skipped', 'not_enrolled', 'photo'));

-- Record a plain clock photo for the caller's own clock event.
--   p_kind 'shift_in' | 'shift_out' (p_shift_id) or 'site_in' | 'site_out'
--   (p_assignment_id); p_photo_path is in the private face-checks bucket,
--   inside the caller's company folder.
create or replace function record_clock_photo(
  p_kind          text,
  p_shift_id      uuid default null,
  p_assignment_id uuid default null,
  p_photo_path    text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me      uuid := get_my_profile_id();
  v_company uuid := get_my_company_id();
  v_name    text;
  v_id      uuid;
begin
  if v_me is null or v_company is null then
    raise exception 'Not signed in';
  end if;
  if p_kind is null or p_kind not in ('shift_in', 'shift_out', 'site_in', 'site_out') then
    raise exception 'Unknown check type';
  end if;
  if p_photo_path is null or p_photo_path not like v_company::text || '/%' then
    raise exception 'Invalid photo path';
  end if;

  if p_kind in ('shift_in', 'shift_out') then
    if p_shift_id is null or not exists (
      select 1 from work_shifts where id = p_shift_id and technician_id = v_me
    ) then
      raise exception 'That shift is not yours';
    end if;
    p_assignment_id := null;
  else
    if p_assignment_id is null or not exists (
      select 1 from appointment_assignments where id = p_assignment_id and technician_id = v_me
    ) then
      raise exception 'That visit is not yours';
    end if;
    p_shift_id := null;
  end if;

  select full_name into v_name from profiles where id = v_me;

  insert into face_checks (
    company_id, kind, profile_id, shift_id, assignment_id,
    status, photo_path, recorded_by, recorded_by_name
  ) values (
    v_company, p_kind, v_me, p_shift_id, p_assignment_id,
    'photo', p_photo_path, v_me, coalesce(v_name, 'Unknown')
  )
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function record_clock_photo(text, uuid, uuid, text) from public, anon;
grant execute on function record_clock_photo(text, uuid, uuid, text) to authenticated;

-- ──────────────────────────────────────────────────────────────
-- DONE.
-- ──────────────────────────────────────────────────────────────
