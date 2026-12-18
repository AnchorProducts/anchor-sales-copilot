"use client";

// Admin → OEM Partner Contacts. Add, edit and delete the OEM partner companies
// reps see at /oem-contacts in the App and /portal/contacts on anchorp.com:
// each company's settings, its team (Carlisle: the pricing team), its
// territories, and the people at each territory's rep firm. Server side:
// /api/admin/oem-contacts. Every save goes live in both places at once.

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { AppNavbar } from "@/app/components/ui/AppNavbar";
import { Card } from "@/app/components/ui/Card";
import { Segmented } from "@/app/components/ui/kit";
import { territoryHaystack, type OemDirectory, type OemTerritory } from "@/lib/oemContacts/shared";

export const dynamic = "force-dynamic";

type Kind = "partner" | "team" | "territory" | "contact";
type Values = Record<string, string>;

type FieldDef = {
  key: string;
  label: string;
  type?: "text" | "select" | "textarea";
  options?: { value: string; label: string }[];
  placeholder?: string;
  hint?: string;
  /** Span the whole row. */
  wide?: boolean;
};

const field =
  "w-full rounded-[10px] border border-black/10 bg-white px-3 py-2 text-[14px] text-black outline-none focus:border-[#047835]";

const PARTNER_FIELDS: FieldDef[] = [
  { key: "name", label: "Company name", placeholder: "Carlisle SynTec" },
  { key: "teamInbox", label: "Team inbox", placeholder: "PricingTeam@example.com" },
  { key: "teamLabel", label: "What their team is called", placeholder: "Pricing team" },
  { key: "territoryContactLabel", label: "Who they assign to a territory", placeholder: "Pricing analyst" },
  { key: "notes", label: "Notes shown to reps", placeholder: "Source: rep list, Feb 2026", wide: true },
];

const TEAM_FIELDS: FieldDef[] = [
  { key: "name", label: "Name" },
  { key: "role", label: "Role", placeholder: "Pricing Analyst" },
  { key: "phone", label: "Phone" },
  { key: "email", label: "Email" },
];

const CONTACT_FIELDS: FieldDef[] = [
  { key: "name", label: "Name" },
  { key: "title", label: "Title", placeholder: "Sales Representative" },
  { key: "phone", label: "Phone" },
  { key: "email", label: "Email" },
  { key: "note", label: "Area they cover (optional)", placeholder: "San Diego", wide: true },
];

function territoryFields(oem: OemDirectory): FieldDef[] {
  return [
    { key: "label", label: "Territory name", placeholder: "Texas West (El Paso)" },
    {
      key: "states",
      label: "States / provinces",
      placeholder: "TX, OK",
      hint: "Two-letter codes, separated by commas. Reps see it when they filter by any of them.",
    },
    {
      key: "country",
      label: "Country",
      type: "select",
      options: [
        { value: "US", label: "United States" },
        { value: "CA", label: "Canada" },
      ],
    },
    {
      key: "teamContactId",
      label: oem.territoryContactLabel,
      type: "select",
      options: [
        { value: "", label: oem.teamInbox ? "Nobody — use the team inbox" : "Nobody" },
        ...oem.team.map((m) => ({ value: m.id, label: m.role ? `${m.name} (${m.role})` : m.name })),
      ],
    },
    { key: "repFirm", label: "Independent rep firm", placeholder: "CSL Materials" },
    { key: "vacant", label: "If the rep firm is vacant: who is covering", placeholder: "Brandon Reynolds" },
    { key: "distributors", label: "Approved distributors", type: "textarea", wide: true },
  ];
}

const partnerValues = (o: OemDirectory): Values => ({
  name: o.name,
  teamInbox: o.teamInbox ?? "",
  teamLabel: o.teamLabel,
  territoryContactLabel: o.territoryContactLabel,
  notes: o.notes ?? "",
});

const territoryValues = (t: OemTerritory): Values => ({
  label: t.label,
  states: t.states.join(", "),
  country: t.country,
  teamContactId: t.teamContactId ?? "",
  repFirm: t.repFirm ?? "",
  vacant: t.vacant ?? "",
  distributors: t.distributors ?? "",
});

const NEW_PARTNER: Values = {
  name: "",
  teamInbox: "",
  teamLabel: "Pricing team",
  territoryContactLabel: "Pricing analyst",
  notes: "",
};

