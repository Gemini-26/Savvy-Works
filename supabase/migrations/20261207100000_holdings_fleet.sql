-- ──────────────────────────────────────────────────────────────
-- SAVVY HOLDINGS: TRAILER FLEET, CLIENTS AND WEEKLY INSPECTIONS
--
-- Savvy Holdings advertises on trailers parked at clients' sites. This
-- replaces the drivers' spreadsheet "SAVVY FLEET QUALITY CHECKLIST AND
-- REGISTER 2025.xlsx":
--
--   holdings_clients              the "CLIENT INSURANCE" sheet: who rents
--                                 trailers and whether they're insured
--   holdings_trailers             the register: one row per trailer
--   holdings_trailer_inspections  the checklist. The sheet typed over the
--                                 last check; here every check is kept.
--   holdings_trailer_events       moves / status changes, written by a
--                                 trigger (never by the app directly)
--
-- Licence registration numbers are deliberately shared between trailers
-- (company decision), so a trailer is told apart by its trailer serial
-- number, tracker serial number and tracker reference (e.g. SAV0094).
-- None of these are unique on purpose: the sheet has a repeated serial.
--
-- Who can do what (same company only):
--   Holdings people (profiles.division = 'holdings') and every admin
--   (the Holdings manager, and Plumbing admins) can see everything here.
--   Holdings people and admins can inspect a trailer and move it
--   (client / site / status). Only admins add, edit or delete trailers
--   and clients, or delete an inspection. A saved inspection is never
--   edited.
--
-- Trailers should be inspected once a week; the app flags overdue ones.
-- ──────────────────────────────────────────────────────────────

-- ── Helpers ───────────────────────────────────────────────────

create or replace function public.get_my_division()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select division from profiles where auth_user_id = auth.uid() limit 1;
$$;

-- Holdings people and admins of the same company.
create or replace function public.can_use_holdings()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(get_my_division() = 'holdings' or get_my_role() = 'admin', false);
$$;

-- ── Clients ───────────────────────────────────────────────────

