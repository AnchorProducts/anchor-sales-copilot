# Showcase Calendar on the Anchor Internal Portal: handoff for the website repo

The sales app now keeps the mobile showcase truck's calendar. The portal should show it **view-only**. All the data is already in the shared Supabase project, so the website only needs a page.

## What to read

`public.showcase_calendar_feed` is a view and the only contract you need:

| column        | type        | notes |
|---------------|-------------|-------|
| id            | uuid        | |
| kind          | text        | `booking` or `blockout` |
| title         | text        | |
| start_date    | date        | whole days, **inclusive** |
| end_date      | date        | inclusive, `>= start_date` (one-day entry: equal) |
| city, state   | text, null  | bookings only, usually |
| notes         | text, null  | |
| from_request  | boolean     | booked by approving a request |
| updated_at    | timestamptz | |

It has no requester contact details. Treat the dates as calendar days, not timestamps: don't build them into a `Date` at UTC midnight and render in local time, or every entry shows one day early in US timezones.

```ts
const { data } = await supabase
  .from("showcase_calendar_feed")
  .select("*")
  .lte("start_date", gridEnd)   // "yyyy-mm-dd"
  .gte("end_date", gridStart)
  .order("start_date");
```

## Access

RLS on the underlying table allows `select` to anyone `public.is_internal_viewer()` accepts:

- an app profile with role `admin` or `anchor_rep`, **or**
- an `issued` `portal_invites` row (role `admin` or `internal`) matching the signed-in email.

So the portal's own signed-in session client can read it directly. No service role is needed, and external reps get nothing.

## What not to do

- **Don't write.** There are no write policies. Edits go through the sales app (`/dashboard/showcase-calendar`), which checks that the caller is the keeper (Showcase Stop assignee or admin).
- This is **not** `site_showcase_stop`. The public schedule and marketing's publish flow are unchanged.

## Optional: a date on the public request form

The `mobile-showcase` form has no date field today, so Warren picks one when he approves. If you add one, name the field `preferred_date` (value `yyyy-mm-dd`). The app's sync reads `preferred_date`, `date` or `requested_date` from `site_form_lead.facts` automatically. It also reads `event` and `message`/`notes` if present.

## Suggested UI

A month grid (Sun–Sat, 6 rows) with green bars for bookings and grey hatched days for blockouts, plus a "Coming up" list. Match `/dashboard/showcase-calendar` in the app. A link to it ("Request or manage in the Anchor app") is enough for anyone who needs to act.
