// Types and helpers for the OEM partner directory, safe for client code. The
// data lives in Supabase (oem_partners and friends — migration
// 20261217_000001) and is only read through /api/oem-contacts, behind a staff
// check: these are partners' direct numbers. The website has the same file at
// src/lib/portal/oemContactsShared.ts. Keep the two in step.

export type OemContact = {
  id: string;
  name: string;
  /** The part of the territory they cover ("San Diego"). */
  note: string | null;
  title: string | null;
  email: string | null;
  phone: string | null;
};

export type OemTeamMember = {
  id: string;
  name: string;
  role: string | null;
  phone: string | null;
  email: string | null;
};

export type OemTerritory = {
  id: string;
  label: string;
  country: "US" | "CA";
  /** Two-letter state / province codes (DC, PR and VI included). */
  states: string[];
  repFirm: string | null;
  /** Set when the rep firm is vacant: who is covering it. */
  vacant: string | null;
  /** That person's email, when they're on Anchor's team in the App (profiles). */
  vacantEmail: string | null;
  distributors: string | null;
  /** The team member assigned to it (Carlisle: the pricing analyst). */
  teamContactId: string | null;
  contacts: OemContact[];
};

export type OemDirectory = {
  id: string;
  name: string;
  /** "Pricing team" */
  teamLabel: string;
  /** "Pricing analyst" */
  territoryContactLabel: string;
  teamInbox: string | null;
  notes: string | null;
  team: OemTeamMember[];
  territories: OemTerritory[];
};

/** One of Anchor's own sales regions, from the live sales map marketing keeps
 *  on anchorp.com (Admin → territories; tables site_territory and
 *  site_territory_area). Read fresh on every load, so adding, removing or
 *  re-drawing a team — or publishing the draft map — changes the filter at once. */
export type SalesRegion = {
  id: string;
  /** "South Central" */
  region: string;
  /** "Robert Alvarez / Nora Mendez" */
  name: string;
  /** Two-letter codes, from the map's area codes ("US-TX" -> "TX"). */
  states: string[];
};

/** "US-TX" -> "TX", "CA-ON" -> "ON". */
export function stateFromAreaCode(code: string): string {
  return String(code || "").trim().toUpperCase().split("-").pop() || "";
}

/** The Anchor sales regions that cover any part of an OEM territory. */
export function salesRegionsFor(t: OemTerritory, regions: SalesRegion[]): SalesRegion[] {
  return regions.filter((r) => r.states.some((s) => t.states.includes(s)));
}

export type OemDirectoryResponse = {
  oems: OemDirectory[];
  /** States the signed-in rep covers (from Admin → Sales Reps). */
  myStates: string[];
  /** Anchor's live sales regions, for the "Sales region" filter. */
  salesRegions: SalesRegion[];
  /** Admins get a link to the editor. */
  canEdit: boolean;
};

export const REGION_NAMES: Record<string, string> = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California",
  CO: "Colorado", CT: "Connecticut", DE: "Delaware", DC: "Washington D.C.",
  FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois",
  IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana",
  ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan",
  MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana",
  NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey",
  NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota",
  OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania",
  RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota",
  TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia",
  WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
  PR: "Puerto Rico", VI: "U.S. Virgin Islands",
  AB: "Alberta", BC: "British Columbia", NB: "New Brunswick", NS: "Nova Scotia",
  ON: "Ontario", PE: "Prince Edward Island", QC: "Quebec", SK: "Saskatchewan",
};

/** Lower-cased text a territory can be found by: place, firm, people, distributors. */
export function territoryHaystack(t: OemTerritory): string {
  return [
    t.label,
    ...t.states,
    ...t.states.map((s) => REGION_NAMES[s] || ""),
    t.repFirm || "",
    t.vacant || "",
    t.distributors || "",
    ...t.contacts.flatMap((c) => [c.name, c.note || "", c.title || "", c.email || ""]),
  ]
    .join(" ")
    .toLowerCase();
}

/** "813-539-0462" -> "tel:8135390462". */
export function telHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, "")}`;
}
