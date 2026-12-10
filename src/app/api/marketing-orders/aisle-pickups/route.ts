// What was pulled from the marketing aisle for one order (group QR pickups
// matched to it). Shown to whoever fulfils the order, in place of the old
// "Inventory used" picker: the stock already came off when it was taken.
//
//   GET ?order=<id> → { pickups: [{ item_name, quantity, quantity_returned, by, email, at }] }

import { NextResponse } from "next/server";
import { supabaseRoute } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const supabase = await supabaseRoute();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth?.user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const { data: prof } = await supabaseAdmin.from("profiles").select("role").eq("id", auth.user.id).maybeSingle();
  const role = (prof as { role?: string } | null)?.role;
  if (role !== "admin" && role !== "anchor_rep") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const orderId = (new URL(req.url).searchParams.get("order") || "").trim();
  if (!orderId) return NextResponse.json({ error: "An order id is required." }, { status: 400 });

  const { data, error } = await supabaseAdmin
    .from("marketing_item_grabs")
    .select("item_name,quantity,quantity_returned,grabbed_by_name,grabbed_by_email,created_at")
    .eq("order_id", orderId)
    .order("created_at", { ascending: true });
  // Before the migration runs there's no order_id column: nothing to show.
  if (error) return NextResponse.json({ pickups: [] });

  return NextResponse.json({
    pickups: (data || []).map((g: Record<string, unknown>) => ({
      item_name: String(g.item_name ?? ""),
      quantity: Number(g.quantity) || 0,
      quantity_returned: Number(g.quantity_returned) || 0,
      by: String(g.grabbed_by_name ?? ""),
      email: String(g.grabbed_by_email ?? ""),
      at: String(g.created_at ?? ""),
    })),
  });
}
