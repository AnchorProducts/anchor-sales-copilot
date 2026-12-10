-- Mobile showcase requests: everyone internal sees them, and nobody misses one.
--
--   * Every internal user can read every request (it was the keeper and each
--     requester's own). Bookings were already readable by everyone internal.
--   * notified_at: when the people who need to know were told about a request.
--     The app claims a request by setting it, so each is announced exactly once
--     however many times it's looked at.
--   * A website submission (site_form_lead, form_slug 'mobile-showcase') pings
--     the app the moment it lands, so Warren — and the inside rep for that
--     territory — hear about it right away instead of the next time someone
--     opens the requests list. The ping carries nothing: the app re-reads the
--     form table itself, so a forged ping can only announce a real request
--     that hadn't been announced yet.
--
-- Run after 20261210_000001_showcase_calendar.sql.

-- 1. Who was told, and when. Everything already in the table predates the
--    alerts; mark it told so the first ping doesn't announce old requests.
alter table public.showcase_requests
  add column if not exists notified_at timestamptz;

update public.showcase_requests set notified_at = coalesce(notified_at, created_at);

-- 2. Every internal user reads every request (is_internal_viewer() is the same
--    rule the calendar's events use).
drop policy if exists "showcase requests - internal read" on public.showcase_requests;
create policy "showcase requests - internal read"
  on public.showcase_requests for select
  to authenticated
  using (public.is_internal_viewer());

-- 3. A website request pings the app. pg_net is async: the form insert never
--    waits on the app, and a failed ping only means the alert goes out the next
--    time someone opens the requests list.
create extension if not exists pg_net;

create or replace function public.showcase_request_ping()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.form_slug is distinct from 'mobile-showcase' then
    return new;
  end if;
  begin
    perform net.http_post(
      url     := 'https://anchor-internal.vercel.app/api/showcase-calendar/requests/sync',
      headers := jsonb_build_object('Content-Type', 'application/json'),
      body    := '{}'::jsonb
    );
  exception when others then
    raise warning 'showcase request ping failed: %', sqlerrm;
  end;
  return new;
end;
$$;

drop trigger if exists showcase_request_ping on public.site_form_lead;
create trigger showcase_request_ping
  after insert on public.site_form_lead
  for each row execute function public.showcase_request_ping();

notify pgrst, 'reload schema';
