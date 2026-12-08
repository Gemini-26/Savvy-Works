-- ──────────────────────────────────────────────────────────────
-- TOOL CHECKS BELONG TO THE PERSON, NOT THE VEHICLE
--
-- A tool check is done under Tools & Inventory › {person}: it counts the
-- tools in that person's own Tools list(s) (asset_lists, list_type 'tools'),
-- which already hold each tool with its quantity. The vehicle they drive
-- is recorded on the check when they have one, but is optional.
--
-- So the separate per-vehicle tool list from 20261208090000 is not needed:
-- vehicle_tool_items is dropped (it only held the seeded copy of Happy's
-- sheet, which is the same as his "Happy Tools" list). No checks exist yet.
--
-- Saved items now look like:
--   [{ key (asset_list_items.id), asset_id, list, name, expected, actual, serial, note }]
-- ──────────────────────────────────────────────────────────────

drop table if exists vehicle_tool_items;

alter table tool_checks alter column vehicle_id drop not null;

create or replace function tool_checks_stamp()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_vehicle assets%rowtype;
begin
  if new.vehicle_id is not null then
    select * into v_vehicle from assets where id = new.vehicle_id;
    if v_vehicle.id is null or v_vehicle.asset_group <> 'vehicle' then
      raise exception 'That asset is not a vehicle.';
    end if;
  end if;
  if new.technician_id is null then
    raise exception 'Choose the person whose tools are being checked.';
  end if;
  if jsonb_typeof(new.items) <> 'array' or jsonb_array_length(new.items) = 0 then
    raise exception 'There are no tools to check.';
  end if;
  if exists (select 1 from jsonb_array_elements(new.items) i
              where jsonb_typeof(i->'actual') <> 'number' or jsonb_typeof(i->'expected') <> 'number') then
    raise exception 'Every tool needs its expected and actual count.';
  end if;
  if coalesce(new.admin_signature, '') not like 'data:image/png;base64,%' then
    raise exception 'The person doing the check must sign it.';
  end if;
  if length(trim(coalesce(new.annexure_text, ''))) = 0 then
    raise exception 'The annexure wording is missing.';
  end if;

  new.checked_by           := coalesce(get_my_profile_id(), new.checked_by);
  new.checked_by_name      := coalesce((select full_name from profiles where id = new.checked_by), new.checked_by_name);
  new.admin_signed_at      := now();
  new.created_at           := now();
  new.vehicle_registration := v_vehicle.registration;
  new.vehicle_code         := v_vehicle.vehicle_code;
  new.technician_name      := (select full_name from profiles where id = new.technician_id);
  new.items_count          := jsonb_array_length(new.items);
  new.missing_count        := (select count(*) from jsonb_array_elements(new.items) i
                                where (i->>'actual')::numeric < (i->>'expected')::numeric);
  new.missing_units        := (select coalesce(sum(greatest(0, (i->>'expected')::numeric - (i->>'actual')::numeric)), 0)
                                from jsonb_array_elements(new.items) i);

  -- The technician always signs afterwards, through sign_tool_check().
  new.technician_comments     := null;
  new.technician_signature    := null;
  new.technician_signed_at    := null;
  new.technician_signed_where := null;
  return new;
end;
$$;

-- ──────────────────────────────────────────────────────────────
-- DONE.
-- ──────────────────────────────────────────────────────────────
