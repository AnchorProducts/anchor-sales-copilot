-- Photos for a showcase booking.
--
-- The Mobile Showcase page no longer files stops by hand: the calendar is where
-- stops are added and removed. Photos from a booking still go to anchorp.com
-- for marketing to publish, and the website keeps them on a site_showcase_stop.
-- The first photo added to a booking creates that stop (pending, like any
-- filing); this column remembers it so later photos join the same stop.
--
-- Run after 20261210_000001_showcase_calendar.sql.

alter table public.showcase_calendar_events
  add column if not exists site_stop_id uuid unique
    references public.site_showcase_stop (id) on delete set null;

notify pgrst, 'reload schema';
