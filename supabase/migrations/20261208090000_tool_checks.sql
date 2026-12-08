-- ──────────────────────────────────────────────────────────────
-- TOOL & INVENTORY CHECKS (per vehicle)
--
-- The printed tool sheet (e.g. "Happy - new.xlsx") moves into the app.
--
--   vehicle_tool_items  the tools that belong in a vehicle, with how many
--                       of each are expected. Admins keep the list.
--
--   tool_checks         one row per check. An admin counts what is in the
--                       vehicle (actual stock, serial numbers, notes) and
--                       signs as "Checked by". The technician (normally the
--                       vehicle's driver) then signs the ANNEXURE — the
--                       Tool & Inventory Check Acknowledgement — with their
--                       own comments, on the admin's screen ("in_person")
--                       or later on their own phone ("own_phone").
--
-- The items and the annexure wording are frozen copies taken when the check
-- is saved, so editing the tool list later never rewrites a past check.
-- Nobody can edit a saved check. Admins may delete one only while the
-- technician hasn't signed it (to undo a mistake).
-- ──────────────────────────────────────────────────────────────

create table if not exists vehicle_tool_items (
  id             uuid primary key default gen_random_uuid(),
  company_id     uuid references companies(id) on delete cascade,
  vehicle_id     uuid not null references assets(id) on delete cascade,
  name           text not null check (length(trim(name)) > 0),
  expected_qty   integer not null default 1 check (expected_qty >= 0),
  serial_number  text,
  sort_order     integer not null default 0,
  active         boolean not null default true,
  created_at     timestamptz not null default now()
);

create index if not exists vehicle_tool_items_vehicle_idx on vehicle_tool_items (vehicle_id, sort_order);

create or replace trigger trg_vehicle_tool_items_company_id
  before insert on vehicle_tool_items
  for each row execute function set_company_id_on_insert();

alter table vehicle_tool_items enable row level security;

drop policy if exists "vehicle_tool_items_admin_all" on vehicle_tool_items;
create policy "vehicle_tool_items_admin_all"
  on vehicle_tool_items for all
  using (company_id = get_my_company_id() and get_my_role() = 'admin')
  with check (company_id = get_my_company_id() and get_my_role() = 'admin');

-- ── The checks ───────────────────────────────────────────────

create table if not exists tool_checks (
  id                       uuid primary key default gen_random_uuid(),
  company_id               uuid references companies(id) on delete cascade,
  -- restrict: a vehicle with checks is deactivated, never deleted.
  vehicle_id               uuid not null references assets(id) on delete restrict,
  check_date               date not null default current_date,
  -- [{ key, name, expected, actual, serial, note }]
  items                    jsonb not null,
  items_count              integer not null default 0,
  missing_count            integer not null default 0,   -- items with actual < expected
  missing_units            integer not null default 0,   -- total pieces short
  vehicle_registration     text,
  vehicle_code             text,
  technician_id            uuid references profiles(id) on delete set null,
  technician_name          text,
  checked_by               uuid references profiles(id) on delete set null,
  checked_by_name          text,
  admin_signature          text not null,
  admin_signed_at          timestamptz not null default now(),
  annexure_text            text not null,
  technician_comments      text,
  technician_signature     text,
  technician_signed_at     timestamptz,
  technician_signed_where  text check (technician_signed_where in ('in_person', 'own_phone')),
  created_at               timestamptz not null default now()
);

create index if not exists tool_checks_vehicle_idx    on tool_checks (vehicle_id, check_date desc);
create index if not exists tool_checks_technician_idx on tool_checks (technician_id);
create index if not exists tool_checks_company_idx    on tool_checks (company_id);

create or replace trigger trg_tool_checks_company_id
  before insert on tool_checks
  for each row execute function set_company_id_on_insert();

-- ── Stamp who, when and the totals on save ───────────────────

create or replace function tool_checks_stamp()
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
    raise exception 'The tool list is empty.';
  end if;
  if exists (select 1 from jsonb_array_elements(new.items) i
              where jsonb_typeof(i->'actual') <> 'number' or jsonb_typeof(i->'expected') <> 'number') then
    raise exception 'Every tool needs its expected and actual count.';
  end if;
  if coalesce(new.admin_signature, '') not like 'data:image/png;base64,%' then
    raise exception 'The person doing the check must sign it.';
  end if;
  if length(trim(coalesce(new.annexure_text, ''))) = 0 then
    raise exception 'The annexure wording is missing.';
  end if;
  if new.technician_id is null then
    raise exception 'Choose the technician who signs the annexure.';
  end if;

  new.checked_by           := coalesce(get_my_profile_id(), new.checked_by);
  new.checked_by_name      := coalesce((select full_name from profiles where id = new.checked_by), new.checked_by_name);
  new.admin_signed_at      := now();
  new.created_at           := now();
  new.vehicle_registration := v_vehicle.registration;
  new.vehicle_code         := v_vehicle.vehicle_code;
  new.technician_name      := (select full_name from profiles where id = new.technician_id);
  new.items_count          := jsonb_array_length(new.items);
  new.missing_count        := (select count(*) from jsonb_array_elements(new.items) i
                                where (i->>'actual')::numeric < (i->>'expected')::numeric);
  new.missing_units        := (select coalesce(sum(greatest(0, (i->>'expected')::numeric - (i->>'actual')::numeric)), 0)
                                from jsonb_array_elements(new.items) i);

  -- The technician always signs afterwards, through sign_tool_check().
  new.technician_comments     := null;
  new.technician_signature    := null;
  new.technician_signed_at    := null;
  new.technician_signed_where := null;
  return new;
end;
$$;

create or replace trigger trg_tool_checks_stamp
  before insert on tool_checks
  for each row execute function tool_checks_stamp();

-- ── Row level security ───────────────────────────────────────

alter table tool_checks enable row level security;

-- Admins see every check; a technician sees the checks they must sign.
drop policy if exists "tool_checks_select" on tool_checks;
create policy "tool_checks_select"
  on tool_checks for select
  using (
    company_id = get_my_company_id()
    and (get_my_role() = 'admin' or technician_id = get_my_profile_id())
  );

drop policy if exists "tool_checks_admin_insert" on tool_checks;
create policy "tool_checks_admin_insert"
  on tool_checks for insert
  with check (company_id = get_my_company_id() and get_my_role() = 'admin');

-- Only to undo a mistake: once the technician has signed, it stays.
drop policy if exists "tool_checks_admin_delete" on tool_checks;
create policy "tool_checks_admin_delete"
  on tool_checks for delete
  using (company_id = get_my_company_id() and get_my_role() = 'admin' and technician_signature is null);

-- No update policy: a saved check is never edited.
revoke update on tool_checks from anon, authenticated;

-- ── The technician signs the annexure ────────────────────────

create or replace function sign_tool_check(p_check_id uuid, p_signature text, p_comments text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me    profiles%rowtype;
  v_check tool_checks%rowtype;
begin
  select * into v_me from profiles where auth_user_id = auth.uid() and is_active limit 1;
  if v_me.id is null then raise exception 'You are not signed in.'; end if;

  select * into v_check from tool_checks where id = p_check_id for update;
  if v_check.id is null or v_check.company_id is distinct from v_me.company_id then
    raise exception 'Check not found.';
  end if;
  if v_check.technician_signature is not null then
    raise exception 'This annexure has already been signed.';
  end if;
  if v_check.technician_id <> v_me.id and v_me.role <> 'admin' then
    raise exception 'Only the technician can sign this annexure.';
  end if;
  if coalesce(p_signature, '') not like 'data:image/png;base64,%' then
    raise exception 'Draw a signature first.';
  end if;

  update tool_checks
     set technician_signature    = p_signature,
         technician_comments     = nullif(trim(coalesce(p_comments, '')), ''),
         technician_signed_at    = now(),
         technician_signed_where = case when v_check.technician_id = v_me.id then 'own_phone' else 'in_person' end
   where id = p_check_id;
end;
$$;

revoke all on function sign_tool_check(uuid, text, text) from public, anon;
grant execute on function sign_tool_check(uuid, text, text) to authenticated;

-- ── Happy's tool list (from "Happy - new.xlsx") on NF 21 DL - GP ─

do $$
declare
  v_vehicle assets%rowtype;
  v_items   text[][] := array[
    ['Festool', '1'], ['Circular saw', '1'], ['Spanner set', '1'], ['Hole saw', '1'],
    ['Gas plier', '1'], ['Files', '2'], ['Wood chisel', '2'], ['Carpenter hammer', '1'],
    ['Carpenter hand saw', '1'], ['Makita SDS', '1'], ['Electric drill', '1'], ['Ingco cordless drill', '2'],
    ['Allen keys', '1'], ['10m measuring tape', '1'], ['Spirit level', '1'], ['Silicone gun', '1'],
    ['Square', '1'], ['Adjustable square', '1'], ['Stanley knife', '3'], ['Screwdriver set', '1'],
    ['Laser level', '1'], ['Building line', '1'], ['Scrapers', '2'], ['Knee caps', '1'],
    ['Broom', '1'], ['Stock roller', '1'], ['Block brush', '1'], ['Pop rivet gun', '1'],
    ['Step ladder', '1'], ['Ingco jigsaw', '1'], ['Ingco planer', '1'], ['Extension cord', '1'],
    ['Long nose plier', '1'], ['Cold chisel', '1'], ['Laser measure', '1'], ['Pipe / wall detector', '1'],
    ['Angle grinder', '1'], ['Tin snips', '1'], ['Plier', '1'], ['Tripod', '1'],
    ['Table saw', '1'], ['Nail gun', '1'], ['Laminate cutter', '1'], ['Wire brush', '1'],
    ['Straight edge 2.5 m', '1']
  ];
  i int;
begin
  select * into v_vehicle from assets
   where asset_group = 'vehicle' and upper(replace(registration, ' ', '')) = 'NF21DL-GP'
   limit 1;
  if v_vehicle.id is null then return; end if;
  if exists (select 1 from vehicle_tool_items where vehicle_id = v_vehicle.id) then return; end if;
  for i in 1 .. array_length(v_items, 1) loop
    insert into vehicle_tool_items (company_id, vehicle_id, name, expected_qty, sort_order)
    values (v_vehicle.company_id, v_vehicle.id, v_items[i][1], v_items[i][2]::int, i * 10);
  end loop;
end;
$$;

-- ──────────────────────────────────────────────────────────────
-- DONE.
-- ──────────────────────────────────────────────────────────────
