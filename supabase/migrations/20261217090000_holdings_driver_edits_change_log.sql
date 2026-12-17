-- Savvy Holdings: drivers edit trailer + client details, "Moved from / to",
-- and a change log the Holdings Admin reviews.
--
--   * Drivers may now change a trailer's numbers, type, size and notes, and a
--     client's name and contact details. Retiring a trailer, hiding a client
--     and a client's insurance stay admin-only.
--   * Every detail change (by anyone signed in) is written to
--     holdings_change_log: who, when, and each field's old -> new value.
--     Changes made by someone who is not an admin are flagged needs_review
--     until an admin marks them seen (holdings_mark_changes_seen).
--   * holdings_move_trailer(): the driver says where the trailer was moved
--     FROM and TO. The move history keeps the "from" they typed, and notes
--     when it differs from what the register said.

-- ── The change log ────────────────────────────────────────────

create table if not exists public.holdings_change_log (
  id                uuid primary key default gen_random_uuid(),
  company_id        uuid references companies(id) on delete cascade,
  entity            text not null check (entity in ('trailer', 'client')),
  trailer_id        uuid references public.holdings_trailers(id) on delete cascade,
  client_id         uuid references public.holdings_clients(id) on delete cascade,
  entity_name       text,                 -- trailer / client name at the time
  -- [{ "field": "phone", "from": "011 ...", "to": "082 ..." }, ...]
  changes           jsonb not null default '[]'::jsonb,
  done_by           uuid references profiles(id) on delete set null,
  done_by_name      text,
  done_by_role      text,
  needs_review      boolean not null default false,
  reviewed_by       uuid references profiles(id) on delete set null,
  reviewed_by_name  text,
  reviewed_at       timestamptz,
  created_at        timestamptz not null default now()
);

create index if not exists holdings_change_log_company_idx
  on public.holdings_change_log (company_id, created_at desc);
create index if not exists holdings_change_log_review_idx
  on public.holdings_change_log (company_id) where needs_review and reviewed_at is null;
create index if not exists holdings_change_log_trailer_idx
  on public.holdings_change_log (trailer_id, created_at desc);
create index if not exists holdings_change_log_client_idx
  on public.holdings_change_log (client_id, created_at desc);

alter table public.holdings_change_log enable row level security;

-- Read: everyone on the Holdings side. Written only by the triggers below;
-- reviewed only through holdings_mark_changes_seen().
drop policy if exists holdings_change_log_select on public.holdings_change_log;
create policy holdings_change_log_select on public.holdings_change_log
  for select to authenticated
  using (company_id = get_my_company_id() and can_use_holdings());

-- Which of these fields differ between two rows, as [{field, from, to}].
create or replace function public.holdings_diff(p_old jsonb, p_new jsonb, p_fields text[])
returns jsonb
language sql
immutable
as $$
  select coalesce(
    jsonb_agg(jsonb_build_object('field', u.f, 'from', p_old -> u.f, 'to', p_new -> u.f) order by u.ord),
    '[]'::jsonb)
  from unnest(p_fields) with ordinality as u(f, ord)
  where (p_old -> u.f) is distinct from (p_new -> u.f);
$$;

