import { NextResponse } from "next/server";
import { requireInternalStaff } from "@/lib/social/server";
import { resolveStatesForUser } from "@/lib/sales/regions";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { OemNotSetUpError, loadOemDirectory, loadSalesRegions } from "@/lib/oemContacts/server";
import type { OemDirectoryResponse } from "@/lib/oemContacts/shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/oem-contacts — the OEM partner directory (each company's rep firms,
// distributors and team by territory) plus the states the signed-in rep covers,
// so the page can open on their own territory. Internal Anchor staff only:
// these are partners' direct cell numbers. Edited at Admin → OEM Partner
// Contacts (/api/admin/oem-contacts); anchorp.com shows the same tables at
// /portal/contacts.
export async function GET() {
  const auth = await requireInternalStaff();
  if ("status" in auth) {
    return NextResponse.json({ error: auth.status === 401 ? "Unauthorized" : "Forbidden" }, { status: auth.status });
  }
  try {
    const [oems, salesRegions, myStates, prof] = await Promise.all([
      loadOemDirectory(),
      loadSalesRegions(),
      resolveStatesForUser(auth.user.userId).catch(() => [] as string[]),
      supabaseAdmin.from("profiles").select("role").eq("id", auth.user.userId).maybeSingle(),
    ]);
    const canEdit = String((prof.data as { role?: string } | null)?.role || "") === "admin";
    const body: OemDirectoryResponse = { oems, myStates, salesRegions, canEdit };
    return NextResponse.json(body, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    if (err instanceof OemNotSetUpError) return NextResponse.json({ error: "not_set_up" }, { status: 503 });
    console.error("[oem-contacts]", err);
    return NextResponse.json({ error: "Could not load the contacts." }, { status: 500 });
  }
}
