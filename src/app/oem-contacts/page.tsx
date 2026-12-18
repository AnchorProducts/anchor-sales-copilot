"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AppNavbar } from "@/app/components/ui/AppNavbar";
import Link from "next/link";
import { useViewAs } from "@/lib/role/viewAs";
import { Segmented, Surface } from "@/app/components/ui/kit";
import OemPartnerDirectory from "@/app/components/oemContacts/OemPartnerDirectory";
import type { OemDirectoryResponse } from "@/lib/oemContacts/shared";

export const dynamic = "force-dynamic";

// /oem-contacts — who to call at our OEM partners in each territory: the rep
// firm and its people, approved distributors, and the pricing analyst. For
// Anchor's inside and outside sales; /api/oem-contacts decides who may see it
// (internal Anchor staff only). Admins edit the list at Admin → OEM Partner
// Contacts (/admin/oem-contacts).

type State =
  | { kind: "loading" }
  | { kind: "ready"; data: OemDirectoryResponse }
  | { kind: "forbidden" }
  | { kind: "notSetUp" }
  | { kind: "error" };

export default function OemContactsPage() {
  const router = useRouter();
  const [state, setState] = useState<State>({ kind: "loading" });

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch("/api/oem-contacts", { cache: "no-store" });
        if (!alive) return;
        if (res.status === 401) {
          router.replace("/?next=/oem-contacts");
          return;
        }
        if (res.status === 403) return setState({ kind: "forbidden" });
        if (res.status === 503) return setState({ kind: "notSetUp" });
        if (!res.ok) return setState({ kind: "error" });
        const data = (await res.json()) as OemDirectoryResponse;
        if (alive) setState({ kind: "ready", data });
      } catch {
        if (alive) setState({ kind: "error" });
      }
    })();
    return () => {
      alive = false;
    };
  }, [router]);

  const [picked, setPicked] = useState<string | null>(null);
  const oems = state.kind === "ready" ? state.data.oems : [];
  const oem = oems.find((o) => o.id === picked) ?? oems[0] ?? null;
  // Admins only — and an admin using "View as" sees what that role sees.
  const viewAs = useViewAs();
  const canEdit = state.kind === "ready" && state.data.canEdit && (!viewAs || viewAs === "admin");

  return (
    <main className="ds-page">
      <AppNavbar title="OEM Partner Contacts" subtitle="Rep firms, distributors & pricing by state" menuItems={[{ label: "Dashboard", href: "/dashboard" }]} />

      <div className="mx-auto max-w-6xl px-5 py-6">
        <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-[34px] font-bold leading-tight tracking-[-0.035em] text-black">OEM Partner Contacts</h1>
            <p className="mt-1 max-w-[680px] text-[15px] leading-snug text-[var(--anchor-gray)]">
              The independent rep firm that represents each partner in every state, its approved distributors, and the partner&rsquo;s own contact.
            </p>
          </div>
          {canEdit && (
            <Link href="/admin/oem-contacts" className="text-[14px] font-semibold text-[var(--anchor-green)] hover:underline">
              Edit contacts →
            </Link>
          )}
        </header>

        {oems.length > 1 && oem && (
          <div className="mb-4 overflow-x-auto">
            <Segmented
              ariaLabel="Company"
              value={oem.id}
              onChange={(v) => setPicked(v)}
              options={oems.map((o) => ({ value: o.id, label: o.name }))}
            />
          </div>
        )}

        {state.kind === "loading" && (
          <div className="flex items-center justify-center py-20" aria-live="polite">
            <span className="h-6 w-6 animate-spin rounded-full border-2 border-[var(--mo-fill-strong)] border-t-[var(--anchor-green)]" />
            <span className="sr-only">Loading</span>
          </div>
        )}
        {state.kind === "forbidden" && (
          <Surface className="px-6 py-12 text-center text-[14px] text-[var(--anchor-gray)]">
            OEM Partner Contacts are for Anchor&rsquo;s internal team.
          </Surface>
        )}
        {state.kind === "notSetUp" && (
          <Surface className="px-6 py-12 text-center text-[14px] text-[var(--anchor-gray)]">
            The contact list isn&rsquo;t set up yet. Check back soon.
          </Surface>
        )}
        {state.kind === "ready" && oems.length === 0 && (
          <Surface className="px-6 py-12 text-center text-[14px] text-[var(--anchor-gray)]">
            No partner contacts yet.
          </Surface>
        )}
        {state.kind === "error" && (
          <Surface className="px-6 py-12 text-center text-[14px] text-[var(--anchor-gray)]">
            Couldn&rsquo;t load the contacts. Pull to refresh or try again in a moment.
          </Surface>
        )}
        {oem && state.kind === "ready" && <OemPartnerDirectory key={oem.id} oem={oem} myStates={state.data.myStates} salesRegions={state.data.salesRegions} />}
      </div>
    </main>
  );
}
