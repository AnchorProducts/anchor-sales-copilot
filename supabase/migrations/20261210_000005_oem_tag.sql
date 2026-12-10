-- The OEM tag: only the people on it see rep agreements and the manufacturer
-- rep list. Admins included — an admin who needs them tags themselves.
--
-- The tag is a tool_user_access grant with tool_key 'oem', assigned in Manage
-- Tools exactly like Mobile Showcase ('showcase'). Nothing new to store.
--
-- What it protects:
--   * rep agreement files: assets rows with category rep_agreement_pdf/_docx,
--     and storage files under knowledge/internal/rep-agreements/
--   * the manufacturer rep list: internal_contacts and
--     internal_contact_memberships (only that list uses them)
--
-- How: RESTRICTIVE policies. They are ANDed with whatever permissive policies
-- these tables already have, so every existing rule still applies and this one
-- adds "…and, for these rows, you hold the OEM tag". The service role (server
-- routes, the website's server) bypasses RLS as before; the app's server
-- routes check the tag themselves.

-- 1. Does the signed-in user hold a grant? Security definer so it can read
--    tool_user_access regardless of that table's own policies.
create or replace function public.has_tool_grant(p_key text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.tool_user_access
     where tool_key = p_key and user_id = auth.uid()
  );
$$;

grant execute on function public.has_tool_grant(text) to authenticated, anon;

-- 2. Rep agreement rows in the shared assets table.
drop policy if exists "oem tag - rep agreements" on public.assets;
create policy "oem tag - rep agreements"
  on public.assets
  as restrictive
  for select
  to public
  using (
    (
      coalesce(category_key, '') not in ('rep_agreement_pdf', 'rep_agreement_docx')
      and coalesce(path, '') not ilike 'internal/rep-agreements/%'
    )
    or public.has_tool_grant('oem')
  );

-- 3. Rep agreement files in storage.
drop policy if exists "oem tag - rep agreement files" on storage.objects;
create policy "oem tag - rep agreement files"
  on storage.objects
  as restrictive
  for select
  to public
  using (
    bucket_id <> 'knowledge'
    or name not ilike 'internal/rep-agreements/%'
    or public.has_tool_grant('oem')
  );

-- 4. The manufacturer rep list. Make sure RLS is on for both tables first: a
--    restrictive policy does nothing on a table without it. If it had to be
--    switched on here, give internal staff back what they had (it was open),
--    so the OEM rule below is the only change.
do $$
declare
  t text;
begin
  foreach t in array array['internal_contacts', 'internal_contact_memberships'] loop
    if not (select relrowsecurity from pg_class where oid = ('public.' || t)::regclass) then
      execute format('alter table public.%I enable row level security', t);
      execute format(
        'create policy "internal staff" on public.%I for all to authenticated
           using (exists (select 1 from public.profiles where id = auth.uid() and role in (''admin'', ''anchor_rep'')))
           with check (exists (select 1 from public.profiles where id = auth.uid() and role in (''admin'', ''anchor_rep'')))',
        t
      );
    end if;
  end loop;
end $$;

drop policy if exists "oem tag - manufacturer rep list" on public.internal_contacts;
create policy "oem tag - manufacturer rep list"
  on public.internal_contacts
  as restrictive
  for all
  to public
  using (public.has_tool_grant('oem'))
  with check (public.has_tool_grant('oem'));

drop policy if exists "oem tag - manufacturer rep list" on public.internal_contact_memberships;
create policy "oem tag - manufacturer rep list"
  on public.internal_contact_memberships
  as restrictive
  for all
  to public
  using (public.has_tool_grant('oem'))
  with check (public.has_tool_grant('oem'));

notify pgrst, 'reload schema';
