-- My Tasks (on My Jobs): people tick off their own planner tasks.
--
-- Only Plumbing admins can write to planner_entries, so this function lets
-- anyone change just the done mark, and only on a task that is theirs.
create or replace function public.set_my_task_done(p_id uuid, p_done boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update planner_entries
  set is_done = coalesce(p_done, false)
  where id = p_id
    and kind = 'task'
    and profile_id = get_my_profile_id();
  if not found then
    raise exception 'This task is no longer yours, or it was deleted. Refresh the page.' using errcode = '42501';
  end if;
end;
$$;

revoke all on function public.set_my_task_done(uuid, boolean) from public, anon;
grant execute on function public.set_my_task_done(uuid, boolean) to authenticated;
