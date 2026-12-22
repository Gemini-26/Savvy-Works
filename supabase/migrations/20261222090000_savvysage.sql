-- ──────────────────────────────────────────────────────────────
-- SAVVYSAGE — money tracking inside Savvy Works
--
--   ss_payments / ss_payment_allocations    money from customers (and refunds)
--                                           and which invoices it settles
--   ss_credit_notes                         credits against invoices
--   ss_bills                                supplier invoices + supplier credits
--   ss_supplier_payments / ..._allocations  money paid to suppliers
--   ss_expenses                             paid on the spot (fuel, slips)
--   ss_adjustments                          opening balances / corrections
--
-- Nothing is ever edited or deleted: a mistake is voided (with a reason) and
-- entered again, so there is always a trail.
--
-- Only active admins of the Plumbing division can read or write any of it.
-- Invoices keep their own status columns; triggers keep the two in step, both
-- ways (PayFast / "Paid" by hand -> payment row, payment row -> "Paid").
-- ──────────────────────────────────────────────────────────────

create or replace function ss_is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where auth_user_id = auth.uid()
    and role = 'admin' and is_active and division = 'plumbing')
$$;

create or replace function ss_require_admin() returns void
language plpgsql stable set search_path = public as $$
begin
  if not ss_is_admin() then
    raise exception 'Only an admin can use SavvySage.' using errcode = '42501';
  end if;
end $$;

create or replace function ss_today() returns date
language sql stable as $$ select (now() at time zone 'Africa/Johannesburg')::date $$;

-- ── Tables ────────────────────────────────────────────────────

create table if not exists ss_payments (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid not null references companies(id) on delete cascade,
  number          text not null,
  kind            text not null default 'payment' check (kind in ('payment','refund')),
  customer_id     uuid references customers(id),
  date            date not null,
  amount          numeric(12,2) not null check (amount > 0),
  method          text,
  reference       text,
  notes           text,
  -- entered: typed in SavvySage. marked_paid: invoice set to Paid by hand.
  -- payfast: PayFast confirmed it. backfill: paid before SavvySage existed.
  source          text not null default 'entered' check (source in ('entered','marked_paid','payfast','backfill')),
  attempt_id      uuid unique references invoice_payment_attempts(id) on delete set null,
  created_at      timestamptz not null default now(),
  created_by      uuid references profiles(id) on delete set null,
  created_by_name text,
  voided_at       timestamptz,
  voided_by_name  text,
  void_reason     text,
  unique (company_id, number)
);

create table if not exists ss_payment_allocations (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references companies(id) on delete cascade,
  payment_id  uuid not null references ss_payments(id) on delete cascade,
  invoice_id  uuid not null references invoices(id),
  amount      numeric(12,2) not null check (amount > 0),
  created_at  timestamptz not null default now(),
  unique (payment_id, invoice_id)
);

create table if not exists ss_credit_notes (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid not null references companies(id) on delete cascade,
  number          text not null,
  customer_id     uuid references customers(id),
  invoice_id      uuid not null references invoices(id),
  date            date not null,
  reason          text not null,
  lines           jsonb not null,
  subtotal        numeric(12,2) not null,
  tax_total       numeric(12,2) not null,
  total           numeric(12,2) not null check (total > 0),
  created_at      timestamptz not null default now(),
  created_by      uuid references profiles(id) on delete set null,
  created_by_name text,
  voided_at       timestamptz,
  voided_by_name  text,
  void_reason     text,
  unique (company_id, number)
);

create table if not exists ss_bills (
  id                uuid primary key default gen_random_uuid(),
  company_id        uuid not null references companies(id) on delete cascade,
  kind              text not null default 'bill' check (kind in ('bill','credit')),
  supplier_id       uuid not null references suppliers(id),
  credits_bill_id   uuid references ss_bills(id),
  purchase_order_id uuid references purchase_orders(id) on delete set null,
  job_id            uuid references jobs(id) on delete set null,
  bill_number       text not null check (btrim(bill_number) <> ''),
  date              date not null,
  due_date          date,
  category          text not null,
  description       text,
  subtotal          numeric(12,2) not null check (subtotal >= 0),
  tax_total         numeric(12,2) not null default 0 check (tax_total >= 0),
  total             numeric(12,2) not null check (total > 0),
  created_at        timestamptz not null default now(),
  created_by        uuid references profiles(id) on delete set null,
  created_by_name   text,
  voided_at         timestamptz,
  voided_by_name    text,
  void_reason       text,
  check (subtotal + tax_total = total),
  check (credits_bill_id is null or kind = 'credit')
);
-- The same supplier invoice can't be captured (and paid) twice.
create unique index if not exists ss_bills_no_duplicates
  on ss_bills (company_id, supplier_id, kind, lower(btrim(bill_number))) where voided_at is null;

create table if not exists ss_supplier_payments (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid not null references companies(id) on delete cascade,
  number          text not null,
  supplier_id     uuid not null references suppliers(id),
  date            date not null,
  amount          numeric(12,2) not null check (amount > 0),
  method          text,
  reference       text,
  notes           text,
  created_at      timestamptz not null default now(),
  created_by      uuid references profiles(id) on delete set null,
  created_by_name text,
  voided_at       timestamptz,
  voided_by_name  text,
  void_reason     text,
  unique (company_id, number)
);

create table if not exists ss_supplier_payment_allocations (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references companies(id) on delete cascade,
  payment_id  uuid not null references ss_supplier_payments(id) on delete cascade,
  bill_id     uuid not null references ss_bills(id),
  amount      numeric(12,2) not null check (amount > 0),
  created_at  timestamptz not null default now(),
  unique (payment_id, bill_id)
);

create table if not exists ss_expenses (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid not null references companies(id) on delete cascade,
  date            date not null,
  paid_to         text not null check (btrim(paid_to) <> ''),
  category        text not null,
  description     text,
  method          text,
  reference       text,
  job_id          uuid references jobs(id) on delete set null,
  subtotal        numeric(12,2) not null check (subtotal >= 0),
  tax_total       numeric(12,2) not null default 0 check (tax_total >= 0),
  total           numeric(12,2) not null check (total > 0),
  created_at      timestamptz not null default now(),
  created_by      uuid references profiles(id) on delete set null,
  created_by_name text,
  voided_at       timestamptz,
  voided_by_name  text,
  void_reason     text,
  check (subtotal + tax_total = total)
);

