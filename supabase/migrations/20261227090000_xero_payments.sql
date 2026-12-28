-- ──────────────────────────────────────────────────────────────
-- XERO PAYMENTS — both ways, for invoices that are already in Xero
--
--   PayFast payment here  -> payment on the Xero invoice
--   payment in Xero       -> SavvySage payment here (source 'xero')
--
-- The `xero` edge function does the talking. An invoice that needs a look has
-- xero_invoice_links.needs_check_at set: by the trigger below when PayFast
-- pays it, and by the function when Xero says the invoice changed.
--
-- Off until an admin picks a payment account in Settings › Xero.
-- ──────────────────────────────────────────────────────────────

-- What the admin allowed when connecting (payments need a newer permission).
alter table xero_oauth_tokens add column if not exists scope text;

alter table xero_settings add column if not exists payment_account_id uuid;    -- null = payments off
alter table xero_settings add column if not exists payment_account_name text;
alter table xero_settings add column if not exists payments_cursor timestamptz; -- Xero changes read up to here
alter table xero_settings add column if not exists payments_checked_at timestamptz;
alter table xero_settings add column if not exists payments_problem text;       -- why the last sync stopped, if it did

alter table xero_invoice_links add column if not exists needs_check_at timestamptz;
alter table xero_invoice_links add column if not exists checking_at timestamptz; -- one checker at a time
create index if not exists xero_invoice_links_check_idx on xero_invoice_links (company_id, needs_check_at) where needs_check_at is not null;

alter table ss_payments drop constraint if exists ss_payments_source_check;
alter table ss_payments add constraint ss_payments_source_check
  check (source in ('entered','marked_paid','payfast','backfill','xero'));

create table if not exists xero_payment_links (
  id               uuid primary key default gen_random_uuid(),
  company_id       uuid not null references companies(id) on delete cascade,
  tenant_id        uuid not null,
  invoice_id       uuid not null references invoices(id) on delete cascade,
  direction        text not null check (direction in ('to_xero','from_xero')),
  payment_id       uuid references ss_payments(id) on delete set null,
  xero_payment_id  uuid,
  -- waiting: the Xero invoice is not approved yet. sending: talking to Xero.
  -- attention: an admin must look. dismissed: an admin did. removed: the
  -- payment was taken out of Xero again.
  status           text not null check (status in ('waiting','sending','done','attention','dismissed','removed')),
  amount           numeric(12,2) not null,
  date             date,
  message          text,
  started_at       timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (tenant_id, xero_payment_id),
  unique (tenant_id, invoice_id, payment_id)
);
create index if not exists xero_payment_links_company_idx on xero_payment_links (company_id, status);
create index if not exists xero_payment_links_invoice_idx on xero_payment_links (invoice_id);

alter table xero_payment_links enable row level security;
drop policy if exists "xero_payment_links_admin_read" on xero_payment_links;
create policy "xero_payment_links_admin_read" on xero_payment_links for select
  using (company_id = get_my_company_id() and ss_is_admin());
revoke all on xero_payment_links from anon, authenticated;
grant select on xero_payment_links to authenticated;
grant all on xero_payment_links to service_role;

-- A PayFast payment landed on an invoice that is in Xero. Runs inside
-- PayFast's own call, so it must never fail.
create or replace function xero_flag_payment() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin
    if exists (select 1 from ss_payments where id = new.payment_id and source = 'payfast') then
      update xero_invoice_links set needs_check_at = clock_timestamp() where invoice_id = new.invoice_id;
    end if;
  exception when others then
    raise warning 'Xero: could not flag invoice %: %', new.invoice_id, sqlerrm;
  end;
  return new;
end $$;
drop trigger if exists trg_xero_flag_payment on ss_payment_allocations;
create trigger trg_xero_flag_payment after insert on ss_payment_allocations
  for each row execute function xero_flag_payment();

-- A payment that came from Xero is undone in Xero, or the two would disagree.
create or replace function xero_guard_void() returns trigger
language plpgsql set search_path = public as $$
begin
  if coalesce(current_setting('xero.removing', true), '') <> '1' then
    raise exception 'This payment came from Xero. Remove it in Xero and it is taken off here too.';
  end if;
  return new;
end $$;
drop trigger if exists trg_xero_guard_void on ss_payments;
create trigger trg_xero_guard_void before update of voided_at on ss_payments
  for each row when (old.source = 'xero' and old.voided_at is null and new.voided_at is not null)
  execute function xero_guard_void();

-- PayFast payments on one invoice that Xero does not have yet.
create or replace function xero_unsent_payments(p_company uuid, p_tenant uuid, p_invoice uuid)
returns table (payment_id uuid, number text, amount numeric, date date, link_status text)
language sql stable security definer set search_path = public as $$
  select p.id, p.number, a.amount, p.date, l.status
  from ss_payment_allocations a
  join ss_payments p on p.id = a.payment_id
  left join xero_payment_links l on l.payment_id = p.id and l.invoice_id = a.invoice_id and l.tenant_id = p_tenant
  where a.invoice_id = p_invoice and p.company_id = p_company
    and p.source = 'payfast' and p.kind = 'payment' and p.voided_at is null
    and (l.id is null or l.status in ('waiting','sending'))
  order by p.date, p.number
$$;

-- One payment seen on the Xero invoice. Safe to call again and again.
-- Returns what it did: known, matched, covered, imported or attention.
create or replace function xero_import_payment(p_company uuid, p_tenant uuid, p_invoice uuid,
  p_xero_payment uuid, p_amount numeric, p_date date, p_reference text) returns text