create table if not exists public.holdings_clients (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid references companies(id) on delete cascade,
  name          text not null check (length(trim(name)) > 0),
  insured       boolean not null default false,
  contact_name  text,
  phone         text,
  email         text,
  notes         text,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index if not exists holdings_clients_company_idx on public.holdings_clients (company_id, name);

create or replace trigger trg_holdings_clients_company_id
  before insert on public.holdings_clients
  for each row execute function set_company_id_on_insert();

-- ── Trailers ──────────────────────────────────────────────────

create table if not exists public.holdings_trailers (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid references companies(id) on delete cascade,
  serial_no       text,                 -- "TRAILER SERIAL NO" (fleet number)
  tracker_serial  text,                 -- "TRACKER SERIAL NO"
  tracker_ref     text,                 -- "TRACKER REFERENCE NO" (SAV0094)
  license_reg     text,                 -- shared between trailers on purpose
  label           text,                 -- "TRAILER CLIENT" as written (CLIENT NAME 1)
  client_id       uuid references public.holdings_clients(id) on delete set null,
  status          text not null default 'deployed'
                  check (status in ('deployed', 'vacant', 'impound', 'workshop')),
  location        text,                 -- road / site ("40" = company property)
  trailer_type    text,                 -- Eyelid / Stretch / Chromadek
  trailer_size    text,                 -- 2m x 4m / 3m x 6m / 4m x 8m
  notes           text,
  sheet_row       integer,              -- row in the imported spreadsheet
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index if not exists holdings_trailers_company_idx on public.holdings_trailers (company_id);
create index if not exists holdings_trailers_client_idx  on public.holdings_trailers (client_id);

create or replace trigger trg_holdings_trailers_company_id
  before insert on public.holdings_trailers
  for each row execute function set_company_id_on_insert();

-- ── Inspections ───────────────────────────────────────────────

create table if not exists public.holdings_trailer_inspections (
  id               uuid primary key default gen_random_uuid(),
  company_id       uuid references companies(id) on delete cascade,
  trailer_id       uuid not null references public.holdings_trailers(id) on delete cascade,
  inspected_on     date,                -- null only for imported rows with an unreadable date
  -- { plate, disk, weights, hook, arrow_frame, tyres, axle, tracker } -> true / false
  present          jsonb not null default '{}'::jsonb,
  -- { frame, plate, disk, weights, hook, arrow_frame, tyres, rims, axle, paint }
  --   -> 'good' | 'fair' | 'poor' | 'na'
  condition        jsonb not null default '{}'::jsonb,
  issues_count     integer not null default 0,   -- missing items + poor ratings
  comment          text,
  -- Snapshot of where the trailer was when it was checked.
  label_at_check    text,
  location_at_check text,
  latitude         double precision,
  longitude        double precision,
  inspector_id     uuid references profiles(id) on delete set null,
  inspector_name   text,
  imported         boolean not null default false,
  created_at       timestamptz not null default now()
);

create index if not exists holdings_inspections_trailer_idx
  on public.holdings_trailer_inspections (trailer_id, inspected_on desc nulls last, created_at desc);
create index if not exists holdings_inspections_company_idx
  on public.holdings_trailer_inspections (company_id);

create or replace trigger trg_holdings_inspections_company_id
  before insert on public.holdings_trailer_inspections
  for each row execute function set_company_id_on_insert();

-- Stamp who / when / where and count the issues, so the app can't fake them.
create or replace function public.holdings_inspection_stamp()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_trailer holdings_trailers%rowtype;
  v_name    text;
begin
  select * into v_trailer from holdings_trailers where id = new.trailer_id;
  if v_trailer.id is null then
    raise exception 'Trailer not found.';
  end if;
  if jsonb_typeof(new.present) <> 'object' or jsonb_typeof(new.condition) <> 'object' then
    raise exception 'The checklist is incomplete.';
  end if;

  -- A person using the app: stamp them and today. (Imports run without a
  -- signed-in person and keep the spreadsheet's name and date.)
  if auth.uid() is not null then
    select id, full_name into new.inspector_id, v_name from profiles where auth_user_id = auth.uid() limit 1;
    new.inspector_name := v_name;
    new.inspected_on   := current_date;
    new.imported       := false;
    new.label_at_check    := v_trailer.label;
    new.location_at_check := v_trailer.location;
  end if;

  new.issues_count :=
      (select count(*) from jsonb_each(new.present)   where value = 'false'::jsonb)
    + (select count(*) from jsonb_each(new.condition) where value = '"poor"'::jsonb);
  return new;
end;
$$;

create or replace trigger trg_holdings_inspection_stamp
  before insert on public.holdings_trailer_inspections
  for each row execute function public.holdings_inspection_stamp();

-- ── Moves / status history ────────────────────────────────────

create table if not exists public.holdings_trailer_events (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid references companies(id) on delete cascade,
  trailer_id    uuid not null references public.holdings_trailers(id) on delete cascade,
  kind          text not null,          -- 'moved' | 'status' | 'client' | 'created'
  from_label    text,
  to_label      text,
  from_location text,
  to_location   text,
  from_status   text,
  to_status     text,
  note          text,
  done_by       uuid references profiles(id) on delete set null,
  done_by_name  text,
  created_at    timestamptz not null default now()
);

create index if not exists holdings_trailer_events_trailer_idx
  on public.holdings_trailer_events (trailer_id, created_at desc);

-- Drivers may only move a trailer (client / label / site / status);
-- everything else on a trailer is admin-only. Changes are logged.
create or replace function public.holdings_trailer_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me   uuid;
  v_name text;
begin
  new.updated_at := now();

  if auth.uid() is not null and coalesce(get_my_role(), '') <> 'admin' then
    if new.serial_no      is distinct from old.serial_no
    or new.tracker_serial is distinct from old.tracker_serial
    or new.tracker_ref    is distinct from old.tracker_ref
    or new.license_reg    is distinct from old.license_reg
    or new.trailer_type   is distinct from old.trailer_type
    or new.trailer_size   is distinct from old.trailer_size
    or new.is_active      is distinct from old.is_active
    or new.company_id     is distinct from old.company_id
    or new.sheet_row      is distinct from old.sheet_row
    or new.notes          is distinct from old.notes then
      raise exception 'Only a manager can change a trailer''s details.' using errcode = '42501';
    end if;
  end if;

  if new.label     is distinct from old.label
  or new.client_id is distinct from old.client_id
  or new.location  is distinct from old.location
  or new.status    is distinct from old.status then
    select id, full_name into v_me, v_name from profiles where auth_user_id = auth.uid() limit 1;
    insert into holdings_trailer_events
      (company_id, trailer_id, kind, from_label, to_label, from_location, to_location,
       from_status, to_status, done_by, done_by_name)
    values
      (new.company_id, new.id,
       case when new.location is distinct from old.location then 'moved'
            when new.status   is distinct from old.status   then 'status'
            else 'client' end,
       old.label, new.label, old.location, new.location, old.status, new.status, v_me, v_name);
  end if;

  return new;
end;
$$;

create or replace trigger trg_holdings_trailer_guard
  before update on public.holdings_trailers
  for each row execute function public.holdings_trailer_guard();

create or replace function public.holdings_client_touch()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create or replace trigger trg_holdings_client_touch
  before update on public.holdings_clients
  for each row execute function public.holdings_client_touch();

-- ── Overview: each trailer with its client and latest inspection ──

create or replace view public.holdings_trailer_overview
with (security_invoker = true) as
select
  t.*,
  c.name    as client_name,
  c.insured as client_insured,
  li.id            as last_inspection_id,
  li.inspected_on  as last_inspected_on,
  li.inspector_name as last_inspector_name,
  li.issues_count  as last_issues_count,
  li.present       as last_present,
  li.condition     as last_condition,
  li.comment       as last_comment
from public.holdings_trailers t
left join public.holdings_clients c on c.id = t.client_id
left join lateral (
  select i.*
  from public.holdings_trailer_inspections i
  where i.trailer_id = t.id
  order by i.inspected_on desc nulls last, i.created_at desc
  limit 1
) li on true;

-- ── Row level security ────────────────────────────────────────

alter table public.holdings_clients             enable row level security;
alter table public.holdings_trailers            enable row level security;
alter table public.holdings_trailer_inspections enable row level security;
alter table public.holdings_trailer_events      enable row level security;

-- Clients
drop policy if exists holdings_clients_select on public.holdings_clients;
create policy holdings_clients_select on public.holdings_clients
  for select to authenticated
  using (company_id = get_my_company_id() and can_use_holdings());

drop policy if exists holdings_clients_admin_write on public.holdings_clients;
create policy holdings_clients_admin_write on public.holdings_clients
  for all to authenticated
  using (company_id = get_my_company_id() and get_my_role() = 'admin')
  with check (company_id = get_my_company_id() and get_my_role() = 'admin');

-- Trailers
drop policy if exists holdings_trailers_select on public.holdings_trailers;
create policy holdings_trailers_select on public.holdings_trailers
  for select to authenticated
  using (company_id = get_my_company_id() and can_use_holdings());

drop policy if exists holdings_trailers_insert on public.holdings_trailers;
create policy holdings_trailers_insert on public.holdings_trailers
  for insert to authenticated
  with check (company_id = get_my_company_id() and get_my_role() = 'admin');

-- Drivers may update (move); the guard trigger limits what they can change.
drop policy if exists holdings_trailers_update on public.holdings_trailers;
create policy holdings_trailers_update on public.holdings_trailers
  for update to authenticated
  using (company_id = get_my_company_id() and can_use_holdings())
  with check (company_id = get_my_company_id() and can_use_holdings());

drop policy if exists holdings_trailers_delete on public.holdings_trailers;
create policy holdings_trailers_delete on public.holdings_trailers
  for delete to authenticated
  using (company_id = get_my_company_id() and get_my_role() = 'admin');

-- Inspections: anyone on the Holdings side adds; nobody edits; admins delete.
drop policy if exists holdings_inspections_select on public.holdings_trailer_inspections;
create policy holdings_inspections_select on public.holdings_trailer_inspections
  for select to authenticated
  using (company_id = get_my_company_id() and can_use_holdings());

drop policy if exists holdings_inspections_insert on public.holdings_trailer_inspections;
create policy holdings_inspections_insert on public.holdings_trailer_inspections
  for insert to authenticated
  with check (company_id = get_my_company_id() and can_use_holdings());

drop policy if exists holdings_inspections_delete on public.holdings_trailer_inspections;
create policy holdings_inspections_delete on public.holdings_trailer_inspections
  for delete to authenticated
  using (company_id = get_my_company_id() and get_my_role() = 'admin');

-- Events: read only (written by the trailer trigger).
drop policy if exists holdings_events_select on public.holdings_trailer_events;
create policy holdings_events_select on public.holdings_trailer_events
  for select to authenticated
  using (company_id = get_my_company_id() and can_use_holdings());

grant select on public.holdings_trailer_overview to authenticated;
