-- ──────────────────────────────────────────────────────────────
-- VEHICLES + WEEKLY VEHICLE CHECKS
--
-- Active Assets › Vehicles. A vehicle is an `assets` row with
-- asset_group = 'vehicle' (the column has existed since phase 3) plus
-- its registration, vehicle code and assigned driver.
--
-- An admin fills in the weekly checklist (the old Cars.xlsx sheet:
-- Interior, Exterior, Mechanical, Wheels, Lights) and signs it. The
-- driver signs as witness, either on the admin's screen there and then
-- ("in_person") or later on their own phone ("own_phone").
--
--   vehicle_checks   one row per check. The answers are a frozen copy of
--                    the checklist as it was filled in. Nobody can edit a
--                    saved check. Admins may delete one only while the
--                    driver hasn't signed it (to undo a mistake).
--                    Names and times are stamped by the database.
--
-- Vehicles are kept out of every tool list: they stay status 'warehouse'
-- with no holder, and the tool screens filter on asset_group.
-- ──────────────────────────────────────────────────────────────

alter table assets add column if not exists registration text;
alter table assets add column if not exists vehicle_code text;
alter table assets add column if not exists driver_id    uuid references profiles(id) on delete set null;

create index if not exists assets_driver_id_idx on assets (driver_id);

create table if not exists vehicle_checks (
  id                   uuid primary key default gen_random_uuid(),
  company_id           uuid references companies(id) on delete cascade,
  -- restrict: a vehicle with checks is deactivated, never deleted.
  vehicle_id           uuid not null references assets(id) on delete restrict,
  check_date           date not null default current_date,
  -- [{ key, section, label, kind: 'yes_no' | 'number', unit, ok, value, note }]
  items                jsonb not null,
  issues_count         integer not null default 0,
  odometer_km          integer,
  vehicle_registration text,
  vehicle_code         text,
  -- The driver for THIS check (normally the vehicle's assigned driver).
  driver_id            uuid references profiles(id) on delete set null,
  driver_name          text,
  checked_by           uuid references profiles(id) on delete set null,
  checked_by_name      text,
  admin_signature      text not null,
  admin_signed_at      timestamptz not null default now(),
  driver_signature     text,
  driver_signed_at     timestamptz,
  driver_signed_where  text check (driver_signed_where in ('in_person', 'own_phone')),
  created_at           timestamptz not null default now()
);

create index if not exists vehicle_checks_vehicle_id_idx on vehicle_checks (vehicle_id, check_date desc);
create index if not exists vehicle_checks_driver_id_idx  on vehicle_checks (driver_id);
create index if not exists vehicle_checks_company_id_idx on vehicle_checks (company_id);

create or replace trigger trg_vehicle_checks_company_id
  before insert on vehicle_checks
  for each row execute function set_company_id_on_insert();

-- ── Stamp who, when and the snapshot on save ─────────────────

create or replace function vehicle_checks_stamp()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_vehicle assets%rowtype;
begin
  select * into v_vehicle from assets where id = new.vehicle_id;
  if v_vehicle.id is null or v_vehicle.asset_group <> 'vehicle' then
    raise exception 'That asset is not a vehicle.';
  end if;
  if jsonb_typeof(new.items) <> 'array' or jsonb_array_length(new.items) = 0 then
    raise exception 'The checklist is empty.';
  end if;
  if coalesce(new.admin_signature, '') not like 'data:image/png;base64,%' then
    raise exception 'The person doing the check must sign it.';
  end if;

  new.checked_by           := coalesce(get_my_profile_id(), new.checked_by);
  new.checked_by_name      := coalesce((select full_name from profiles where id = new.checked_by), new.checked_by_name);
  new.admin_signed_at      := now();
  new.created_at           := now();
  new.vehicle_registration := v_vehicle.registration;
  new.vehicle_code         := v_vehicle.vehicle_code;
  new.issues_count         := (select count(*) from jsonb_array_elements(new.items) i where i->>'ok' = 'false');
  new.driver_name          := (select full_name from profiles where id = new.driver_id);

  if new.driver_signature is not null then
    if new.driver_id is null then
      raise exception 'Choose the driver who is signing.';
    end if;
    if new.driver_signature not like 'data:image/png;base64,%' then
      raise exception 'The driver''s signature is not valid.';
    end if;
    new.driver_signed_at    := now();
    new.driver_signed_where := 'in_person';
  else
    new.driver_signed_at    := null;
    new.driver_signed_where := null;
  end if;
  return new;
end;
$$;

create or replace trigger trg_vehicle_checks_stamp
  before insert on vehicle_checks
  for each row execute function vehicle_checks_stamp();

-- ── Row level security ───────────────────────────────────────

alter table vehicle_checks enable row level security;

-- Admins see every check; a driver sees the checks done on them.
drop policy if exists "vehicle_checks_select" on vehicle_checks;
create policy "vehicle_checks_select"
  on vehicle_checks for select
  using (
    company_id = get_my_company_id()
    and (get_my_role() = 'admin' or driver_id = get_my_profile_id())
  );

drop policy if exists "vehicle_checks_admin_insert" on vehicle_checks;
create policy "vehicle_checks_admin_insert"
  on vehicle_checks for insert
  with check (company_id = get_my_company_id() and get_my_role() = 'admin');

-- Only to undo a mistake: once the driver has signed, it stays.
drop policy if exists "vehicle_checks_admin_delete" on vehicle_checks;
create policy "vehicle_checks_admin_delete"
  on vehicle_checks for delete
  using (company_id = get_my_company_id() and get_my_role() = 'admin' and driver_signature is null);

-- No update policy: a saved check is never edited. The driver's later
-- signature goes through sign_vehicle_check() below.
revoke update on vehicle_checks from anon, authenticated;

-- ── The driver signs (own phone, or on an admin's screen later) ─

create or replace function sign_vehicle_check(p_check_id uuid, p_signature text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me    profiles%rowtype;
  v_check vehicle_checks%rowtype;
begin
  select * into v_me from profiles where auth_user_id = auth.uid() and is_active limit 1;
  if v_me.id is null then raise exception 'You are not signed in.'; end if;

  select * into v_check from vehicle_checks where id = p_check_id for update;
  if v_check.id is null or v_check.company_id is distinct from v_me.company_id then
    raise exception 'Check not found.';
  end if;
  if v_check.driver_signature is not null then
    raise exception 'This check has already been signed by the driver.';
  end if;
  if v_check.driver_id is null then
    raise exception 'This check has no driver to sign it.';
  end if;
  if v_check.driver_id <> v_me.id and v_me.role <> 'admin' then
    raise exception 'Only the driver can sign this check.';
  end if;
  if coalesce(p_signature, '') not like 'data:image/png;base64,%' then
    raise exception 'Draw a signature first.';
  end if;

  update vehicle_checks
     set driver_signature    = p_signature,
         driver_signed_at    = now(),
         driver_signed_where = case when v_check.driver_id = v_me.id then 'own_phone' else 'in_person' end
   where id = p_check_id;
end;
$$;

revoke all on function sign_vehicle_check(uuid, text) from public, anon;
grant execute on function sign_vehicle_check(uuid, text) to authenticated;

-- ──────────────────────────────────────────────────────────────
-- DONE.
-- ──────────────────────────────────────────────────────────────
