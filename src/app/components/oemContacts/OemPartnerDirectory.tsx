"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Segmented, Surface } from "@/app/components/ui/kit";
import { REGION_NAMES, telHref, type OemDirectory, type SalesRegion } from "@/lib/oemContacts/shared";
import { buildPeople, type OemPerson } from "@/lib/oemContacts/people";
import { placesFor } from "@/lib/oemContacts/cities";

// Every manufacturer contact in one list: the independent rep firms' reps, the
// manufacturers' own staff, and the Anchor rep covering a territory with no
// rep firm. Tags say who someone works for (blue: the manufacturer; black: an
// independent rep firm; green: Anchor) and every state they cover.
//
// Finding people: one search box that takes a name, firm, distributor, Anchor
// region or rep — or a project's town, ZIP, postal code, address or state —
// plus one Filters menu (so the bar fits a phone) and Sort. The website's
// OemContacts.tsx is the same screen — keep them in step.

type Scope = "mine" | "all";
type Kind = "" | "rep" | "staff" | "anchor";
type Sort = "name" | "state" | "firm";

const select = "h-10 w-full rounded-[10px] border border-black/10 bg-white px-3 text-[14px] text-black";

export default function OemPartnerDirectory({
  oems,
  myStates,
  salesRegions,
}: {
  oems: OemDirectory[];
  myStates: string[];
  salesRegions: SalesRegion[];
}) {
  const { people, distributors } = useMemo(() => buildPeople(oems), [oems]);
  const mine = useMemo(() => new Set(myStates.map((s) => s.toUpperCase())), [myStates]);
  const hasMine = useMemo(() => people.some((p) => p.states.some((s) => mine.has(s))), [people, mine]);

  const [scope, setScope] = useState<Scope>(hasMine ? "mine" : "all");
  const [company, setCompany] = useState("");
  const [kind, setKind] = useState<Kind>("");
  // State and Anchor sales region narrow the same thing; each clears the other.
  const [state, setState] = useState("");
  const [salesRegion, setSalesRegion] = useState("");
  const [firm, setFirm] = useState("");
  const [distributor, setDistributor] = useState("");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<Sort>("name");
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // The Filters menu closes on a click outside it or Escape.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const picked = salesRegions.find((r) => r.id === salesRegion) ?? null;
  const maker = oems.find((o) => o.id === company) ?? null;
  // People the manufacturer pick leaves, which decides what else is offered.
  const pool = useMemo(() => (company ? people.filter((p) => p.companyId === company) : people), [people, company]);

  // Type follows the manufacturer: only the kinds of contact it has.
  const kindOptions = useMemo(() => {
    const has = (k: OemPerson["kind"]) => pool.some((p) => p.kind === k);
    const opts: { value: Kind; label: string }[] = [{ value: "", label: "Reps & staff" }];
    if (has("rep")) opts.push({ value: "rep", label: maker ? `${maker.name} independent reps` : "Independent reps" });
    if (has("staff")) opts.push({ value: "staff", label: maker ? `${maker.name} staff` : "Manufacturer staff" });
    if (has("covering")) opts.push({ value: "anchor", label: "Anchor reps covering" });
    return opts;
  }, [pool, maker]);

  const stateOptions = useMemo(
    () =>
      Array.from(new Set(pool.flatMap((p) => p.states)))
        .map((c) => ({ code: c, name: REGION_NAMES[c] || c }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [pool]
  );
  const firmOptions = useMemo(() => Array.from(new Set(pool.flatMap((p) => p.firms))).sort((a, b) => a.localeCompare(b)), [pool]);
  const distributorOptions = useMemo(() => {
    const keys = new Set(pool.flatMap((p) => p.distributors.map((d) => d.key)));
    return distributors.filter((d) => keys.has(d.key));
  }, [pool, distributors]);

  // What the search names as a place (town, ZIP, address, state) or as one of
  // Anchor's regions / reps.
  const needle = q.trim().toLowerCase();
  const places = useMemo(() => placesFor(q), [q]);
  const regionHits = useMemo(
    () =>
      needle.length >= 3
        ? salesRegions.filter((r) => r.region.toLowerCase().includes(needle) || r.name.toLowerCase().includes(needle))
        : [],
    [salesRegions, needle]
  );

  const { shown, hints } = useMemo(() => {
    const covers = (p: OemPerson, test: (s: string) => boolean) => p.allStates || p.states.some(test);
    const filtered = pool.filter((p) => {
      if (kind === "rep" && p.kind !== "rep") return false;
      if (kind === "staff" && p.kind !== "staff") return false;
      if (kind === "anchor" && p.kind !== "covering") return false;
      if (state) {
        if (!covers(p, (s) => s === state)) return false;
      } else if (picked) {
        if (!covers(p, (s) => picked.states.includes(s))) return false;
      } else if (scope === "mine" && !needle && !covers(p, (s) => mine.has(s))) {
        // A search looks past "My states": a project or firm elsewhere still turns up.
        return false;
      }
      if (firm && !p.firms.includes(firm)) return false;
      if (distributor && !p.distributors.some((d) => d.key === distributor)) return false;
      return true;
    });
    if (!needle) return { shown: filtered, hints: [] as string[] };

    const textHits = filtered.filter((p) => p.haystack.includes(needle));
    // A town found only by its first letters ("Gulf" -> Gulfport) counts only
    // when the words match nobody by name, firm or distributor.
    const usable = places.filter((pl) => pl.exact || textHits.length === 0);
    const placeStates = new Set([...usable.map((pl) => pl.state), ...regionHits.flatMap((r) => r.states)]);
    const hits = filtered.filter((p) => p.haystack.includes(needle) || (!p.allStates && p.states.some((s) => placeStates.has(s))));
    const hintList = [
      ...usable.map((pl) => (pl.label === (REGION_NAMES[pl.state] || pl.state) ? pl.label : `${pl.label} is in ${REGION_NAMES[pl.state] || pl.state}`)),
      ...regionHits.map((r) => `Anchor ${r.region}: ${r.states.join(", ")}`),
    ];
    return { shown: hits, hints: Array.from(new Set(hintList)) };
  }, [pool, kind, state, picked, scope, needle, mine, firm, distributor, places, regionHits]);

  const sorted = useMemo(() => {
    const stateName = (p: OemPerson) => (p.allStates ? "~" : REGION_NAMES[p.states[0]] || p.states[0] || "~");
    return [...shown].sort((a, b) =>
      sort === "state"
        ? stateName(a).localeCompare(stateName(b)) || a.name.localeCompare(b.name)
        : sort === "firm"
        ? (a.firms[0] || "~").localeCompare(b.firms[0] || "~") || a.name.localeCompare(b.name)
        : a.name.localeCompare(b.name)
    );
  }, [shown, sort]);

  // Active filters, shown as chips under the bar so nothing is hidden in the menu.
  const chips: { label: string; clear: () => void }[] = [];
  if (maker) chips.push({ label: maker.name, clear: () => setCompany("") });
  if (kind) chips.push({ label: kindOptions.find((o) => o.value === kind)?.label || kind, clear: () => setKind("") });
  if (state) chips.push({ label: REGION_NAMES[state] || state, clear: () => setState("") });
  if (picked) chips.push({ label: `Anchor ${picked.region}`, clear: () => setSalesRegion("") });
  if (firm) chips.push({ label: firm, clear: () => setFirm("") });
  if (distributor)
    chips.push({ label: distributors.find((d) => d.key === distributor)?.label || distributor, clear: () => setDistributor("") });
  const clearAll = () => {
    setCompany("");
    setKind("");
    setState("");
    setSalesRegion("");
    setFirm("");
    setDistributor("");
  };

  const firmsShown = new Set(sorted.flatMap((p) => p.firms)).size;
  // Territories with no assigned manufacturer contact (Carlisle's Canadian
  // ones) go through that manufacturer's team inbox.
  const inboxes = oems.filter((o) => o.teamInbox && (!company || o.id === company));

  return (
    <div className="space-y-5">
      <Surface className="space-y-3 p-4">
        <div ref={menuRef} className="relative flex flex-wrap items-center gap-2">
          <div className="min-w-0 basis-full sm:basis-auto sm:flex-1">
            <label className="sr-only" htmlFor="oem-search">
              Search
            </label>
            <input
              id="oem-search"
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search a name, firm, distributor, town, ZIP, address or state…"
              className="h-10 w-full rounded-[10px] border border-black/10 bg-white px-3 text-[14px] text-black outline-none focus:border-[var(--anchor-green)]"
            />
          </div>
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-controls="oem-filters"
            className={`inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-[10px] border px-4 text-[14px] font-semibold sm:flex-none ${
              open || chips.length || (hasMine && scope === "mine")
                ? "border-[var(--anchor-green)] text-[var(--anchor-green)]"
                : "border-black/10 text-black"
            } bg-white`}
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
              <path d="M4 6h16M7 12h10M10 18h4" strokeLinecap="round" />
            </svg>
            Filters
            {chips.length > 0 && (
              <span className="rounded-full bg-[var(--anchor-green)] px-1.5 text-[11px] font-bold leading-[18px] text-white">{chips.length}</span>
            )}
          </button>
          <label className="sr-only" htmlFor="oem-sort">
            Sort
          </label>
          <select
            id="oem-sort"
            value={sort}
            onChange={(e) => setSort(e.target.value as Sort)}
            className="h-10 flex-1 rounded-[10px] border border-black/10 bg-white px-3 text-[14px] text-black sm:flex-none"
          >
            <option value="name">Sort: Name</option>
            <option value="state">Sort: State</option>
            <option value="firm">Sort: Rep firm</option>
          </select>

          {open && (
            <div
              id="oem-filters"
              role="dialog"
              aria-label="Filters"
              className="absolute inset-x-0 top-full z-30 mt-2 max-h-[75vh] overflow-y-auto rounded-[18px] border border-black/10 bg-white p-4 shadow-xl sm:left-auto sm:w-[440px]"
            >
              <div className="space-y-3">
                {hasMine && (
                  <Segmented
                    ariaLabel="Which states"
                    full
                    value={state || picked ? null : scope}
                    onChange={(v) => {
                      setScope(v);
                      setState("");
                      setSalesRegion("");
                    }}
                    options={[
                      { value: "mine", label: `My states (${myStates.join(", ")})` },
                      { value: "all", label: "All states" },
                    ]}
                  />
                )}
                <Field label="Manufacturer" id="oem-company">
                  <select
                    id="oem-company"
                    value={company}
                    onChange={(e) => {
                      const next = e.target.value;
                      setCompany(next);
                      // Drop picks the new manufacturer doesn't have.
                      setFirm("");
                      setDistributor("");
                      if (next && kind) {
                        const wanted = kind === "anchor" ? "covering" : kind;
                        if (!people.some((p) => p.companyId === next && p.kind === wanted)) setKind("");
                      }
                    }}
                    className={select}
                  >
                    <option value="">All manufacturers</option>
                    {oems.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Type" id="oem-kind">
                  <select id="oem-kind" value={kind} onChange={(e) => setKind(e.target.value as Kind)} className={select}>
                    {kindOptions.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </Field>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field label="State or province" id="oem-state">
                    <select
                      id="oem-state"
                      value={state}
                      onChange={(e) => {
                        setState(e.target.value);
                        setSalesRegion("");
                      }}
                      className={select}
                    >
                      <option value="">Any</option>
                      {stateOptions.map((r) => (
                        <option key={r.code} value={r.code}>
                          {r.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  {salesRegions.length > 0 && (
                    <Field label="Anchor sales region" id="oem-sales-region">
                      <select
                        id="oem-sales-region"
                        value={picked ? salesRegion : ""}
                        onChange={(e) => {
                          setSalesRegion(e.target.value);
                          setState("");
                        }}
                        className={select}
                      >
                        <option value="">Any</option>
                        {salesRegions.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name ? `${r.region} — ${r.name}` : r.region}
                          </option>
                        ))}
                      </select>
                    </Field>
                  )}
                </div>
                <Field label="Rep firm" id="oem-firm">
                  <select id="oem-firm" value={firm} onChange={(e) => setFirm(e.target.value)} className={select}>
                    <option value="">Any rep firm</option>
                    {firmOptions.map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Approved distributor" id="oem-distributor">
                  <select id="oem-distributor" value={distributor} onChange={(e) => setDistributor(e.target.value)} className={select}>
                    <option value="">Any distributor</option>
                    {distributorOptions.map((d) => (
                      <option key={d.key} value={d.key}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <div className="mt-4 flex items-center justify-between gap-2 border-t border-black/5 pt-3">
                <button
                  type="button"
                  onClick={clearAll}
                  disabled={chips.length === 0}
                  className="rounded-full px-3 py-2 text-[14px] font-semibold text-[var(--anchor-green)] hover:bg-black/5 disabled:opacity-40"
                >
                  Clear all
                </button>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="rounded-full bg-[var(--anchor-green)] px-5 py-2 text-[14px] font-semibold text-white"
                >
                  Show {sorted.length} {sorted.length === 1 ? "contact" : "contacts"}
                </button>
              </div>
            </div>
          )}
        </div>

        {chips.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {chips.map((c) => (
              <button
                key={c.label}
                type="button"
                onClick={c.clear}
                aria-label={`Remove filter ${c.label}`}
                className="inline-flex items-center gap-1 rounded-full bg-[var(--mo-fill)] px-2.5 py-1 text-[12.5px] font-medium text-black hover:bg-black/10"
              >
                {c.label}
                <span aria-hidden className="text-black/50">
                  ×
                </span>
              </button>
            ))}
          </div>
        )}

        <p className="text-[12px] text-[var(--anchor-gray)]">
          {sorted.length} {sorted.length === 1 ? "contact" : "contacts"}
          {firmsShown > 0 && ` · ${firmsShown} rep ${firmsShown === 1 ? "firm" : "firms"}`}
          {hasMine && scope === "mine" && !state && !picked && !needle && ` · your states (${myStates.join(", ")})`}
          {picked && ` · Anchor ${picked.region}: ${picked.states.join(", ")}`}
          {hints.length > 0 && ` · ${hints.slice(0, 4).join("; ")}${hints.length > 4 ? `; +${hints.length - 4} more` : ""}`}
        </p>
      </Surface>

      {sorted.length === 0 ? (
        <Surface className="px-6 py-12 text-center text-[14px] text-[var(--anchor-gray)]">
          Nobody matches. Loosen a filter or clear the search.
        </Surface>
      ) : (
        <Surface className="overflow-hidden">
          <ul className="divide-y divide-black/5">
            {sorted.map((p) => (
              <PersonRow key={p.key} p={p} salesRegions={salesRegions} />
            ))}
          </ul>
        </Surface>
      )}

      <p className="text-[12px] text-[var(--anchor-gray)]">
        {inboxes.map((o) => (
          <span key={o.id}>
            {o.name} {o.teamLabel.toLowerCase()} inbox, for anywhere without an assigned contact:{" "}
            <a href={`mailto:${o.teamInbox}`} className="font-medium text-[var(--anchor-green)] hover:underline">
              {o.teamInbox}
            </a>
            .{" "}
          </span>
        ))}
        {oems
          .filter((o) => o.notes && (!company || o.id === company))
          .map((o) => `${o.notes}. `)
          .join("")}
        Something out of date? Tell an admin; they can fix it in Admin → OEM Partner Contacts.
      </p>
    </div>
  );
}

function Field({ label, id, children }: { label: string; id: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-[12px] font-semibold text-[var(--anchor-gray)]">
        {label}
      </label>
      {children}
    </div>
  );
}

/** Blue: works for the partner. Black: an independent rep firm. Green: Anchor. Gray: a state. */
function Tag({ tone, children }: { tone: "partner" | "independent" | "anchor" | "state"; children: ReactNode }) {
  const cls =
    tone === "partner"
      ? "bg-[#1D4ED8] text-white"
      : tone === "anchor"
      ? "bg-[var(--anchor-green)] text-white"
      : tone === "independent"
      ? "bg-black text-white"
      : "bg-[var(--mo-fill)] text-[var(--anchor-gray)]";
  return (
    <span className={`inline-flex shrink-0 items-center rounded-full px-2 py-[2px] text-[10.5px] font-semibold leading-tight ${cls}`}>
      {children}
    </span>
  );
}

function PersonRow({ p, salesRegions }: { p: OemPerson; salesRegions: SalesRegion[] }) {
  const anchor = p.allStates ? [] : salesRegions.filter((r) => r.states.some((s) => p.states.includes(s)));
  return (
    <li className="px-4 py-3.5 sm:px-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-[15px] font-semibold text-black">{p.name}</span>
            {p.title && <span className="text-[12.5px] text-[var(--anchor-gray)]">{p.title}</span>}
            {p.areas.length > 0 && (
              <span className="text-[12.5px] font-medium text-[var(--anchor-green)]">{p.areas.join(" · ")}</span>
            )}
          </div>
          {p.firms.length > 0 && (
            <div className="mt-0.5 text-[13.5px] font-medium text-[var(--anchor-green)]">{p.firms.join(" · ")}</div>
          )}

          <div className="mt-2 flex flex-wrap items-center gap-1">
            {p.kind === "covering" ? <Tag tone="anchor">Anchor Products</Tag> : <Tag tone="partner">{p.company}</Tag>}
            {p.kind === "rep" && <Tag tone="independent">Independent rep</Tag>}
            {p.allStates ? (
              <Tag tone="state">All territories</Tag>
            ) : (
              p.states.map((s) => (
                <Tag key={s} tone="state">
                  <span title={REGION_NAMES[s] || s}>{s}</span>
                </Tag>
              ))
            )}
          </div>

          {(p.distributors.length > 0 || anchor.length > 0) && (
            <div className="mt-2 space-y-0.5 text-[12.5px] leading-snug">
              {p.distributors.length > 0 && (
                <div>
                  <span className="font-semibold text-black">Approved distributors: </span>
                  <span className="text-[var(--anchor-gray)]">{p.distributors.map((d) => d.label).join(", ")}</span>
                </div>
              )}
              {anchor.length > 0 && (
                <div>
                  <span className="font-semibold text-black">Anchor {anchor.length === 1 ? "team" : "teams"}: </span>
                  <span className="text-[var(--anchor-gray)]">
                    {anchor.map((r) => (r.name ? `${r.name} (${r.region})` : r.region)).join(" · ")}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap gap-x-4 gap-y-1 text-[13.5px] sm:flex-col sm:items-end sm:text-right">
          {p.phone && (
            <a href={telHref(p.phone)} className="font-medium text-[var(--anchor-green)] hover:underline">
              {p.phone}
            </a>
          )}
          {p.email && (
            <a href={`mailto:${p.email}`} className="break-all font-medium text-[var(--anchor-green)] hover:underline">
              {p.email}
            </a>
          )}
        </div>
      </div>
    </li>
  );
}
