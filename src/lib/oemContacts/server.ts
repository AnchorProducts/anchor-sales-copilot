// Server side of the OEM partner directory: read it whole, shaped for the UI.
// Service role only (RLS is on with no policies), so call this from behind a
// staff or admin check. The website reads the same tables the same way
// (src/lib/portal/oemContacts.ts).

import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { stateFromAreaCode, type OemDirectory, type SalesRegion } from "@/lib/oemContacts/shared";

type PartnerRow = {
  id: string;
  name: string;
  team_label: string | null;
  territory_contact_label: string | null;
  team_inbox: string | null;
  notes: string | null;
};
type TeamRow = { id: string; partner_id: string; name: string; role: string | null; phone: string | null; email: string | null };
type TerritoryRow = {
  id: string;
  partner_id: string;
  label: string;
  country: string;
  states: string[] | null;
  rep_firm: string | null;
  vacant: string | null;
  distributors: string | null;
  team_contact_id: string | null;
};
type ContactRow = {
  id: string;
  territory_id: string;
  name: string;
  note: string | null;
  title: string | null;
  email: string | null;
  phone: string | null;
};

export class OemNotSetUpError extends Error {}

/** Every partner with its team, territories and people, in display order. */
export async function loadOemDirectory(): Promise<OemDirectory[]> {
  const order = { ascending: true } as const;
  const [partners, team, territories, contacts] = await Promise.all([
    supabaseAdmin.from("oem_partners").select("id,name,team_label,territory_contact_label,team_inbox,notes").order("sort", order).order("name", order),
    supabaseAdmin.from("oem_partner_team").select("id,partner_id,name,role,phone,email").order("sort", order).order("name", order),
    supabaseAdmin
      .from("oem_territories")
      .select("id,partner_id,label,country,states,rep_firm,vacant,distributors,team_contact_id")
      .order("sort", order)
      .order("label", order),
    supabaseAdmin.from("oem_territory_contacts").select("id,territory_id,name,note,title,email,phone").order("sort", order).order("name", order),
  ]);
  const err = partners.error || team.error || territories.error || contacts.error;
  if (err) {
    // 42P01: the migration hasn't been run yet.
    if (err.code === "42P01" || /does not exist|schema cache/i.test(err.message)) throw new OemNotSetUpError(err.message);
    throw new Error(err.message);
  }

  // Whoever covers a territory with no rep firm is someone at Anchor (the
  // sheet names them). Their email comes from their App profile.
  const covering = Array.from(
    new Set(((territories.data ?? []) as TerritoryRow[]).map((t) => (t.vacant || "").trim()).filter(Boolean))
  );
  const anchorEmail = new Map<string, string>();
  if (covering.length) {
    const { data: profs } = await supabaseAdmin
      .from("profiles")
      .select("full_name,email,role")
      .in("full_name", covering)
      .in("role", ["admin", "anchor_rep"]);
    for (const pr of (profs ?? []) as { full_name: string | null; email: string | null }[]) {
      if (pr.full_name && pr.email) anchorEmail.set(pr.full_name.trim().toLowerCase(), pr.email);
    }
  }

  const contactsBy = new Map<string, ContactRow[]>();
  for (const c of (contacts.data ?? []) as ContactRow[]) {
    const list = contactsBy.get(c.territory_id) ?? [];
    list.push(c);
    contactsBy.set(c.territory_id, list);
  }

  return ((partners.data ?? []) as PartnerRow[]).map((p) => ({
    id: p.id,
    name: p.name,
    teamLabel: p.team_label || "Team",
    territoryContactLabel: p.territory_contact_label || "Contact",
    teamInbox: p.team_inbox,
    notes: p.notes,
    team: ((team.data ?? []) as TeamRow[])
      .filter((m) => m.partner_id === p.id)
      .map((m) => ({ id: m.id, name: m.name, role: m.role, phone: m.phone, email: m.email })),
    territories: ((territories.data ?? []) as TerritoryRow[])
      .filter((t) => t.partner_id === p.id)
      .map((t) => ({
        id: t.id,
        label: t.label,
        country: t.country === "CA" ? "CA" : "US",
        states: t.states ?? [],
        repFirm: t.rep_firm,
        vacant: t.vacant,
        vacantEmail: t.vacant ? anchorEmail.get(t.vacant.trim().toLowerCase()) ?? null : null,
        distributors: t.distributors,
        teamContactId: t.team_contact_id,
        contacts: (contactsBy.get(t.id) ?? []).map((c) => ({
          id: c.id,
          name: c.name,
          note: c.note,
          title: c.title,
          email: c.email,
          phone: c.phone,
        })),
      })),
  }));
}

/** Anchor's live sales regions, from the sales map marketing keeps on
 *  anchorp.com (site_territory where active, and its site_territory_area
 *  rows). The website owns those tables and its draft map (inactive rows); only
 *  what is live counts here, so publishing a new map changes this at once.
 *  Never throws: no map means no region filter, not a broken page. */
export async function loadSalesRegions(): Promise<SalesRegion[]> {
  try {
    const [terr, areas] = await Promise.all([
      supabaseAdmin.from("site_territory").select("id,region,name").eq("active", true).order("position", { ascending: true }),
      supabaseAdmin.from("site_territory_area").select("territory_id,area_code"),
    ]);
    if (terr.error || areas.error) return [];
    const statesBy = new Map<string, Set<string>>();
    for (const a of (areas.data ?? []) as { territory_id: string; area_code: string }[]) {
      const set = statesBy.get(a.territory_id) ?? new Set<string>();
      const code = stateFromAreaCode(a.area_code);
      if (code) set.add(code);
      statesBy.set(a.territory_id, set);
    }
    return ((terr.data ?? []) as { id: string; region: string | null; name: string | null }[])
      .map((t) => ({
        id: t.id,
        region: (t.region || "").trim() || "Region",
        name: (t.name || "").trim(),
        states: Array.from(statesBy.get(t.id) ?? []).sort(),
      }))
      .filter((r) => r.states.length > 0);
  } catch {
    return [];
  }
}
