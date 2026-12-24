-- ──────────────────────────────────────────────────────────────
-- TIME PLANNER: TASKS AND TIME OFF
--
-- The planner could only hold job appointments. Right-clicking it can now
-- also add a task (something to do that isn't a job) or time off, each for
-- one person. Time off may run over several days. Plumbing admins manage
-- them; everyone else can only read their own (My Schedule).
-- ──────────────────────────────────────────────────────────────

create table if not exists public.planner_entries (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid references public.companies(id) on delete cascade,
  kind        text not null check (kind in ('task', 'time_off')),
  profile_id  uuid not null references public.profiles(id) on delete cascade,
  title       text not null check (length(trim(title)) between 1 and 200),
  notes       text,
  start_at    timestamptz not null,
  end_at      timestamptz not null,
  is_done     boolean not null default false,
  created_by  uuid default get_my_profile_id() references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  check (end_at > start_at)
);

create index if not exists planner_entries_company_time
  on public.planner_entries (company_id, start_at, end_at);
create index if not exists planner_entries_profile
  on public.planner_entries (profile_id, end_at);

create or replace trigger trg_planner_entries_company_id
  before insert on public.planner_entries
  for each row execute function set_company_id_on_insert();

alter table public.planner_entries enable row level security;

drop policy if exists planner_entries_select on public.planner_entries;
create policy planner_entries_select on public.planner_entries
  for select to authenticated
  using (company_id = get_my_company_id() and (ss_is_admin() or profile_id = get_my_profile_id()));

-- ss_is_admin() = an active Plumbing admin (from the SavvySage migration).
drop policy if exists planner_entries_admin_write on public.planner_entries;
create policy planner_entries_admin_write on public.planner_entries
  for all to authenticated
  using (company_id = get_my_company_id() and ss_is_admin())
  with check (
    company_id = get_my_company_id() and ss_is_admin()
    and exists (select 1 from public.profiles p where p.id = profile_id and p.company_id = get_my_company_id())
  );
