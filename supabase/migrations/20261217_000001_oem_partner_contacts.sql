-- OEM partner contacts: who to call at each OEM partner (Carlisle SynTec, and
-- any other company admins add) in each territory. Read by the App's
-- /oem-contacts and anchorp.com's /portal/contacts; edited from the App at
-- Admin → OEM Partner Contacts. Both read and write through the service role
-- behind a staff / admin check, so RLS is on with no policies.
--
--   oem_partners             one row per company
--   oem_partner_team         the company's own people every territory can use
--                            (Carlisle: the pricing team)
--   oem_territories          a state, part of one, or several: rep firm,
--                            distributors, and which team member covers it
--   oem_territory_contacts   the people at that territory's rep firm

create table if not exists public.oem_partners (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  -- What the company calls its team, and the person it assigns a territory
  -- ("Pricing team" / "Pricing analyst" for Carlisle).
  team_label text not null default 'Pricing team',
  territory_contact_label text not null default 'Pricing analyst',
  -- Shared inbox for the team, shown with it and used where a territory has
  -- nobody assigned.
  team_inbox text,
  notes text,
  sort integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.oem_partner_team (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.oem_partners (id) on delete cascade,
  name text not null,
  role text,
  phone text,
  email text,
  sort integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists oem_partner_team_partner_idx on public.oem_partner_team (partner_id, sort);

create table if not exists public.oem_territories (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.oem_partners (id) on delete cascade,
  label text not null,
  country text not null default 'US' check (country in ('US', 'CA')),
  -- Two-letter state / province codes (DC, PR, VI included).
  states text[] not null default '{}',
  rep_firm text,
  -- Set when the rep firm is vacant: who is covering it.
  vacant text,
  distributors text,
  team_contact_id uuid references public.oem_partner_team (id) on delete set null,
  sort integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists oem_territories_partner_idx on public.oem_territories (partner_id, sort);
create index if not exists oem_territories_states_idx on public.oem_territories using gin (states);

create table if not exists public.oem_territory_contacts (
  id uuid primary key default gen_random_uuid(),
  territory_id uuid not null references public.oem_territories (id) on delete cascade,
  name text not null,
  -- The part of the territory they cover ("San Diego").
  note text,
  title text,
  email text,
  phone text,
  sort integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists oem_territory_contacts_territory_idx on public.oem_territory_contacts (territory_id, sort);

alter table public.oem_partners enable row level security;
alter table public.oem_partner_team enable row level security;
alter table public.oem_territories enable row level security;
alter table public.oem_territory_contacts enable row level security;

notify pgrst, 'reload schema';
