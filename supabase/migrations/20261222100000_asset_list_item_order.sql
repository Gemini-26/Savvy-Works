-- ──────────────────────────────────────────────────────────────
-- DRAG TO REORDER THE ITEMS IN A TOOLS / INVENTORY LIST
--
-- List items had no saved order: they came back in whatever order the
-- table happened to hold them, so changing a quantity could move the
-- item. sort_order is the order the admin dragged them into; an item
-- added later has none and goes to the bottom, oldest first.
-- ──────────────────────────────────────────────────────────────

alter table asset_list_items add column if not exists sort_order integer;

-- Start from the order the lists show today (ctid = where the row sits),
-- because every item of a duplicated list has the same created_at.
update asset_list_items i
set sort_order = o.pos
from (
  select id, row_number() over (partition by list_id order by ctid) as pos
  from asset_list_items
) o
where o.id = i.id and i.sort_order is null;

-- Save a list's whole order in one go. SECURITY INVOKER on purpose: the
-- caller's own row level security applies, so only an admin can do it.
create or replace function reorder_asset_list_items(p_list_id uuid, p_item_ids uuid[])
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_count integer;
begin
  update asset_list_items i
  set sort_order = o.pos
  from unnest(p_item_ids) with ordinality as o(id, pos)
  where i.id = o.id and i.list_id = p_list_id;
  get diagnostics v_count = row_count;
  if v_count = 0 then
    raise exception 'The new order was not saved. Refresh the page and try again.';
  end if;
end;
$$;

revoke all on function reorder_asset_list_items(uuid, uuid[]) from public, anon;
grant execute on function reorder_asset_list_items(uuid, uuid[]) to authenticated;

-- A duplicated list keeps the order of the original (otherwise unchanged
-- from 20261020090000).
create or replace function duplicate_asset_list(
  p_list_id     uuid,
  p_name        text default null,
  p_assigned_to uuid default null
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_src      asset_lists%rowtype;
  v_new_list uuid;
  v_new_asset uuid;
  r          record;
  v_now      timestamptz := now();
  v_pos      integer := 0;
begin
  select * into v_src from asset_lists where id = p_list_id;
  if not found then
    raise exception 'List not found.';
  end if;

  insert into asset_lists (name, list_type, assigned_to)
  values (coalesce(nullif(btrim(p_name), ''), v_src.name || ' (copy)'), v_src.list_type, p_assigned_to)
  returning id into v_new_list;

  -- Deactivated assets stay behind: they can't be held by anyone and
  -- the list screens already hide them.
  for r in
    select i.quantity, a.*
    from asset_list_items i
    join assets a on a.id = i.asset_id
    where i.list_id = p_list_id
      and a.active is not false
    order by i.sort_order nulls last, i.created_at, a.name
  loop
    -- A clone made for a technician is a fresh unit issued to them (their
    -- own kit, not a storeroom loan), so owner and holder are both them.
    insert into assets (
      name, item_kind, asset_group, category_id, value, condition,
      owner_id, holder_id, status, since
    ) values (
      r.name, r.item_kind, 'tool_inventory', r.category_id, r.value,
      coalesce(r.condition, 'Good'),
      p_assigned_to, p_assigned_to,
      case when p_assigned_to is null then 'warehouse' else 'with_owner' end,
      case when p_assigned_to is null then null else v_now end
    )
    returning id into v_new_asset;

    v_pos := v_pos + 1;
    insert into asset_list_items (list_id, asset_id, quantity, sort_order)
    values (v_new_list, v_new_asset, coalesce(r.quantity, 1), v_pos);

    if p_assigned_to is not null then
      insert into asset_checkout_log (asset_id, action, to_id, condition_out, comment_out)
      values (v_new_asset, 'checked_out', p_assigned_to, coalesce(r.condition, 'Good'),
              'Cloned from "' || v_src.name || '" list duplication');
    end if;
  end loop;

  return v_new_list;
end;
$$;

grant execute on function duplicate_asset_list(uuid, text, uuid) to authenticated;

-- ──────────────────────────────────────────────────────────────
-- DONE.
-- ──────────────────────────────────────────────────────────────
