// Admin — no-order checkout requests from the marketing aisle.
//
//   GET    → { requests } newest first, pending and decided
//   PATCH  { id, action: "approve" | "deny", note? }
//          The first admin to decide wins; approving takes the stock.

import { NextResponse } from "next/server";
import { supabaseRoute } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { clean } from "@/lib/inventory/server";
import { approveRequest, denyRequest, listRequests } from "@/lib/inventory/checkout";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function requireAdmin(): Promise<{ userId: string } | { error: string; status: number }> {
  const supabase = await supabaseRoute();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth?.user) return { error: "Not signed in.", status: 401 };
  const { data } = await supabaseAdmin.from("profiles").select("role").eq("id", auth.user.id).maybeSingle();
  if ((data as { role?: string } | null)?.role !== "admin") {
    return { error: "Only admins approve aisle checkouts.", status: 403 };
  }
  return { userId: auth.user.id };
}

export async function GET() {
  const gate = await requireAdmin();
  if ("error" in gate) return NextResponse.json({ error: gate.error }, { status: gate.status });
  try {
    return NextResponse.json({ requests: await listRequests() });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't load requests." }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  const gate = await requireAdmin();
  if ("error" in gate) return NextResponse.json({ error: gate.error }, { status: gate.status });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const id = clean(body?.id);
  const action = clean(body?.action);
  const note = clean(body?.note).slice(0, 1000) || null;
  if (!id) return NextResponse.json({ error: "A request id is required." }, { status: 400 });
  if (action !== "approve" && action !== "deny") {
    return NextResponse.json({ error: "Approve or deny." }, { status: 400 });
  }
  const result = action === "approve" ? await approveRequest(id, gate.userId, note) : await denyRequest(id, gate.userId, note);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ request: result.request });
}
