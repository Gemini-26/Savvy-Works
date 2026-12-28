-- Change log for the everyday records: when somebody edits or deletes a
-- customer, lead, supplier, quote, invoice, job or purchase order,
-- record_change_log keeps who did it, when, and each field's old -> new value
-- (addresses incl. Province). A deletion keeps what the record held.
--
--   * Written only by the trigger below, for signed-in people; imports and
--     background jobs are not logged. Admins can read it, nobody can edit it.
--   * Logging can never block a save: a problem in here is only a warning.
--   * "Province" on screen is stored in the county / site_county /
--     supplier_county columns. Those keep their names so phones and the
--     Android app still running an older version carry on working.

create table if not exists public.record_change_log (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid references public.companies(id) on delete cascade,
  table_name    text not null,
  record_id     uuid not null,        -- no foreign key: the log outlives the record
  record_name   text,
  action        text not null default 'edited' check (action in ('edited', 'deleted')),
  -- [{ "field": "site_county", "from": "Gauten", "to": "Gauteng" }, ...]
  -- For a deletion: every filled-in field, with "to" null.
  changes       jsonb not null,
  done_by       uuid references public.profiles(id) on delete set null,
  done_by_name  text,
  created_at    timestamptz not null default now()
);

create index if not exists record_change_log_company_idx
  on public.record_change_log (company_id, created_at desc);
create index if not exists record_change_log_record_idx
  on public.record_change_log (table_name, record_id, created_at desc);

alter table public.record_change_log enable row level security;
revoke all on public.record_change_log from anon, authenticated;
grant select on public.record_change_log to authenticated;

drop policy if exists record_change_log_admin_select on public.record_change_log;
create policy record_change_log_admin_select on public.record_change_log
  for select to authenticated
  using (company_id = get_my_company_id() and get_my_role() = 'admin');

create or replace function public.log_record_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old     jsonb := to_jsonb(old);
  v_new     jsonb := case when tg_op = 'DELETE' then '{}'::jsonb else to_jsonb(new) end;
  v_row     jsonb := case when tg_op = 'DELETE' then v_old else v_new end;
  v_changes jsonb;
  v_me      uuid;
  v_name    text;
begin
  if auth.uid() is null then return null; end if;

  -- A field a table doesn't have is null on both sides, so it never shows.
  -- Long texts (terms, notes) are cut to 500 characters.
  select jsonb_agg(jsonb_build_object('field', f, 'from', left(v_old ->> f, 500), 'to', left(v_new ->> f, 500)) order by ord)
    into v_changes
  from unnest(array[
    'customer_name', 'name', 'title', 'company_name', 'full_name', 'supplier_name', 'contact_name',
    'contact_email', 'contact_telephone', 'contact_mobile', 'job_title', 'customer_type',
    'email', 'phone', 'telephone', 'mobile', 'fax', 'website', 'status', 'active', 'payment_status', 'payment_method', 'priority', 'region',
    'address', 'city', 'county', 'postcode', 'country',
    'site_company', 'site_contact_name', 'site_contact_email', 'site_telephone', 'site_mobile',
    'site_address', 'site_city', 'site_county', 'site_postcode', 'site_country', 'site_notes',
    'supplier_contact_name', 'supplier_address', 'supplier_city', 'supplier_county',
    'supplier_postcode', 'supplier_phone', 'supplier_mobile', 'supplier_email',
    'customer_id', 'supplier_id', 'assigned_to', 'issue_date', 'due_date', 'valid_until',
    'start_date', 'scheduled_for', 'complete_by', 'total', 'payment_terms', 'payment_terms_days',
    'credit_limit', 'discount', 'vat_no', 'company_reg', 'description', 'notes', 'terms'
  ]) with ordinality as u(f, ord)
  where coalesce(v_old ->> f, '') <> coalesce(v_new ->> f, '');

  -- An edit that touched nothing we watch isn't logged; a deletion always is.
  if v_changes is null and tg_op <> 'DELETE' then return null; end if;

  select id, full_name into v_me, v_name from profiles where auth_user_id = auth.uid() limit 1;

  insert into record_change_log (company_id, table_name, record_id, record_name, action, changes, done_by, done_by_name)
  values (
    (v_row ->> 'company_id')::uuid, tg_table_name, (v_row ->> 'id')::uuid,
    coalesce(v_row ->> 'invoice_ref', v_row ->> 'quote_ref', v_row ->> 'job_ref', v_row ->> 'po_ref',
             v_row ->> 'lead_ref', v_row ->> 'customer_name', v_row ->> 'name', v_row ->> 'title'),
    case when tg_op = 'DELETE' then 'deleted' else 'edited' end,
    coalesce(v_changes, '[]'::jsonb), v_me, v_name);
  return null;
exception when others then
  raise warning 'record_change_log: % (%)', sqlerrm, tg_table_name;
  return null;
end;
$$;

revoke all on function public.log_record_change() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['customers', 'leads', 'suppliers', 'quotes', 'invoices', 'jobs', 'purchase_orders'] loop
    execute format('drop trigger if exists trg_record_change_log on public.%I', t);
    execute format('create trigger trg_record_change_log after update or delete on public.%I
                    for each row execute function public.log_record_change()', t);
  end loop;
end;
$$;
