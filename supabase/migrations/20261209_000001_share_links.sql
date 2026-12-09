-- Short share links for Resource Library documents.
--
-- A rep picks one sheet, or a cart of sheets from several tackle boxes, and
-- gets back a public link named after it:
--
--   <app>/s/Duct-Frame-Sales-Sheet
--   <app>/s/Duct-Frame-Documents      then -2, -3 … for other carts given the
--                                      same name
--
-- `code` holds that name. Unique ignoring case, since a link retyped from an
-- email may not keep its capitals.
--
--   one PDF or image → opens the file itself, under its readable name
--   anything else    → a small Anchor-branded page listing the documents, each
--                      viewable / downloadable, plus "Download all (.zip)"
--
-- items: ordered array of { "path": "<knowledge bucket path>", "name": "<readable
-- name, no extension>" }. Only customer-facing files are accepted (the API checks
-- isShareablePath); the file routes check again before serving.
--
-- Server-only: RLS on with no policies, so only the service role reads/writes.

create table if not exists public.share_links (
  code            text primary key,
  title           text not null,
  items           jsonb not null,
  created_by      uuid references auth.users(id) on delete set null,
  created_at      timestamptz not null default now(),
  open_count      integer not null default 0,
  last_opened_at  timestamptz
);

create unique index if not exists share_links_code_lower_idx
  on public.share_links (lower(code));

create index if not exists share_links_created_by_idx
  on public.share_links (created_by, created_at desc);

alter table public.share_links enable row level security;

notify pgrst, 'reload schema';
