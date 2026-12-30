-- ============================================================
-- Login screen pictures, 2026-12-30
--
-- Settings › General Settings › Login Screen lets an admin put a picture on
-- each tab of the login page. Two things are needed for that:
--
--   * A public storage bucket `login-pictures`, path {company_id}/{file}.
--     Public because the login page is shown before anyone has signed in. Only
--     admins can add or remove files, and only pictures of at most 2 MB (the
--     app shrinks them first).
--   * login_screen(): the ONE part of the company settings that a signed-out
--     visitor may read (picture, style and colour per tab). The settings table
--     itself stays closed to them.
-- ============================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('login-pictures', 'login-pictures', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public             = true,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Public links work without these; they let admins list, add and delete.
drop policy if exists "login_pictures_select" on storage.objects;
create policy "login_pictures_select"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'login-pictures'
    and get_my_role() = 'admin'
    and (storage.foldername(name))[1] = get_my_company_id()::text
  );

drop policy if exists "login_pictures_insert" on storage.objects;
create policy "login_pictures_insert"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'login-pictures'
    and get_my_role() = 'admin'
    and (storage.foldername(name))[1] = get_my_company_id()::text
  );

drop policy if exists "login_pictures_delete" on storage.objects;
create policy "login_pictures_delete"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'login-pictures'
    and get_my_role() = 'admin'
    and (storage.foldername(name))[1] = get_my_company_id()::text
  );

-- There is one company; the oldest settings row wins if that ever changes.
create or replace function public.login_screen()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select s.settings -> 'loginScreen'
       from company_settings s
       join companies c on c.id = s.company_id
      order by c.created_at
      limit 1),
    '{}'::jsonb
  );
$$;

revoke all on function public.login_screen() from public;
grant execute on function public.login_screen() to anon, authenticated;