-- amount > 0: they owe us more (customer) / we owe them more (supplier).
create table if not exists ss_adjustments (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid not null references companies(id) on delete cascade,
  customer_id     uuid references customers(id),
  supplier_id     uuid references suppliers(id),
  date            date not null,
  amount          numeric(12,2) not null check (amount <> 0),
  reason          text not null check (btrim(reason) <> ''),
  created_at      timestamptz not null default now(),
  created_by      uuid references profiles(id) on delete set null,
  created_by_name text,
  voided_at       timestamptz,
  voided_by_name  text,
  void_reason     text,
  check (num_nonnulls(customer_id, supplier_id) = 1)
);

create index if not exists ss_payments_customer_idx   on ss_payments (customer_id, date);
create index if not exists ss_payments_date_idx       on ss_payments (company_id, date);
create index if not exists ss_pay_alloc_invoice_idx   on ss_payment_allocations (invoice_id);
create index if not exists ss_credit_notes_inv_idx    on ss_credit_notes (invoice_id);
create index if not exists ss_credit_notes_cust_idx   on ss_credit_notes (customer_id, date);
create index if not exists ss_bills_supplier_idx      on ss_bills (supplier_id, date);
create index if not exists ss_bills_credits_idx       on ss_bills (credits_bill_id);
create index if not exists ss_sup_pay_supplier_idx    on ss_supplier_payments (supplier_id, date);
create index if not exists ss_sup_alloc_bill_idx      on ss_supplier_payment_allocations (bill_id);
create index if not exists ss_expenses_date_idx       on ss_expenses (company_id, date);

-- ── Access ────────────────────────────────────────────────────
-- Admins read everything. Bills, expenses and adjustments are plain inserts;
-- everything else is written by the functions below. Nobody updates/deletes.

