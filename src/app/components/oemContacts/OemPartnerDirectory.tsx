"use client";

import { useMemo, useState, type ReactNode } from "react";
import { Segmented, Surface } from "@/app/components/ui/kit";
import { REGION_NAMES, telHref, type OemDirectory, type SalesRegion } from "@/lib/oemContacts/shared";
import { buildPeople, type OemPerson } from "@/lib/oemContacts/people";
import { citiesFor } from "@/lib/oemContacts/cities";

// Every OEM partner contact in one list: the independent rep firms' reps, the
// partners' own staff, and whoever covers a territory with no rep firm. Tags
// say who someone works for (blue: the partner; black: an independent rep
// firm) and every state they cover. The filters do the finding. The website's
// OemContacts.tsx is the same screen — keep them in step.

type Scope = "mine" | "all";
type Kind = "" | "rep" | "staff" | "anchor";
type Sort = "name" | "state" | "firm";

const select = "h-9 max-w-full rounded-[10px] border border-black/10 bg-white px-3 text-[13px] text-black";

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

  const picked = salesRegions.find((r) => r.id === salesRegion) ?? null;
  const cities = useMemo(() => citiesFor(q), [q]);
  const staffWord = oems.length === 1 ? `${oems[0].name} staff` : "Partner staff";

  // Choices offered by each picker come from the people actually on file.
  const stateOptions = useMemo(
    () =>
      Array.from(new Set(people.flatMap((p) => p.states)))
        .map((c) => ({ code: c, name: REGION_NAMES[c] || c }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [people]
  );
  const firmOptions = useMemo(
    () =>
      Array.from(new Set(people.filter((p) => !company || p.companyId === company).flatMap((p) => p.firms))).sort((a, b) =>
        a.localeCompare(b)
      ),
    [people, company]
  );

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const cityStates = new Set(cities.map((c) => c.state));
    const covers = (p: OemPerson, codes: (s: string) => boolean) => p.allStates || p.states.some(codes);
    const list = people.filter((p) => {
      if (company && p.companyId !== company) return false;
      if (kind === "rep" && p.kind !== "rep") return false;
      if (kind === "staff" && p.kind !== "staff") return false;
      if (kind === "anchor" && p.kind !== "covering") return false;
      if (state) {
        if (!covers(p, (s) => s === state)) return false;
      } else if (picked) {
        if (!covers(p, (s) => picked.states.includes(s))) return false;
      } else if (scope === "mine" && !needle && !covers(p, (s) => mine.has(s))) {
        // A search looks past "My states": a city or a firm elsewhere still turns up.
        return false;
      }
      if (firm && !p.firms.includes(firm)) return false;
      if (distributor && !p.distributors.some((d) => d.key === distributor)) return false;
      if (!needle) return true;
      return p.haystack.includes(needle) || (!p.allStates && p.states.some((s) => cityStates.has(s)));
    });
    const stateName = (p: OemPerson) => (p.allStates ? "~" : REGION_NAMES[p.states[0]] || p.states[0] || "~");
    return list.sort((a, b) =>
      sort === "state"
        ? stateName(a).localeCompare(stateName(b)) || a.name.localeCompare(b.name)
        : sort === "firm"
        ? (a.firms[0] || "~").localeCompare(b.firms[0] || "~") || a.name.localeCompare(b.name)
        : a.name.localeCompare(b.name)
    );
  }, [people, q, cities, company, kind, state, picked, scope, mine, firm, distributor, sort]);

  const filtered = Boolean(q || company || kind || state || salesRegion || firm || distributor);
  const clear = () => {
    setQ("");
    setCompany("");
    setKind("");
    setState("");
    setSalesRegion("");
    setFirm("");
    setDistributor("");
  };

  const firmsShown = new Set(shown.flatMap((p) => p.firms)).size;
  // Territories with no partner staff of their own (Carlisle's Canadian ones)
  // go through the team inbox.
  const inboxes = oems.filter((o) => o.teamInbox && (!company || o.id === company));

  return (
    <div className="space-y-5">
      <Surface className="space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-[240px] flex-1">
            <label className="sr-only" htmlFor="oem-search">
              Search
            </label>
            <input
              id="oem-search"
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search a name, firm, distributor, state or city…"
              className="h-10 w-full rounded-[10px] border border-black/10 bg-white px-3 text-[14px] text-black outline-none focus:border-[var(--anchor-green)]"
            />
          </div>
          {hasMine && (
            <Segmented
              ariaLabel="Which states"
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
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Picker
            id="oem-company"
            label="Company"
            value={company}
            onChange={(v) => {
              setCompany(v);
              setFirm("");
            }}
          >
            <option value="">All companies</option>
            {oems.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </Picker>
          <Picker id="oem-kind" label="Type" value={kind} onChange={(v) => setKind(v as Kind)}>
            <option value="">Reps &amp; staff</option>
            <option value="rep">Independent reps</option>
            <option value="staff">{staffWord}</option>
            {people.some((p) => p.kind === "covering") && <option value="anchor">Anchor team covering</option>}
          </Picker>
          <Picker
            id="oem-state"
            label="State or province"
            value={state}
            onChange={(v) => {
              setState(v);
              setSalesRegion("");
            }}
          >
            <option value="">{hasMine && scope === "mine" && !picked ? "Pick a state…" : "Every state & province"}</option>
            {stateOptions.map((r) => (
              <option key={r.code} value={r.code}>
                {r.name}
              </option>
            ))}
          </Picker>
          {salesRegions.length > 0 && (
            <Picker
              id="oem-sales-region"
              label="Anchor sales region"
              value={picked ? salesRegion : ""}
              onChange={(v) => {
                setSalesRegion(v);
                setState("");
              }}
            >
              <option value="">Any Anchor sales region</option>
              {salesRegions.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name ? `${r.region} — ${r.name}` : r.region}
                </option>
              ))}
            </Picker>
          )}
          <Picker id="oem-firm" label="Rep firm" value={firm} onChange={setFirm}>
            <option value="">Any rep firm</option>
            {firmOptions.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </Picker>
          <Picker id="oem-distributor" label="Approved distributor" value={distributor} onChange={setDistributor}>
            <option value="">Any distributor</option>
            {distributors.map((d) => (
              <option key={d.key} value={d.key}>
                {d.label}
              </option>
            ))}
          </Picker>
          <Picker id="oem-sort" label="Sort" value={sort} onChange={(v) => setSort(v as Sort)}>
            <option value="name">Sort: Name</option>
            <option value="state">Sort: State</option>
            <option value="firm">Sort: Rep firm</option>
          </Picker>
          {filtered && (
            <button
              type="button"
              onClick={clear}
              className="h-9 rounded-full px-3 text-[13px] font-semibold text-[var(--anchor-green)] hover:bg-black/5"
            >
              Clear filters
            </button>
          )}
        </div>

        <p className="text-[12px] text-[var(--anchor-gray)]">
          {shown.length} {shown.length === 1 ? "contact" : "contacts"}
          {firmsShown > 0 && ` · ${firmsShown} rep ${firmsShown === 1 ? "firm" : "firms"}`}
          {picked && ` · Anchor ${picked.region}: ${picked.states.join(", ")}`}
          {cities.length > 0 &&
            ` · ${cities
              .slice(0, 4)
              .map((c) => `${c.name} is in ${REGION_NAMES[c.state] || c.state}`)
              .join("; ")}${cities.length > 4 ? `; +${cities.length - 4} more` : ""}`}
        </p>
      </Surface>

      {shown.length === 0 ? (
        <Surface className="px-6 py-12 text-center text-[14px] text-[var(--anchor-gray)]">
          Nobody matches. Loosen a filter or clear the search.
        </Surface>
      ) : (
        <Surface className="overflow-hidden">
          <ul className="divide-y divide-black/5">
            {shown.map((p) => (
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

function Picker({
  id,
  label,
  value,
  onChange,
  children,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  children: ReactNode;
}) {
  return (
    <>
      <label className="sr-only" htmlFor={id}>
        {label}
      </label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={select}>
        {children}
      </select>
    </>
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
