import "server-only";
import { Resend } from "resend";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { sendPushToUser } from "@/lib/push/send";
import { internalAppUrl } from "@/lib/appUrl";
import { clean, getGrabConfig, getPackagingPools, notifyGrab } from "@/lib/inventory/server";
import { grabOne, type GrabResult, type Line } from "@/lib/inventory/grab";

/* ============================================================================
 * No-order checkout from the marketing aisle.
 *
 * Someone at a group QR code who isn't filling an order asks for approval. Every
 * admin gets a push and an email; nothing leaves the shelf yet. The first admin
 * to approve takes the stock (through the same grabOne as any pickup, tagged
 * with the request) and the person's phone, which is polling, says so. Deny, or
 * the person cancelling, closes it with nothing taken.
 * ==========================================================================*/

export const APPROVALS_PATH = "/admin/marketing?tab=approvals";

export type CheckoutStatus = "pending" | "approved" | "denied" | "cancelled";

export type StoredLine = Line & { item_name: string };

export type CheckoutRequest = {
  id: string;
  status: CheckoutStatus;
  requested_name: string;
  requested_email: string;
  reason: string;
  lines: StoredLine[];
  results: { item_name: string; quantity: number; ok: boolean; error?: string }[] | null;
  decided_by_name: string | null;
  decided_at: string | null;
  decision_note: string | null;
  created_at: string;
};

const COLS =
  "id,status,requested_name,requested_email,reason,lines,results,decided_by,decided_at,decision_note,created_at";

export async function aisleTokenOk(token: string): Promise<boolean> {
  const cfg = await getGrabConfig();
  return Boolean(cfg && cfg.enabled && cfg.token && clean(token) === cfg.token);
}

/** "3 × Brochure, 1 × Hat (L)". */
export function describeLines(lines: { item_name: string; quantity: number; size?: string }[]): string {
  return lines
    .map((l) => `${l.quantity} × ${l.item_name}${l.size && !l.item_name.includes(`(${l.size})`) ? ` (${l.size})` : ""}`)
    .join(", ");
}

/** Attach item names to the cart, dropping lines for items that no longer exist. */
export async function nameLines(lines: Line[]): Promise<StoredLine[]> {
  const ids = [...new Set(lines.map((l) => l.item_id))];
  const { data } = await supabaseAdmin.from("marketing_inventory_items").select("id,name").in("id", ids);
  const names = new Map(((data || []) as { id: string; name: string }[]).map((r) => [r.id, clean(r.name)]));
  return lines.filter((l) => names.has(l.item_id)).map((l) => ({ ...l, item_name: names.get(l.item_id)! }));
}

async function adminIds(): Promise<{ id: string; email: string | null }[]> {
  const { data } = await supabaseAdmin.from("profiles").select("id,email").eq("role", "admin");
  return (data || []) as { id: string; email: string | null }[];
}

/** Tell every admin. Best-effort; never throws. */
export async function notifyAdminsOfRequest(req: {
  id: string;
  requested_name: string;
  requested_email: string;
  reason: string;
  lines: StoredLine[];
}): Promise<void> {
  try {
    const admins = await adminIds();
    const what = describeLines(req.lines);
    await Promise.all(
      admins.map((a) =>
        sendPushToUser(a.id, {
          title: "Aisle checkout needs approval",
          body: `${req.requested_name} wants ${what} with no order: ${req.reason}`,
          url: APPROVALS_PATH,
          tag: `aisle-checkout-${req.id}`,
        }).catch(() => 0)
      )
    );

    const key = clean(process.env.RESEND_API_KEY);
    const to = admins.map((a) => clean(a.email)).filter(Boolean);
    if (!key || !to.length) return;
    const from = clean(process.env.LEAD_NOTIFICATIONS_FROM) || "Anchor Co-Pilot <reports@anchorp.com>";
    await new Resend(key).emails.send({
      from,
      to,
      subject: `Aisle checkout needs approval — ${req.requested_name}`,
      text:
        `${req.requested_name} <${req.requested_email}> is at the marketing aisle and wants to take stock that isn't for an order.\n\n` +
        `Items:\n${req.lines.map((l) => `  • ${describeLines([l])}`).join("\n")}\n\n` +
        `What it's for: ${req.reason}\n\n` +
        `Nothing has left the shelf. One admin approving is enough:\n${internalAppUrl(APPROVALS_PATH)}`,
    });
  } catch (e) {
    console.warn("[aisle] admin approval notify failed", e);
  }
}

type Row = Omit<CheckoutRequest, "decided_by_name"> & { decided_by: string | null };