do $$
declare t text;
begin
  foreach t in array array['ss_payments','ss_payment_allocations','ss_credit_notes','ss_bills',
    'ss_supplier_payments','ss_supplier_payment_allocations','ss_expenses','ss_adjustments'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists "%s_admin_read" on %I', t, t);
    execute format('create policy "%s_admin_read" on %I for select using (company_id = (select get_my_company_id()) and (select ss_is_admin()))', t, t);
    execute format('revoke all on %I from anon, authenticated', t);
    execute format('grant select on %I to authenticated', t);
    execute format('grant all on %I to service_role', t);
  end loop;
  foreach t in array array['ss_bills','ss_expenses','ss_adjustments'] loop
    execute format('drop policy if exists "%s_admin_insert" on %I', t, t);
    execute format('create policy "%s_admin_insert" on %I for insert with check (company_id = (select get_my_company_id()) and (select ss_is_admin()))', t, t);
    execute format('grant insert on %I to authenticated', t);
  end loop;
end $$;

-- Who entered it, and a fresh row can't arrive already voided.
create or replace function ss_stamp_entry() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.company_id := get_my_company_id();
  select id, full_name into new.created_by, new.created_by_name from profiles where auth_user_id = auth.uid() limit 1;
  new.created_at := now();
  new.voided_at := null; new.voided_by_name := null; new.void_reason := null;
  return new;
end $$;

create or replace function ss_check_links() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_bill ss_bills; v_left numeric;
begin
  if tg_table_name = 'ss_bills' then
    if not exists (select 1 from suppliers where id = new.supplier_id and company_id = new.company_id) then
      raise exception 'Supplier not found.';
    end if;
    if new.credits_bill_id is not null then
      select * into v_bill from ss_bills where id = new.credits_bill_id and company_id = new.company_id for update;
      if v_bill.id is null or v_bill.voided_at is not null or v_bill.kind <> 'bill' or v_bill.supplier_id <> new.supplier_id then
        raise exception 'That supplier invoice cannot be credited.';
      end if;
      select v_bill.total - coalesce(sum(total), 0) into v_left
        from ss_bills where credits_bill_id = v_bill.id and voided_at is null;
      if new.total > v_left then
        raise exception 'The credit is more than what is left on that supplier invoice (R%).', v_left;
      end if;
    end if;
  elsif tg_table_name = 'ss_adjustments' then
    if not exists (select 1 from customers where id = new.customer_id and company_id = new.company_id)
       and not exists (select 1 from suppliers where id = new.supplier_id and company_id = new.company_id) then
      raise exception 'Customer or supplier not found.';
    end if;
  end if;
  return new;
end $$;

-- Names sort: a_ stamps company_id before b_ checks it.
drop trigger if exists a_ss_stamp on ss_bills;
create trigger a_ss_stamp before insert on ss_bills for each row execute function ss_stamp_entry();
drop trigger if exists a_ss_stamp on ss_expenses;
create trigger a_ss_stamp before insert on ss_expenses for each row execute function ss_stamp_entry();
drop trigger if exists a_ss_stamp on ss_adjustments;
create trigger a_ss_stamp before insert on ss_adjustments for each row execute function ss_stamp_entry();
drop trigger if exists b_ss_check on ss_bills;
create trigger b_ss_check before insert on ss_bills for each row execute function ss_check_links();
drop trigger if exists b_ss_check on ss_adjustments;
create trigger b_ss_check before insert on ss_adjustments for each row execute function ss_check_links();

-- ── Balances ──────────────────────────────────────────────────

create or replace view ss_invoice_balances with (security_invoker = true) as
select i.id as invoice_id, i.company_id, i.customer_id, c.customer_name, i.invoice_ref, i.title,
       coalesce(i.issue_date, i.created_at::date) as issue_date, i.due_date, i.status, i.payment_status,
       i.status not in ('draft','cancelled') as counts,
       round(coalesce(i.total, 0), 2) as total, p.paid, cn.credited,
       round(coalesce(i.total, 0), 2) - p.paid - cn.credited as balance
from invoices i
left join customers c on c.id = i.customer_id
cross join lateral (
  select coalesce(sum(case when p.kind = 'refund' then -a.amount else a.amount end), 0) as paid
  from ss_payment_allocations a join ss_payments p on p.id = a.payment_id
  where a.invoice_id = i.id and p.voided_at is null) p
cross join lateral (
  select coalesce(sum(n.total), 0) as credited from ss_credit_notes n
  where n.invoice_id = i.id and n.voided_at is null) cn;

create or replace view ss_bill_balances with (security_invoker = true) as
select b.*, s.name as supplier_name, p.paid, cr.credited, b.total - p.paid - cr.credited as balance
from ss_bills b
join suppliers s on s.id = b.supplier_id
cross join lateral (
  select coalesce(sum(a.amount), 0) as paid
  from ss_supplier_payment_allocations a join ss_supplier_payments p on p.id = a.payment_id
  where a.bill_id = b.id and p.voided_at is null) p
cross join lateral (
  select coalesce(sum(x.total), 0) as credited from ss_bills x
  where x.credits_bill_id = b.id and x.voided_at is null) cr
where b.kind = 'bill' and b.voided_at is null;

-- Every entry on a customer's / supplier's account. amount > 0 = more owed.
create or replace view ss_ledger with (security_invoker = true) as
select 'customer'::text as party, customer_id as party_id, company_id, issue_date as date, 1 as seq,
       'Invoice'::text as type, invoice_ref as ref, title as detail, total as amount, invoice_id as source_id
  from ss_invoice_balances where counts and total <> 0
union all
select 'customer', customer_id, company_id, date, 2, 'Credit note', number, reason, -total, id
  from ss_credit_notes where voided_at is null
union all
select 'customer', customer_id, company_id, date, 3, case kind when 'refund' then 'Refund' else 'Payment' end,
       number, concat_ws(' · ', method, reference), case kind when 'refund' then amount else -amount end, id
  from ss_payments where voided_at is null
union all
select 'customer', customer_id, company_id, date, 0, 'Opening / adjustment', null, reason, amount, id
  from ss_adjustments where voided_at is null and customer_id is not null
union all
select 'supplier', supplier_id, company_id, date, case kind when 'bill' then 1 else 2 end,
       case kind when 'bill' then 'Supplier invoice' else 'Supplier credit' end,
       bill_number, coalesce(description, category), case kind when 'bill' then total else -total end, id
  from ss_bills where voided_at is null
union all
select 'supplier', supplier_id, company_id, date, 3, 'Payment', number, concat_ws(' · ', method, reference), -amount, id
  from ss_supplier_payments where voided_at is null
union all
select 'supplier', supplier_id, company_id, date, 0, 'Opening / adjustment', null, reason, amount, id
  from ss_adjustments where voided_at is null and supplier_id is not null;

revoke all on ss_invoice_balances, ss_bill_balances, ss_ledger from anon, authenticated;
grant select on ss_invoice_balances, ss_bill_balances, ss_ledger to authenticated, service_role;

-- ── Keeping invoices in step ──────────────────────────────────

create or replace function ss_next_number(p_company uuid, p_type text, p_prefix text) returns text
language plpgsql security definer set search_path = public as $$
declare v integer;
begin
  insert into document_counters (company_id, doc_type, last_number) values (p_company, p_type, 1)
  on conflict (company_id, doc_type) do update set last_number = document_counters.last_number + 1
  returning last_number into v;
  return p_prefix || '-' || lpad(v::text, 5, '0');
end $$;

-- After a payment / credit note changes: settled -> Paid, owing again -> Outstanding.
create or replace function ss_sync_invoice(p_invoice uuid) returns void
language plpgsql security definer set search_path = public as $$
declare b record; v_date date; v_method text;
begin
  select * into b from ss_invoice_balances where invoice_id = p_invoice;
  if b.invoice_id is null or not b.counts then return; end if;
  perform set_config('ss.syncing', '1', true);
  if b.balance <= 0 and b.paid + b.credited > 0 then
    if b.status <> 'paid' then
      select p.date, p.method into v_date, v_method
        from ss_payment_allocations a join ss_payments p on p.id = a.payment_id
        where a.invoice_id = p_invoice and p.voided_at is null and p.kind = 'payment'
        order by p.date desc, p.created_at desc limit 1;
      update invoices set status = 'paid',
        payment_status = case when payment_status in ('refunded','disputed') then payment_status else 'paid' end,
        paid_at = (coalesce(v_date, ss_today()) + time '12:00') at time zone 'Africa/Johannesburg',
        payment_method = case when v_date is null then 'Credit note' else coalesce(v_method, payment_method) end
      where id = p_invoice;
    end if;
  elsif b.balance > 0 and b.status = 'paid' then
    update invoices set status = 'outstanding',
      payment_status = case when payment_status in ('refunded','disputed') then payment_status else 'unpaid' end,
      paid_at = null, payment_method = null
    where id = p_invoice;
  end if;
  perform set_config('ss.syncing', '', true);
end $$;

-- Records money for an invoice that something else already marked as paid.
create or replace function ss_auto_payment(p_invoice uuid, p_amount numeric, p_date date, p_method text,
  p_reference text, p_source text, p_attempt uuid) returns void
language plpgsql security definer set search_path = public as $$
declare b record; v_amount numeric; v_alloc numeric; v_id uuid; v_by uuid; v_name text;
begin
  select * into b from ss_invoice_balances where invoice_id = p_invoice;
  v_amount := round(coalesce(p_amount, b.balance), 2);
  if b.invoice_id is null or v_amount <= 0 then return; end if;
  if p_attempt is not null and exists (select 1 from ss_payments where attempt_id = p_attempt) then return; end if;
  select id, full_name into v_by, v_name from profiles where auth_user_id = auth.uid() limit 1;
  insert into ss_payments (company_id, number, customer_id, date, amount, method, reference, source, attempt_id, created_by, created_by_name)
  values (b.company_id, ss_next_number(b.company_id, 'ss_receipt', 'RCT'), b.customer_id, p_date, v_amount, p_method,
          p_reference, p_source, p_attempt, v_by, coalesce(v_name, case p_source when 'payfast' then 'PayFast' else 'System' end))
  returning id into v_id;
  -- Anything above what was owed stays on the customer's account.
  v_alloc := least(v_amount, greatest(b.balance, 0));
  if v_alloc > 0 then
    insert into ss_payment_allocations (company_id, payment_id, invoice_id, amount) values (b.company_id, v_id, p_invoice, v_alloc);
  end if;
end $$;

create or replace function ss_on_invoice_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_linked boolean;
begin
  if coalesce(current_setting('ss.syncing', true), '') = '1' then return new; end if;

  if tg_op = 'UPDATE' then
    if new.status in ('draft','cancelled') and old.status is distinct from new.status then
      -- Undo a "Paid" that was only ever ticked by hand; real entries must be voided first.
      update ss_payments p set voided_at = now(), voided_by_name = 'System', void_reason = 'Invoice changed to ' || new.status
        where p.voided_at is null and p.source in ('marked_paid','backfill')
          and exists (select 1 from ss_payment_allocations a where a.payment_id = p.id and a.invoice_id = new.id);
      select exists (select 1 from ss_payment_allocations a join ss_payments p on p.id = a.payment_id
                     where a.invoice_id = new.id and p.voided_at is null)
          or exists (select 1 from ss_credit_notes where invoice_id = new.id and voided_at is null) into v_linked;
      if v_linked then
        raise exception 'This invoice has payments or credit notes in SavvySage. Void those first, or use a credit note instead.';
      end if;
    elsif old.status = 'paid' and new.status <> 'paid' then
      update ss_payments p set voided_at = now(), voided_by_name = 'System', void_reason = 'Invoice changed from Paid by hand'
        where p.voided_at is null and p.source in ('marked_paid','backfill')
          and exists (select 1 from ss_payment_allocations a where a.payment_id = p.id and a.invoice_id = new.id);
    end if;

    if new.customer_id is distinct from old.customer_id then
      if exists (select 1 from ss_payment_allocations a join ss_payments p on p.id = a.payment_id
                 where a.invoice_id = new.id and p.voided_at is null and p.amount <> a.amount) then
        raise exception 'A payment on this invoice is shared with other invoices, so its customer cannot be changed. Void the payment first.';
      end if;
      update ss_payments p set customer_id = new.customer_id
        where exists (select 1 from ss_payment_allocations a where a.payment_id = p.id and a.invoice_id = new.id);
      update ss_credit_notes set customer_id = new.customer_id where invoice_id = new.id;
    end if;
  end if;

  if new.status = 'paid' and (tg_op = 'INSERT' or old.status <> 'paid') then
    -- PayFast's own update is recorded from the payment attempt, which knows the real amount.
    if not (new.payment_method is not distinct from 'PayFast' and new.payfast_payment_id is not null
            and (tg_op = 'INSERT' or old.payfast_payment_id is distinct from new.payfast_payment_id)) then
      begin
        perform ss_auto_payment(new.id, null, coalesce((new.paid_at at time zone 'Africa/Johannesburg')::date, ss_today()),
                                new.payment_method, null, 'marked_paid', null);
      exception when others then
        -- Never block an invoice from being marked paid; the Overview lists any that are missing.
        raise warning 'SavvySage: could not record payment for invoice %: %', new.id, sqlerrm;
      end;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists trg_ss_invoice_change on invoices;
create trigger trg_ss_invoice_change after insert or update of status, customer_id on invoices
  for each row execute function ss_on_invoice_change();

create or replace function ss_on_invoice_delete() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from ss_payment_allocations a join ss_payments p on p.id = a.payment_id where a.invoice_id = old.id and p.voided_at is null)
     or exists (select 1 from ss_credit_notes where invoice_id = old.id) then
    raise exception 'This invoice has payments or credit notes in SavvySage, so it cannot be deleted. Use a credit note instead.';
  end if;
  delete from ss_payment_allocations where invoice_id = old.id;  -- only voided ones are left
  return old;
