-- Mobile showcase calendar: requests, bookings and blockout dates.
--
-- One person keeps the truck's calendar (Warren, plus admins). Requests come in
-- from two places:
--   internal — an Anchor rep asks from the app (/dashboard/showcase-calendar)
--   external — someone fills in the "mobile-showcase" form on anchorp.com, which
--              lands in site_form_lead. The app copies those rows in here the
--              next time the keeper opens the requests list (form_lead_id keeps
--              that idempotent), so the website needs no change for intake.
--
-- Approving a request puts a booking on the calendar. The keeper can also add,
-- move, resize and delete entries by hand, and block out dates the truck is
-- unavailable.
--
-- This calendar is INTERNAL. It does not touch site_showcase_stop, the public
-- schedule marketing publishes on anchorp.com.
--
-- WHO CAN DO WHAT
--   Edit:  only through the app's API on the service-role key, after checking
--          the caller holds the 'showcase' grant in tool_user_access or is an
--          admin. No write policies exist, so a browser session cannot write.
--   Read:  every internal user, so the calendar shows view-only in the app and
--          in the Anchor Internal Portal. "Internal" means an app role of admin
--          or anchor_rep, or an issued portal_invites row (the portal's own
--          allow-list). External reps never see it.
--   Requests carry a requester's phone and email, so only the requester (their
--   own internal requests) can read them directly. The keeper reads all of them
--   through the API.

create table if not exists public.showcase_requests (
  id              uuid primary key default gen_random_uuid(),
  source          text not null check (source in ('internal', 'external')),
  -- The website form submission this came from. Unique, so a re-sync is a no-op.
  form_lead_id    uuid unique references public.site_form_lead(id) on delete set null,
  requested_by    uuid references auth.users(id) on delete set null,
  contact_name    text,
  contact_email   text,
  contact_phone   text,
  company         text,
  event           text,
  city            text,
  state           text,
  zip             text,
  preferred_date  date,
  alternate_date  date,
  notes           text,
  status          text not null default 'pending'
                    check (status in ('pending', 'approved', 'declined')),
  decision_note   text,
  decided_by      uuid references auth.users(id) on delete set null,
  decided_at      timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index if not exists showcase_requests_status_idx
  on public.showcase_requests (status, created_at desc);
create index if not exists showcase_requests_requested_by_idx
  on public.showcase_requests (requested_by, created_at desc);

create table if not exists public.showcase_calendar_events (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in ('booking', 'blockout')),
  title       text not null,
  -- Whole days, inclusive at both ends. A one-day entry has start = end.
  start_date  date not null,
  end_date    date not null,
  city        text,
  state       text,
  notes       text,
  -- The request this booking came from. One booking per request.
  request_id  uuid unique references public.showcase_requests(id) on delete set null,
  created_by  uuid references auth.users(id) on delete set null,
  updated_by  uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint showcase_calendar_events_range check (end_date >= start_date)
);

create index if not exists showcase_calendar_events_range_idx
  on public.showcase_calendar_events (start_date, end_date);

-- ── Who counts as internal ─────────────────────────────────────────────────
-- security definer so the policy can read profiles and portal_invites without
-- granting the caller read access to either table.
create or replace function public.is_internal_viewer()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role in ('admin', 'anchor_rep')
  )
  or exists (
    select 1 from public.portal_invites i
    where lower(i.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
      and i.status = 'issued'
      and i.role in ('admin', 'internal')
  );
$$;

revoke all on function public.is_internal_viewer() from public;
grant execute on function public.is_internal_viewer() to authenticated;

alter table public.showcase_calendar_events enable row level security;
alter table public.showcase_requests enable row level security;

drop policy if exists "showcase calendar - internal read" on public.showcase_calendar_events;
create policy "showcase calendar - internal read"
  on public.showcase_calendar_events for select
  to authenticated
  using (public.is_internal_viewer());

drop policy if exists "showcase requests - read own" on public.showcase_requests;
create policy "showcase requests - read own"
  on public.showcase_requests for select
  to authenticated
  using (requested_by = auth.uid());

-- ── Read-only feed for the Anchor Internal Portal ──────────────────────────
-- The stable shape the portal renders, so the table can grow without breaking
-- it. No requester contact details. security_invoker so the table's RLS applies
-- to whoever queries it.
create or replace view public.showcase_calendar_feed
with (security_invoker = true) as
select
  e.id,
  e.kind,
  e.title,
  e.start_date,
  e.end_date,
  e.city,
  e.state,
  e.notes,
  (e.request_id is not null) as from_request,
  e.updated_at
from public.showcase_calendar_events e;

grant select on public.showcase_calendar_feed to authenticated;

notify pgrst, 'reload schema';
