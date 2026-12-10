-- ──────────────────────────────────────────────────────────────
-- SAGE BUSINESS CLOUD ACCOUNTING (South Africa) — "Send to Sage"
--
-- Admins push a finished invoice into Sage from the invoice page, the way
-- eWorks Manager does. All Sage calls run in the `sage` edge function, which
-- holds the Sage login + API key as secrets (SAGE_API_KEY, SAGE_USERNAME,
-- SAGE_PASSWORD). The browser never sees them.
--
--   sage_settings        one row per company: which Sage company to post to,
--                        which Sage item or sales account the invoice lines go
--                        to, and which Sage tax types match 15% and 0% VAT.
--   sage_customer_links  our customer ↔ Sage customer ID (found or created the
--                        first time one of their invoices is sent).
--   sage_invoice_links   our invoice ↔ Sage tax invoice: Sage's ID and number,
--                        who sent it and when. One row per invoice, so the
--                        same invoice can never be sent twice.
--   sage_sync_log        every attempt, good or bad, with Sage's own message.
--
-- Only the edge function (service role) writes these tables. Admins may read
-- them; nobody else can see them.
-- ──────────────────────────────────────────────────────────────

create table if not exists sage_settings (
  company_id              uuid primary key references companies(id) on delete cascade,
  sage_company_id         integer,
  sage_company_name       text,
  -- 'item': every line goes to one Sage item and keeps its quantity.
  -- 'account': every line goes to one Sage sales account (Sage needs quantity 1
  --            on account lines, so the quantity is folded into the price and
  --            written into the line description).
  line_mode               text not null default 'item' check (line_mode in ('item', 'account')),
  line_selection_id       integer,
  line_selection_name     text,
  tax_type_standard_id    integer,
  tax_type_standard_name  text,
  tax_type_zero_id        integer,
  tax_type_zero_name      text,
  -- true: Sage's invoice gets our invoice number as its document number.
  -- false: Sage numbers it, and our number goes in Sage's Reference field.
  use_our_number          boolean not null default false,
  updated_at              timestamptz not null default now(),
  updated_by              uuid references profiles(id) on delete set null
);

create table if not exists sage_customer_links (
  customer_id       uuid primary key references customers(id) on delete cascade,
  company_id        uuid not null references companies(id) on delete cascade,
  sage_customer_id  integer not null,
  sage_name         text,
  how               text not null default 'created' check (how in ('created', 'matched', 'manual')),
  linked_at         timestamptz not null default now(),
  linked_by         uuid references profiles(id) on delete set null
);

create index if not exists sage_customer_links_company_idx on sage_customer_links (company_id);

create table if not exists sage_invoice_links (
  invoice_id            uuid primary key references invoices(id) on delete cascade,
  company_id            uuid not null references companies(id) on delete cascade,
  -- 'sending' while the function is talking to Sage, then 'sent'.
  -- A failed send deletes its row, so it can be tried again.
  status                text not null default 'sending' check (status in ('sending', 'sent')),
  sage_invoice_id       integer,
  sage_document_number  text,
  sage_total            numeric(12,2),
  our_total             numeric(12,2),
  started_at            timestamptz not null default now(),
  sent_at               timestamptz,
  sent_by               uuid references profiles(id) on delete set null,
  sent_by_name          text
);

create index if not exists sage_invoice_links_company_idx on sage_invoice_links (company_id);

create table if not exists sage_sync_log (
  id           uuid primary key default gen_random_uuid(),
  company_id   uuid not null references companies(id) on delete cascade,
  invoice_id   uuid references invoices(id) on delete set null,
  customer_id  uuid references customers(id) on delete set null,
  action       text not null,   -- test, send_invoice, create_customer, match_customer, settings
  ok           boolean not null,
  message      text,
  profile_id   uuid references profiles(id) on delete set null,
  actor_name   text,
  created_at   timestamptz not null default now()
);

create index if not exists sage_sync_log_company_idx on sage_sync_log (company_id, created_at desc);
create index if not exists sage_sync_log_invoice_idx on sage_sync_log (invoice_id, created_at desc);

-- ── Access: admins read, only the edge function writes ─────────

alter table sage_settings       enable row level security;
alter table sage_customer_links enable row level security;
alter table sage_invoice_links  enable row level security;
alter table sage_sync_log       enable row level security;

drop policy if exists "sage_settings_admin_read" on sage_settings;
create policy "sage_settings_admin_read" on sage_settings for select
  using (company_id = get_my_company_id() and get_my_role() = 'admin');

drop policy if exists "sage_customer_links_admin_read" on sage_customer_links;
create policy "sage_customer_links_admin_read" on sage_customer_links for select
  using (company_id = get_my_company_id() and get_my_role() = 'admin');

drop policy if exists "sage_invoice_links_admin_read" on sage_invoice_links;
create policy "sage_invoice_links_admin_read" on sage_invoice_links for select
  using (company_id = get_my_company_id() and get_my_role() = 'admin');

drop policy if exists "sage_sync_log_admin_read" on sage_sync_log;
create policy "sage_sync_log_admin_read" on sage_sync_log for select
  using (company_id = get_my_company_id() and get_my_role() = 'admin');

revoke all on sage_settings, sage_customer_links, sage_invoice_links, sage_sync_log from anon;
revoke insert, update, delete on sage_settings, sage_customer_links, sage_invoice_links, sage_sync_log from authenticated;
grant select on sage_settings, sage_customer_links, sage_invoice_links, sage_sync_log to authenticated;
grant all on sage_settings, sage_customer_links, sage_invoice_links, sage_sync_log to service_role;
