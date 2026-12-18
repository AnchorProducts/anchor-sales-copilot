// The OEM partner contacts as one list of people rather than territory cards.
// A rep who covers several states is one row with every state on it. Each row
// knows whether the person works for an independent rep firm or for the
// partner itself, which drives the tags and the "Type" filter. The website
// has the same file at src/lib/portal/oemPeople.ts. Keep the two in step.

import { REGION_NAMES, type OemDirectory } from "./shared";

/** rep: an independent rep firm's person. staff: the partner's own employee.
 *  covering: someone at Anchor named on a territory whose rep firm is vacant. */
export type PersonKind = "rep" | "staff" | "covering";

export type Distributor = { key: string; label: string };

export type OemPerson = {
  key: string;
  companyId: string;
  company: string;
  kind: PersonKind;
  name: string;
  /** "Sales Representative", "Pricing Analyst" … */
  title: string | null;
  /** Parts of a territory they cover ("San Diego", "W. Mich."). */
  areas: string[];
  email: string | null;
  phone: string | null;
  firms: string[];
  /** Two-letter codes, sorted by name. Empty with allStates for a manager. */
  states: string[];
  allStates: boolean;
  distributors: Distributor[];
  haystack: string;
};

// Words that only make two spellings of one distributor differ:
// "Gulf Eagle Supply" / "Gulfeagle", "SPEC Building" / "SPEC Building Materials".
const NOISE = new Set(["supply", "supplies", "inc", "company", "co", "llc", "roofing", "distributors", "materials"]);

/** One key per distributor, however the sheet spelled it. */
export function distributorKey(name: string): string {
  const words = name
    .toLowerCase()
    .replace(/\(.*?\)/g, " ")
    .replace(/[^a-z0-9& ]+/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  const kept = words.filter((w) => !NOISE.has(w));
  return (kept.length ? kept : words).join("");
}

/** "ABC Supply & QXO, SRS" -> ["ABC Supply", "QXO", "SRS"]. "B&L" stays whole. */
export function splitDistributors(text: string | null): string[] {
  return String(text || "")
    .split(/\s+&\s+|\s*[,;/]\s*|\s+and\s+/i)
    .map((s) => s.replace(/^(?:&|and\b)\s*|\s*(?:&|\band)$/gi, "").trim())
    .filter(Boolean);
}

const byStateName = (a: string, b: string) => (REGION_NAMES[a] || a).localeCompare(REGION_NAMES[b] || b);

export function buildPeople(oems: OemDirectory[]): { people: OemPerson[]; distributors: Distributor[] } {
  const rows = new Map<string, OemPerson & { _states: Set<string>; _dist: Map<string, string> }>();
  // How often each spelling appears, to label a distributor by its usual name.
  const spellings = new Map<string, Map<string, number>>();

  const row = (key: string, init: () => OemPerson) => {
    let r = rows.get(key);
    if (!r) {
      r = { ...init(), _states: new Set(), _dist: new Map() };
      rows.set(key, r);
    }
    return r;
  };
  const addTerritory = (r: ReturnType<typeof row>, states: string[], distributors: string | null) => {
    states.forEach((s) => r._states.add(s));
    for (const d of splitDistributors(distributors)) {
      const k = distributorKey(d);
      if (!k) continue;
      r._dist.set(k, d);
      const m = spellings.get(k) ?? new Map<string, number>();
      m.set(d, (m.get(d) ?? 0) + 1);
      spellings.set(k, m);
    }
  };

  for (const oem of oems) {
    const base = { companyId: oem.id, company: oem.name };

    for (const t of oem.territories) {
      for (const c of t.contacts) {
        const r = row(`${oem.id}|rep|${(c.email || c.name).toLowerCase().trim()}`, () => ({
          ...base,
          key: `${oem.id}|rep|${c.id}`,
          kind: "rep",
          name: c.name.trim(),
          title: c.title,
          areas: [],
          email: c.email,
          phone: c.phone,
          firms: [],
          states: [],
          allStates: false,
          distributors: [],
          haystack: "",
        }));
        if (!r.phone && c.phone) r.phone = c.phone;
        if (!r.title && c.title) r.title = c.title;
        if (c.note && !r.areas.includes(c.note)) r.areas.push(c.note);
        if (t.repFirm && !r.firms.includes(t.repFirm)) r.firms.push(t.repFirm);
        addTerritory(r, t.states, t.distributors);
      }
      if (t.vacant && t.contacts.length === 0) {
        const r = row(`${oem.id}|covering|${t.vacant.toLowerCase().trim()}`, () => ({
          ...base,
          key: `${oem.id}|covering|${t.vacant}`,
          kind: "covering",
          name: t.vacant!.trim(),
          title: `Covers ${oem.name} where there is no rep firm`,
          areas: [],
          email: t.vacantEmail,
          phone: null,
          firms: [],
          states: [],
          allStates: false,
          distributors: [],
          haystack: "",
        }));
        addTerritory(r, t.states, t.distributors);
      }
    }

    for (const m of oem.team) {
      const r = row(`${oem.id}|staff|${m.id}`, () => ({
        ...base,
        key: `${oem.id}|staff|${m.id}`,
        kind: "staff",
        name: m.name.trim(),
        title: m.role,
        areas: [],
        email: m.email,
        phone: m.phone,
        firms: [],
        states: [],
        allStates: false,
        distributors: [],
        haystack: "",
      }));
      for (const t of oem.territories) if (t.teamContactId === m.id) addTerritory(r, t.states, null);
      // Someone on the team with no territory of their own (the manager)
      // stands behind all of them.
      if (r._states.size === 0) r.allStates = true;
    }
  }

  const label = (k: string) => {
    const m = spellings.get(k);
    if (!m) return k;
    return [...m.entries()].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)[0][0];
  };

  const people: OemPerson[] = [...rows.values()].map(({ _states, _dist, ...p }) => {
    const states = [..._states].sort(byStateName);
    const distributors = [..._dist.keys()].map((k) => ({ key: k, label: label(k) })).sort((a, b) => a.label.localeCompare(b.label));
    return {
      ...p,
      states,
      distributors,
      haystack: [
        p.name,
        p.title || "",
        p.company,
        ...p.areas,
        ...p.firms,
        p.email || "",
        p.phone || "",
        ...states,
        ...states.map((s) => REGION_NAMES[s] || ""),
        ...distributors.map((d) => d.label),
      ]
        .join(" ")
        .toLowerCase(),
    };
  });

  const distributors = [...spellings.keys()]
    .map((k) => ({ key: k, label: label(k) }))
    .sort((a, b) => a.label.localeCompare(b.label));

  return { people, distributors };
}
