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
    description: "One tile fronting the Rooftop Equipment Consult (new to Anchor) and Project Intake quote (existing customer) forms.",
    icon: "clipboard",
    audiences: ["internal", "external"],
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
    // Filed from this app, reviewed and published on anchorp.com. Internal only:
    // the showcase is driven by operations and the stops are filed by whoever is
    // on the road with the truck.
    key: "showcase",
    label: "Showcase Stop",
    description: "Mobile showcase stops and photos from the road — add, update, and see what marketing published.",
    icon: "camera",
    audiences: ["internal"],
    restricted: true,
  },
  {
    // Everyone internal sees the calendar view-only and can request the truck.
    // Editing (approve requests, move, block out, add, delete) is for Showcase
    // Stop assignees and admins, enforced by /api/showcase-calendar.
    key: "showcase-calendar",
    label: "Showcase Calendar",
    description: "Where the mobile showcase truck is booked. Request it; the showcase keeper approves.",
    icon: "calendar",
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
