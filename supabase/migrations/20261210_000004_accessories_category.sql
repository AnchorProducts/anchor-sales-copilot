-- "Accessories": every accessory data sheet in one internal-only place.
--
-- The sheets live in ONE storage folder: knowledge/accessories-fastners/.
-- Drop a file there (Supabase dashboard → Storage → knowledge →
-- accessories-fastners) and it appears, with nothing else to do:
--
--   App              Resource Library → Internal assets → "Accessories"
--   Internal Portal  Documents → category "Accessories"
--
-- Both read the shared `assets` table; the trigger below keeps it in step with
-- the folder (a file added is listed, a file removed is unlisted, a rename
-- follows). Every row is visibility 'internal', and the app's path rules treat
-- accessories-fastners/ like internal/: the public document link, the website
-- literature page and share links all refuse it. External reps never see them.

-- 1. The category, as both surfaces label it.
insert into public.asset_categories (key, label, default_visibility, applies_to, sort_order, is_required)
values ('accessories', 'Accessories', 'internal', 'any', 180, false)
on conflict (key) do nothing;

-- 2. The box the app shows them in: an internal docs list, like Independent
--    Rep Agreements.
insert into public.products (name, active, section, internal_kind, hidden, created_at, updated_at)
select 'Accessories', true, 'internal_assets', 'docs_list', false, now(), now()
where not exists (
  select 1 from public.products where section = 'internal_assets' and name = 'Accessories'
);

-- 3. Keep `assets` in step with the folder.
create or replace function public.sync_accessory_sheet()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  folder constant text := 'accessories-fastners/';
  box uuid;
  file text;
begin
  -- A file leaving the folder (deleted, or renamed/moved away). OLD only
  -- exists on DELETE/UPDATE and NEW only on INSERT/UPDATE, so each is read
  -- inside its own branch.
  if tg_op in ('DELETE', 'UPDATE') then
    if old.bucket_id = 'knowledge' and old.name like folder || '%' then
      delete from public.assets where path = old.name;
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;

  -- A file arriving (uploaded, or renamed/moved in).
  if new.bucket_id = 'knowledge' and new.name like folder || '%' then
    file := regexp_replace(new.name, '^.*/', '');
    -- Supabase's empty-folder marker is not a document.
    if file <> '' and file <> '.emptyFolderPlaceholder' then
      select id into box from public.products
       where section = 'internal_assets' and name = 'Accessories'
       limit 1;
      if not exists (select 1 from public.assets where path = new.name) then
        insert into public.assets
          (product_id, title, type, path, visibility, category_key, scope, created_at, last_updated)
        values (
          box,
          -- The file's own name without its extension: "FAB - 30-30 Bracket".
          regexp_replace(file, '\.[A-Za-z0-9]+$', ''),
          case when lower(file) ~ '\.(png|jpe?g|webp|gif|heic)$' then 'image' else 'document' end,
          new.name,
          'internal',
          'accessories',
          'product',
          now(),
          now()
        );
      end if;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists sync_accessory_sheet on storage.objects;
create trigger sync_accessory_sheet
  after insert or update of name or delete on storage.objects
  for each row execute function public.sync_accessory_sheet();

-- 4. Anything already in the folder.
insert into public.assets
  (product_id, title, type, path, visibility, category_key, scope, created_at, last_updated)
select
  (select id from public.products where section = 'internal_assets' and name = 'Accessories' limit 1),
  regexp_replace(regexp_replace(o.name, '^.*/', ''), '\.[A-Za-z0-9]+$', ''),
  case when lower(o.name) ~ '\.(png|jpe?g|webp|gif|heic)$' then 'image' else 'document' end,
  o.name,
  'internal',
  'accessories',
  'product',
  now(),
  now()
from storage.objects o
where o.bucket_id = 'knowledge'
  and o.name like 'accessories-fastners/%'
  and regexp_replace(o.name, '^.*/', '') not in ('', '.emptyFolderPlaceholder')
  and not exists (select 1 from public.assets a where a.path = o.name);

notify pgrst, 'reload schema';