async function call(method: "POST" | "PATCH" | "DELETE", body: Record<string, unknown>): Promise<{ id?: string }> {
  const res = await fetch("/api/admin/oem-contacts", {
    method,
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json?.error || `HTTP ${res.status}`);
  return json;
}

export default function AdminOemContactsPage() {
  const router = useRouter();
  const supabase = useMemo(() => supabaseBrowser(), []);

  const [ready, setReady] = useState(false);
  const [accessError, setAccessError] = useState<string | null>(null);
  const [oems, setOems] = useState<OemDirectory[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [addingPartner, setAddingPartner] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/oem-contacts", { credentials: "include", cache: "no-store" });
    const json = await res.json().catch(() => ({}));
    if (res.status === 503) {
      setLoadError(
        "The OEM contact tables aren't in the database yet. Run supabase/migrations/20261217_000001_oem_partner_contacts.sql, then 20261217_000002_seed_carlisle_contacts.sql, in the Supabase SQL editor."
      );
      return;
    }
    if (!res.ok) {
      setLoadError(json?.error || "Couldn't load the contacts.");
      return;
    }
    setLoadError(null);
    setOems(json.oems as OemDirectory[]);
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      const { data } = await supabase.auth.getUser();
      if (!alive) return;
      if (!data.user) {
        router.replace("/");
        return;
      }
      const { data: prof } = await supabase.from("profiles").select("role").eq("id", data.user.id).maybeSingle();
      if (!alive) return;
      const admin = String((prof as { role?: string } | null)?.role || "") === "admin";
      if (!admin) setAccessError("Admin access only.");
      setReady(true);
      if (admin) await load();
    })();
    return () => {
      alive = false;
    };
  }, [router, supabase, load]);


  const oem = oems?.find((o) => o.id === picked) ?? oems?.[0] ?? null;

  return (
    <main className="ds-page">
      <AppNavbar
        title="OEM Partner Contacts"
        subtitle="Rep firms, distributors and pricing by territory"
        menuItems={[
          { label: "Dashboard", href: "/dashboard" },
          { label: "Admin Console", href: "/admin" },
        ]}
      />

      <div className="ds-container py-6 pb-[calc(3rem+env(safe-area-inset-bottom))] sm:py-10">
        {!ready ? (
          <Card className="p-5 text-sm text-black/60">Loading…</Card>
        ) : accessError ? (
          <Card className="border-[var(--anchor-deep)]/25 bg-[var(--anchor-mint)] p-5 text-sm text-[var(--anchor-deep)]">
            {accessError}
          </Card>
        ) : (
          <div className="mx-auto grid max-w-5xl gap-6">
            <header className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">OEM Partner Contacts</h1>
                <p className="mt-1 max-w-[640px] text-sm text-[var(--anchor-gray)]">
                  What internal reps see under OEM Partner Contacts in the App and Contacts on anchorp.com. Changes go
                  live in both as soon as you save.
                </p>
              </div>
              <a href="/oem-contacts" className="text-[14px] font-semibold text-[#047835] hover:underline">
                See it as a rep →
              </a>
            </header>

            {loadError && (
              <Card className="border-amber-300 bg-amber-50 p-5 text-sm text-amber-900">{loadError}</Card>
            )}

            {oems && (
              <div className="flex flex-wrap items-center gap-3">
                {oems.length > 0 && oem && (
                  <div className="max-w-full overflow-x-auto">
                    <Segmented
                      ariaLabel="Company"
                      value={addingPartner ? null : oem.id}
                      onChange={(v) => {
                        setPicked(v);
                        setAddingPartner(false);
                      }}
                      options={oems.map((o) => ({ value: o.id, label: o.name }))}
                    />
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setAddingPartner(true)}
                  className="rounded-full bg-[#047835]/10 px-4 py-2 text-[13px] font-semibold text-[#047835] hover:bg-[#047835]/15"
                >
                  + Add company
                </button>
              </div>
            )}

            {addingPartner && (
              <Section title="New company" hint="Add its team, then its territories and the people at each one.">
                <EditForm
                  fields={PARTNER_FIELDS}
                  initial={NEW_PARTNER}
                  isNew
                  saveLabel="Add company"
                  onCancel={() => setAddingPartner(false)}
                  onSave={async (values) => {
                    const { id } = await call("POST", { kind: "partner", values });
                    await load();
                    setPicked(id ?? null);
                    setAddingPartner(false);
                  }}
                />
              </Section>
            )}

            {oems && oems.length === 0 && !addingPartner && (
              <Card className="p-5 text-sm text-black/60">No companies yet. Add one to get started.</Card>
            )}

            {oem && !addingPartner && <PartnerEditor key={oem.id} oem={oem} reload={load} onDeleted={() => setPicked(null)} />}
          </div>
        )}
      </div>
    </main>
  );
}

