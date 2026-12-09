-- ──────────────────────────────────────────────────────────────
-- SITE GEOFENCE — CLOCK-IN IS NOW BLOCKED OUTSIDE THE FENCE.
--
-- Until now (20261008090000_site_geofence.sql) a clock-in away from
-- the site was only logged and flagged. From here on a technician
-- clocking THEMSELVES in on a visit is refused when the check says:
--     outside       beyond the job's fence (site pin is an exact
--                   address match or confirmed by an admin)
--     no_gps        the phone sent no location
--     low_accuracy  the phone's fix was too vague to judge
--
-- Still allowed (unchanged):
--     inside, no_site_pin (job has no map location yet),
--     unverified (site pin is only approximate, so the fence can't
--     be trusted — logged as before), and anything an ADMIN does
--     (clocking a technician in from the office is the override).
-- Clock-OUT is unchanged: logged and flagged, never blocked.
--
-- The refusal message starts with CLOCK_IN_OUTSIDE_FENCE| followed by
-- status|distance|fence, which the app turns into its pop-up.
--
-- Also: a non-admin can no longer INSERT an assignment that is already
-- clocked in (that would skip the check above). The app never does.
-- Safe to run twice.
-- ──────────────────────────────────────────────────────────────

create or replace function assignment_geo_check()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_is_admin boolean := auth.uid() is null or get_my_role() = 'admin';
  v_is_tech  boolean := exists (
    select 1 from profiles
     where auth_user_id = auth.uid() and id = new.technician_id
  );
  r record;
begin
  -- ── review (admin only) ─────────────────────────────────────
  -- Handled first: a new clock-in / clock-out below resets it, and that
  -- reset has to win over "keep the old review" for non-admins.
  if not v_is_admin then
    new.geo_reviewed_by      := old.geo_reviewed_by;
    new.geo_reviewed_by_name := old.geo_reviewed_by_name;
    new.geo_reviewed_at      := old.geo_reviewed_at;
    new.geo_review_note      := old.geo_review_note;
  elsif new.geo_reviewed_at is null then
    new.geo_reviewed_by := null;  new.geo_reviewed_by_name := null;  new.geo_review_note := null;
  elsif new.geo_reviewed_at is distinct from old.geo_reviewed_at then
    select id, full_name into new.geo_reviewed_by, new.geo_reviewed_by_name
      from profiles where auth_user_id = auth.uid() limit 1;
  end if;

  -- ── clock-in ────────────────────────────────────────────────
  if new.actual_start is null then
    -- Cleared by an admin: the check no longer describes anything.
    new.start_lat := null;  new.start_lng := null;  new.start_accuracy_m := null;
    new.start_distance_m := null;  new.start_fence_m := null;  new.start_geo_status := null;
  elsif old.actual_start is null then
    select * into r from geo_fence_check(
      new.appointment_id, new.start_lat, new.start_lng, new.start_accuracy_m, v_is_tech);

    -- The hard fence: a technician clocking themselves in must be at the site.
    if v_is_tech and not v_is_admin and r.o_status in ('outside', 'no_gps', 'low_accuracy') then
      raise exception 'CLOCK_IN_OUTSIDE_FENCE|%|%|%', r.o_status, coalesce(r.o_distance::text, ''), coalesce(r.o_fence::text, '')
        using hint = 'Move within the job site''s radius (and make sure location is switched on), then clock in again.';
    end if;

    new.start_geo_status := r.o_status;
    new.start_distance_m := r.o_distance;
    new.start_fence_m    := r.o_fence;
    if not v_is_tech then
      -- Keep an admin's own location out of the technician's record.
      new.start_lat := null;  new.start_lng := null;  new.start_accuracy_m := null;
    end if;
    new.geo_reviewed_by := null;  new.geo_reviewed_by_name := null;
    new.geo_reviewed_at := null;  new.geo_review_note := null;
  else
    new.start_lat := old.start_lat;  new.start_lng := old.start_lng;
    new.start_accuracy_m := old.start_accuracy_m;  new.start_distance_m := old.start_distance_m;
    new.start_fence_m := old.start_fence_m;  new.start_geo_status := old.start_geo_status;
  end if;

  -- ── clock-out ───────────────────────────────────────────────
  if new.actual_end is null then
    new.end_lat := null;  new.end_lng := null;  new.end_accuracy_m := null;
    new.end_distance_m := null;  new.end_fence_m := null;  new.end_geo_status := null;
  elsif old.actual_end is null then
    select * into r from geo_fence_check(
      new.appointment_id, new.end_lat, new.end_lng, new.end_accuracy_m, v_is_tech);
    new.end_geo_status := r.o_status;
    new.end_distance_m := r.o_distance;
    new.end_fence_m    := r.o_fence;
    if not v_is_tech then
      new.end_lat := null;  new.end_lng := null;  new.end_accuracy_m := null;
    end if;
    -- A fresh result needs a fresh look.
    new.geo_reviewed_by := null;  new.geo_reviewed_by_name := null;
    new.geo_reviewed_at := null;  new.geo_review_note := null;
  else
    new.end_lat := old.end_lat;  new.end_lng := old.end_lng;
    new.end_accuracy_m := old.end_accuracy_m;  new.end_distance_m := old.end_distance_m;
    new.end_fence_m := old.end_fence_m;  new.end_geo_status := old.end_geo_status;
  end if;

  return new;
end;
$$;

-- A visit row created already clocked in would never pass through the
-- update check above, so only admins (and the service role) may do that.
create or replace function guard_assignment_insert_clock()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and get_my_role() is distinct from 'admin'
     and (new.actual_start is not null or new.actual_end is not null) then
    raise exception 'Only an admin can add a visit that is already clocked in.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_assignment_insert_clock on appointment_assignments;
create trigger trg_guard_assignment_insert_clock
  before insert on appointment_assignments
  for each row execute function guard_assignment_insert_clock();

-- ──────────────────────────────────────────────────────────────
-- DONE.
-- ──────────────────────────────────────────────────────────────
