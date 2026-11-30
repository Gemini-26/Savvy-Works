-- Credential Vault, 2026-11-30
--
-- A locked page (Users › Credential Vault) that keeps the login details of
-- former team members who were turned into app users: their username, login
-- email and the password the admin gave them.
--
--   * Only admins can open it, and only after typing their OWN password again.
--     The password check, every read and every write happen in the
--     `credential-vault` edge function. None of these tables can be read or
--     written by the browser at all (RLS on, no policies, grants revoked), so
--     the page cannot be bypassed by calling the database directly.
--   * Passwords are stored encrypted (AES-256-GCM). The key lives only in the
--     edge function secret CREDENTIAL_VAULT_KEY, never in the database, so a
--     database export or the SQL editor shows only scrambled text.
--   * Every opening, failed password, password reveal, change, request and
--     decision is written to credential_vault_access_log, which nobody can
--     edit or delete from the app.
--   * Changes are reserved for "IT admins" (credential_vault_it_admins). Any
--     other admin sends a change request that an IT admin approves or rejects.
--
-- Needs 20261130090000_former_team_member_link.sql (profiles.former_team_member_id).

-- ── IT admins: who may change the vault and decide requests ─────────────────
create table if not exists public.credential_vault_it_admins (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  added_at   timestamptz not null default now()
);

-- ── The saved logins ────────────────────────────────────────────────────────
create table if not exists public.credential_vault_entries (
  id                    uuid primary key default gen_random_uuid(),
  company_id            uuid not null references public.companies(id) on delete cascade,
  profile_id            uuid references public.profiles(id) on delete set null,
  former_team_member_id uuid references public.team_members(id) on delete set null,
  full_name             text not null,
  username              text,
  email                 text,
  -- "v1:<iv>:<ciphertext>" (base64), AES-256-GCM, bound to this row's id.
  -- Null = no password on record (e.g. "set it later" at conversion, or a
  -- person converted before the vault existed).
  password_cipher       text,
  password_set_at       timestamptz,
  notes                 text,
  created_at            timestamptz not null default now(),
  created_by            uuid references public.profiles(id) on delete set null,
  updated_at            timestamptz not null default now(),
  updated_by            uuid references public.profiles(id) on delete set null
);

create unique index if not exists credential_vault_entries_profile_key
  on public.credential_vault_entries (profile_id) where profile_id is not null;
create index if not exists credential_vault_entries_company_idx
  on public.credential_vault_entries (company_id);

-- ── Change requests from admins who are not IT ──────────────────────────────
create table if not exists public.credential_vault_change_requests (
  id                       uuid primary key default gen_random_uuid(),
  company_id               uuid not null references public.companies(id) on delete cascade,
  entry_id                 uuid not null references public.credential_vault_entries(id) on delete cascade,
  requested_by             uuid references public.profiles(id) on delete set null,
  requested_at             timestamptz not null default now(),
  reason                   text not null,
  proposed_username        text,
  proposed_email           text,
  -- Encrypted like the vault, bound to this request's id.
  proposed_password_cipher text,
  status                   text not null default 'pending'
                           check (status in ('pending', 'approved', 'rejected')),
  resolved_by              uuid references public.profiles(id) on delete set null,
  resolved_at              timestamptz,
  resolution_note          text
);

create index if not exists credential_vault_change_requests_company_status_idx
  on public.credential_vault_change_requests (company_id, status, requested_at desc);