-- Write one change-log row for the signed-in person (no-op for imports,
-- which run without anyone signed in, and when nothing changed).
create or replace function public.holdings_log_change(
  p_company uuid, p_entity text, p_trailer uuid, p_client uuid, p_name text, p_changes jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me   uuid;
  v_name text;
  v_role text;
begin
  if auth.uid() is null or p_changes is null or jsonb_array_length(p_changes) = 0 then
    return;
  end if;
  select id, full_name, role into v_me, v_name, v_role from profiles where auth_user_id = auth.uid() limit 1;
  insert into holdings_change_log
    (company_id, entity, trailer_id, client_id, entity_name, changes,
     done_by, done_by_name, done_by_role, needs_review)
  values
    (p_company, p_entity, p_trailer, p_client, p_name, p_changes,
     v_me, v_name, v_role, coalesce(v_role, '') <> 'admin');
end;
$$;

revoke all on function public.holdings_log_change(uuid, text, uuid, uuid, text, jsonb) from public, anon, authenticated;

-- ── Trailers: drivers edit details; detail changes are logged ──

create or replace function public.holdings_trailer_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me    uuid;
  v_name  text;
  v_from  text := nullif(trim(coalesce(current_setting('holdings.moved_from', true), '')), '');
  v_note  text;
begin
  new.updated_at := now();

  -- Drivers may change everything a manager can, except retiring a trailer
  -- and the bookkeeping columns.
  if auth.uid() is not null and coalesce(get_my_role(), '') <> 'admin' then
    if new.is_active  is distinct from old.is_active
    or new.company_id is distinct from old.company_id
    or new.sheet_row  is distinct from old.sheet_row then
      raise exception 'Only a manager can retire a trailer.' using errcode = '42501';
    end if;
  end if;

  -- Moves / status / client: the move history (as before), now with the
  -- "moved from" the driver typed.
  if new.label     is distinct from old.label
  or new.client_id is distinct from old.client_id
  or new.location  is distinct from old.location
  or new.status    is distinct from old.status
  or (v_from is not null and upper(v_from) is distinct from upper(coalesce(old.location, ''))) then
    select id, full_name into v_me, v_name from profiles where auth_user_id = auth.uid() limit 1;
    if v_from is not null and upper(v_from) is distinct from upper(coalesce(old.location, '')) then
      v_note := 'The register had it at ' || coalesce(nullif(old.location, ''), 'no location') || '.';
    end if;
    insert into holdings_trailer_events
      (company_id, trailer_id, kind, from_label, to_label, from_location, to_location,
       from_status, to_status, note, done_by, done_by_name)
    values
      (new.company_id, new.id,
       case when new.location is distinct from old.location or v_from is not null then 'moved'
            when new.status   is distinct from old.status   then 'status'
            else 'client' end,
       old.label, new.label, coalesce(v_from, old.location), new.location, old.status, new.status,
       v_note, v_me, v_name);
  end if;

  -- Detail changes: the change log.
  perform holdings_log_change(
    new.company_id, 'trailer', new.id, null,
    coalesce(nullif(new.label, ''), nullif(old.label, ''), '#' || coalesce(new.serial_no, old.serial_no, '?')),
    holdings_diff(to_jsonb(old), to_jsonb(new),
      array['serial_no', 'tracker_ref', 'tracker_serial', 'license_reg',
            'trailer_type', 'trailer_size', 'notes', 'is_active']));

  return new;
end;
$$;

-- Move a trailer, saying where it was moved from. Runs as the caller, so the
-- usual rules (RLS + the guard above) still apply.
create or replace function public.holdings_move_trailer(
  p_trailer_id uuid, p_status text, p_client_id uuid, p_label text, p_from text, p_to text)
returns void
language plpgsql
set search_path = public
as $$
begin
  if nullif(trim(coalesce(p_to, '')), '') is null then
    raise exception 'Say where the trailer was moved to.' using errcode = '22023';
  end if;
  perform set_config('holdings.moved_from', coalesce(trim(p_from), ''), true);
  update holdings_trailers
     set status    = coalesce(p_status, status),
         client_id = p_client_id,
         label     = nullif(trim(coalesce(p_label, '')), ''),
         location  = trim(p_to)
   where id = p_trailer_id;
  if not found then
    raise exception 'Nothing was saved. You may not be allowed to move this trailer.' using errcode = '42501';
  end if;
  perform set_config('holdings.moved_from', '', true);
end;
$$;

revoke all on function public.holdings_move_trailer(uuid, text, uuid, text, text, text) from public, anon;
grant execute on function public.holdings_move_trailer(uuid, text, uuid, text, text, text) to authenticated;

-- ── Clients: drivers edit name + contact details; all logged ──

drop policy if exists holdings_clients_holdings_update on public.holdings_clients;
create policy holdings_clients_holdings_update on public.holdings_clients
  for update to authenticated
  using (company_id = get_my_company_id() and can_use_holdings())
  with check (company_id = get_my_company_id() and can_use_holdings());

create or replace function public.holdings_client_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and coalesce(get_my_role(), '') <> 'admin' then
    if new.insured    is distinct from old.insured
    or new.company_id is distinct from old.company_id
    -- Hiding a client is admin-only; bringing one back (a driver typing a
    -- hidden client's name on a trailer) is fine.
    or (old.is_active and not new.is_active) then
      raise exception 'Only a manager can change a client''s insurance or hide a client.' using errcode = '42501';
    end if;
  end if;

  perform holdings_log_change(
    new.company_id, 'client', null, new.id, coalesce(nullif(new.name, ''), old.name),
    holdings_diff(to_jsonb(old), to_jsonb(new),
      array['name', 'insured', 'contact_name', 'phone', 'email', 'notes', 'is_active']));
  return new;
end;
$$;

create or replace trigger trg_holdings_client_guard
  before update on public.holdings_clients
  for each row execute function public.holdings_client_guard();

-- ── Admin: mark driver changes as seen ────────────────────────

-- p_ids null = every change still waiting. Returns how many were marked.
create or replace function public.holdings_mark_changes_seen(p_ids uuid[] default null)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me   uuid;
  v_name text;
  v_n    integer;
begin
  if coalesce(get_my_role(), '') <> 'admin' or not can_use_holdings() then
    raise exception 'Only a manager can mark changes as seen.' using errcode = '42501';
  end if;
  select id, full_name into v_me, v_name from profiles where auth_user_id = auth.uid() limit 1;
  update holdings_change_log
     set reviewed_by = v_me, reviewed_by_name = v_name, reviewed_at = now()
   where company_id = get_my_company_id()
     and needs_review and reviewed_at is null
     and (p_ids is null or id = any(p_ids));
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

revoke all on function public.holdings_mark_changes_seen(uuid[]) from public, anon;
grant execute on function public.holdings_mark_changes_seen(uuid[]) to authenticated;
