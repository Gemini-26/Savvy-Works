-- Savvy Holdings: the weekly trailer checklist, edited by the Holdings Admin.
--
-- Until now the questions were fixed in the app (src/modules/holdings/fleet.js).
-- Each item can be asked in "Is it there?" (Yes / No), in "What condition is
-- it in?" (Good / Fair / Poor / N/A), or both. A saved check stores answers
-- by the item's key (holdings_trailer_inspections.present / .condition), so:
--   * an item's key never changes, even when it is renamed;
--   * items are hidden, never deleted, so old checks still show their labels.
-- Seeded with the current list for every company that has Holdings trailers.

create table if not exists public.holdings_checklist_items (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid references companies(id) on delete cascade,
  key             text not null,
  label           text not null check (length(trim(label)) between 1 and 60),
  asks_present    boolean not null default true,
  asks_condition  boolean not null default true,
  sort_order      integer not null default 0,
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (asks_present or asks_condition)
);

create unique index if not exists holdings_checklist_items_key
  on public.holdings_checklist_items (company_id, key);

create or replace trigger trg_holdings_checklist_company_id
  before insert on public.holdings_checklist_items
  for each row execute function set_company_id_on_insert();

-- New item: make its key from the label ("Data plate" -> data_plate, and
-- data_plate_2 if that is taken) and put it at the end of the list.
-- Rename: the key stays.
create or replace function public.holdings_checklist_stamp()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_base text;
  v_key  text;
  v_n    integer := 1;
begin
  new.label := regexp_replace(trim(new.label), '\s+', ' ', 'g');
  if tg_op = 'INSERT' then
    v_base := coalesce(nullif(trim(both '_' from lower(regexp_replace(coalesce(nullif(new.key, ''), new.label), '[^a-zA-Z0-9]+', '_', 'g'))), ''), 'item');
    v_key := v_base;
    while exists (select 1 from holdings_checklist_items where company_id = new.company_id and key = v_key) loop
      v_n := v_n + 1;
      v_key := v_base || '_' || v_n;
    end loop;
    new.key := v_key;
    if coalesce(new.sort_order, 0) = 0 then
      select coalesce(max(sort_order), 0) + 10 into new.sort_order
      from holdings_checklist_items where company_id = new.company_id;
    end if;
  else
    new.key := old.key;
    new.company_id := old.company_id;
    new.updated_at := now();
  end if;
  return new;
end;
$$;

-- Runs after the company id is set (trigger names sort alphabetically).
create or replace trigger trg_holdings_checklist_stamp
  before insert or update on public.holdings_checklist_items
  for each row execute function public.holdings_checklist_stamp();

alter table public.holdings_checklist_items enable row level security;

drop policy if exists holdings_checklist_select on public.holdings_checklist_items;
create policy holdings_checklist_select on public.holdings_checklist_items
  for select to authenticated
  using (company_id = get_my_company_id() and can_use_holdings());

drop policy if exists holdings_checklist_admin_insert on public.holdings_checklist_items;
create policy holdings_checklist_admin_insert on public.holdings_checklist_items
  for insert to authenticated
  with check (company_id = get_my_company_id() and get_my_role() = 'admin' and can_use_holdings());

drop policy if exists holdings_checklist_admin_update on public.holdings_checklist_items;
create policy holdings_checklist_admin_update on public.holdings_checklist_items
  for update to authenticated
  using (company_id = get_my_company_id() and get_my_role() = 'admin' and can_use_holdings())
  with check (company_id = get_my_company_id() and get_my_role() = 'admin' and can_use_holdings());

-- No delete policy: hide an item instead.

-- The list as it was in the app, for every company with Holdings trailers.
insert into public.holdings_checklist_items (company_id, key, label, asks_present, asks_condition, sort_order)
select c.company_id, v.key, v.label, v.p, v.c, v.ord
from (select distinct company_id from public.holdings_trailers where company_id is not null) c
cross join (values
  ('frame',       'Trailer frame', false, true,  10),
  ('plate',       'Licence plate', true,  true,  20),
  ('disk',        'Licence disc',  true,  true,  30),
  ('weights',     'Weights',       true,  true,  40),
  ('hook',        'Hook',          true,  true,  50),
  ('arrow_frame', 'Arrow frame',   true,  true,  60),
  ('tyres',       'Tyres',         true,  true,  70),
  ('rims',        'Rims',          false, true,  80),
  ('axle',        'Axle',          true,  true,  90),
  ('tracker',     'Tracker',       true,  false, 100),
  ('paint',       'Paint',         false, true,  110)
) as v(key, label, p, c, ord)
on conflict (company_id, key) do nothing;
