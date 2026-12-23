-- ──────────────────────────────────────────────────────────────
-- XERO — "Send to Xero"
--
-- Admins sign in to Xero once (Connect Xero) and then push invoices into it
-- from the invoice page, as drafts. All Xero calls run in the `xero` edge
-- function; the app's keys are function secrets (XERO_CLIENT_ID,
-- XERO_CLIENT_SECRET). The browser never sees them or the tokens.
--
--   xero_oauth_states    short-lived one-time "state" for one Connect click.
--   xero_oauth_tokens    one row per company: access token + rotating refresh
--                        token. As good as a password: RLS on, no policies.
--   xero_settings        which Xero organisation invoices go to, the sales
--                        account for the lines, and the 15% / 0% tax rates.
--   xero_customer_links  our customer ↔ Xero contact.
--   xero_invoice_links   our invoice ↔ Xero invoice.
--   xero_sync_log        every attempt, good or bad.
--
-- Both link tables are keyed per Xero organisation (tenant), so invoices tried
-- out on Xero's Demo Company can still be sent to the real one afterwards.
--
-- Only the edge functions (service role) write here. Admins may read the last
-- four; nobody can read the first two.
-- ──────────────────────────────────────────────────────────────

create table if not exists xero_oauth_states (
  state       text primary key,
  company_id  uuid not null references companies(id) on delete cascade,
  profile_id  uuid references profiles(id) on delete set null,
  created_at  timestamptz not null default now()
);

create table if not exists xero_oauth_tokens (
  company_id         uuid primary key references companies(id) on delete cascade,
  access_token       text not null,
  refresh_token      text not null,
  expires_at         timestamptz not null,
  connected_by       uuid references profiles(id) on delete set null,
  connected_by_name  text,
  connected_at       timestamptz not null default now(),
  refreshed_at       timestamptz
);

create table if not exists xero_settings (
  company_id         uuid primary key references companies(id) on delete cascade,
  tenant_id          uuid not null,
  tenant_name        text,
  is_demo            boolean not null default false,
  account_code       text,
  account_name       text,
  tax_standard_type  text,
  tax_standard_name  text,
  tax_zero_type      text,
  tax_zero_name      text,
  updated_at         timestamptz not null default now(),
  updated_by         uuid references profiles(id) on delete set null
);

create table if not exists xero_customer_links (
  customer_id      uuid not null references customers(id) on delete cascade,
  tenant_id        uuid not null,
  company_id       uuid not null references companies(id) on delete cascade,
  xero_contact_id  uuid not null,
  xero_name        text,
  how              text not null check (how in ('created', 'matched', 'manual')),
  linked_at        timestamptz not null default now(),
  linked_by        uuid references profiles(id) on delete set null,
  primary key (customer_id, tenant_id)
);

create index if not exists xero_customer_links_company_idx on xero_customer_links (company_id);

create table if not exists xero_invoice_links (
  invoice_id       uuid not null references invoices(id) on delete cascade,
  tenant_id        uuid not null,
  company_id       uuid not null references companies(id) on delete cascade,
  -- 'sending' while the function is talking to Xero, then 'sent'. A failed
  -- send deletes its row, so it can be tried again.
  status           text not null default 'sending' check (status in ('sending', 'sent')),
  xero_invoice_id  uuid,
  xero_number      text,
  xero_status      text,            -- DRAFT, AUTHORISED, PAID… as last seen
  xero_total       numeric(12,2),
  our_total        numeric(12,2),
  started_at       timestamptz not null default now(),
  sent_at          timestamptz,
  sent_by          uuid references profiles(id) on delete set null,
  sent_by_name     text,
  primary key (invoice_id, tenant_id)
);

create index if not exists xero_invoice_links_company_idx on xero_invoice_links (company_id);

create table if not exists xero_sync_log (
  id           uuid primary key default gen_random_uuid(),
  company_id   uuid not null references companies(id) on delete cascade,
  invoice_id   uuid references invoices(id) on delete set null,
  customer_id  uuid references customers(id) on delete set null,
  action       text not null,
  ok           boolean not null,
  message      text,
  profile_id   uuid references profiles(id) on delete set null,
  actor_name   text,
  created_at   timestamptz not null default now()
);

create index if not exists xero_sync_log_company_idx on xero_sync_log (company_id, created_at desc);
create index if not exists xero_sync_log_invoice_idx on xero_sync_log (invoice_id, created_at desc);

alter table xero_oauth_states   enable row level security;
alter table xero_oauth_tokens   enable row level security;
alter table xero_settings       enable row level security;
alter table xero_customer_links enable row level security;
alter table xero_invoice_links  enable row level security;
alter table xero_sync_log       enable row level security;

drop policy if exists "xero_settings_admin_read" on xero_settings;
create policy "xero_settings_admin_read" on xero_settings for select
  using (company_id = get_my_company_id() and get_my_role() = 'admin');

drop policy if exists "xero_customer_links_admin_read" on xero_customer_links;
create policy "xero_customer_links_admin_read" on xero_customer_links for select
  using (company_id = get_my_company_id() and get_my_role() = 'admin');

drop policy if exists "xero_invoice_links_admin_read" on xero_invoice_links;
create policy "xero_invoice_links_admin_read" on xero_invoice_links for select
  using (company_id = get_my_company_id() and get_my_role() = 'admin');

drop policy if exists "xero_sync_log_admin_read" on xero_sync_log;
create policy "xero_sync_log_admin_read" on xero_sync_log for select
  using (company_id = get_my_company_id() and get_my_role() = 'admin');

revoke all on xero_oauth_states, xero_oauth_tokens, xero_settings, xero_customer_links, xero_invoice_links, xero_sync_log
  from anon, authenticated;
grant select on xero_settings, xero_customer_links, xero_invoice_links, xero_sync_log to authenticated;
grant all on xero_oauth_states, xero_oauth_tokens, xero_settings, xero_customer_links, xero_invoice_links, xero_sync_log
  to service_role;
