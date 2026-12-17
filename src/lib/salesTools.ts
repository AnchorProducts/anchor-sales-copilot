// Catalog of the rep-facing "sales tools" — the Quick Action tiles a sales rep
// sees on /dashboard. Admins can activate/deactivate each one PER AUDIENCE
// (internal vs external) from /admin/tools.
//
// Activation lives in the same public.admin_tools table as the admin console
// cards, under composite keys `sales:<audience>:<tool key>`. A key with no row
// is active, so tools light up by default and new entries need no backfill.
//
// `key` MUST match the dashboard Action `key` for the corresponding tile
// (src/app/dashboard/page.tsx) so the dashboard can filter by it.

import type { IconName } from "@/app/admin/cards";

export type SalesAudience = "internal" | "external";

export type SalesTool = {
  key: string;
  label: string;
  description: string;
  icon: IconName;
  audiences: SalesAudience[];
  /** Also needs a per-user grant an admin names in Manage Tools. The audience
   *  switch decides whether the tool exists at all; the grant decides who on
   *  that side of the app can see it. See src/lib/toolAccess.ts. */
  restricted?: boolean;
  /** A tag, not a tile: there's nothing on the dashboard to switch on or off,
   *  only the list of people it applies to. */
  tagOnly?: boolean;
};

export const SALES_TOOLS: SalesTool[] = [
  {
    key: "assets",
    label: "Resource Library",
    description: "Browse solution tackle boxes, spec sheets, and Anchor assets.",
    icon: "book",
    audiences: ["internal", "external"],
  },
  {
    key: "chat",
    label: "Copilot (AI)",
    description: "Solution recommendations and next-step guidance.",
    icon: "grid",
    audiences: ["internal", "external"],
  },
  {
    // Single entry point that fronts both intake flows (the /dashboard/get-started
    // chooser): Rooftop Equipment Consult for reps new to Anchor, Project Intake
    // (quote) for existing customers. Deactivating this hides both from the tile.
    key: "project",
    label: "Talk to a Rep or Request a Quote",
    description: "One tile fronting the Rooftop Equipment Consult (new to Anchor) and Project Intake quote (existing customer) forms. Outside reps only: Anchor's reps work consults from Active Consults.",
    icon: "clipboard",
    audiences: ["external"],
  },
  {
    key: "rooftop",
    label: "Rooftop Equipment Audit",
    description: "OSHA-guided rooftop access & egress safety verification (produces a Rooftop Report).",
    icon: "shield",
    audiences: ["internal", "external"],
  },
  {
    key: "notable",
    label: "Notable Projects",
    description: "Submit a notable rooftop project for the showcase.",
    icon: "camera",
    audiences: ["internal", "external"],
  },
  {
    key: "commission",
    label: "Commission Claim",
    description: "File a commission claim (also gated per-user by the commission flag).",
    icon: "wallet",
    audiences: ["external"],
  },
  {
    key: "consults",
    label: "Active Consults",
    description: "Triage rooftop equipment consults submitted by external reps in your region.",
    icon: "clipboard",
    audiences: ["internal"],
  },
  {
    // One tool for the people who run the truck: the showcase calendar (approve
    // requests, move bookings, block out dates) and the stops + photos filed
    // from the road for anchorp.com. Restricted to the named list.
    key: "showcase",
    label: "Mobile Showcase",
    description: "Calendar, requests, and stops and photos from the road. Only for the people you assign.",
    icon: "calendar",
    audiences: ["internal"],
    restricted: true,
  },
  {
    // Everyone internal who ISN'T assigned to Mobile Showcase sees the calendar
    // as a card on their dashboard, view-only, with a link to request the truck.
    key: "showcase-calendar",
    label: "Showcase Calendar card",
    description: "The mobile showcase calendar on the dashboard of internal reps who aren't assigned to Mobile Showcase.",
    icon: "calendar",
    audiences: ["internal"],
  },
  {
    // A tag rather than a tile, assigned like Mobile Showcase. Only the people
    // on it see the Independent Rep Agreements and Manufacturer Rep List.
    key: "oem",
    label: "OEM",
    description: "Rep agreements and the manufacturer rep list. Only the people you tag can see them, admins included.",
    icon: "users",
    audiences: ["internal"],
    restricted: true,
    tagOnly: true,
  },
  {
    // Anchor's ready-made LinkedIn / Facebook posts, read from the library
    // marketing manages on anchorp.com. Internal only (the API enforces it).
    key: "social",
    label: "Social Library",
    description: "Ready-made LinkedIn and Facebook posts to share from your own profile, tagged with your name.",
    icon: "image",
    audiences: ["internal"],
  },
  {
    // Who to call at our OEM partners: rep firm, distributors and pricing
    // contact by state, for every OEM partner admins add. Internal only (the API enforces it).
    key: "oem-contacts",
    label: "OEM Partner Contacts",
    description: "OEM partners' rep firms, approved distributors and pricing contacts by state, opening on the rep's own states.",
    icon: "phone",
    audiences: ["internal"],
  },
  {
    key: "marketing-orders",
    label: "Marketing Orders",
    description: "Order samples, printables, swag, and other marketing collateral.",
    icon: "package",
    audiences: ["internal", "external"],
  },
];

// Composite admin_tools key for a sales tool in a given audience.
export function salesToolKey(audience: SalesAudience, toolKey: string): string {
  return `sales:${audience}:${toolKey}`;
}

// The dashboard hero promotes a "top feature" whose feature key sometimes
// differs from the Action key. Only `consults` (the hero feature) maps to the
// `project` Action tile; everything else is 1:1. Used to keep a deactivated
// tool from being promoted in the hero.
export const HERO_FEATURE_TO_TOOL_KEY: Record<string, string> = {
  chat: "chat",
  assets: "assets",
  consults: "project",
  commission: "commission",
  notable: "notable",
};