/* ---- one company ---------------------------------------------------------- */

function PartnerEditor({ oem, reload, onDeleted }: { oem: OemDirectory; reload: () => Promise<void>; onDeleted: () => void }) {
  const [addingTeam, setAddingTeam] = useState(false);
  const [addingTerritory, setAddingTerritory] = useState(false);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const tFields = useMemo(() => territoryFields(oem), [oem]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return needle ? oem.territories.filter((t) => territoryHaystack(t).includes(needle)) : oem.territories;
  }, [oem, q]);

  const save = (kind: Kind, id: string) => async (values: Values) => {
    await call("PATCH", { kind, id, values });
    await reload();
  };
  const remove = (kind: Kind, id: string) => async () => {
    await call("DELETE", { kind, id });
    await reload();
  };
  const add = (kind: Kind, parentId: string, done: () => void) => async (values: Values) => {
    await call("POST", { kind, parentId, values });
    await reload();
    done();
  };

  const people = oem.territories.reduce((n, t) => n + t.contacts.length, 0);

  return (
    <>
      <Section title="Company" hint={`${oem.territories.length} territories · ${people} people · ${oem.team.length} on the team`}>
        <EditForm
          fields={PARTNER_FIELDS}
          initial={partnerValues(oem)}
          onSave={save("partner", oem.id)}
          onDelete={async () => {
            await call("DELETE", { kind: "partner", id: oem.id });
            onDeleted();
            await reload();
          }}
          deleteLabel={`Delete ${oem.name}`}
          deleteWarning={`This removes ${oem.name} and all ${oem.territories.length} territories, ${people} people and ${oem.team.length} team members. It can't be undone.`}
        />
      </Section>

      <Section
        title={oem.teamLabel}
        hint={`${oem.name}'s own people. Each territory can be assigned one of them as its ${oem.territoryContactLabel.toLowerCase()}.`}
        right={
          !addingTeam && (
            <AddButton onClick={() => setAddingTeam(true)}>Add person</AddButton>
          )
        }
      >
        <div className="grid gap-3">
          {oem.team.length === 0 && !addingTeam && <p className="text-[13px] text-black/50">Nobody yet.</p>}
          {oem.team.map((m) => (
            <EditForm
              key={m.id}
              compact
              fields={TEAM_FIELDS}
              initial={{ name: m.name, role: m.role ?? "", phone: m.phone ?? "", email: m.email ?? "" }}
              onSave={save("team", m.id)}
              onDelete={remove("team", m.id)}
              deleteWarning="Territories assigned to them will fall back to the team inbox."
            />
          ))}
          {addingTeam && (
            <EditForm
              compact
              isNew
              fields={TEAM_FIELDS}
              initial={{ name: "", role: "", phone: "", email: "" }}
              saveLabel="Add"
              onCancel={() => setAddingTeam(false)}
              onSave={add("team", oem.id, () => setAddingTeam(false))}
            />
          )}
        </div>
      </Section>

      <Section
        title="Territories"
        hint="One card per territory: its rep firm and people, distributors, and who on the team covers it."
        right={!addingTerritory && <AddButton onClick={() => setAddingTerritory(true)}>Add territory</AddButton>}
      >
        <div className="grid gap-3">
          {addingTerritory && (
            <div className="rounded-[14px] border border-[#047835]/30 bg-[#047835]/[0.03] p-4">
              <div className="mb-3 text-[14px] font-semibold">New territory</div>
              <EditForm
                isNew
                fields={tFields}
                initial={{ label: "", states: "", country: "US", teamContactId: "", repFirm: "", vacant: "", distributors: "" }}
                saveLabel="Add territory"
                onCancel={() => setAddingTerritory(false)}
                onSave={async (values) => {
                  const { id } = await call("POST", { kind: "territory", parentId: oem.id, values });
                  await reload();
                  setAddingTerritory(false);
                  setOpen(id ?? null);
                }}
              />
            </div>
          )}

          {oem.territories.length > 6 && (
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Find a territory, firm or person…"
              aria-label="Find a territory"
              className={field}
            />
          )}

          {oem.territories.length === 0 && !addingTerritory && <p className="text-[13px] text-black/50">No territories yet.</p>}

          {shown.map((t) => (
            <TerritoryEditor
              key={t.id}
              t={t}
              fields={tFields}
              open={open === t.id}
              onToggle={() => setOpen(open === t.id ? null : t.id)}
              save={save}
              remove={remove}
              add={add}
            />
          ))}
        </div>
      </Section>
    </>
  );
}