end $$;
drop trigger if exists trg_ss_invoice_delete on invoices;
create trigger trg_ss_invoice_delete before delete on invoices for each row execute function ss_on_invoice_delete();

-- PayFast confirmed a payment. Must never fail: it runs inside PayFast's own call.
create or replace function ss_on_attempt_completed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin
    perform ss_auto_payment(new.invoice_id, new.amount, coalesce((new.resolved_at at time zone 'Africa/Johannesburg')::date, ss_today()),
      'PayFast', coalesce((select payfast_payment_id from invoices where id = new.invoice_id), new.m_payment_id), 'payfast', new.id);
  exception when others then
    raise warning 'SavvySage: could not record PayFast attempt %: %', new.id, sqlerrm;
  end;
  return new;
end $$;
drop trigger if exists trg_ss_attempt_completed on invoice_payment_attempts;
create trigger trg_ss_attempt_completed after update of status on invoice_payment_attempts
  for each row when (new.status = 'completed' and old.status is distinct from 'completed')
  execute function ss_on_attempt_completed();

-- ── Entering things ───────────────────────────────────────────

create or replace function ss_allocate(p_payment uuid, p_allocations jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare p ss_payments; r record; b record; v_used numeric; v_amt numeric;
begin
  select * into p from ss_payments where id = p_payment for update;
  select coalesce(sum(amount), 0) into v_used from ss_payment_allocations where payment_id = p_payment;
  for r in select (x->>'invoice_id')::uuid as invoice_id, round((x->>'amount')::numeric, 2) as amount
           from jsonb_array_elements(coalesce(p_allocations, '[]')) x order by 1 loop
    v_amt := r.amount;
    if v_amt is null or v_amt <= 0 then raise exception 'Each amount must be more than zero.'; end if;
    perform 1 from invoices where id = r.invoice_id and company_id = p.company_id for update;
    if not found then raise exception 'Invoice not found.'; end if;
    select * into b from ss_invoice_balances where invoice_id = r.invoice_id;
    if not b.counts then raise exception 'Invoice % is a draft or cancelled, so it cannot take a payment.', b.invoice_ref; end if;
    if b.customer_id is distinct from p.customer_id then raise exception 'Invoice % belongs to another customer.', b.invoice_ref; end if;
    if p.kind = 'payment' and v_amt > b.balance then
      raise exception 'Invoice % only has R% owing.', b.invoice_ref, b.balance;
    end if;
    if p.kind = 'refund' and v_amt > b.paid then
      raise exception 'Only R% has been paid on invoice %.', b.paid, b.invoice_ref;
    end if;
    v_used := v_used + v_amt;
    if v_used > p.amount then raise exception 'The invoice amounts add up to more than the payment.'; end if;
    insert into ss_payment_allocations (company_id, payment_id, invoice_id, amount)
      values (p.company_id, p.id, r.invoice_id, v_amt)
      on conflict (payment_id, invoice_id) do update set amount = ss_payment_allocations.amount + excluded.amount;
    perform ss_sync_invoice(r.invoice_id);
  end loop;
end $$;

create or replace function ss_record_payment(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_co uuid := get_my_company_id(); v_id uuid; v_by uuid; v_name text; v_kind text := coalesce(p->>'kind', 'payment'); r record;
begin
  perform ss_require_admin();
  if not exists (select 1 from customers where id = (p->>'customer_id')::uuid and company_id = v_co) then raise exception 'Pick a customer.'; end if;
  if coalesce((p->>'amount')::numeric, 0) <= 0 then raise exception 'The amount must be more than zero.'; end if;
  if (p->>'date') is null then raise exception 'Pick the date.'; end if;
  if (p->>'date')::date > ss_today() then raise exception 'The date is in the future.'; end if;
  select id, full_name into v_by, v_name from profiles where auth_user_id = auth.uid() limit 1;
  insert into ss_payments (company_id, number, kind, customer_id, date, amount, method, reference, notes, created_by, created_by_name)
  values (v_co, case v_kind when 'refund' then ss_next_number(v_co, 'ss_refund', 'RFD') else ss_next_number(v_co, 'ss_receipt', 'RCT') end,
          v_kind, (p->>'customer_id')::uuid, (p->>'date')::date, round((p->>'amount')::numeric, 2),
          nullif(p->>'method', ''), nullif(p->>'reference', ''), nullif(p->>'notes', ''), v_by, v_name)
  returning id into v_id;
  perform ss_allocate(v_id, p->'allocations');
  for r in select a.invoice_id, a.amount, x.number from ss_payment_allocations a join ss_payments x on x.id = a.payment_id where a.payment_id = v_id loop
    insert into invoice_events (company_id, invoice_id, event_type, actor_id, actor_name, detail)
    values (v_co, r.invoice_id, case v_kind when 'refund' then 'refunded' else 'payment_completed' end, v_by, v_name,
            format('R%s %s (%s)', r.amount, coalesce(p->>'method', ''), r.number));
  end loop;
  return v_id;
end $$;

-- Use money already on the customer's account against invoices.
create or replace function ss_allocate_payment(p_payment uuid, p_allocations jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform ss_require_admin();
  if not exists (select 1 from ss_payments where id = p_payment and company_id = get_my_company_id() and voided_at is null) then
    raise exception 'Payment not found.';
  end if;
  perform ss_allocate(p_payment, p_allocations);
end $$;

create or replace function ss_create_credit_note(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_co uuid := get_my_company_id(); b record; v_id uuid; v_by uuid; v_name text; v_no text;
  v_sub numeric; v_tax numeric; v_total numeric; v_refund numeric;
begin
  perform ss_require_admin();
  perform 1 from invoices where id = (p->>'invoice_id')::uuid and company_id = v_co for update;
  if not found then raise exception 'Pick the invoice to credit.'; end if;
  select * into b from ss_invoice_balances where invoice_id = (p->>'invoice_id')::uuid;
  if not b.counts then raise exception 'A draft or cancelled invoice cannot be credited.'; end if;
  if coalesce(btrim(p->>'reason'), '') = '' then raise exception 'Say why the credit is given.'; end if;
  if (p->>'date') is null or (p->>'date')::date > ss_today() then raise exception 'Pick a date that is not in the future.'; end if;
  if (p->>'date')::date < b.issue_date then raise exception 'The credit note cannot be dated before the invoice.'; end if;
  select round(sum((x->>'quantity')::numeric * (x->>'unit_price')::numeric), 2),
         round(sum((x->>'quantity')::numeric * (x->>'unit_price')::numeric * (x->>'tax_rate')::numeric / 100), 2)
    into v_sub, v_tax from jsonb_array_elements(p->'lines') x;
  v_total := v_sub + v_tax;
  if coalesce(v_total, 0) <= 0 then raise exception 'The credit must be more than zero.'; end if;
  -- One cent of rounding is allowed when the whole invoice is credited.
  if v_total > b.total - b.credited and v_total - (b.total - b.credited) <= 0.01 then
    v_tax := v_tax - (v_total - (b.total - b.credited)); v_total := b.total - b.credited;
  end if;
  if v_total > b.total - b.credited then
    raise exception 'The credit (R%) is more than what is left to credit on this invoice (R%).', v_total, b.total - b.credited;
  end if;
  select id, full_name into v_by, v_name from profiles where auth_user_id = auth.uid() limit 1;
  v_no := ss_next_number(v_co, 'ss_credit_note', 'CN');
  insert into ss_credit_notes (company_id, number, customer_id, invoice_id, date, reason, lines, subtotal, tax_total, total, created_by, created_by_name)
  values (v_co, v_no, b.customer_id, b.invoice_id, (p->>'date')::date, btrim(p->>'reason'), p->'lines', v_sub, v_tax, v_total, v_by, v_name)
  returning id into v_id;
  insert into invoice_events (company_id, invoice_id, event_type, actor_id, actor_name, detail)
  values (v_co, b.invoice_id, 'credit_note', v_by, v_name, format('%s for R%s — %s', v_no, v_total, btrim(p->>'reason')));

  -- Optionally hand the overpaid part back at the same time.
  if p->'refund' is not null and jsonb_typeof(p->'refund') = 'object' then
    v_refund := v_total - greatest(b.balance, 0);
    if v_refund <= 0 then raise exception 'There is nothing to refund: the credit only reduces what is still owed.'; end if;
    perform ss_record_payment(jsonb_build_object('kind', 'refund', 'customer_id', b.customer_id, 'date', p->>'date', 'amount', v_refund,
      'method', p->'refund'->>'method', 'reference', p->'refund'->>'reference',
      'allocations', jsonb_build_array(jsonb_build_object('invoice_id', b.invoice_id, 'amount', v_refund))));
  end if;
  perform ss_sync_invoice(b.invoice_id);
  return v_id;
end $$;

create or replace function ss_record_supplier_payment(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_co uuid := get_my_company_id(); v_id uuid; v_by uuid; v_name text; r record; b record; v_used numeric := 0;
begin
  perform ss_require_admin();
  if not exists (select 1 from suppliers where id = (p->>'supplier_id')::uuid and company_id = v_co) then raise exception 'Pick a supplier.'; end if;
  if coalesce((p->>'amount')::numeric, 0) <= 0 then raise exception 'The amount must be more than zero.'; end if;
  if (p->>'date') is null or (p->>'date')::date > ss_today() then raise exception 'Pick a date that is not in the future.'; end if;
  select id, full_name into v_by, v_name from profiles where auth_user_id = auth.uid() limit 1;
  insert into ss_supplier_payments (company_id, number, supplier_id, date, amount, method, reference, notes, created_by, created_by_name)
  values (v_co, ss_next_number(v_co, 'ss_supplier_payment', 'PAY'), (p->>'supplier_id')::uuid, (p->>'date')::date,
          round((p->>'amount')::numeric, 2), nullif(p->>'method', ''), nullif(p->>'reference', ''), nullif(p->>'notes', ''), v_by, v_name)
  returning id into v_id;
  for r in select (x->>'bill_id')::uuid as bill_id, round((x->>'amount')::numeric, 2) as amount
           from jsonb_array_elements(coalesce(p->'allocations', '[]')) x order by 1 loop
    if r.amount is null or r.amount <= 0 then raise exception 'Each amount must be more than zero.'; end if;
    perform 1 from ss_bills where id = r.bill_id and company_id = v_co and supplier_id = (p->>'supplier_id')::uuid for update;
    if not found then raise exception 'Supplier invoice not found.'; end if;
    select * into b from ss_bill_balances where id = r.bill_id;
    if b.id is null or r.amount > b.balance then raise exception 'Supplier invoice % only has R% owing.', b.bill_number, coalesce(b.balance, 0); end if;
    v_used := v_used + r.amount;
    if v_used > round((p->>'amount')::numeric, 2) then raise exception 'The invoice amounts add up to more than the payment.'; end if;
    insert into ss_supplier_payment_allocations (company_id, payment_id, bill_id, amount) values (v_co, v_id, r.bill_id, r.amount);
  end loop;
  return v_id;
end $$;

create or replace function ss_void(p_type text, p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_co uuid := get_my_company_id(); v_name text; v_table text; v_n integer; r record; v_pay ss_payments;
begin
  perform ss_require_admin();
  if coalesce(btrim(p_reason), '') = '' then raise exception 'Say why this is being voided.'; end if;
  v_table := case p_type when 'payment' then 'ss_payments' when 'credit_note' then 'ss_credit_notes' when 'bill' then 'ss_bills'
    when 'supplier_payment' then 'ss_supplier_payments' when 'expense' then 'ss_expenses' when 'adjustment' then 'ss_adjustments' end;
  if v_table is null then raise exception 'Unknown entry type.'; end if;
  if p_type = 'payment' then
    select * into v_pay from ss_payments where id = p_id and company_id = v_co;
    if v_pay.source = 'payfast' then
      raise exception 'PayFast really received this money, so it cannot be voided. Record a refund instead.';
    end if;
  end if;
  if p_type = 'bill' and (
       exists (select 1 from ss_supplier_payment_allocations a join ss_supplier_payments x on x.id = a.payment_id where a.bill_id = p_id and x.voided_at is null)
       or exists (select 1 from ss_bills where credits_bill_id = p_id and voided_at is null)) then
    raise exception 'This supplier invoice has payments or credits on it. Void those first.';
  end if;
  select full_name into v_name from profiles where auth_user_id = auth.uid() limit 1;
  execute format('update %I set voided_at = now(), voided_by_name = $1, void_reason = $2 where id = $3 and company_id = $4 and voided_at is null', v_table)
    using v_name, btrim(p_reason), p_id, v_co;
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'Not found, or already voided.'; end if;
  if p_type in ('payment','credit_note') then
    for r in select invoice_id from ss_payment_allocations where payment_id = p_id
             union select invoice_id from ss_credit_notes where id = p_id loop
      perform ss_sync_invoice(r.invoice_id);
      insert into invoice_events (company_id, invoice_id, event_type, actor_name, detail)
      values (v_co, r.invoice_id, 'voided', v_name, format('%s voided — %s', case p_type when 'payment' then 'Payment' else 'Credit note' end, btrim(p_reason)));
    end loop;
  end if;
end $$;

-- ── Reports (JSON, so the 1000-row limit never cuts one short) ─

create or replace function ss_statement(p_party text, p_id uuid, p_from date, p_to date) returns jsonb
language plpgsql stable set search_path = public as $$
declare v_open numeric; v_lines jsonb; v_close numeric;
begin
  perform ss_require_admin();
  select coalesce(sum(amount), 0) into v_open from ss_ledger where party = p_party and party_id = p_id and date < p_from;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.date, x.seq, x.ref), '[]'), v_open + coalesce(sum(x.amount), 0)
    into v_lines, v_close from (
      select date, seq, type, ref, detail, amount, source_id from ss_ledger
      where party = p_party and party_id = p_id and date between p_from and p_to) x;
  return jsonb_build_object('opening', v_open, 'lines', v_lines, 'closing', v_close);
end $$;

-- Who owes what on a date, by days since the invoice date. "unapplied" is
-- money / credits not matched to an invoice, so total always equals the ledger.
create or replace function ss_aged(p_party text, p_as_of date, p_id uuid default null) returns jsonb
language plpgsql stable set search_path = public as $$
declare v jsonb;
begin
  perform ss_require_admin();
  with led as (
    select party_id, sum(amount) as total from ss_ledger
    where party = p_party and date <= p_as_of and (p_id is null or party_id = p_id) group by 1
  ), items as (
    select i.customer_id as party_id, i.issue_date as date, i.total
        - coalesce((select sum(case when p.kind = 'refund' then -a.amount else a.amount end)
            from ss_payment_allocations a join ss_payments p on p.id = a.payment_id
            where a.invoice_id = i.invoice_id and p.voided_at is null and p.date <= p_as_of), 0)
        - coalesce((select sum(n.total) from ss_credit_notes n where n.invoice_id = i.invoice_id and n.voided_at is null and n.date <= p_as_of), 0) as owing
      from ss_invoice_balances i where p_party = 'customer' and i.counts and i.issue_date <= p_as_of
    union all
    select b.supplier_id, b.date, b.total
        - coalesce((select sum(a.amount) from ss_supplier_payment_allocations a join ss_supplier_payments p on p.id = a.payment_id
            where a.bill_id = b.id and p.voided_at is null and p.date <= p_as_of), 0)
        - coalesce((select sum(x.total) from ss_bills x where x.credits_bill_id = b.id and x.voided_at is null and x.date <= p_as_of), 0)
      from ss_bills b where p_party = 'supplier' and b.kind = 'bill' and b.voided_at is null and b.date <= p_as_of
    union all
    select coalesce(customer_id, supplier_id), date, amount from ss_adjustments
      where voided_at is null and date <= p_as_of and (case p_party when 'customer' then customer_id else supplier_id end) is not null
  ), aged as (
    select party_id,
      sum(owing) filter (where p_as_of - date <= 30) as d0,
      sum(owing) filter (where p_as_of - date between 31 and 60) as d30,
      sum(owing) filter (where p_as_of - date between 61 and 90) as d60,
      sum(owing) filter (where p_as_of - date > 90) as d90,
      sum(owing) as owing
    from items where owing > 0 group by 1
  )
  select coalesce(jsonb_agg(to_jsonb(r) order by r.total desc, r.name), '[]') into v from (
    select l.party_id as id, coalesce(c.customer_name, s.name, 'No customer') as name,
      coalesce(c.email, s.email) as email, coalesce(c.mobile, c.telephone, s.mobile, s.phone) as phone,
      coalesce(a.d0, 0) as d0, coalesce(a.d30, 0) as d30, coalesce(a.d60, 0) as d60, coalesce(a.d90, 0) as d90,
      l.total - coalesce(a.owing, 0) as unapplied, l.total
    from led l
    left join aged a on a.party_id is not distinct from l.party_id
    left join customers c on p_party = 'customer' and c.id = l.party_id
    left join suppliers s on p_party = 'supplier' and s.id = l.party_id
    where l.total <> 0 or coalesce(a.owing, 0) <> 0) r;
  return v;
end $$;

-- VAT on the invoice basis: counted on the invoice date, paid or not.
create or replace function ss_vat_report(p_from date, p_to date) returns jsonb
language plpgsql stable set search_path = public as $$
declare v_sales jsonb; v_purch jsonb;
begin
  perform ss_require_admin();
  select coalesce(jsonb_agg(to_jsonb(x) order by x.date, x.ref), '[]') into v_sales from (
    select b.issue_date as date, 'Invoice' as type, b.invoice_ref as ref, b.customer_name as name,
      round(coalesce(i.subtotal, 0), 2) as net, round(coalesce(i.tax_total, 0), 2) as vat, b.total,
      coalesce((select round(sum(t.quantity * t.unit_price), 2) from invoice_items t where t.invoice_id = i.id and t.tax_rate = 0), 0) as zero_net
    from ss_invoice_balances b join invoices i on i.id = b.invoice_id
    where b.counts and b.total <> 0 and b.issue_date between p_from and p_to
    union all
    select n.date, 'Credit note', n.number, c.customer_name, -n.subtotal, -n.tax_total, -n.total,
      -coalesce((select round(sum((l->>'quantity')::numeric * (l->>'unit_price')::numeric), 2)
        from jsonb_array_elements(n.lines) l where (l->>'tax_rate')::numeric = 0), 0)
    from ss_credit_notes n left join customers c on c.id = n.customer_id
    where n.voided_at is null and n.date between p_from and p_to) x;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.date, x.ref), '[]') into v_purch from (
    select b.date, case b.kind when 'bill' then 'Supplier invoice' else 'Supplier credit' end as type, b.bill_number as ref,
      s.name, b.category, case b.kind when 'bill' then 1 else -1 end * b.subtotal as net,
      case b.kind when 'bill' then 1 else -1 end * b.tax_total as vat, case b.kind when 'bill' then 1 else -1 end * b.total as total
    from ss_bills b join suppliers s on s.id = b.supplier_id where b.voided_at is null and b.date between p_from and p_to
    union all
    select date, 'Expense', reference, paid_to, category, subtotal, tax_total, total
    from ss_expenses where voided_at is null and date between p_from and p_to) x;
  return jsonb_build_object('sales', v_sales, 'purchases', v_purch,
    'output_vat', (select coalesce(sum((x->>'vat')::numeric), 0) from jsonb_array_elements(v_sales) x),
    'sales_net',  (select coalesce(sum((x->>'net')::numeric), 0) from jsonb_array_elements(v_sales) x),
    'zero_net',   (select coalesce(sum((x->>'zero_net')::numeric), 0) from jsonb_array_elements(v_sales) x),
    'input_vat',  (select coalesce(sum((x->>'vat')::numeric), 0) from jsonb_array_elements(v_purch) x),
    'purchases_net', (select coalesce(sum((x->>'net')::numeric), 0) from jsonb_array_elements(v_purch) x));
end $$;

create or replace function ss_money_report(p_from date, p_to date) returns jsonb
language plpgsql stable set search_path = public as $$
declare v_months jsonb; v_methods jsonb; v_costs jsonb;
begin
  perform ss_require_admin();
  with m as (
    select date, case kind when 'refund' then -amount else amount end as money_in, 0::numeric as money_out, 0::numeric as sales, 0::numeric as costs
      from ss_payments where voided_at is null
    union all select date, 0, amount, 0, 0 from ss_supplier_payments where voided_at is null
    union all select date, 0, total, 0, subtotal from ss_expenses where voided_at is null
    union all select date, 0, 0, 0, case kind when 'bill' then subtotal else -subtotal end from ss_bills where voided_at is null
    union all select date, 0, 0, -subtotal, 0 from ss_credit_notes where voided_at is null
    union all select b.issue_date, 0, 0, i.subtotal, 0 from ss_invoice_balances b join invoices i on i.id = b.invoice_id where b.counts
  )
  select coalesce(jsonb_agg(to_jsonb(x) order by x.month), '[]') into v_months from (
    select to_char(date, 'YYYY-MM') as month, sum(money_in) as money_in, sum(money_out) as money_out,
           coalesce(sum(sales), 0) as sales, sum(costs) as costs
    from m where date between p_from and p_to group by 1) x;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.method), '[]') into v_methods from (
    select coalesce(method, 'Not recorded') as method, sum(money_in) as money_in, sum(money_out) as money_out from (
      select method, case kind when 'refund' then -amount else amount end as money_in, 0::numeric as money_out from ss_payments where voided_at is null and date between p_from and p_to
      union all select method, 0, amount from ss_supplier_payments where voided_at is null and date between p_from and p_to
      union all select method, 0, total from ss_expenses where voided_at is null and date between p_from and p_to) z group by 1) x;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.net desc), '[]') into v_costs from (
    select category, sum(net) as net, sum(vat) as vat from (
      select category, case kind when 'bill' then subtotal else -subtotal end as net, case kind when 'bill' then tax_total else -tax_total end as vat
        from ss_bills where voided_at is null and date between p_from and p_to
      union all select category, subtotal, tax_total from ss_expenses where voided_at is null and date between p_from and p_to) z group by 1) x;
  return jsonb_build_object('months', v_months, 'methods', v_methods, 'costs', v_costs);