async function withDeciderNames(rows: Row[]): Promise<CheckoutRequest[]> {
  const ids = [...new Set(rows.map((r) => r.decided_by).filter(Boolean))] as string[];
  const names = new Map<string, string>();
  if (ids.length) {
    const { data } = await supabaseAdmin.from("profiles").select("id,full_name,email").in("id", ids);
    for (const p of (data || []) as { id: string; full_name: string | null; email: string | null }[]) {
      names.set(p.id, clean(p.full_name) || clean(p.email) || "An admin");
    }
  }
  return rows.map(({ decided_by, ...r }) => ({
    ...r,
    decided_by_name: decided_by ? names.get(decided_by) ?? "An admin" : null,
  }));
}

export async function getRequest(id: string): Promise<CheckoutRequest | null> {
  const { data } = await supabaseAdmin.from("marketing_checkout_requests").select(COLS).eq("id", id).maybeSingle();
  if (!data) return null;
  return (await withDeciderNames([data as Row]))[0];
}

export async function listRequests(): Promise<CheckoutRequest[]> {
  const { data, error } = await supabaseAdmin
    .from("marketing_checkout_requests")
    .select(COLS)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) throw new Error("Couldn't load checkout requests.");
  return withDeciderNames((data || []) as Row[]);
}

/**
 * Approve: claim the request (pending → approved) so a second admin's tap does
 * nothing, then take the stock. Lines that can't be taken any more (sold out
 * while it waited) are recorded in `results`; the rest still go.
 */
export async function approveRequest(
  id: string,
  adminId: string,
  note: string | null
): Promise<{ ok: true; request: CheckoutRequest } | { ok: false; status: number; error: string }> {
  const now = new Date().toISOString();
  const { data: claimed } = await supabaseAdmin
    .from("marketing_checkout_requests")
    .update({ status: "approved", decided_by: adminId, decided_at: now, decision_note: note })
    .eq("id", id)
    .eq("status", "pending")
    .select("id,requested_name,requested_email,lines,ip")
    .maybeSingle();
  if (!claimed) {
    const current = await getRequest(id);
    if (!current) return { ok: false, status: 404, error: "That request is no longer there." };
    return {
      ok: false,
      status: 409,
      error:
        current.status === "cancelled"
          ? "They cancelled that request."
          : `${current.decided_by_name ?? "Another admin"} already ${current.status} it.`,
    };
  }

  const c = claimed as { requested_name: string; requested_email: string; lines: StoredLine[]; ip: string | null };
  const pools = await getPackagingPools();
  const results: GrabResult[] = [];
  for (const line of c.lines || []) {
    results.push(
      await grabOne(line, { name: c.requested_name, email: c.requested_email, ip: c.ip || "" }, pools, {
        checkout_request_id: id,
      })
    );
  }

  await supabaseAdmin
    .from("marketing_checkout_requests")
    .update({
      results: results.map((r) =>
        r.ok
          ? { item_name: r.item_name, quantity: r.quantity, ok: true }
          : { item_name: r.item_name, quantity: r.quantity, ok: false, error: r.error }
      ),
    })
    .eq("id", id);

  const taken = results.filter((r): r is Extract<GrabResult, { ok: true }> => r.ok);
  if (taken.length) {
    void notifyGrab({
      by: c.requested_name,
      email: c.requested_email,
      forOrder: "with admin approval (no order)",
      items: taken.map((t) => ({
        name: t.item_name,
        quantity: t.quantity,
        remaining: t.remaining,
        components: t.components,
        kit: t.kit,
      })),
    });
  }

  return { ok: true, request: (await getRequest(id))! };
}

export async function denyRequest(
  id: string,
  adminId: string,
  note: string | null
): Promise<{ ok: true; request: CheckoutRequest } | { ok: false; status: number; error: string }> {
  const { data: claimed } = await supabaseAdmin
    .from("marketing_checkout_requests")
    .update({ status: "denied", decided_by: adminId, decided_at: new Date().toISOString(), decision_note: note })
    .eq("id", id)
    .eq("status", "pending")
    .select("id")
    .maybeSingle();
  const current = await getRequest(id);
  if (!current) return { ok: false, status: 404, error: "That request is no longer there." };
  if (!claimed) {
    return {
      ok: false,
      status: 409,
      error:
        current.status === "cancelled"
          ? "They cancelled that request."
          : `${current.decided_by_name ?? "Another admin"} already ${current.status} it.`,
    };
  }
  return { ok: true, request: current };
}