function TerritoryEditor({
  t,
  fields,
  open,
  onToggle,
  save,
  remove,
  add,
}: {
  t: OemTerritory;
  fields: FieldDef[];
  open: boolean;
  onToggle: () => void;
  save: (kind: Kind, id: string) => (values: Values) => Promise<void>;
  remove: (kind: Kind, id: string) => () => Promise<void>;
  add: (kind: Kind, parentId: string, done: () => void) => (values: Values) => Promise<void>;
}) {
  const [adding, setAdding] = useState(false);
  return (
    <div className="overflow-hidden rounded-[14px] border border-black/10 bg-white">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-black/[0.02]"
      >
        <span className="min-w-0">
          <span className="block text-[15px] font-semibold text-black">
            {t.label} <span className="text-[12px] font-medium text-black/45">{t.states.join(", ")}</span>
          </span>
          <span className="block truncate text-[12.5px] text-black/55">
            {t.repFirm ?? (t.vacant ? `Vacant — ${t.vacant} covering` : "No rep firm")} · {t.contacts.length}{" "}
            {t.contacts.length === 1 ? "person" : "people"}
          </span>
        </span>
        <span className="shrink-0 text-[13px] font-semibold text-[#047835]">{open ? "Close" : "Edit"}</span>
      </button>

      {open && (
        <div className="grid gap-5 border-t border-black/5 px-4 py-4">
          <EditForm
            fields={fields}
            initial={territoryValues(t)}
            onSave={save("territory", t.id)}
            onDelete={remove("territory", t.id)}
            deleteLabel="Delete territory"
            deleteWarning={`This removes ${t.label} and the ${t.contacts.length} people in it.`}
          />

          <div>
            <div className="mb-2 flex items-center justify-between gap-3">
              <div className="text-[14px] font-semibold text-black">People at {t.repFirm || "this territory"}</div>
              {!adding && <AddButton onClick={() => setAdding(true)}>Add person</AddButton>}
            </div>
            <div className="grid gap-3">
              {t.contacts.length === 0 && !adding && <p className="text-[13px] text-black/50">Nobody yet.</p>}
              {t.contacts.map((c) => (
                <EditForm
                  key={c.id}
                  compact
                  fields={CONTACT_FIELDS}
                  initial={{ name: c.name, title: c.title ?? "", phone: c.phone ?? "", email: c.email ?? "", note: c.note ?? "" }}
                  onSave={save("contact", c.id)}
                  onDelete={remove("contact", c.id)}
                />
              ))}
              {adding && (
                <EditForm
                  compact
                  isNew
                  fields={CONTACT_FIELDS}
                  initial={{ name: "", title: "", phone: "", email: "", note: "" }}
                  saveLabel="Add"
                  onCancel={() => setAdding(false)}
                  onSave={add("contact", t.id, () => setAdding(false))}
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ---- pieces --------------------------------------------------------------- */

function Section({
  title,
  hint,
  right,
  children,
}: {
  title: string;
  hint?: string;
  right?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Card className="grid gap-4 p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[18px] font-semibold tracking-tight text-black">{title}</h2>
          {hint && <p className="mt-0.5 text-[13px] text-[var(--anchor-gray)]">{hint}</p>}
        </div>
        {right && <div className="shrink-0">{right}</div>}
      </div>
      {children}
    </Card>
  );
}

function AddButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-full bg-[#047835]/10 px-3.5 py-1.5 text-[13px] font-semibold text-[#047835] hover:bg-[#047835]/15"
    >
      + {children}
    </button>
  );
}

/** A set of fields with Save, and Delete behind a second press. Keeps its own
 *  draft; Save lights up once something differs from what is saved. */
function EditForm({
  fields,
  initial,
  onSave,
  onDelete,
  onCancel,
  isNew = false,
  compact = false,
  saveLabel = "Save",
  deleteLabel = "Delete",
  deleteWarning,
}: {
  fields: FieldDef[];
  initial: Values;
  onSave: (values: Values) => Promise<void>;
  onDelete?: () => Promise<void>;
  onCancel?: () => void;
  isNew?: boolean;
  compact?: boolean;
  saveLabel?: string;
  deleteLabel?: string;
  deleteWarning?: string;
}) {
  const [draft, setDraft] = useState<Values>(initial);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  // Pick up the saved values after a reload, unless the admin is mid-edit.
  const initialKey = JSON.stringify(initial);
  const [seen, setSeen] = useState(initialKey);
  if (seen !== initialKey) {
    setSeen(initialKey);
    setDraft(initial);
  }

  const dirty = isNew || fields.some((f) => (draft[f.key] ?? "") !== (initial[f.key] ?? ""));

  async function run(fn: () => Promise<void>, after?: () => void) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      after?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!dirty || busy) return;
        run(
          () => onSave(draft),
          () => {
            if (!isNew) {
              setSaved(true);
              setTimeout(() => setSaved(false), 2000);
            }
          }
        );
      }}
      className={compact ? "grid gap-2 rounded-[12px] border border-black/[0.07] bg-black/[0.015] p-3" : "grid gap-3"}
    >
      <div className={compact ? "grid gap-2 sm:grid-cols-2 lg:grid-cols-4" : "grid gap-3 sm:grid-cols-2"}>
        {fields.map((f) => (
          <label key={f.key} className={`grid gap-1 ${f.wide ? "sm:col-span-full" : ""}`}>
            <span className="text-[12px] font-semibold text-black/60">{f.label}</span>
            {f.type === "select" ? (
              <select
                value={draft[f.key] ?? ""}
                onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })}
                className={field}
              >
                {f.options?.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            ) : f.type === "textarea" ? (
              <textarea
                value={draft[f.key] ?? ""}
                onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })}
                rows={2}
                placeholder={f.placeholder}
                className={`${field} resize-y`}
              />
            ) : (
              <input
                value={draft[f.key] ?? ""}
                onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })}
                placeholder={f.placeholder}
                className={field}
              />
            )}
            {f.hint && <span className="text-[11px] text-black/40">{f.hint}</span>}
          </label>
        ))}
      </div>

      {error && <p className="text-[13px] font-medium text-red-700">{error}</p>}
      {confirming && deleteWarning && <p className="text-[13px] text-red-700">{deleteWarning}</p>}

      <div className="flex flex-wrap items-center justify-end gap-2">
        {saved && <span className="mr-auto text-[12px] font-medium text-[#047835]">Saved</span>}
        {onDelete &&
          (confirming ? (
            <>
              <button
                type="button"
                onClick={() => setConfirming(false)}
                className="rounded-full px-3.5 py-1.5 text-[13px] font-semibold text-black/60 hover:bg-black/5"
              >
                Keep
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => run(onDelete)}
                className="rounded-full bg-red-600 px-3.5 py-1.5 text-[13px] font-semibold text-white hover:bg-red-700 disabled:opacity-50"
              >
                {busy ? "Deleting…" : "Yes, delete"}
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setConfirming(true)}
              className="rounded-full px-3.5 py-1.5 text-[13px] font-semibold text-red-700 hover:bg-red-50"
            >
              {deleteLabel}
            </button>
          ))}
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="rounded-full px-3.5 py-1.5 text-[13px] font-semibold text-black/60 hover:bg-black/5"
          >
            Cancel
          </button>
        )}
        {(dirty || isNew) && !confirming && (
          <button
            type="submit"
            disabled={busy}
            className="rounded-full bg-[#047835] px-4 py-1.5 text-[13px] font-semibold text-white hover:brightness-110 disabled:opacity-50"
          >
            {busy ? "Saving…" : saveLabel}
          </button>
        )}
      </div>
    </form>
  );
}