language plpgsql security definer set search_path = public as $$
declare b record; v_id uuid; v_amount numeric := round(p_amount, 2); v_msg text;
begin
  perform 1 from invoices where id = p_invoice and company_id = p_company for update;
  if not found then raise exception 'Invoice not found.'; end if;
  if exists (select 1 from xero_payment_links where tenant_id = p_tenant and xero_payment_id = p_xero_payment) then
    return 'known';
  end if;

  -- The same money may already be entered here by hand: join the two up.
  select p.id into v_id from ss_payment_allocations a join ss_payments p on p.id = a.payment_id
    where a.invoice_id = p_invoice and p.voided_at is null and p.kind = 'payment'
      and p.source in ('entered','marked_paid','backfill') and a.amount = v_amount
      and not exists (select 1 from xero_payment_links l
        where l.payment_id = p.id and l.invoice_id = p_invoice and l.tenant_id = p_tenant)
    order by abs(p.date - p_date), p.created_at limit 1;
  if v_id is not null then
    insert into xero_payment_links (company_id, tenant_id, invoice_id, direction, payment_id, xero_payment_id, status, amount, date, message)
    values (p_company, p_tenant, p_invoice, 'from_xero', v_id, p_xero_payment, 'done', v_amount, p_date, 'Already entered here');
    return 'matched';
  end if;

  select * into b from ss_invoice_balances where invoice_id = p_invoice;
  if b.balance <= 0 and exists (select 1 from ss_payment_allocations a join ss_payments p on p.id = a.payment_id
      where a.invoice_id = p_invoice and p.voided_at is null and p.source in ('marked_paid','backfill')) then
    insert into xero_payment_links (company_id, tenant_id, invoice_id, direction, xero_payment_id, status, amount, date, message)
    values (p_company, p_tenant, p_invoice, 'from_xero', p_xero_payment, 'done', v_amount, p_date, 'Invoice was already marked paid here');
    return 'covered';
  end if;

  if abs(v_amount - b.balance) <= 0.10 and b.balance > 0 then
    v_amount := b.balance;    -- cents of VAT rounding must not leave it open
  end if;
  if not b.counts then
    v_msg := format('Xero has a payment of R%s, but the invoice is a draft or cancelled here.', v_amount);
  elsif v_amount > b.balance then
    v_msg := format('Xero has a payment of R%s, but only R%s is owed here. The customer may have paid twice.', v_amount, greatest(b.balance, 0));
  end if;
  if v_msg is not null then
    insert into xero_payment_links (company_id, tenant_id, invoice_id, direction, xero_payment_id, status, amount, date, message)
    values (p_company, p_tenant, p_invoice, 'from_xero', p_xero_payment, 'attention', v_amount, p_date, v_msg);
    return 'attention';
  end if;

  insert into ss_payments (company_id, number, customer_id, date, amount, method, reference, source, created_by_name)
  values (p_company, ss_next_number(p_company, 'ss_receipt', 'RCT'), b.customer_id, p_date, v_amount, 'Xero',
          nullif(btrim(p_reference), ''), 'xero', 'Xero')
  returning id into v_id;
  insert into ss_payment_allocations (company_id, payment_id, invoice_id, amount) values (p_company, v_id, p_invoice, v_amount);
  insert into xero_payment_links (company_id, tenant_id, invoice_id, direction, payment_id, xero_payment_id, status, amount, date)
  values (p_company, p_tenant, p_invoice, 'from_xero', v_id, p_xero_payment, 'done', v_amount, p_date);
  perform ss_sync_invoice(p_invoice);
  insert into invoice_events (company_id, invoice_id, event_type, actor_name, detail)
  select p_company, p_invoice, 'payment_completed', 'Xero', format('R%s recorded in Xero (%s)', v_amount, number) from ss_payments where id = v_id;
  return 'imported';
end $$;

-- A payment that was on the Xero invoice is gone.
create or replace function xero_remove_payment(p_company uuid, p_link uuid) returns text
language plpgsql security definer set search_path = public as $$
declare l xero_payment_links; v_number text;
begin
  select * into l from xero_payment_links where id = p_link and company_id = p_company for update;
  if l.id is null or l.status not in ('done','attention','dismissed') then return 'known'; end if;
  if l.direction = 'to_xero' then
    -- PayFast really has this money; someone took it off the Xero invoice.
    if l.status <> 'done' then return 'known'; end if;
    update xero_payment_links set status = 'attention', xero_payment_id = null, updated_at = now(),
      message = format('The PayFast payment of R%s was removed in Xero.', l.amount) where id = l.id;
    return 'attention';
  end if;
  perform 1 from invoices where id = l.invoice_id for update;
  update xero_payment_links set status = 'removed', payment_id = null, updated_at = now() where id = l.id;
  perform set_config('xero.removing', '1', true);
  update ss_payments set voided_at = now(), voided_by_name = 'Xero', void_reason = 'Removed in Xero'
    where id = l.payment_id and source = 'xero' and voided_at is null returning number into v_number;
  perform set_config('xero.removing', '', true);
  if v_number is null then return 'removed'; end if;
  perform ss_sync_invoice(l.invoice_id);
  insert into invoice_events (company_id, invoice_id, event_type, actor_name, detail)
  values (p_company, l.invoice_id, 'voided', 'Xero', format('Payment %s voided: removed in Xero', v_number));
  return 'voided';
end $$;

revoke all on function xero_unsent_payments(uuid, uuid, uuid),
  xero_import_payment(uuid, uuid, uuid, uuid, numeric, date, text),
  xero_remove_payment(uuid, uuid), xero_flag_payment(), xero_guard_void() from public, anon, authenticated;
grant execute on function xero_unsent_payments(uuid, uuid, uuid),
  xero_import_payment(uuid, uuid, uuid, uuid, numeric, date, text),
  xero_remove_payment(uuid, uuid) to service_role;
