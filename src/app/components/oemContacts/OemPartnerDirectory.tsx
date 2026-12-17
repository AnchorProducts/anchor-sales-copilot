"use client";

import { useMemo, useState } from "react";
import { Segmented, Surface } from "@/app/components/ui/kit";
import {
  REGION_NAMES,
  salesRegionsFor,
  telHref,
  territoryHaystack,
  type OemDirectory,
  type OemTeamMember,
  type OemTerritory,
  type SalesRegion,
} from "@/lib/oemContacts/shared";
import { citiesFor } from "@/lib/oemContacts/cities";

// The OEM partner directory for one company: for each territory, the OEM's rep
// firm and its people, the approved distributors, and the OEM team member who
// covers it (Carlisle: the pricing analyst). Opens on the states the rep covers
// (Admin → Sales Reps) when they have any, and can be narrowed to one of
// Anchor's live sales regions (the sales map on anchorp.com) or one state. The
// website's OemContacts.tsx is the same screen — keep them in step.

type Scope = "mine" | "all";

export default function OemPartnerDirectory({
  oem,
  myStates,
  salesRegions,
}: {
  oem: OemDirectory;
  myStates: string[];
  salesRegions: SalesRegion[];
}) {
  const mine = useMemo(() => new Set(myStates.map((s) => s.toUpperCase())), [myStates]);
  const hasMine = useMemo(() => oem.territories.some((t) => t.states.some((s) => mine.has(s))), [oem, mine]);
  const [scope, setScope] = useState<Scope>(hasMine ? "mine" : "all");
  // At most one of these is set; each clears the other.
  const [salesRegion, setSalesRegion] = useState("");
  const [region, setRegion] = useState("");
  const [q, setQ] = useState("");

  const regionOptions = useMemo(() => {
    const codes = Array.from(new Set(oem.territories.flatMap((t) => t.states)));
    return codes
      .map((c) => ({ code: c, name: REGION_NAMES[c] || c }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [oem]);

  const team = useMemo(() => new Map(oem.team.map((p) => [p.id, p])), [oem]);

  const picked = salesRegions.find((r) => r.id === salesRegion) ?? null;

  // The lists hold no cities, so a city searched for stands for its state.
  const cities = useMemo(() => citiesFor(q), [q]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const cityStates = new Set(cities.map((c) => c.state));
    return oem.territories.filter((t) => {
      if (region) {
        if (!t.states.includes(region)) return false;
      } else if (picked) {
        if (!t.states.some((s) => picked.states.includes(s))) return false;
      } else if (scope === "mine" && !needle && !t.states.some((s) => mine.has(s))) {
        // A search looks past "My states": a city or a firm elsewhere still turns up.
        return false;
      }
      return !needle || territoryHaystack(t).includes(needle) || t.states.some((s) => cityStates.has(s));
    });
  }, [oem, q, cities, region, picked, scope, mine]);

  const people = shown.reduce((n, t) => n + t.contacts.length, 0);

  return (
    <div className="space-y-5">
      <Surface className="space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-3">
          {hasMine && (
            <Segmented
              ariaLabel="Which territories"
              value={region || picked ? null : scope}
              onChange={(v) => {
                setScope(v);
                setRegion("");
                setSalesRegion("");
              }}
              options={[
                { value: "mine", label: `My states (${myStates.join(", ")})` },
                { value: "all", label: "All states" },
              ]}
            />
          )}
          {salesRegions.length > 0 && (
            <>
              <label className="sr-only" htmlFor="oem-sales-region">
                Anchor sales region
              </label>
              <select
                id="oem-sales-region"
                value={picked ? salesRegion : ""}
                onChange={(e) => {
                  setSalesRegion(e.target.value);
                  setRegion("");
                }}
                className="h-9 max-w-full rounded-[10px] border border-black/10 bg-white px-3 text-[13px] text-black"
              >
                <option value="">Any Anchor sales region</option>
                {salesRegions.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name ? `${r.region} — ${r.name}` : r.region}
                  </option>
                ))}
              </select>
            </>
          )}
          <label className="sr-only" htmlFor="oem-region">
            State or province
          </label>
          <select
            id="oem-region"
            value={region}
            onChange={(e) => {
              setRegion(e.target.value);
              setSalesRegion("");
            }}
            className="h-9 rounded-[10px] border border-black/10 bg-white px-3 text-[13px] text-black"
          >
            <option value="">{hasMine && scope === "mine" && !picked ? "Pick a state…" : "Every state & province"}</option>
            {regionOptions.map((r) => (
              <option key={r.code} value={r.code}>
                {r.name}
              </option>
            ))}
          </select>
          <div className="min-w-[220px] flex-1">
            <label className="sr-only" htmlFor="oem-search">
              Search
            </label>
            <input
              id="oem-search"
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search a name, firm, distributor or city…"
              className="h-9 w-full rounded-[10px] border border-black/10 bg-white px-3 text-[14px] text-black outline-none focus:border-[var(--anchor-green)]"
            />
          </div>
        </div>
        <p className="text-[12px] text-[var(--anchor-gray)]">
          {shown.length} {shown.length === 1 ? "territory" : "territories"} · {people} {people === 1 ? "person" : "people"}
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
          Nothing matches. Try another state or clear the search.
        </Surface>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {shown.map((t) => (
            <TerritoryCard
              key={t.id}
              t={t}
              assigned={t.teamContactId ? team.get(t.teamContactId) ?? null : null}
              assignedLabel={oem.territoryContactLabel}
              inbox={oem.teamInbox}
              anchorRegions={salesRegionsFor(t, salesRegions)}
            />
          ))}
        </div>
      )}

      {(oem.team.length > 0 || oem.teamInbox) && (
        <TeamCard team={oem.team} inbox={oem.teamInbox} title={`${oem.name} ${oem.teamLabel.toLowerCase()}`} />
      )}

      <p className="text-[12px] text-[var(--anchor-gray)]">
        {oem.notes ? `${oem.notes}. ` : ""}Something out of date? Tell an admin; they can fix it in Admin → OEM Partner Contacts.
      </p>
    </div>
  );
}

