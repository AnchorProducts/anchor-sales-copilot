-- Admin announcements (/admin/announcements): a log of every message an admin
-- sent to an audience of app users by push and/or email. Sending works without
-- this table; it only powers the "Sent" history on that page.
create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null,
  link_path text,
  audience text not null check (audience in ('everyone', 'internal', 'external')),
  via_push boolean not null default false,
  via_email boolean not null default false,
  people integer not null default 0,
  push_devices integer not null default 0,
  emails_sent integer not null default 0,
  sent_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists announcements_created_at_idx on public.announcements (created_at desc);

-- Read and written only by the server (service role) behind the admin API.
alter table public.announcements enable row level security;

notify pgrst, 'reload schema';