end $$;

create or replace function ss_overview() returns jsonb
language plpgsql stable set search_path = public as $$
declare v_start date := date_trunc('month', ss_today())::date;
begin
  perform ss_require_admin();
  return jsonb_build_object(
    'owed_to_us', (select coalesce(sum(amount), 0) from ss_ledger where party = 'customer'),
    'we_owe',     (select coalesce(sum(amount), 0) from ss_ledger where party = 'supplier'),
    'month_in',   (select coalesce(sum(case kind when 'refund' then -amount else amount end), 0) from ss_payments where voided_at is null and date >= v_start),
    'month_out',  (select coalesce(sum(amount), 0) from ss_supplier_payments where voided_at is null and date >= v_start)
                + (select coalesce(sum(total), 0) from ss_expenses where voided_at is null and date >= v_start),
    'bills_due',  (select coalesce(jsonb_agg(to_jsonb(x) order by x.due_date), '[]') from (
        select id, supplier_name, bill_number, due_date, balance from ss_bill_balances
        where balance > 0 and due_date <= ss_today() + 7 order by due_date limit 20) x),
    'on_account', (select coalesce(sum(p.amount - coalesce((select sum(a.amount) from ss_payment_allocations a where a.payment_id = p.id), 0)), 0)
        from ss_payments p where p.voided_at is null and p.kind = 'payment'),
    -- Should be empty: an invoice says Paid but the money is not recorded.
    'paid_but_owing', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from (
        select invoice_id, invoice_ref, customer_name, total, balance from ss_invoice_balances
        where status = 'paid' and balance > 0 order by issue_date limit 50) x));
