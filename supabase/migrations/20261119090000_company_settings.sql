-- General Settings, 2026-11-19
--
-- One row of company-wide settings per company (the "theme options" behind
-- Settings › General Settings): letterhead details, header branding, colour
-- themes per role, which pages each role / person may open, quote / job /
-- invoice defaults and edit locks, list sizes and the technician app tabs.
--
-- The app keeps the full shape and the defaults (src/modules/settings/
-- settingsDefaults.js); the row only stores what an admin has saved, and
-- anything missing falls back to today's behaviour. So creating this table
-- changes nothing until someone presses Save.
--
-- Everyone in the company can READ the row (every screen needs it to draw the
-- menu, apply themes and lock edits). Only admins may write it. Every save is
-- copied into company_settings_history so a bad change can be rolled back from
-- the Backup & Reset tab.

create table if not exists public.company_settings (
  company_id uuid primary key references public.companies(id) on delete cascade,
  settings   jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);

alter table public.company_settings enable row level security;

drop policy if exists company_settings_select on public.company_settings;
create policy company_settings_select on public.company_settings
  for select to authenticated
  using (company_id = get_my_company_id());

drop policy if exists company_settings_insert_admin on public.company_settings;
create policy company_settings_insert_admin on public.company_settings
  for insert to authenticated
  with check (company_id = get_my_company_id() and get_my_role() = 'admin');

drop policy if exists company_settings_update_admin on public.company_settings;
create policy company_settings_update_admin on public.company_settings
  for update to authenticated
  using      (company_id = get_my_company_id() and get_my_role() = 'admin')
  with check (company_id = get_my_company_id() and get_my_role() = 'admin');

-- No delete rule: "Reset everything" saves an empty object instead, which
-- keeps the history trail.

revoke all on public.company_settings from anon;


create table if not exists public.company_settings_history (
  id         bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id) on delete cascade,
  settings   jsonb not null,
  changed_at timestamptz not null default now(),
  changed_by uuid references public.profiles(id) on delete set null
);

create index if not exists company_settings_history_company_idx
  on public.company_settings_history (company_id, changed_at desc);

alter table public.company_settings_history enable row level security;

drop policy if exists company_settings_history_select_admin on public.company_settings_history;
create policy company_settings_history_select_admin on public.company_settings_history
  for select to authenticated
  using (company_id = get_my_company_id() and get_my_role() = 'admin');

-- Rows are only ever written by the trigger below (security definer), never by
-- the app directly, so there is no insert/update/delete rule.
revoke all on public.company_settings_history from anon;


-- Stamp who saved and when, and refuse anything that is not a JSON object or
-- is unreasonably large (the whole thing is a few KB in practice).
create or replace function public.company_settings_stamp()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if jsonb_typeof(new.settings) is distinct from 'object' then
    raise exception 'Settings must be a JSON object';
  end if;
  if octet_length(new.settings::text) > 200000 then
    raise exception 'Settings are too large to save';
  end if;
  new.updated_at := now();
  new.updated_by := (select id from public.profiles where auth_user_id = auth.uid() limit 1);
  return new;
end;
$$;

drop trigger if exists company_settings_stamp on public.company_settings;
create trigger company_settings_stamp
  before insert or update on public.company_settings
  for each row execute function public.company_settings_stamp();


create or replace function public.company_settings_log()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.company_settings_history (company_id, settings, changed_by)
  values (new.company_id, new.settings, new.updated_by);

  -- Keep the last 100 saves per company.
  delete from public.company_settings_history h
   where h.company_id = new.company_id
     and h.id not in (
       select id from public.company_settings_history
        where company_id = new.company_id
        order by changed_at desc, id desc
        limit 100
     );
  return null;
end;
$$;

drop trigger if exists company_settings_log on public.company_settings;
create trigger company_settings_log
  after insert or update on public.company_settings
  for each row execute function public.company_settings_log();