-- ── Access log (append-only from the app's point of view) ───────────────────
create table if not exists public.credential_vault_access_log (
  id          bigint generated always as identity primary key,
  company_id  uuid not null references public.companies(id) on delete cascade,
  -- profile_id / entry_id are plain ids, not foreign keys: an "on delete set
  -- null" would have to UPDATE this log, which the trigger below forbids.
  profile_id  uuid,
  actor_name  text,            -- snapshot, survives a renamed/removed profile
  event       text not null check (event in (
                'viewed', 'wrong_password', 'locked_out', 'password_revealed',
                'entry_updated', 'entry_added', 'password_changed_elsewhere',
                'request_sent', 'request_approved', 'request_rejected')),
  entry_id    uuid,
  entry_name  text,           -- snapshot of whose login it was about
  detail      text,
  user_agent  text,
  created_at  timestamptz not null default now()
);

create index if not exists credential_vault_access_log_company_idx
  on public.credential_vault_access_log (company_id, created_at desc);
create index if not exists credential_vault_access_log_profile_event_idx
  on public.credential_vault_access_log (profile_id, event, created_at desc);

-- ── Unlock sessions (10 minutes after a correct password) ────────────────────
create table if not exists public.credential_vault_sessions (
  token_hash  text primary key,       -- sha-256 of the token; the token itself is never stored
  profile_id  uuid not null references public.profiles(id) on delete cascade,
  company_id  uuid not null references public.companies(id) on delete cascade,
  expires_at  timestamptz not null,
  created_at  timestamptz not null default now()
);

create index if not exists credential_vault_sessions_expires_idx
  on public.credential_vault_sessions (expires_at);

-- ── Lock every table away from the browser ──────────────────────────────────
-- RLS on with no policies = nothing for anon/authenticated. Grants revoked as
-- a second wall. Only the service role (the edge function) gets through.
alter table public.credential_vault_it_admins       enable row level security;
alter table public.credential_vault_entries         enable row level security;
alter table public.credential_vault_change_requests enable row level security;
alter table public.credential_vault_access_log      enable row level security;
alter table public.credential_vault_sessions        enable row level security;

alter table public.credential_vault_it_admins       force row level security;
alter table public.credential_vault_entries         force row level security;
alter table public.credential_vault_change_requests force row level security;
alter table public.credential_vault_access_log      force row level security;
alter table public.credential_vault_sessions        force row level security;

revoke all on public.credential_vault_it_admins       from anon, authenticated, public;
revoke all on public.credential_vault_entries         from anon, authenticated, public;
revoke all on public.credential_vault_change_requests from anon, authenticated, public;
revoke all on public.credential_vault_access_log      from anon, authenticated, public;
revoke all on public.credential_vault_sessions        from anon, authenticated, public;

grant all on public.credential_vault_it_admins       to service_role;
grant all on public.credential_vault_entries         to service_role;
grant all on public.credential_vault_change_requests to service_role;
grant all on public.credential_vault_access_log      to service_role;
grant all on public.credential_vault_sessions        to service_role;
grant usage, select on sequence public.credential_vault_access_log_id_seq to service_role;

-- The log cannot be rewritten, even with the service key. (Rows only go when
-- the whole company is deleted.)
create or replace function public.credential_vault_log_is_append_only()
returns trigger
language plpgsql
as $$
begin
  raise exception 'The Credential Vault access log cannot be changed or deleted.'
    using errcode = '42501';
end;
$$;

drop trigger if exists credential_vault_access_log_no_update on public.credential_vault_access_log;
create trigger credential_vault_access_log_no_update
  before update on public.credential_vault_access_log
  for each row execute function public.credential_vault_log_is_append_only();

-- ── Seed: the first IT admin is the "Admin@IT" profile ──────────────────────
insert into public.credential_vault_it_admins (profile_id, company_id)
select p.id, p.company_id
  from public.profiles p
 where p.id = '418a5eef-94dc-452c-9e93-7cbd5a826b2a'
   and p.company_id is not null
on conflict (profile_id) do nothing;

-- ── Seed: one entry per person already converted from a team member ─────────
-- No password is on record for them: the login system only keeps a one-way
-- hash, so the password typed at conversion cannot be recovered. IT fills it
-- in (and can reset the real login at the same time).
insert into public.credential_vault_entries (company_id, profile_id, former_team_member_id, full_name, username, email, notes)
select p.company_id, p.id, p.former_team_member_id, p.full_name, p.email, p.email,
       'Converted before the Credential Vault existed — password not on record.'
  from public.profiles p
 where p.former_team_member_id is not null
   and p.company_id is not null
on conflict do nothing;

-- ── Self-check ──────────────────────────────────────────────────────────────
do $$
declare
  t text;
begin
  foreach t in array array['credential_vault_it_admins', 'credential_vault_entries',
                           'credential_vault_change_requests', 'credential_vault_access_log',
                           'credential_vault_sessions']
  loop
    if not (select relrowsecurity from pg_class where oid = ('public.' || t)::regclass) then
      raise exception 'RLS is off on %', t;
    end if;
    if exists (select 1 from pg_policies where schemaname = 'public' and tablename = t) then
      raise exception '% must have no policies (edge function only)', t;
    end if;
    if has_table_privilege('authenticated', 'public.' || t, 'select')
    or has_table_privilege('anon', 'public.' || t, 'select') then
      raise exception '% is still readable by the browser', t;
    end if;
  end loop;
end;
$$;