end $$;

-- ── Who may run what ──────────────────────────────────────────

revoke execute on function ss_next_number(uuid, text, text), ss_sync_invoice(uuid),
  ss_auto_payment(uuid, numeric, date, text, text, text, uuid), ss_allocate(uuid, jsonb),
  ss_stamp_entry(), ss_check_links(), ss_on_invoice_change(), ss_on_invoice_delete(), ss_on_attempt_completed()
  from public, anon, authenticated;
revoke execute on function ss_is_admin(), ss_require_admin(), ss_record_payment(jsonb), ss_allocate_payment(uuid, jsonb),
  ss_create_credit_note(jsonb), ss_record_supplier_payment(jsonb), ss_void(text, uuid, text), ss_statement(text, uuid, date, date),
  ss_aged(text, date, uuid), ss_vat_report(date, date), ss_money_report(date, date), ss_overview()
  from public, anon;
grant execute on function ss_is_admin(), ss_require_admin(), ss_record_payment(jsonb), ss_allocate_payment(uuid, jsonb),
  ss_create_credit_note(jsonb), ss_record_supplier_payment(jsonb), ss_void(text, uuid, text), ss_statement(text, uuid, date, date),
  ss_aged(text, date, uuid), ss_vat_report(date, date), ss_money_report(date, date), ss_overview()
  to authenticated;

-- ── Invoices already paid before SavvySage ────────────────────

do $$
declare i record; a record;
begin
  for i in select * from invoices where status = 'paid' and coalesce(total, 0) > 0 order by coalesce(paid_at, created_at) loop
    if exists (select 1 from ss_payment_allocations where invoice_id = i.id) then continue; end if;
    select id, amount, resolved_at into a from invoice_payment_attempts
      where invoice_id = i.id and status = 'completed' order by resolved_at desc nulls last limit 1;
    perform ss_auto_payment(i.id, coalesce(a.amount, i.total),
      coalesce((coalesce(i.paid_at, a.resolved_at) at time zone 'Africa/Johannesburg')::date, i.issue_date, i.created_at::date),
      i.payment_method, i.payfast_payment_id,
      case when i.payfast_payment_id is not null then 'payfast' else 'backfill' end, a.id);
  end loop;
end $$;
