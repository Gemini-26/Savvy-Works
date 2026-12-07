-- Policies & procedures for Savvy Holdings.
--
-- Until now a document was for Everyone / Admins / Technicians / specific
-- people, and (since 2026-12-07) Everyone / Admins / Technicians meant Plumbing
-- only. Three more audiences:
--   driver    Holdings drivers (everyone in Holdings except its admins)
--   holdings  everyone in Holdings
--   everyone  everyone in both divisions
-- policy_audience_includes() is the one rule for "does this document apply to
-- this person"; the app's appliesTo() (src/modules/policies/policyStats.js)
-- mirrors it.

alter table public.policy_documents drop constraint if exists policy_documents_audience_check;
alter table public.policy_documents
  add constraint policy_documents_audience_check
  check (audience in ('all', 'admin', 'technician', 'driver', 'holdings', 'everyone', 'specific'));

create or replace function public.policy_audience_includes(
  p_audience    text,
  p_profile_ids uuid[],
  p_profile_id  uuid,
  p_role        text,
  p_division    text
)
returns boolean
language sql
immutable
as $fn$
  select case
    when p_audience = 'specific' then p_profile_id = any(coalesce(p_profile_ids, '{}'))
    when p_audience = 'everyone' then true
    when p_audience = 'holdings' then p_division = 'holdings'
    when p_audience = 'driver'   then p_division = 'holdings' and p_role <> 'admin'
    -- all / admin / technician: Plumbing's documents
    when coalesce(p_division, 'plumbing') = 'holdings' then false
    when p_audience = 'all'      then true
    else p_audience = p_role
  end
$fn$;

-- Reading: as before, plus the new audiences.
drop policy if exists "policy_documents_select" on policy_documents;
create policy "policy_documents_select"
  on policy_documents for select
  using (
    company_id = get_my_company_id()
    and (
      get_my_role() = 'admin'
      or audience in ('all', 'everyone')
      or audience = get_my_role()
      or (audience in ('holdings', 'driver') and get_my_division() = 'holdings')
      or (
        audience = 'specific'
        and (
          get_my_profile_id() = any(audience_profile_ids)
          or (get_my_role() = 'technician' and cardinality(audience_team_member_ids) > 0)
        )
      )
    )
  );

-- Publishing accepts the new audiences (otherwise unchanged).
CREATE OR REPLACE FUNCTION public.publish_policy_document(p_title text, p_description text, p_audience text, p_content_html text, p_source_file_name text DEFAULT NULL::text, p_replaces uuid DEFAULT NULL::uuid, p_audience_profiles uuid[] DEFAULT '{}'::uuid[], p_audience_team_members uuid[] DEFAULT '{}'::uuid[])
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_old      policy_documents%rowtype;
  v_version  integer := 1;
  v_new      uuid;
  v_audience text := coalesce(p_audience, 'all');
  v_profiles uuid[] := '{}';
  v_members  uuid[] := '{}';
begin
  if btrim(coalesce(p_title, '')) = '' then
    raise exception 'Give the document a title.';
  end if;
  if btrim(coalesce(p_content_html, '')) = '' then
    raise exception 'The document is empty.';
  end if;
  if v_audience not in ('all', 'admin', 'technician', 'driver', 'holdings', 'everyone', 'specific') then
    raise exception 'Choose who has to sign this document.';
  end if;

  if v_audience = 'specific' then
    v_profiles := coalesce(array(select distinct x from unnest(p_audience_profiles) as x), '{}');
    v_members  := coalesce(array(select distinct x from unnest(p_audience_team_members) as x), '{}');
    if cardinality(v_profiles) + cardinality(v_members) = 0 then
      raise exception 'Choose at least one person who has to sign this document.';
    end if;
    if (select count(*) from profiles where id = any(v_profiles) and company_id = get_my_company_id() and is_active) <> cardinality(v_profiles)
       or (select count(*) from team_members where id = any(v_members) and company_id = get_my_company_id() and is_active) <> cardinality(v_members) then
      raise exception 'One of the people you chose could not be found. Reload the page and choose again.';
    end if;
  end if;

  if p_replaces is not null then
    select * into v_old from policy_documents where id = p_replaces for update;
    if not found then
      raise exception 'The document being replaced was not found.';
    end if;
    if v_old.status = 'superseded' then
      raise exception 'That version has already been replaced by a newer one.';
    end if;
    v_version := v_old.version + 1;
    update policy_documents set status = 'superseded' where id = p_replaces;
  end if;

  insert into policy_documents (
    title, description, audience, audience_profile_ids, audience_team_member_ids,
    version, replaces_id, content_html, source_file_name, created_by
  )
  values (
    btrim(p_title),
    nullif(btrim(coalesce(p_description, '')), ''),
    v_audience,
    v_profiles,
    v_members,
    v_version,
    p_replaces,
    p_content_html,
    p_source_file_name,
    (select id from profiles where auth_user_id = auth.uid())
  )
  returning id into v_new;

  return v_new;
end;
$function$;

-- Signing uses the shared rule (otherwise unchanged).
CREATE OR REPLACE FUNCTION public.sign_policy_document(p_document_id uuid, p_signature text, p_agreed boolean, p_user_agent text DEFAULT NULL::text, p_answers jsonb DEFAULT NULL::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_profile profiles%rowtype;
  v_doc     policy_documents%rowtype;
begin
  select * into v_profile from profiles where auth_user_id = auth.uid() and is_active;
  if not found then
    raise exception 'You need to be signed in to sign a document.';
  end if;

  select * into v_doc from policy_documents where id = p_document_id and company_id = v_profile.company_id;
  if not found then
    raise exception 'Document not found.';
  end if;
  if not policy_audience_includes(
       v_doc.audience, v_doc.audience_profile_ids,
       v_profile.id, v_profile.role, v_profile.division
  ) then
    raise exception 'This document is not assigned to you.';
  end if;

  return policy_store_signature(
    v_doc, v_profile.id, null, v_profile.full_name, v_profile.role,
    p_signature, p_agreed, p_user_agent, p_answers, 'self', null, null
  );
end;
$function$;
