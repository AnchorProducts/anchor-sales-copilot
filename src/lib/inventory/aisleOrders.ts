import "server-only";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { clean } from "@/lib/inventory/server";
import { marketingCategoryLabel } from "@/lib/marketingOrders";

/* ============================================================================
 * Which marketing orders the aisle can fill, and recording a pickup against one.
 *
 * "Open" means still to be filled from the shelf: new, processing or delayed;
 * not waiting on (or refused) marketing's approval; not a custom order or an
 * OEM order, which are ordered in and never come off marketing stock.
 * ==========================================================================*/

const OPEN_STATUSES = ["new", "processing", "delayed"];

type OrderRow = {
  id: string;
  status: string;
  submitter_name: string | null;
  submitter_company: string | null;
  categories: string[] | null;
  items: string | null;
  needed_by: string | null;
  created_at: string;
  approval_status: string | null;
  needs_custom_order: boolean | null;
  order_type: string | null;
};

const COLS =
  "id,status,submitter_name,submitter_company,categories,items,needed_by,created_at,approval_status,needs_custom_order,order_type";

function fillable(o: OrderRow): boolean {
  return (
    OPEN_STATUSES.includes(o.status) &&
    o.approval_status !== "pending" &&
    o.approval_status !== "denied" &&
    !o.needs_custom_order &&
    o.order_type !== "oem"
  );
}

export function orderShortId(id: string): string {
  return id.slice(0, 8);
}

/** "for order #1a2b3c4d (Jane Doe)" — how notifications and logs name it. */
function label(o: Pick<OrderRow, "id" | "submitter_name">): string {
  return `for order #${orderShortId(o.id)}${o.submitter_name ? ` (${clean(o.submitter_name)})` : ""}`;
}

/** What the aisle page shows for one order. Enough to recognise it on a
 *  packing slip, nothing more: the page is public behind the aisle token. */
export type AisleOrder = {
  id: string;
  short_id: string;
  requester: string;
  company: string | null;
  categories: string;
  items: string;
  needed_by: string | null;
  created_at: string;
};

export async function listOpenOrders(): Promise<AisleOrder[]> {
  const { data, error } = await supabaseAdmin
    .from("marketing_orders")
    .select(COLS)
    .in("status", OPEN_STATUSES)
    .order("created_at", { ascending: true })
    .limit(200);
  if (error) throw new Error("Couldn't load open orders.");
  return ((data || []) as OrderRow[]).filter(fillable).map((o) => ({
    id: o.id,
    short_id: orderShortId(o.id),
    requester: clean(o.submitter_name) || "Unknown rep",
    company: clean(o.submitter_company) || null,
    categories: (o.categories || []).map(marketingCategoryLabel).join(", "),
    items: clean(o.items).slice(0, 240),
    needed_by: o.needed_by,
    created_at: o.created_at,
  }));
}

/** The order, if the aisle may still fill it. */
export async function openOrderForAisle(id: string): Promise<{ id: string; label: string } | null> {
  const { data } = await supabaseAdmin.from("marketing_orders").select(COLS).eq("id", id).maybeSingle();
  const o = data as OrderRow | null;
  if (!o || !fillable(o)) return null;
  return { id: o.id, label: label(o) };
}

/**
 * Stock has come off the shelf for this order. Record it the way fulfilment used
 * to: usage rows (what the order consumed) and a line on the order's activity
 * trail, so whoever fulfils it sees what was pulled and by whom.
 */
export async function recordOrderPickup(
  orderId: string,
  who: { name: string; email: string },
  taken: { item_id: string; item_name: string; quantity: number }[]
): Promise<void> {
  try {
    await supabaseAdmin
      .from("marketing_order_item_usage")
      .insert(taken.map((t) => ({ order_id: orderId, item_id: t.item_id, quantity: t.quantity })));
    const list = taken.map((t) => `${t.quantity} × ${t.item_name}`).join(", ");
    await supabaseAdmin.from("marketing_order_activity").insert({
      order_id: orderId,
      note: `Pulled from the marketing aisle by ${who.name} (${who.email}): ${list}.`,
    });
  } catch (e) {
    // Stock has already moved and the grab log has the order id; this is the
    // convenience copy, so a failure here must not fail the pickup.
    console.warn("[aisle] recording order pickup failed", e);
  }
}