function TerritoryCard({
  t,
  assigned,
  assignedLabel,
  inbox,
  anchorRegions,
}: {
  t: OemTerritory;
  assigned: OemTeamMember | null;
  assignedLabel: string;
  inbox: string | null;
  anchorRegions: SalesRegion[];
}) {
  return (
    <Surface className="flex flex-col overflow-hidden">
      <div className="border-b border-black/5 px-4 py-3">
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-[17px] font-semibold leading-tight tracking-[-0.01em] text-black">{t.label}</h2>
          <div className="flex shrink-0 flex-wrap justify-end gap-1">
            {t.states.map((s) => (
              <span key={s} className="rounded-full bg-[var(--mo-fill)] px-2 py-[2px] text-[11px] font-semibold text-[var(--anchor-gray)]">
                {s}
              </span>
            ))}
          </div>
        </div>
        <div className="mt-1 text-[13px] font-medium text-[var(--anchor-green)]">
          {t.repFirm ?? (t.vacant ? `Rep firm vacant — ${t.vacant} covering` : "No rep firm listed")}
        </div>
      </div>

      <ul className="flex-1 divide-y divide-black/5">
        {t.contacts.length === 0 && (
          <li className="px-4 py-3 text-[13px] text-[var(--anchor-gray)]">
            No rep listed. Go through the {assignedLabel.toLowerCase()} below.
          </li>
        )}
        {t.contacts.map((c, i) => (
          <li key={`${c.name}-${i}`} className="px-4 py-2.5">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className="text-[14px] font-semibold text-black">{c.name}</span>
              {c.note && <span className="text-[12px] font-medium text-[var(--anchor-green)]">{c.note}</span>}
              {c.title && <span className="text-[12px] text-[var(--anchor-gray)]">{c.title}</span>}
            </div>
            <ContactLinks email={c.email} phone={c.phone} />
          </li>
        ))}
      </ul>

      <div className="space-y-2 bg-[var(--mo-fill)]/50 px-4 py-3 text-[13px]">
        {anchorRegions.length > 0 && (
          <div>
            <span className="font-semibold text-black">Anchor {anchorRegions.length === 1 ? "team" : "teams"}: </span>
            <span className="text-[var(--anchor-gray)]">
              {anchorRegions.map((r) => (r.name ? `${r.name} (${r.region})` : r.region)).join(" · ")}
            </span>
          </div>
        )}
        {t.distributors && (
          <div>
            <span className="font-semibold text-black">Approved distributors: </span>
            <span className="text-[var(--anchor-gray)]">{t.distributors}</span>
          </div>
        )}
        {(assigned || inbox) && (
          <div>
            <span className="font-semibold text-black">{assignedLabel}: </span>
            {assigned ? (
              <>
                <span className="text-[var(--anchor-gray)]">{assigned.name}</span>
                <ContactLinks email={assigned.email} phone={assigned.phone} />
              </>
            ) : (
              <>
                <span className="text-[var(--anchor-gray)]">Team inbox</span>
                <ContactLinks email={inbox} />
              </>
            )}
          </div>
        )}
      </div>
    </Surface>
  );
}

function ContactLinks({ email, phone }: { email?: string | null; phone?: string | null }) {
  if (!email && !phone) return null;
  return (
    <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
      {phone && (
        <a href={telHref(phone)} className="font-medium text-[var(--anchor-green)] hover:underline">
          {phone}
        </a>
      )}
      {email && (
        <a href={`mailto:${email}`} className="break-all font-medium text-[var(--anchor-green)] hover:underline">
          {email}
        </a>
      )}
    </div>
  );
}

function TeamCard({ team, inbox, title }: { team: OemTeamMember[]; inbox: string | null; title: string }) {
  return (
    <Surface className="p-4">
      <h2 className="text-[17px] font-semibold tracking-[-0.01em] text-black">{title}</h2>
      {inbox && (
        <p className="mt-0.5 text-[13px] text-[var(--anchor-gray)]">
          Anyone on the team can help, or email the shared inbox:{" "}
          <a href={`mailto:${inbox}`} className="font-medium text-[var(--anchor-green)] hover:underline">
            {inbox}
          </a>
        </p>
      )}
      <ul className="mt-3 grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
        {team.map((p) => (
          <li key={p.id}>
            <div className="text-[14px] font-semibold text-black">
              {p.name} {p.role && <span className="text-[12px] font-normal text-[var(--anchor-gray)]">{p.role}</span>}
            </div>
            <ContactLinks email={p.email} phone={p.phone} />
          </li>
        ))}
      </ul>
    </Surface>
  );
}
