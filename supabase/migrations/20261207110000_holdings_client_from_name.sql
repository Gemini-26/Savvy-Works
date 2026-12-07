-- Savvy Holdings: a trailer's client comes from its name.
--
-- When a driver or manager types a trailer name ("SPUR 5 TAWNY CREEK") the app
-- works out the client ("SPUR"). If that client does not exist yet it must be
-- created, but only managers may insert into holdings_clients. This function
-- lets anyone who uses the Holdings app find-or-create a client by name, and
-- nothing else (no insurance, contacts or notes edits).

create or replace function public.holdings_client_for_name(p_name text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name    text := upper(regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g'));
  v_company uuid := get_my_company_id();
  v_id      uuid;
begin
  if not can_use_holdings() then
    raise exception 'Only Savvy Holdings people can add trailer clients.' using errcode = '42501';
  end if;
  if v_name = '' or length(v_name) > 120 then
    raise exception 'Give the client a name.' using errcode = '22023';
  end if;

  select id into v_id
  from holdings_clients
  where company_id = v_company and upper(trim(name)) = v_name
  order by is_active desc, created_at
  limit 1;

  if v_id is not null then
    -- A client that was hidden ("no longer a client") is back.
    update holdings_clients set is_active = true where id = v_id and not is_active;
    return v_id;
  end if;

  insert into holdings_clients (company_id, name, insured, notes)
  values (v_company, v_name, false, 'Added from a trailer name')
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.holdings_client_for_name(text) from public, anon;
grant execute on function public.holdings_client_for_name(text) to authenticated;
