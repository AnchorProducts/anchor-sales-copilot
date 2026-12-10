-- Aisle pickups are matched to a marketing order, or approved by an admin.
--
-- The group QR codes in the marketing aisle (the whole-aisle code and the
-- per-category codes) no longer let stock walk off on its own. After choosing
-- what they're taking, the person answers "Which order are you fulfilling?":
--
--   an open order  → the stock comes off now and is recorded against that order
--                    (marketing_item_grabs.order_id, plus marketing_order_item_usage
--                    and a line on the order's activity trail). Fulfilling the
--                    order in the app no longer asks what inventory it used.
--   no order       → a checkout request (below). Nothing comes off the shelf until
--                    an admin approves it. Every admin is notified; the first one
--                    to approve or deny decides.
--
-- The per-item sample QR codes are unchanged: one item, taken directly.

alter table public.marketing_item_grabs
  add column if not exists order_id uuid references public.marketing_orders (id) on delete set null,
  add column if not exists checkout_request_id uuid;

create index if not exists marketing_item_grabs_order_idx
  on public.marketing_item_grabs (order_id)
  where order_id is not null;

create table if not exists public.marketing_checkout_requests (
  id              uuid primary key default gen_random_uuid(),
  status          text not null default 'pending'
                    check (status in ('pending', 'approved', 'denied', 'cancelled')),
  requested_name  text not null,
  requested_email text not null,
  -- Why there's no order: shown to the admins deciding.
  reason          text not null,
  -- The cart as the aisle page sent it:
  --   [{ item_id, item_name, quantity, size, kit, components }]
  lines           jsonb not null,
  -- Per line, what happened when it was approved (taken, or why not).
  results         jsonb,
  ip              text,
  -- Lets the page that sent it (no login) poll for the decision, and cancel.
  poll_token      text not null default replace(gen_random_uuid()::text, '-', ''),
  decided_by      uuid references auth.users (id) on delete set null,
  decided_at      timestamptz,
  decision_note   text,
  created_at      timestamptz not null default now()
);

create index if not exists marketing_checkout_requests_status_idx
  on public.marketing_checkout_requests (status, created_at desc);

alter table public.marketing_item_grabs
  drop constraint if exists marketing_item_grabs_checkout_request_fk;
alter table public.marketing_item_grabs
  add constraint marketing_item_grabs_checkout_request_fk
  foreign key (checkout_request_id) references public.marketing_checkout_requests (id) on delete set null;

-- Service role only, like the rest of the aisle: the public page goes through
-- the token-gated API, and admins through the admin API.
alter table public.marketing_checkout_requests enable row level security;

notify pgrst, 'reload schema';
