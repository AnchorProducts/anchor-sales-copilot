import { NextResponse } from "next/server";
import { supabaseRoute } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { Resend } from "resend";
import {
  isMarketingCategory,
  isMarketingOrderStatus,
  isApprovalDecision,
  marketingCategoriesLabel,
  marketingOrderStatusLabel,
  typesOverThreshold,
  CUSTOM_ORDER_REP_NOTICE,
  CUSTOMER_SAMPLE_CAP,
  MARKETING_LARGE_TYPE_THRESHOLD,
  isSampleAnchor,
} from "@/lib/marketingOrders";
import { sendPushToTool, sendPushToUser } from "@/lib/push/send";
import { getToolRecipientEmails, mergeEmails, emailToolUsers } from "@/lib/push/recipients";
import { marketingRegionToolKey } from "@/lib/push/topics";
import { internalAppUrl, repAppUrl } from "@/lib/appUrl";
import { loadAllSalesReps } from "@/lib/sales/regions";
import {
  submitterStates,
  insideRepEmailsFor,
  insideRepCanAccessOrder,
  insideRepsForSubmitter,
  resolveInsideRepsFor,
} from "@/lib/marketing/territory";
import { consumeStock, notifyLowStockIfCrossed, shiftStock } from "@/lib/inventory/server";
import {
  boxParts,
  boxPresetRemoval,
  boxChoiceIsEmpty,
  describeBoxChoice,
  findReadyBox,
  isBoxType,
  isOverlayPool,
  isSwapAnchor,
  itemSizes,
  findSize,
  takeFromSizes,
  orderLimitFor,
  orderStockPlan,
  shipsAsBox,
  overlayUnits,
  resolvePackaging,
  type OrderPackaging,
} from "@/lib/inventory";
import { PIZZA_BOX_EXTRAS_KEY, parseBoxExtras } from "@/lib/settings/pizzaBoxExtras";
import {
  OEM_ARTWORK_BUCKET,
  describeOemSpec,
  normalizeOemSpec,
  oemBoxes,
  oemSpecProblem,
  oemUnits,
} from "@/lib/marketing/oemOrder";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function clean(v: any) {
  return String(v || "").trim();
}

function escapeHtml(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// Friendly calendar-date label for emails (input is YYYY-MM-DD).
function emailDate(s: string | null) {
  if (!s) return null;
  try {
    return new Date(`${s}T00:00:00`).toLocaleDateString("en-US", {
      month: "long",
      day: "numeric",
      year: "numeric",
    });
  } catch {
    return s;
  }
}

// Per-status badge colors for the HTML email.
function statusBadgeStyle(status: string): { bg: string; fg: string } {
  switch (status) {
    case "delayed":
      return { bg: "#fef3c7", fg: "#92400e" };
    case "cancelled":
      return { bg: "#fee2e2", fg: "#991b1b" };
    case "fulfilled":
      return { bg: "#9CE2BB", fg: "#11500F" };
    case "shipped":
    case "processing":
      return { bg: "#dcfce7", fg: "#047835" };
    default: // new
      return { bg: "#eef2f5", fg: "#76777B" };
  }
}

// Branded HTML for the "order status updated" email.
function renderStatusEmail(opts: {
  label: string;
  status: string;
  shortId: string;
  orderUrl: string;
  projectedShipDate: string | null;
  delayNotes: string | null;
}): string {
  const badge = statusBadgeStyle(opts.status);
  const projected = emailDate(opts.projectedShipDate);

  const delayBlock =
    opts.status === "delayed" && (projected || opts.delayNotes)
      ? `
      <tr><td style="padding:0 32px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fffbeb;border:1px solid #fcd34d;border-radius:12px;">
          <tr><td style="padding:16px 18px;font-family:Helvetica,Arial,sans-serif;color:#92400e;">
            <div style="font-size:13px;font-weight:700;letter-spacing:.02em;">⏳ This order is delayed</div>
            ${projected ? `<div style="margin-top:8px;font-size:14px;"><strong>Projected ship date:</strong> ${escapeHtml(projected)}</div>` : ""}
            ${opts.delayNotes ? `<div style="margin-top:6px;font-size:14px;line-height:1.5;">${escapeHtml(opts.delayNotes)}</div>` : ""}
          </td></tr>
        </table>
      </td></tr>`
      : "";

  return `<!DOCTYPE html>
<html><body style="margin:0;padding:0;background:#f3f5f4;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f5f4;padding:24px 0;">
    <tr><td align="center">
      <table role="presentation" width="480" cellpadding="0" cellspacing="0" style="width:480px;max-width:92vw;background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,.08);">
        <!-- header -->
        <tr><td style="background:#11500F;padding:20px 32px;font-family:Helvetica,Arial,sans-serif;">
          <div style="color:#9CE2BB;font-size:11px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;">Anchor Co-Pilot</div>
          <div style="color:#ffffff;font-size:13px;margin-top:2px;">Marketing Orders</div>
        </td></tr>
        <!-- title -->
        <tr><td style="padding:28px 32px 8px;font-family:Helvetica,Arial,sans-serif;">
          <span style="display:inline-block;background:${badge.bg};color:${badge.fg};font-size:12px;font-weight:700;padding:5px 12px;border-radius:999px;text-transform:uppercase;letter-spacing:.04em;">${escapeHtml(opts.label)}</span>
          <h1 style="margin:14px 0 0;font-size:20px;line-height:1.3;color:#1a1a1a;">Order #${escapeHtml(opts.shortId)} was updated</h1>
          <p style="margin:6px 0 0;font-size:14px;color:#76777B;">This order's status is now <strong style="color:#11500F;">${escapeHtml(opts.label)}</strong>.</p>
        </td></tr>
        <tr><td style="height:20px;"></td></tr>
        ${delayBlock}
        <!-- cta -->
        <tr><td style="padding:24px 32px 8px;font-family:Helvetica,Arial,sans-serif;">
          <table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="border-radius:10px;background:#047835;">
            <a href="${opts.orderUrl}" style="display:inline-block;padding:12px 22px;font-size:14px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:10px;">View order in the app →</a>
          </td></tr></table>
        </td></tr>
        <!-- footer -->
        <tr><td style="padding:24px 32px 28px;font-family:Helvetica,Arial,sans-serif;border-top:1px solid #eef2f5;margin-top:12px;">
          <p style="margin:16px 0 0;font-size:12px;color:#9aa0a6;line-height:1.5;">You're receiving this because you manage marketing orders in Anchor Co-Pilot.</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
}

// Advisory note on the internal order emails when an order carries more than the
// per-type threshold of any one collateral type: an order that size is better
// placed through NetSuite than pulled from marketing stock. A recommendation to
// the team, not a rule — nothing is blocked, flagged, or auto-tagged. Returns []
// (no note at all) for the ordinary small order.
function netsuiteRecommendationLines(largeTypes: { label: string; units: number }[]): string[] {
  if (largeTypes.length === 0) return [];
  const detail = largeTypes.map((t) => `${t.units} ${t.label.toLowerCase()}`).join(", ");
  return [
    `NOTE: this order includes ${detail} — more than ${MARKETING_LARGE_TYPE_THRESHOLD} of a single type.`,
    "Recommendation: place it as a new samples order through NetSuite rather than filling it",
    "from marketing stock.",
    "",
  ];
}

async function getProfile(userId: string) {
  const { data, error } = await supabaseAdmin
    .from("profiles")
    .select("role,full_name,company,phone,email,service_states,service_state,service_zip")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data as any;
}

// Recipients = the marketing_order tool's assigned users + raw emails, with an
// env fallback so an order never goes nowhere.
async function resolveRecipients(): Promise<string[]> {
  const configured = await getToolRecipientEmails("marketing_order");
  if (configured.length > 0) return configured;
  return mergeEmails(
    process.env.MARKETING_ORDERS_NOTIFICATIONS_EMAIL ||
      process.env.LEAD_NOTIFICATIONS_FROM ||
      "reports@anchorp.com"
  );
}

async function sendMarketingOrderEmail(params: {
  orderId: string;
  to: string[];
  categories: string[];
  items: string;
  quantity: string | null;
  neededBy: string | null;
  shipTo: string | null;
  notes: string | null;
  submitterName: string | null;
  submitterCompany: string | null;
  submitterPhone: string | null;
  submitterEmail: string | null;
  largeTypes: { label: string; units: number }[];
  // An OEM order names its partner rather than its categories.
  subject?: string;
  // Set when the order is over a swag limit and waits on a marketing admin.
  approvalReason?: string | null;
}) {
  const resendKey = clean(process.env.RESEND_API_KEY);
  if (!resendKey) return;

  const resend = new Resend(resendKey);
  const from = clean(process.env.LEAD_NOTIFICATIONS_FROM) || "Anchor Co-Pilot <reports@anchorp.com>";
  const categoryLabel = marketingCategoriesLabel(params.categories);

  const lines: string[] = [];
  lines.push(`New Marketing Order submitted (ID: ${params.orderId.slice(0, 8)})`);
  lines.push("");
  if (params.approvalReason) {
    lines.push("NEEDS MARKETING APPROVAL — this order is over a swag order limit:");
    lines.push(params.approvalReason);
    lines.push("It has not gone to inside sales. Approve or deny it here:");
    lines.push(internalAppUrl("/admin/marketing-orders"));
    lines.push("");
  }
  lines.push(...netsuiteRecommendationLines(params.largeTypes));
  lines.push(`Categories: ${categoryLabel}`);
  lines.push(`Item(s): ${params.items}`);
  lines.push(`Quantity: ${params.quantity || "—"}`);
  lines.push(`Needed by: ${params.neededBy || "—"}`);
  lines.push("");
  lines.push(
    `Submitter: ${params.submitterName || "—"} | ${params.submitterCompany || "—"} | ${params.submitterPhone || "—"} | ${params.submitterEmail || "—"}`
  );
  lines.push("");
  lines.push("Ship to:");
  lines.push(params.shipTo || "(none)");
  lines.push("");
  lines.push("Notes:");
  lines.push(params.notes || "(none)");

  const subject =
    params.subject ||
    `${params.approvalReason ? "Needs approval: " : ""}Marketing Order - ${categoryLabel} (${params.orderId.slice(0, 8)})`;

  const result = await resend.emails.send({ from, to: params.to, subject, text: lines.join("\n") });
  const maybeError = (result as any)?.error;
  if (maybeError) throw new Error(clean(maybeError?.message) || "Resend error");
}

// Confirmation email to the rep who submitted the order, acknowledging receipt
// and pointing them at their order-history view to track status.
async function sendMarketingOrderCreatorEmail(params: {
  orderId: string;
  to: string;
  categories: string[];
  items: string;
  quantity: string | null;
  neededBy: string | null;
  shipTo: string | null;
  notes: string | null;
  approvalReason?: string | null;
}) {
  const resendKey = clean(process.env.RESEND_API_KEY);
  if (!resendKey) return;

  const resend = new Resend(resendKey);
  const from = clean(process.env.LEAD_NOTIFICATIONS_FROM) || "Anchor Co-Pilot <reports@anchorp.com>";
  const categoryLabel = marketingCategoriesLabel(params.categories);

  const lines: string[] = [];
  lines.push(`We received your marketing order (ID: ${params.orderId.slice(0, 8)}).`);
  lines.push("");
  if (params.approvalReason) {
    lines.push("Part of it is over the per-order limit, so marketing will review it before it's processed:");
    lines.push(params.approvalReason);
    lines.push("You'll hear from us as soon as it's approved.");
    lines.push("");
  }
  lines.push(`Categories: ${categoryLabel}`);
  lines.push(`Item(s): ${params.items}`);
  lines.push(`Quantity: ${params.quantity || "—"}`);
  lines.push(`Needed by: ${params.neededBy || "—"}`);
  lines.push("");
  lines.push("Ship to:");
  lines.push(params.shipTo || "(none)");
  lines.push("");
  lines.push("Notes:");
  lines.push(params.notes || "(none)");
  lines.push("");
  lines.push("You can track its status from the Marketing Orders tab in Anchor Co-Pilot.");

  const subject = `We got your marketing order - ${categoryLabel} (${params.orderId.slice(0, 8)})`;

  const result = await resend.emails.send({ from, to: [params.to], subject, text: lines.join("\n") });
  const maybeError = (result as any)?.error;
  if (maybeError) throw new Error(clean(maybeError?.message) || "Resend error");
}

// Tell the outside rep who placed the order that it's been tagged a custom
// order — the heads-up that it takes longer than a stock pull. This is half the
// reason the tag exists, so it goes out the moment someone ticks the box.
async function sendCustomOrderTaggedEmail(params: {
  orderId: string;
  to: string;
  taggedByName: string | null;
  categories: string[];
  items: string;
  neededBy: string | null;
}) {
  const resendKey = clean(process.env.RESEND_API_KEY);
  if (!resendKey) return;

  const resend = new Resend(resendKey);
  const from = clean(process.env.LEAD_NOTIFICATIONS_FROM) || "Anchor Co-Pilot <reports@anchorp.com>";
  const categoryLabel = marketingCategoriesLabel(params.categories);
  const by = params.taggedByName ? ` by ${params.taggedByName}` : "";

  const lines: string[] = [];
  lines.push(`Your marketing order (ID: ${params.orderId.slice(0, 8)}) is a custom order.`);
  lines.push("");
  lines.push(CUSTOM_ORDER_REP_NOTICE);
  lines.push("");
  lines.push(`Categories: ${categoryLabel}`);
  lines.push(`Item(s): ${params.items}`);
  lines.push(`Needed by: ${params.neededBy || "—"}`);
  lines.push("");
  lines.push(`Marked a custom order${by}.`);
  lines.push("Track it from the Marketing Orders tab in Anchor Co-Pilot.");

  const subject = `Your marketing order is a custom order - ${categoryLabel} (${params.orderId.slice(0, 8)})`;

  const result = await resend.emails.send({ from, to: [params.to], subject, text: lines.join("\n") });
  const maybeError = (result as any)?.error;
  if (maybeError) throw new Error(clean(maybeError?.message) || "Resend error");
}

// Tell the rep who placed an order that it's on its way — and ask them to close
// the loop when it lands. The ask is the point: "shipped" is the last thing the
// warehouse knows, and only the person opening the box knows it actually
// arrived, so the order sits in shipped forever unless someone asks them.
//
// Links to the RECIPIENT's app (repAppUrl), not whichever deployment sent the
// mail — an outside rep who follows an internal link hits an SSO wall.
async function sendOrderShippedEmail(params: {
  orderId: string;
  to: string;
  repRole: string | null;
  categories: string[];
  items: string;
  shippedByName: string | null;
}) {
  const resendKey = clean(process.env.RESEND_API_KEY);
  if (!resendKey) return;

  const resend = new Resend(resendKey);
  const from = clean(process.env.LEAD_NOTIFICATIONS_FROM) || "Anchor Co-Pilot <reports@anchorp.com>";
  const categoryLabel = marketingCategoriesLabel(params.categories);
  const shortId = params.orderId.slice(0, 8);
  const orderUrl = repAppUrl("/marketing-orders?tab=orders", params.repRole);
  const by = params.shippedByName ? ` by ${params.shippedByName}` : "";

  const lines: string[] = [];
  lines.push(`Your marketing order (ID: ${shortId}) has shipped${by}.`);
  lines.push("");
  lines.push(`Categories: ${categoryLabel}`);
  lines.push(`Item(s): ${params.items}`);
  lines.push("");
  lines.push("When it arrives, open the order and mark it Received — that's what closes it out,");
  lines.push("and it's the only way the marketing team knows it got there.");
  lines.push("");
  lines.push(`Your orders: ${orderUrl}`);

  const html = `<!DOCTYPE html>
<html><body style="margin:0;padding:0;background:#f3f5f4;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f5f4;padding:24px 0;">
    <tr><td align="center">
      <table role="presentation" width="480" cellpadding="0" cellspacing="0" style="width:480px;max-width:92vw;background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,.08);">
        <tr><td style="background:#11500F;padding:20px 32px;font-family:Helvetica,Arial,sans-serif;">
          <div style="color:#9CE2BB;font-size:11px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;">Anchor Co-Pilot</div>
          <div style="color:#ffffff;font-size:13px;margin-top:2px;">Marketing Orders</div>
        </td></tr>
        <tr><td style="padding:28px 32px 8px;font-family:Helvetica,Arial,sans-serif;">
          <span style="display:inline-block;background:#dcfce7;color:#047835;font-size:12px;font-weight:700;padding:5px 12px;border-radius:999px;text-transform:uppercase;letter-spacing:.04em;">Shipped</span>
          <h1 style="margin:14px 0 0;font-size:20px;line-height:1.3;color:#1a1a1a;">Your order #${escapeHtml(shortId)} is on its way</h1>
          <p style="margin:6px 0 0;font-size:14px;color:#76777B;">${escapeHtml(categoryLabel)} — ${escapeHtml(params.items)}</p>
        </td></tr>
        <tr><td style="padding:20px 32px 0;font-family:Helvetica,Arial,sans-serif;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f5f4;border-radius:12px;">
            <tr><td style="padding:16px 18px;font-family:Helvetica,Arial,sans-serif;color:#1a1a1a;">
              <div style="font-size:13px;font-weight:700;">When it arrives, mark it Received</div>
              <div style="margin-top:6px;font-size:14px;line-height:1.5;color:#76777B;">Open the order in Anchor Co-Pilot and tap <strong style="color:#11500F;">Mark as received</strong>. That closes the order out — until then the marketing team has no way to know it got there.</div>
            </td></tr>
          </table>
        </td></tr>
        <tr><td style="padding:20px 32px 8px;font-family:Helvetica,Arial,sans-serif;">
          <table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="border-radius:10px;background:#047835;">
            <a href="${orderUrl}" style="display:inline-block;padding:12px 22px;font-size:14px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:10px;">Open your orders →</a>
          </td></tr></table>
        </td></tr>
        <tr><td style="padding:24px 32px 28px;font-family:Helvetica,Arial,sans-serif;border-top:1px solid #eef2f5;margin-top:12px;">
          <p style="margin:16px 0 0;font-size:12px;color:#9aa0a6;line-height:1.5;">You're receiving this because you placed this marketing order in Anchor Co-Pilot.</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;

  const subject = `Your marketing order has shipped — ${categoryLabel} (${shortId})`;

  const result = await resend.emails.send({
    from,
    to: [params.to],
    subject,
    text: lines.join("\n"),
    html,
  });
  const maybeError = (result as any)?.error;
  if (maybeError) throw new Error(clean(maybeError?.message) || "Resend error");
}

// Tell an internal rep an admin just put them on an order. Best-effort email that
// mirrors the fulfiller notifications — points them at the fulfillment queue.
async function sendMarketingOrderAssignedEmail(params: {
  orderId: string;
  to: string;
  assignedByName: string | null;
  categories: string[];
  items: string;
  neededBy: string | null;
}) {
  const resendKey = clean(process.env.RESEND_API_KEY);
  if (!resendKey) return;

  const resend = new Resend(resendKey);
  const from = clean(process.env.LEAD_NOTIFICATIONS_FROM) || "Anchor Co-Pilot <reports@anchorp.com>";
  const categoryLabel = marketingCategoriesLabel(params.categories);
  const orderUrl = internalAppUrl("/admin/marketing-orders");
  const by = params.assignedByName ? ` by ${params.assignedByName}` : "";

  const lines: string[] = [];
  lines.push(`You've been assigned a marketing order${by} (ID: ${params.orderId.slice(0, 8)}).`);
  lines.push("");
  lines.push(`Categories: ${categoryLabel}`);
  lines.push(`Item(s): ${params.items}`);
  lines.push(`Needed by: ${params.neededBy || "—"}`);
  lines.push("");
  lines.push(`Work this order: ${orderUrl}`);

  const subject = `You've been assigned a marketing order — ${categoryLabel} (${params.orderId.slice(0, 8)})`;

  const result = await resend.emails.send({ from, to: [params.to], subject, text: lines.join("\n") });
  const maybeError = (result as any)?.error;
  if (maybeError) throw new Error(clean(maybeError?.message) || "Resend error");
}

// Put the order on someone the moment it lands.
//
// Every order goes to the submitter's inside salesperson — the one covering
// their territory. Outside sales is staff too (Anchor emails, internal
// accounts), so this is decided by the rep list rather than the app role: see
// insideRepsForSubmitter. An inside rep's own order stays with them.
//
// Best-effort: an order that can't be matched to anyone stays unassigned and
// waits for an admin, exactly as before. Returns the assignee for notifying.
async function autoAssign(
  orderId: string,
  user: { id: string },
  profile: any
): Promise<{ id: string; full_name: string | null; email: string | null } | null> {
  let target: { id: string; full_name: string | null; email: string | null } | null = null;

  const { self, reps } = await insideRepsForSubmitter(profile);
  if (self) {
    // An inside rep's own order is already on the right desk.
    target = { id: user.id, full_name: clean(profile?.full_name) || null, email: clean(profile?.email) || null };
  } else {
    const emails = reps.map((r) => clean(r.email).toLowerCase()).filter(Boolean);
    if (!emails.length) return null;
    // The rep list is its own table; the order points at a user account, so the
    // email is what ties the two together.
    const { data: people } = await supabaseAdmin
      .from("profiles")
      .select("id,full_name,email,role")
      .in("email", emails);
    const rows = ((people || []) as any[]).filter((r) => clean(r.role) !== "external_rep");
    // Territory order, not alphabetical: the first rep resolved for the state
    // (and ZIP) is the one who covers it.
    for (const email of emails) {
      const hit = rows.find((r) => clean(r.email).toLowerCase() === email);
      if (hit) {
        target = { id: hit.id, full_name: clean(hit.full_name) || null, email: clean(hit.email) || null };
        break;
      }
    }
  }
  if (!target) return null;

  const { error } = await supabaseAdmin
    .from("marketing_orders")
    // assigned_by stays null: nobody assigned this, the territory did.
    .update({ assigned_to: target.id, assigned_by: null, assigned_at: new Date().toISOString() })
    .eq("id", orderId)
    .is("assigned_to", null);
  if (error) {
    console.warn("marketing order auto-assign failed", error.message);
    return null;
  }
  return target;
}

// Tell the assignee, unless they're the person who just placed it.
async function notifyAutoAssigned(
  orderId: string,
  assignee: { id: string; full_name: string | null; email: string | null },
  submitterUserId: string,
  order: { categories: string[]; items: string; needed_by: string | null; who: string }
) {
  if (assignee.id === submitterUserId) return;
  if (assignee.email) {
    try {
      await sendMarketingOrderAssignedEmail({
        orderId,
        to: assignee.email,
        assignedByName: order.who,
        categories: order.categories,
        items: order.items,
        neededBy: order.needed_by,
      });
    } catch (e: any) {
      console.warn("marketing order auto-assign email failed", e?.message || e);
    }
  }
  void sendPushToUser(assignee.id, {
    title: "A marketing order is yours",
    body: `${order.who} placed an order in your territory.`,
    url: "/admin/marketing-orders",
    tag: `mo-assigned-${orderId}`,
  }).catch((e) => console.warn("marketing order auto-assign push failed", e?.message || e));
}

// Tell the rep who placed a held order what marketing decided.
async function sendApprovalDecisionEmail(params: {
  orderId: string;
  to: string;
  approved: boolean;
  categories: string[];
  items: string;
  note: string | null;
  role: string | null;
}) {
  const resendKey = clean(process.env.RESEND_API_KEY);
  if (!resendKey) return;

  const resend = new Resend(resendKey);
  const from = clean(process.env.LEAD_NOTIFICATIONS_FROM) || "Anchor Co-Pilot <reports@anchorp.com>";
  const categoryLabel = marketingCategoriesLabel(params.categories);
  const shortId = params.orderId.slice(0, 8);

  const lines: string[] = [];
  lines.push(
    params.approved
      ? `Marketing approved your order (ID: ${shortId}). It's on its way to inside sales to be filled.`
      : `Marketing didn't approve your order (ID: ${shortId}), so it has been cancelled.`
  );
  if (params.note) {
    lines.push("");
    lines.push(`${params.approved ? "Note" : "Reason"}: ${params.note}`);
  }
  lines.push("");
  lines.push(`Categories: ${categoryLabel}`);
  lines.push(`Item(s): ${params.items}`);
  lines.push("");
  lines.push(`Track it here: ${repAppUrl("/marketing-orders", params.role)}`);

  const subject = params.approved
    ? `Your marketing order was approved (${shortId})`
    : `Your marketing order wasn't approved (${shortId})`;

  const result = await resend.emails.send({ from, to: [params.to], subject, text: lines.join("\n") });
  const maybeError = (result as any)?.error;
  if (maybeError) throw new Error(clean(maybeError?.message) || "Resend error");
}

// A marketing admin's call on an order held over a swag limit. Approving hands
// it to inside sales exactly as if it had come in under the limit; denying
// cancels it. Either way the rep who placed it is told.
async function decideApproval(
  orderId: string,
  admin: { id: string; profile: any },
  decision: "approve" | "deny",
  note: string
) {
  const { data: order, error: readErr } = await supabaseAdmin
    .from("marketing_orders")
    .select("id,status,approval_status,created_by,categories,items,quantity,needed_by,ship_to,notes,submitter_email")
    .eq("id", orderId)
    .maybeSingle();
  if (readErr) {
    if (readErr.code === "42703" || /approval_status/.test(readErr.message || "")) {
      return NextResponse.json(
        { error: "Order approvals need migration 20261020_000001 — run it, then try again." },
        { status: 503 }
      );
    }
    return NextResponse.json({ error: readErr.message }, { status: 500 });
  }
  if (!order) return NextResponse.json({ error: "Order not found." }, { status: 404 });
  if ((order as any).approval_status !== "pending") {
    return NextResponse.json({ error: "This order isn't waiting on approval." }, { status: 409 });
  }
  if (decision === "deny" && !note) {
    return NextResponse.json(
      { error: "Say why it's denied — the rep who placed it is told." },
      { status: 400 }
    );
  }

  const o = order as any;
  const approved = decision === "approve";
  const now = new Date().toISOString();
  const fromStatus = clean(o.status) || "new";
  const toStatus = approved ? fromStatus : "cancelled";
  const updates: Record<string, unknown> = {
    approval_status: approved ? "approved" : "denied",
    approval_note: note || null,
    approval_by: admin.id,
    approval_at: now,
    updated_by: admin.id,
    updated_at: now,
  };
  if (!approved) updates.status = "cancelled";

  // Only while still pending, so two admins deciding at once can't both route
  // it (or approve one and deny the other).
  const { data: saved, error } = await supabaseAdmin
    .from("marketing_orders")
    .update(updates)
    .eq("id", orderId)
    .eq("approval_status", "pending")
    .select("id,status,approval_status,approval_note,approval_at,updated_at")
    .maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!saved) return NextResponse.json({ error: "Someone already decided this order." }, { status: 409 });

  const adminName = clean(admin.profile?.full_name) || null;
  const { data: act } = await supabaseAdmin
    .from("marketing_order_activity")
    .insert({
      order_id: orderId,
      admin_id: admin.id,
      from_status: fromStatus,
      to_status: toStatus,
      note: approved
        ? `Approved over the swag order limit.${note ? ` ${note}` : ""}`
        : `Denied — over the swag order limit. ${note}`,
    })
    .select("id,from_status,to_status,note,created_at")
    .single();

  const categories = Array.isArray(o.categories) ? (o.categories as string[]) : [];
  const items = clean(o.items);

  const submitterProfile = o.created_by ? await getProfile(o.created_by).catch(() => null) : null;
  if (approved && o.created_by) {
    // Same hand-off an order under its limits gets on submit.
    await routeToInsideSales(orderId, { id: o.created_by, profile: submitterProfile }, {
      categories,
      items,
      quantity: clean(o.quantity) || null,
      needed_by: clean(o.needed_by) || null,
      ship_to: clean(o.ship_to) || null,
      notes: clean(o.notes) || null,
      largeTypes: [],
    });
  }

  // Best-effort: the decision is saved whether or not the rep's email lands.
  const to = clean(o.submitter_email);
  if (to) {
    try {
      await sendApprovalDecisionEmail({
        orderId,
        to,
        approved,
        categories,
        items,
        note: note || null,
        role: clean(submitterProfile?.role) || null,
      });
    } catch (e: any) {
      console.warn("marketing order approval email failed", e?.message || e);
    }
  }
  if (o.created_by) {
    void sendPushToUser(o.created_by, {
      title: approved ? "Marketing order approved" : "Marketing order not approved",
      body: approved
        ? `${marketingCategoriesLabel(categories)} — approved and on its way to inside sales.`
        : `${marketingCategoriesLabel(categories)} — ${note}`,
      url: "/marketing-orders",
      tag: `mo-approval-${orderId}`,
    }).catch((e) => console.warn("marketing order approval push failed", e?.message || e));
  }

  return NextResponse.json({
    ok: true,
    item: saved,
    activity: act
      ? { ...act, admin_name: adminName, admin_email: clean(admin.profile?.email) || null }
      : null,
  });
}

// Hand an order to inside sales: put it on the territory's inside rep, tell
// them, and (for an outside rep's order) notify the region's manager(s). Runs
// when an order lands — or, for one held over a swag limit, when a marketing
// admin approves it, so nobody in inside sales hears about it before then.
async function routeToInsideSales(
  orderId: string,
  submitter: { id: string; profile: any },
  order: {
    categories: string[];
    items: string;
    quantity: string | null;
    needed_by: string | null;
    ship_to: string | null;
    notes: string | null;
    largeTypes: { label: string; units: number }[];
  }
) {
  const profile = submitter.profile;
  const submitter_name = clean(profile?.full_name) || null;
  const submitter_company = clean(profile?.company) || null;
  const submitter_email = clean(profile?.email) || null;

  // Put it on the rep who works this territory before anyone is notified, so
  // the notifications name an owner rather than going to a queue nobody owns.
  const assignee = await autoAssign(orderId, { id: submitter.id }, profile);
  if (assignee) {
    await notifyAutoAssigned(orderId, assignee, submitter.id, {
      categories: order.categories,
      items: order.items,
      needed_by: order.needed_by,
      who: submitter_name || submitter_company || "a rep",
    });
  }

  // Route the order to its REGION'S MANAGER — not the inside rep directly. Per
  // the inside sales manager, marketing orders must not go straight to the
  // inside salespeople. So we resolve the submitter's territory to its inside
  // rep(s) (existing routing), then notify each inside rep's per-region tool —
  // whose recipients are the manager(s) an admin assigned in settings. If a
  // region has no one assigned, nothing routes there and the marketing_order
  // tool (admins) is the safety net. Only outside-rep submissions route
  // this way; internal/admin submissions already reach the team via that tool.
  // Inside reps still SEE and work their orders via the GET/PATCH scoping below.
  // All best-effort — never block the successful submission.
  if (clean(profile?.role) !== "external_rep") return;
  try {
    const insideReps = await resolveInsideRepsFor(profile);
    const regionKeys = Array.from(
      new Set(
        insideReps.map((r) => clean(r.id)).filter(Boolean).map((id) => marketingRegionToolKey(id))
      )
    );
    if (regionKeys.length === 0) {
      console.warn("marketing order: no region resolved for submitter", submitter_email || orderId);
    }

    const who = submitter_name || submitter_company || "an outside rep";
    const categoryLabel = marketingCategoriesLabel(order.categories);
    const fulfillUrl = internalAppUrl("/admin/marketing-orders");
    const text = [
      `${who} submitted a marketing order (ID: ${orderId.slice(0, 8)}).`,
      "",
      ...netsuiteRecommendationLines(order.largeTypes),
      `Submitted by: ${submitter_name || "—"}${submitter_company ? ` (${submitter_company})` : ""}`,
      `Categories: ${categoryLabel}`,
      `Item(s): ${order.items}`,
      `Quantity: ${order.quantity || "—"}`,
      `Needed by: ${order.needed_by || "—"}`,
      "",
      "Ship to:",
      order.ship_to || "(none)",
      "",
      "Notes:",
      order.notes || "(none)",
      "",
      `Fulfill this order: ${fulfillUrl}`,
    ].join("\n");

    for (const regionKey of regionKeys) {
      void sendPushToTool(regionKey, {
        title: "Marketing order in your region",
        body: `${who} ordered ${categoryLabel}.`,
        url: "/admin/marketing-orders",
        tag: `mo-${orderId}`,
      });
      void emailToolUsers(regionKey, {
        subject: `Marketing order from ${who} — ${categoryLabel} (${orderId.slice(0, 8)})`,
        text,
      });
    }
  } catch (regionErr: any) {
    console.warn("marketing order region notify failed", regionErr?.message || regionErr);
  }
}

// File an OEM pizza box order. Everything in it is printed custom for the
// partner — the box, inserts, overlay, printables — and the anchors are printed
// separately, so nothing is pulled from marketing inventory. The order is tagged
// a custom order on creation, which is what already keeps fulfillment from
// decrementing stock; the structured request rides along in oem_spec, and the
// same request in words goes in `items` for every view that predates it.
async function createOemOrder(user: { id: string; email?: string | null }, profile: any, body: Record<string, unknown>) {
  const spec = normalizeOemSpec(body.oem_spec);
  const problem = oemSpecProblem(spec);
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });

  const needed_by = clean(body.needed_by) || null;
  const ship_to = clean(body.ship_to) || null;
  const notes = clean(body.notes) || null;
  if (!ship_to) return NextResponse.json({ error: "A shipping address is required." }, { status: 400 });
  if (!needed_by || !/^\d{4}-\d{2}-\d{2}$/.test(needed_by) || Number.isNaN(Date.parse(needed_by))) {
    return NextResponse.json({ error: "A valid needed-by date is required." }, { status: 400 });
  }

  const items = describeOemSpec(spec).join("\n");
  const quantity = String(oemUnits(spec));
  // Samples are pizza boxes, so an OEM order routes to the samples contact.
  const categories = ["samples"];
  const now = new Date().toISOString();

  const submitter_name = clean(profile.full_name) || null;
  const submitter_company = clean(profile.company) || null;
  const submitter_phone = clean(profile.phone) || null;
  const submitter_email = clean(profile.email) || clean(user.email) || null;

  const baseRow = {
    created_by: user.id,
    submitter_name,
    submitter_company,
    submitter_email,
    submitter_phone,
    categories,
    items,
    quantity,
    needed_by,
    ship_to,
    notes,
    status: "new",
    needs_custom_order: true,
    custom_order_tagged_by: user.id,
    custom_order_tagged_at: now,
  };
  let { data: row, error: insErr } = await supabaseAdmin
    .from("marketing_orders")
    .insert({ ...baseRow, order_type: "oem", oem_spec: spec })
    .select("id")
    .single();
  // Before 20260922_000001 there's no order_type/oem_spec. The order still files
  // as a custom order and its items text says everything — only the artwork
  // links are lost, and their file names are still in the text.
  if (insErr && (insErr.code === "42703" || /order_type|oem_spec/.test(insErr.message || ""))) {
    console.warn("marketing order: OEM columns missing — run 20260922_000001_marketing_order_types.sql");
    ({ data: row, error: insErr } = await supabaseAdmin.from("marketing_orders").insert(baseRow).select("id").single());
  }
  if (insErr || !row?.id) {
    return NextResponse.json({ error: insErr?.message || "Failed to create order." }, { status: 500 });
  }
  const orderId = row.id as string;
  const shortId = orderId.slice(0, 8);

  // An OEM order is placed by inside sales, so it's theirs from the start.
  const assignee = await autoAssign(orderId, user, profile);
  if (assignee) {
    await notifyAutoAssigned(orderId, assignee, user.id, {
      categories,
      items,
      needed_by,
      who: submitter_name || submitter_company || "internal sales",
    });
  }

  const emailNotification = { attempted: true, sent: false, to: null as string[] | null, error: null as string | null };
  try {
    const to = await resolveRecipients();
    emailNotification.to = to;
    await sendMarketingOrderEmail({
      orderId,
      to,
      categories,
      items,
      quantity,
      neededBy: needed_by,
      shipTo: ship_to,
      notes,
      submitterName: submitter_name,
      submitterCompany: submitter_company,
      submitterPhone: submitter_phone,
      submitterEmail: submitter_email,
      largeTypes: [],
      subject: `OEM Order - ${spec.company} (${shortId})`,
    });
    emailNotification.sent = true;
  } catch (emailErr: any) {
    emailNotification.error = emailErr?.message || String(emailErr);
    console.warn("OEM order email failed", emailNotification.error);
  }

  void sendPushToTool("marketing_order", {
    title: "New OEM order",
    body: `${oemUnits(spec)} samples${oemBoxes(spec) ? ` (${oemBoxes(spec)} built boxes)` : ""} for ${spec.company} — ${submitter_name || "internal sales"}`,
    url: "/admin/marketing-orders",
    tag: `mo-${orderId}`,
  });

  if (submitter_email) {
    try {
      await sendMarketingOrderCreatorEmail({
        orderId,
        to: submitter_email,
        categories,
        items,
        quantity,
        neededBy: needed_by,
        shipTo: ship_to,
        notes,
      });
    } catch (creatorEmailErr: any) {
      console.warn("OEM order creator email failed", creatorEmailErr?.message || creatorEmailErr);
    }
  }

  return NextResponse.json({ ok: true, id: orderId, email_notification: emailNotification }, { status: 201 });
}

export async function POST(req: Request) {
  try {
    const supabase = await supabaseRoute();
    const { data: auth, error: authErr } = await supabase.auth.getUser();
    if (authErr || !auth?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const user = auth.user;
    const profile = await getProfile(user.id);
    // Internal (anchor_rep) + external sales, and admins previewing a sales role.
    if (
      !profile ||
      (profile.role !== "external_rep" &&
        profile.role !== "anchor_rep" &&
        profile.role !== "admin")
    ) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });

    // An OEM pizza box is made to order from end to end, not picked from stock,
    // so it takes its own path. Internal sales only.
    if (clean(body.order_type) === "oem") {
      if (profile.role !== "anchor_rep" && profile.role !== "admin") {
        return NextResponse.json({ error: "OEM orders are placed by internal sales." }, { status: 403 });
      }
      return await createOemOrder(user, profile, body);
    }

    const rawCategories = Array.isArray(body.categories) ? body.categories : [];
    // Normalize: strings only, de-duped, valid keys.
    const categories: string[] = [];
    for (const raw of rawCategories) {
      const key = clean(raw);
      if (key && isMarketingCategory(key) && !categories.includes(key)) categories.push(key);
    }
    const needed_by = clean(body.needed_by) || null;
    const ship_to = clean(body.ship_to) || null;
    const notes = clean(body.notes) || null;

    // Items: new clients send a structured `requested_items` array of inventory
    // picks (plus an optional `other_request` for things not in the catalog). We
    // compose the human-readable `items`/`quantity` strings the admin + rep views
    // already render. Legacy callers that still send free-text `items`/`quantity`
    // keep working.
    let items = "";
    let quantity: string | null = null;
    // Units per collateral type, for the "this is big enough to order through
    // NetSuite" note on the notification emails. Counted PER TYPE — a 6-sample,
    // 6-brochure order isn't a large samples order. Nothing here flags or blocks
    // the order; tagging it as needing a custom run is a human call made later
    // from the queue.
    const unitsByCategory: Record<string, number> = {};
    // Overlays the order consumes, from both routes. Recorded on the order so
    // fulfillment can pre-fill it rather than re-derive it from the item text —
    // which it couldn't anyway, since the items are free text. `overlay_kits` is
    // the same number split by anchor series, because each series has its own
    // overlay item and the total alone doesn't say which count to pull from.
    let overlay_units = 0;
    let overlay_kits: Record<string, number> = {};
    // Pizza boxes on the order, and everything it pulls from stock per item —
    // what fulfillment pre-fills. See orderStockPlan.
    let pizza_boxes = 0;
    let stock_plan: Record<string, number> = {};
    // Sizes asked for, per item id: { "<id>": { "M": 2 } }. Fulfillment takes
    // those sizes off the shelf rather than whichever has the most.
    const size_plan: Record<string, Record<string, number>> = {};
    // Swag lines over their item's per-order limit. Any at all and the order
    // waits for a marketing admin instead of going to inside sales. Counted per
    // item across the whole order, so splitting a pick into two lines doesn't
    // slip under it.
    const overLimit: string[] = [];

    if (body.requested_items !== undefined) {
      const rawPicks = Array.isArray(body.requested_items) ? body.requested_items : [];
      const otherRequest = clean(body.other_request);

      const picks: {
        item_id: string;
        quantity: number;
        packaging: string;
        remove?: string[];
        swap?: { item_id: string; custom: string };
        size: string;
        note: string;
      }[] = [];
      for (const raw of rawPicks) {
        const id = clean((raw as any)?.item_id);
        const q = Math.floor(Number((raw as any)?.quantity));
        if (!id || !Number.isFinite(q) || q <= 0) continue;
        picks.push({
          item_id: id,
          quantity: q,
          // How a sample ships: "box", "overlay" or "none". A client from before
          // pizza boxes sends only the overlay flag.
          packaging: clean((raw as any)?.packaging) || ((raw as any)?.plastic_overlay === true ? "overlay" : "none"),
          // Item ids the rep took out of a boxed sample's pizza box. Absent from
          // a client that predates it.
          remove: Array.isArray((raw as any)?.remove)
            ? ((raw as any).remove as unknown[]).map(clean).filter(Boolean)
            : undefined,
          // What goes in the box in place of its anchor: an inventory anchor, or
          // a custom one described in words (made to order, not stock).
          swap: (raw as any)?.swap_anchor
            ? {
                item_id: clean((raw as any).swap_anchor.item_id),
                custom: clean((raw as any).swap_anchor.custom).slice(0, 200),
              }
            : undefined,
          // Swag that comes in sizes: which one. Checked against the item below.
          size: clean((raw as any)?.size).slice(0, 20),
          note: clean((raw as any)?.note).slice(0, 500),
        });
      }

      const lines: string[] = [];
      let total = 0;
      if (picks.length) {
        // The whole catalog, not just the picks: a pizza box pulls pieces and
        // printables nobody picked by name.
        const CATALOG_COLS = "id,name,category,quantity_available,pizza_box,plastic_overlay,packaging_role,packaging_kit";
        const readCatalog = (cols: string) =>
          supabaseAdmin.from("marketing_inventory_items").select(cols).limit(1000);
        const extrasQuery = supabaseAdmin
          .from("app_settings")
          .select("value")
          .eq("key", PIZZA_BOX_EXTRAS_KEY)
          .maybeSingle();
        let { data: invRows, error: invErr } = await readCatalog(`${CATALOG_COLS},box_of,max_order_qty,sizes`);
        // sizes arrives with 20261103_000001; before it nothing has sizes.
        if (invErr && /sizes/.test(invErr.message || "")) {
          ({ data: invRows, error: invErr } = await readCatalog(`${CATALOG_COLS},box_of,max_order_qty`));
        }
        // max_order_qty arrives with 20261020_000001; before it nothing has a
        // limit.
        if (invErr && (invErr.code === "42703" || /max_order_qty/.test(invErr.message || ""))) {
          ({ data: invRows, error: invErr } = await readCatalog(`${CATALOG_COLS},box_of`));
        }
        // box_of arrives with 20260915_000002; before it nothing is assembled.
        if (invErr && (invErr.code === "42703" || /box_of/.test(invErr.message || ""))) {
          ({ data: invRows, error: invErr } = await readCatalog(CATALOG_COLS));
        }
        const { data: extrasRow } = await extrasQuery;
        if (invErr) {
          return NextResponse.json({ error: invErr.message }, { status: 500 });
        }
        const catalog = (invRows || []) as any[];
        const extras = parseBoxExtras((extrasRow as any)?.value);
        const byId = new Map(catalog.map((r: any) => [r.id, r]));
        const resolved: {
          item: any;
          quantity: number;
          packaging: OrderPackaging;
          remove: string[];
          swapItemId: string | null;
        }[] = [];
        for (const p of picks) {
          const row: any = byId.get(p.item_id);
          if (!row) {
            return NextResponse.json(
              { error: "One of the selected items is no longer available." },
              { status: 400 }
            );
          }
          // A boxed anchor always ships in its pizza box; what the rep took out
          // of it is `remove`, kept only for items actually in that box. A client
          // from before that sends a packaging choice instead, honoured as the
          // matching box. Anything else: the choice is a request, not a fact —
          // an overlay only for a sample that offers one.
          const boxed = isBoxType(row);
          const parts = boxed ? boxParts(row, catalog, extras) : [];
          let packaging: OrderPackaging;
          let remove: string[] = [];
          let swapItem: any = null;
          let swapName = "";
          if (boxed) {
            packaging = "box";
            if (p.swap?.item_id) {
              swapItem = byId.get(p.swap.item_id);
              if (!swapItem || !isSwapAnchor(swapItem, row.id)) {
                return NextResponse.json(
                  { error: `The anchor picked to go in the ${row.name} box is no longer available.` },
                  { status: 400 }
                );
              }
              swapName = swapItem.name;
            } else if (p.swap?.custom) {
              swapName = `${p.swap.custom} (custom anchor)`;
            }
            if (p.remove) {
              remove = parts.filter((x) => p.remove!.includes(x.item_id)).map((x) => x.item_id);
              if (swapName && !remove.includes(row.id)) remove.push(row.id);
            } else if (p.packaging === "overlay") {
              remove = boxPresetRemoval(parts, "overlay");
            } else if (p.packaging === "none") {
              remove = boxPresetRemoval(parts, "anchor");
            }
          } else {
            packaging = resolvePackaging(row, p.packaging);
          }
          if (boxed && boxChoiceIsEmpty(parts, remove, !!swapName)) {
            return NextResponse.json(
              { error: `Everything was taken out of the ${row.name} box — leave something in it, or remove the item.` },
              { status: 400 }
            );
          }
          // An item that comes in sizes needs one, and it has to be one of its
          // own. Kept on the order so fulfillment takes that size off the shelf.
          const sizes = itemSizes(row);
          const size = sizes.length ? findSize(sizes, p.size) : null;
          if (sizes.length && !size) {
            return NextResponse.json(
              { error: `Pick a size for ${row.name}${p.size ? ` — ${p.size} isn't one of its sizes` : ""}.` },
              { status: 400 }
            );
          }
          if (size) {
            const forItem = (size_plan[row.id] ||= {});
            forItem[size.label] = (forItem[size.label] || 0) + p.quantity;
          }
          resolved.push({ item: row, quantity: p.quantity, packaging, remove, swapItemId: swapItem?.id ?? null });

          // Asking for more than we have on the shelf doesn't reject the order —
          // it's a normal thing to want. Note the shortfall on the line so the
          // team sees at a glance that it can't be filled from stock alone. A
          // boxed anchor's stock is its assembled boxes plus any loose anchors;
          // a loose one's is only the loose anchors — finished boxes stay shut.
          let line = `${p.quantity} × ${row.name}`;
          if (boxed) {
            line += ` — ${describeBoxChoice(parts, remove, swapName)}`;
            const ready = shipsAsBox(parts, new Set(remove)) ? findReadyBox(catalog, row.id)?.quantity_available ?? 0 : 0;
            const onHand = ready + (row.quantity_available || 0);
            // A swapped-out anchor isn't sent, so its count doesn't matter.
            if (!remove.includes(row.id) && p.quantity > onHand) line += ` (only ${onHand} in stock)`;
            if (swapItem && p.quantity > (swapItem.quantity_available || 0)) {
              line += ` (only ${swapItem.quantity_available || 0} ${swapItem.name} in stock)`;
            }
          } else if (size) {
            line += ` — Size ${size.label}`;
            if (p.quantity > size.quantity) line += ` (only ${size.quantity} in stock)`;
          } else {
            if (packaging === "overlay") line += " + plastic overlay";
            const short = p.quantity - row.quantity_available;
            if (short > 0) line += ` (only ${row.quantity_available} in stock)`;
          }
          if (p.note) line += ` · Note: ${p.note}`;
          lines.push(line);
          total += p.quantity;
          const cat = clean(row.category) || "other";
          unitsByCategory[cat] = (unitsByCategory[cat] || 0) + p.quantity;
        }

        const unitsByItem = new Map<string, { item: any; units: number }>();
        for (const { item, quantity: q } of resolved) {
          const cur = unitsByItem.get(item.id);
          unitsByItem.set(item.id, { item, units: (cur?.units || 0) + q });
        }
        for (const { item, units } of unitsByItem.values()) {
          const limit = orderLimitFor(item);
          if (limit !== null && units > limit) overLimit.push(`${units} × ${item.name} (limit ${limit} per order)`);
        }

        // A customer order is a small one. Past the cap — or for a manufacturing
        // partner — it's an OEM order, which internal sales places.
        const sampleUnits = resolved
          .filter(({ item }) => isSampleAnchor(item))
          .reduce((n, { quantity }) => n + quantity, 0);
        if (sampleUnits > CUSTOMER_SAMPLE_CAP) {
          return NextResponse.json(
            {
              error: `Customer orders are capped at ${CUSTOMER_SAMPLE_CAP} samples (this one has ${sampleUnits}). Place larger orders, or orders for a manufacturing partner, as an OEM order.`,
            },
            { status: 400 }
          );
        }

        // Overlays off each series' pool: those paired with a sample plus any
        // ordered on their own. Recomputed here from live item data so the count
        // recorded on the order is the server's, not the browser's — including
        // which series each overlay comes off, which the item knows and the
        // browser only echoes. A box's overlay is part of the box's plan below.
        const overlays = overlayUnits(
          resolved.map(({ item, quantity, packaging }) => ({
            quantity,
            offersOverlay: !!item.plastic_overlay,
            isOverlayPool: isOverlayPool(item),
            kit: item.packaging_kit ?? null,
            wantsOverlay: packaging === "overlay",
          }))
        );
        overlay_units = overlays.total;
        overlay_kits = overlays.byKit;

        const plan = orderStockPlan(resolved, catalog, extras);
        stock_plan = plan.plan;
        pizza_boxes = plan.boxes;
        // Spell the shared total out on the order, since it's the number the
        // fulfiller pulls and it isn't obvious from the lines alone.
        if (overlays.paired > 0 && overlays.standalone > 0) {
          lines.push(
            `Plastic overlays: ${overlays.total} total (${overlays.paired} with samples, ${overlays.standalone} on their own)`
          );
        }
      }

      if (otherRequest) lines.push(`Other / not listed: ${otherRequest}`);

      if (!lines.length) {
        return NextResponse.json(
          { error: "Add at least one item, or describe what you need in the Other box." },
          { status: 400 }
        );
      }

      items = lines.join("\n");
      quantity = total > 0 ? String(total) : null;
    } else {
      // Legacy free-text path — no per-item breakdown to count by type, so the
      // large-order note never fires for these.
      items = clean(body.items);
      quantity = clean(body.quantity) || null;
    }

    // Types over the per-type threshold, for the email note. Usually empty.
    const largeTypes = typesOverThreshold(unitsByCategory);

    if (categories.length === 0) {
      return NextResponse.json({ error: "Pick at least one category." }, { status: 400 });
    }
    if (!items) {
      return NextResponse.json({ error: "Describe the item(s) you need." }, { status: 400 });
    }
    if (!ship_to) {
      return NextResponse.json({ error: "A shipping address is required." }, { status: 400 });
    }
    // needed_by is required and must be a YYYY-MM-DD calendar date.
    if (!needed_by) {
      return NextResponse.json({ error: "A needed-by date is required." }, { status: 400 });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(needed_by) || Number.isNaN(Date.parse(needed_by))) {
      return NextResponse.json({ error: "Needed-by date is invalid." }, { status: 400 });
    }

    const submitter_name = clean(profile.full_name) || null;
    const submitter_company = clean(profile.company) || null;
    const submitter_phone = clean(profile.phone) || null;
    const submitter_email = clean(profile.email) || clean(user.email) || null;

    const orderRow = {
      created_by: user.id,
      submitter_name,
      submitter_company,
      submitter_email,
      submitter_phone,
      categories,
      items,
      quantity,
      needed_by,
      ship_to,
      notes,
      status: "new",
      overlay_units,
      overlay_kits,
      pizza_boxes,
      stock_plan,
      ...(Object.keys(size_plan).length ? { size_plan } : {}),
    };
    const approvalReason = overLimit.length ? overLimit.join("\n") : null;
    if (approvalReason) {
      Object.assign(orderRow, { approval_status: "pending", approval_reason: approvalReason });
    }
    let { data: row, error: insErr } = await supabaseAdmin
      .from("marketing_orders")
      .insert(orderRow)
      .select("id")
      .single();
    // Before 20261103_000001 there's no size_plan. The lines still name each
    // size; fulfillment just takes from whichever size has the most.
    if (insErr && /size_plan/.test(insErr.message || "")) {
      delete (orderRow as Record<string, unknown>).size_plan;
      ({ data: row, error: insErr } = await supabaseAdmin
        .from("marketing_orders")
        .insert(orderRow)
        .select("id")
        .single());
    }
    // Before 20260915_000001 there are no box columns. The order still files —
    // its lines say what's in each box — it just has no plan to pre-fill from.
    if (insErr && (insErr.code === "42703" || /pizza_boxes|stock_plan/.test(insErr.message || ""))) {
      const { pizza_boxes: _boxes, stock_plan: _plan, ...legacy } = orderRow;
      ({ data: row, error: insErr } = await supabaseAdmin
        .from("marketing_orders")
        .insert(legacy)
        .select("id")
        .single());
    }

    if (insErr || !row?.id) {
      return NextResponse.json({ error: insErr?.message || "Failed to create order." }, { status: 500 });
    }

    const orderId = row.id as string;

    // Over a swag limit: marketing approves it first, and inside sales hears
    // about it then (see the approval in PATCH). Otherwise straight through.
    if (!approvalReason) {
      await routeToInsideSales(orderId, { id: user.id, profile }, {
        categories,
        items,
        quantity,
        needed_by,
        ship_to,
        notes,
        largeTypes,
      });
    }

    let emailNotification: {
      attempted: boolean;
      sent: boolean;
      to: string[] | null;
      error: string | null;
    } = { attempted: true, sent: false, to: null, error: null };

    try {
      const to = await resolveRecipients();
      emailNotification.to = to;
      await sendMarketingOrderEmail({
        orderId,
        to,
        categories,
        items,
        quantity,
        neededBy: needed_by,
        shipTo: ship_to,
        notes,
        submitterName: submitter_name,
        submitterCompany: submitter_company,
        submitterPhone: submitter_phone,
        submitterEmail: submitter_email,
        largeTypes,
        approvalReason,
      });
      emailNotification.sent = true;
    } catch (emailErr: any) {
      emailNotification.error = emailErr?.message || String(emailErr);
      console.warn("marketing order email failed", emailNotification.error);
    }

    void sendPushToTool("marketing_order", {
      title: approvalReason ? "Marketing order needs your approval" : "New marketing order",
      body: approvalReason
        ? `${submitter_name || submitter_company || "A rep"} is over a swag order limit — approve or deny it.`
        : `${marketingCategoriesLabel(categories)} — ${submitter_name || submitter_company || "a rep"}`,
      url: "/admin/marketing-orders",
      tag: `mo-${orderId}`,
    });

    // Notify the creator too: a confirmation email + a push to their devices, in
    // addition to the admin notifications above. Best-effort — failures here must
    // never block the successful order submission.
    if (submitter_email) {
      try {
        await sendMarketingOrderCreatorEmail({
          orderId,
          to: submitter_email,
          categories,
          items,
          quantity,
          neededBy: needed_by,
          shipTo: ship_to,
          notes,
          approvalReason,
        });
      } catch (creatorEmailErr: any) {
        console.warn("marketing order creator email failed", creatorEmailErr?.message || creatorEmailErr);
      }
    }

    // sendPushToUser (unlike sendPushToTool) has no internal try/catch, so guard
    // the fire-and-forget call to avoid an unhandled rejection after the 201.
    void sendPushToUser(user.id, {
      title: "Marketing order received",
      body: approvalReason
        ? `${marketingCategoriesLabel(categories)} — we got your order. It's over a per-order limit, so marketing will review it first.`
        : `${marketingCategoriesLabel(categories)} — we got your order and it's being processed.`,
      url: "/marketing-orders",
      tag: `mo-creator-${orderId}`,
    }).catch((pushErr) => {
      console.warn("marketing order creator push failed", pushErr?.message || pushErr);
    });

    return NextResponse.json({ ok: true, id: orderId, email_notification: emailNotification }, { status: 201 });
  } catch (e: any) {
    console.error("marketing order route error", e);
    return NextResponse.json({ error: e?.message || "Failed to submit order." }, { status: 500 });
  }
}

// Order history. Admins see every order; sales reps (internal + external) see
// only their own — that's the rep-facing status tracker / history view.
export async function GET() {
  try {
    const supabase = await supabaseRoute();
    const { data: auth, error: authErr } = await supabase.auth.getUser();
    if (authErr || !auth?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const profile = await getProfile(auth.user.id);
    const role = clean(profile?.role);
    if (role !== "admin" && role !== "anchor_rep" && role !== "external_rep") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    // Admins and inside (anchor) reps fulfill orders, so they see the full queue
    // and the coordination log. External reps only ever see their own orders.
    const isFulfiller = role === "admin" || role === "anchor_rep";

    const ORDER_COLS =
      "id,created_by,categories,items,quantity,needed_by,ship_to,notes,status,needs_custom_order,custom_order_tagged_at,overlay_units,overlay_kits,projected_ship_date,delay_notes,submitter_name,submitter_company,submitter_email,submitter_phone,created_at,updated_at,updated_by,assigned_to,assigned_at";
    const listOrders = (cols: string) => {
      let query = supabaseAdmin
        .from("marketing_orders")
        .select(cols)
        .order("created_at", { ascending: false })
        .limit(500);
      if (!isFulfiller) {
        query = query.eq("created_by", auth.user.id);
      }
      return query;
    };

    // Newer columns, newest first: order_type + oem_spec arrive with
    // 20260922_000001, pizza_boxes + stock_plan with 20260915_000001. Each
    // missing one drops out rather than the queue not loading at all.
    const missingCol = (e: any) => e && (e.code === "42703" || /does not exist/.test(e.message || ""));
    const APPROVAL_COLS = "approval_status,approval_reason,approval_note,approval_at";
    let { data, error } = await listOrders(`${ORDER_COLS},pizza_boxes,stock_plan,order_type,oem_spec,${APPROVAL_COLS}`);
    // The approval columns arrive with 20261020_000001.
    if (missingCol(error)) ({ data, error } = await listOrders(`${ORDER_COLS},pizza_boxes,stock_plan,order_type,oem_spec`));
    if (missingCol(error)) ({ data, error } = await listOrders(`${ORDER_COLS},pizza_boxes,stock_plan`));
    if (missingCol(error)) ({ data, error } = await listOrders(ORDER_COLS));
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    let orders = (data || []) as any[];

    // Inside (anchor) reps see ONLY orders submitted by an outside rep in their
    // own territory — the same outside-rep→inside-rep routing used to notify them
    // on submit ("who gets notified" == "who can see it"). Admins see everything.
    if (role === "anchor_rep") {
      const meEmail = clean(profile?.email).toLowerCase();
      if (!meEmail) {
        orders = [];
      } else {
        const allReps = await loadAllSalesReps();
        const submitterIds = Array.from(
          new Set(orders.map((o) => o.created_by).filter((v): v is string => !!v))
        );
        const subMap = new Map<string, { role: string; states: string[]; zip: string | null }>();
        if (submitterIds.length) {
          const { data: subs } = await supabaseAdmin
            .from("profiles")
            .select("id,role,service_states,service_state,service_zip")
            .in("id", submitterIds);
          for (const s of (subs || []) as any[]) {
            subMap.set(s.id, {
              role: clean(s.role),
              states: submitterStates(s),
              zip: clean(s.service_zip) || null,
            });
          }
        }
        // Cache the territory test per submitter so shared submitters resolve once.
        const mineBySubmitter = new Map<string, boolean>();
        orders = orders.filter((o) => {
          // Held for marketing's approval, or turned down: not inside sales'
          // business — unless it's my own order, which I track like any other.
          if (o.approval_status === "pending" || o.approval_status === "denied") {
            return o.created_by === auth.user.id;
          }
          // An order explicitly assigned to me is always mine — even one an admin
          // handed me outside my own territory (that's the point of assignment).
          if (clean(o.assigned_to) === auth.user.id) return true;
          // So is one I placed myself — an OEM order, or a customer order for an
          // account of my own — or it wouldn't show in my own order history.
          if (o.created_by === auth.user.id) return true;
          const sub = o.created_by ? subMap.get(o.created_by) : undefined;
          // Only outside reps' orders are routed to an inside rep's territory.
          if (!sub || sub.role !== "external_rep") return false;
          let mine = mineBySubmitter.get(o.created_by);
          if (mine === undefined) {
            mine = insideRepEmailsFor(allReps, sub.states, sub.zip).has(meEmail);
            mineBySubmitter.set(o.created_by, mine);
          }
          return mine;
        });
      }
    }

    // Fulfillers (admins + inside reps) get the latest activity-log entry per
    // order, so the "who's on it" line is visible at a glance and nobody redoes
    // work already underway. External reps never see the internal coordination
    // log. One batched, ordered lookup; first row per order is the most recent.
    const latestActivity = new Map<
      string,
      { note: string; to_status: string | null; admin_id: string | null; created_at: string }
    >();
    if (isFulfiller && orders.length) {
      const { data: acts } = await supabaseAdmin
        .from("marketing_order_activity")
        .select("order_id,note,to_status,admin_id,created_at")
        .in("order_id", orders.map((o) => o.id))
        .order("created_at", { ascending: false });
      for (const a of (acts || []) as any[]) {
        if (!latestActivity.has(a.order_id)) {
          latestActivity.set(a.order_id, {
            note: a.note,
            to_status: a.to_status,
            admin_id: a.admin_id,
            created_at: a.created_at,
          });
        }
      }
    }

    // Resolve who last updated each order's status (also the person who set any
    // delay), so the submitting rep knows which admin to contact — plus the admins
    // behind the latest activity entries. One batched lookup; mapped onto orders.
    const profileIds = new Set<string>();
    for (const o of orders) {
      if (o.updated_by) profileIds.add(o.updated_by);
      if (o.assigned_to) profileIds.add(o.assigned_to);
    }
    for (const a of latestActivity.values()) if (a.admin_id) profileIds.add(a.admin_id);
    const nameMap = new Map<string, { name: string | null; email: string | null }>();
    if (profileIds.size) {
      const { data: people } = await supabaseAdmin
        .from("profiles")
        .select("id,full_name,email")
        .in("id", Array.from(profileIds));
      for (const u of (people || []) as any[]) {
        nameMap.set(u.id, { name: clean(u.full_name) || null, email: clean(u.email) || null });
      }
    }

    // OEM artwork lives in a private bucket; hand out short-lived links to it.
    const artworkUrls = new Map<string, string>();
    const artworkPaths = orders.flatMap((o) =>
      Array.isArray(o.oem_spec?.artwork) ? o.oem_spec.artwork.map((f: any) => clean(f?.path)).filter(Boolean) : []
    );
    if (artworkPaths.length) {
      const { data: signed } = await supabaseAdmin.storage
        .from(OEM_ARTWORK_BUCKET)
        .createSignedUrls(artworkPaths, 3600);
      for (const s of signed || []) if (s.path && s.signedUrl) artworkUrls.set(s.path, s.signedUrl);
    }

    const items = orders.map((o) => {
      if (Array.isArray(o.oem_spec?.artwork)) {
        o.oem_spec = {
          ...o.oem_spec,
          artwork: o.oem_spec.artwork.map((f: any) => ({ ...f, url: artworkUrls.get(clean(f?.path)) ?? null })),
        };
      }
      const updater = o.updated_by ? nameMap.get(o.updated_by) : undefined;
      const assignee = o.assigned_to ? nameMap.get(o.assigned_to) : undefined;
      const act = latestActivity.get(o.id);
      const actor = act?.admin_id ? nameMap.get(act.admin_id) : undefined;
      const { updated_by, created_by, ...rest } = o;
      return {
        ...rest,
        updated_by_name: updater?.name ?? null,
        updated_by_email: updater?.email ?? null,
        assigned_to_name: assignee?.name ?? null,
        assigned_to_email: assignee?.email ?? null,
        last_activity: act
          ? {
              note: act.note,
              to_status: act.to_status,
              created_at: act.created_at,
              admin_name: actor?.name ?? null,
              admin_email: actor?.email ?? null,
            }
          : null,
      };
    });

    // The pool an admin can assign an order to: internal sales reps (anchor_rep).
    // Sent to fulfillers so the panel can render the owner picker + names. Only
    // admins may actually change an assignment (enforced in PATCH).
    let assignees: { id: string; full_name: string | null; email: string | null }[] = [];
    if (isFulfiller) {
      const { data: reps } = await supabaseAdmin
        .from("profiles")
        .select("id,full_name,email")
        .eq("role", "anchor_rep")
        .order("full_name", { ascending: true });
      assignees = (reps || []) as any[];
    }

    return NextResponse.json({ items, role, assignees });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Failed to load orders." }, { status: 500 });
  }
}

// Fulfiller-only (admins + inside reps): update an order's status (the tracker's
// source of truth) and log what was done.
export async function PATCH(req: Request) {
  try {
    const supabase = await supabaseRoute();
    const { data: auth, error: authErr } = await supabase.auth.getUser();
    if (authErr || !auth?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const profile = await getProfile(auth.user.id);
    const role = clean(profile?.role);
    // Fulfillers work every field on an order. The rep who PLACED it gets exactly
    // one power, checked below once we know what's being asked and what the order
    // currently is: confirming it arrived.
    const isFulfiller = role === "admin" || role === "anchor_rep";

    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const id = clean(body?.id);
    if (!id) return NextResponse.json({ error: "Missing order id." }, { status: 400 });

    // Approving or denying an order held over a swag limit is marketing's call:
    // admins only, and nothing else rides in the same request.
    if (body?.approval !== undefined) {
      if (role !== "admin") {
        return NextResponse.json({ error: "Only marketing admins can approve orders." }, { status: 403 });
      }
      if (!isApprovalDecision(body.approval)) {
        return NextResponse.json({ error: "Invalid approval decision." }, { status: 400 });
      }
      return await decideApproval(id, { id: auth.user.id, profile }, body.approval, clean(body.note).slice(0, 1000));
    }

    // Current state, so we can tell a real phase move from a no-op and record the
    // "from" status in the activity log.
    const { data: current, error: curErr } = await supabaseAdmin
      .from("marketing_orders")
      .select("status,created_by,assigned_to,categories,items,needed_by,needs_custom_order")
      .eq("id", id)
      .maybeSingle();
    if (curErr) return NextResponse.json({ error: curErr.message }, { status: 500 });
    if (!current) return NextResponse.json({ error: "Order not found." }, { status: 404 });
    const fromStatus = clean((current as { status: string | null }).status) || "new";
    const currentAssignee = clean((current as any).assigned_to) || null;
    // Order content used only for assignment notifications below.
    const current_categories = Array.isArray((current as any).categories)
      ? ((current as any).categories as string[])
      : [];
    const current_items = clean((current as any).items);
    const current_needed_by = clean((current as any).needed_by) || null;

    // Receipt confirmation: the rep who placed a SHIPPED order says it arrived.
    // Deliberately the narrowest possible opening in an otherwise fulfiller-only
    // endpoint — one status, one starting point, their own order, and nothing
    // else in the same request. Anything more (assigning, tagging, delay details,
    // recording stock) stays with the team that fulfills orders.
    const isOwner = clean((current as any).created_by) === auth.user.id;
    const touchesOnlyStatus =
      body?.assigned_to === undefined &&
      body?.needs_custom_order === undefined &&
      body?.projected_ship_date === undefined &&
      body?.delay_notes === undefined &&
      body?.consumed === undefined;
    const isReceiptConfirmation =
      isOwner &&
      !isFulfiller &&
      clean(body?.status) === "fulfilled" &&
      fromStatus === "shipped" &&
      touchesOnlyStatus;

    if (!isFulfiller && !isReceiptConfirmation) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    // An order held for approval hasn't reached inside sales yet: nobody works
    // it, moves it or assigns it until a marketing admin decides. Read on its
    // own so a database without the column (pre-20261020_000001) carries on.
    const { data: approvalRow } = await supabaseAdmin
      .from("marketing_orders")
      .select("approval_status")
      .eq("id", id)
      .maybeSingle();
    if ((approvalRow as any)?.approval_status === "pending") {
      return NextResponse.json(
        { error: "This order is over a swag limit — approve or deny it first." },
        { status: 409 }
      );
    }

    // Inside reps may only update orders in their own territory OR ones an admin
    // explicitly assigned to them (admins: any).
    if (
      role === "anchor_rep" &&
      currentAssignee !== auth.user.id &&
      !isOwner &&
      !(await insideRepCanAccessOrder(clean(profile?.email), (current as any).created_by))
    ) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const now = new Date().toISOString();
    const updates: Record<string, unknown> = { updated_by: auth.user.id, updated_at: now };

    // A PATCH may change the status and/or the delay details (projected ship date
    // + reason). Each is optional; at least one real change must be present.
    const hasStatus = body?.status !== undefined;
    const hasProjected = body?.projected_ship_date !== undefined;
    const hasDelayNotes = body?.delay_notes !== undefined;
    const hasAssignment = body?.assigned_to !== undefined;

    // The custom-order tag: a human saying these samples are being ordered in
    // rather than pulled from stock. Deliberately NOT derived from quantity — the
    // marketing admin or the inside rep working the order decides, and either may
    // set or clear it (unlike assignment, which is admin-only). Tagging keeps
    // inventory unchanged on fulfillment and warns the rep it'll take longer.
    const hasCustomTag = body?.needs_custom_order !== undefined;
    const needsCustomOrder = hasCustomTag ? body?.needs_custom_order === true : false;
    const customTagChanged = hasCustomTag && needsCustomOrder !== !!(current as any).needs_custom_order;
    if (customTagChanged) {
      updates.needs_custom_order = needsCustomOrder;
      updates.custom_order_tagged_by = needsCustomOrder ? auth.user.id : null;
      updates.custom_order_tagged_at = needsCustomOrder ? now : null;
    }

    // Assigning (or clearing) an order's owner is an admin-only action. Validate
    // the target is an internal sales rep before writing it, so an order can't be
    // assigned to an outside rep or a non-user id.
    let assignmentTarget: { id: string; full_name: string | null; email: string | null } | null = null;
    let newAssignee: string | null = currentAssignee;
    if (hasAssignment) {
      if (role !== "admin") {
        return NextResponse.json({ error: "Only admins can assign orders." }, { status: 403 });
      }
      newAssignee = clean(body?.assigned_to) || null;
      if (newAssignee) {
        const { data: target } = await supabaseAdmin
          .from("profiles")
          .select("id,role,full_name,email")
          .eq("id", newAssignee)
          .maybeSingle();
        if (!target || clean((target as any).role) !== "anchor_rep") {
          return NextResponse.json(
            { error: "Pick an internal sales rep to assign this order to." },
            { status: 400 }
          );
        }
        assignmentTarget = {
          id: newAssignee,
          full_name: clean((target as any).full_name) || null,
          email: clean((target as any).email) || null,
        };
      }
      updates.assigned_to = newAssignee;
      updates.assigned_by = auth.user.id;
      updates.assigned_at = newAssignee ? now : null;
    }
    const assignmentChanged = hasAssignment && newAssignee !== currentAssignee;

    // The accountability note: what the admin did. Required to move an order to a
    // new phase, so every admin can see who handled what and no two people redo
    // the same work.
    // A rep confirming receipt is answering a yes/no, not filing a report, so the
    // log gets a sentence on their behalf rather than the move being refused for
    // want of one. Their name is on the row either way.
    const note = clean(body?.note) || (isReceiptConfirmation ? "Confirmed the order arrived." : "");

    let status = "";
    if (hasStatus) {
      status = clean(body?.status);
      if (!status || !isMarketingOrderStatus(status)) {
        return NextResponse.json({ error: "Invalid status." }, { status: 400 });
      }
      updates.status = status;
    }

    // A real phase move = status provided and actually different from the current
    // one. That's the action we gate behind a required note.
    const isPhaseMove = hasStatus && status !== fromStatus;
    if (isPhaseMove && !note) {
      return NextResponse.json(
        { error: "Describe what you did before moving this order to a new phase." },
        { status: 400 }
      );
    }

    // Projected ship date: empty clears it; otherwise must be a YYYY-MM-DD date.
    const projectedShipDate = hasProjected ? clean(body?.projected_ship_date) || null : undefined;
    if (projectedShipDate) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(projectedShipDate) || Number.isNaN(Date.parse(projectedShipDate))) {
        return NextResponse.json({ error: "Projected ship date is invalid." }, { status: 400 });
      }
    }
    const delayNotes = hasDelayNotes ? clean(body?.delay_notes) || null : undefined;

    if (hasStatus && status !== "delayed") {
      // Leaving the delayed state clears its details, so stale info never lingers.
      updates.projected_ship_date = null;
      updates.delay_notes = null;
    } else {
      if (hasProjected) updates.projected_ship_date = projectedShipDate;
      if (hasDelayNotes) updates.delay_notes = delayNotes;
    }

    if (!hasStatus && !hasProjected && !hasDelayNotes && !hasAssignment && !customTagChanged) {
      return NextResponse.json({ error: "Nothing to update." }, { status: 400 });
    }

    const { data, error } = await supabaseAdmin
      .from("marketing_orders")
      .update(updates)
      .eq("id", id)
      .select(
        "id,status,projected_ship_date,delay_notes,updated_at,assigned_to,assigned_at,needs_custom_order,custom_order_tagged_at"
      )
      .single();

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    if (!data) return NextResponse.json({ error: "Order not found." }, { status: 404 });

    // Inventory link: when an order ships or is fulfilled, the fulfiller may
    // record which inventory item(s) it consumed (orders store free-text items,
    // so the link is explicit, not inferred). Each entry decrements that item's
    // available stock and writes a usage row.
    //
    // Shipped counts as well as fulfilled, for two reasons. Stock leaves the
    // shelf when the box is packed, not when it lands — and "fulfilled" is now
    // the REP's confirmation that it arrived, so an order whose last team action
    // was shipping would otherwise never decrement anything. Both are accepted
    // rather than moving it wholesale, because an order can still go straight to
    // fulfilled without ever passing through shipped.
    //
    // Best-effort per item — a stock issue logs a warning but never un-ships the
    // order; the per-item outcomes are returned to the caller.
    const effectiveStatus = hasStatus ? status : fromStatus;
    // A custom order was ordered in specially, not pulled off the shelf, so
    // fulfilling it must leave marketing stock untouched. That's the point of the
    // tag — the UI hides the consumption picker, and this makes it a guarantee
    // rather than a convention, including for an order tagged in the same PATCH.
    const isCustomOrder = hasCustomTag
      ? needsCustomOrder
      : !!(current as any).needs_custom_order;
    let consumption: Array<{ item_id: string; quantity: number; ok: boolean; reason?: string }> = [];
    if (isCustomOrder && Array.isArray(body?.consumed) && body.consumed.length) {
      consumption = (body.consumed as any[]).map((raw) => ({
        item_id: clean(raw?.item_id),
        quantity: Math.floor(Number(raw?.quantity)) || 0,
        ok: false,
        reason: "custom_order_stock_unchanged",
      }));
      console.warn("marketing order: ignored inventory consumption on a custom order", id);
    } else if (
      (effectiveStatus === "fulfilled" || effectiveStatus === "shipped") &&
      Array.isArray(body?.consumed) &&
      body.consumed.length
    ) {
      // The sizes the order asked for, per item, so those sizes come off the
      // shelf. Used up as rows consume them. Absent before 20261103_000001 (or
      // on an order with nothing sized): sized stock then comes off whichever
      // size has the most.
      const { data: planRow } = await supabaseAdmin
        .from("marketing_orders")
        .select("size_plan")
        .eq("id", id)
        .maybeSingle();
      const sizePlan: Record<string, Record<string, number>> = JSON.parse(
        JSON.stringify((planRow as any)?.size_plan || {})
      );
      for (const raw of body.consumed as any[]) {
        const itemId = clean(raw?.item_id);
        const qty = Math.floor(Number(raw?.quantity));
        if (!itemId || !Number.isFinite(qty) || qty === 0) {
          consumption.push({ item_id: itemId, quantity: qty || 0, ok: false, reason: "invalid" });
          continue;
        }
        // A negative row puts stock back: what a rep took out of a pizza box
        // that had to be opened for their order goes back on the shelf. The
        // usage log records only what left (quantity > 0), so nothing is
        // written there.
        if (qty < 0) {
          const back = await shiftStock(itemId, -qty);
          consumption.push(
            back.ok
              ? { item_id: itemId, quantity: qty, ok: true }
              : { item_id: itemId, quantity: qty, ok: false, reason: "not_found" }
          );
          continue;
        }
        const readItem = (cols: string) =>
          supabaseAdmin.from("marketing_inventory_items").select(cols).eq("id", itemId).maybeSingle();
        const firstRead = await readItem(
          "id,name,category,quantity_available,quantity_out,low_stock_threshold,sizes"
        );
        let item = firstRead.data;
        if (firstRead.error && /sizes/.test(firstRead.error.message || "")) {
          ({ data: item } = await readItem("id,name,category,quantity_available,quantity_out,low_stock_threshold"));
        }
        if (!item) {
          consumption.push({ item_id: itemId, quantity: qty, ok: false, reason: "not_found" });
          continue;
        }
        const available = (item as any).quantity_available as number;
        if (qty > available) {
          consumption.push({ item_id: itemId, quantity: qty, ok: false, reason: "insufficient" });
          continue;
        }
        // Sized: take the sizes the order asked for (what's left of them), and
        // anything beyond that from whichever size has the most.
        const sized = itemSizes(item as any);
        let nextSizes: { label: string; quantity: number }[] | undefined;
        if (sized.length) {
          const want = sizePlan[itemId] || {};
          nextSizes = takeFromSizes(sized, qty, want);
          for (const s of sized) {
            const took = s.quantity - (nextSizes.find((n) => n.label === s.label)?.quantity ?? s.quantity);
            const k = Object.keys(want).find((w) => findSize([s], w));
            if (k && took > 0) want[k] = Math.max(0, want[k] - took);
          }
        }
        const moved = await consumeStock(itemId, qty, available, nextSizes);
        if (!moved.ok) {
          consumption.push({ item_id: itemId, quantity: qty, ok: false, reason: "conflict" });
          continue;
        }
        await supabaseAdmin.from("marketing_order_item_usage").insert({
          order_id: id,
          item_id: itemId,
          quantity: qty,
          created_by: auth.user.id,
        });
        void notifyLowStockIfCrossed(
          {
            id: itemId,
            name: clean((item as any).name),
            quantity_available: moved.available,
            quantity_out: (item as any).quantity_out || 0,
            low_stock_threshold: (item as any).low_stock_threshold || 0,
          },
          available
        );
        consumption.push({ item_id: itemId, quantity: qty, ok: true });
      }
      const failed = consumption.filter((c) => !c.ok);
      if (failed.length) {
        console.warn("marketing order fulfillment: some inventory decrements failed", failed);
      }
    }

    // Log the action so every admin shares one attributed history of the order.
    // A phase move always logs (note is required above). A note with no phase
    // change logs too — that's an admin claiming/commenting on the order.
    let loggedActivity: any = null;
    if (isPhaseMove || note) {
      const { data: act } = await supabaseAdmin
        .from("marketing_order_activity")
        .insert({
          order_id: id,
          admin_id: auth.user.id,
          from_status: isPhaseMove ? fromStatus : (hasStatus ? status : fromStatus),
          to_status: hasStatus ? status : fromStatus,
          note: note || `Moved to ${marketingOrderStatusLabel(status || fromStatus)}.`,
        })
        .select("id,from_status,to_status,note,created_at")
        .single();
      loggedActivity = act
        ? {
            ...act,
            admin_name: clean(profile?.full_name) || null,
            admin_email: clean(profile?.email) || null,
          }
        : null;
    }

    const shortId = String(id).slice(0, 8);

    if (hasStatus) {
      const label = marketingOrderStatusLabel(status);
      const finalProjected = (data as any).projected_ship_date as string | null;
      const finalNotes = (data as any).delay_notes as string | null;

      let detail = `Order ${shortId} is now ${label}.`;
      if (status === "delayed") {
        if (finalProjected) detail += ` Projected ship date: ${finalProjected}.`;
        if (finalNotes) detail += ` Reason: ${finalNotes}`;
      }
      // Carry the admin's "what I did" note so other admins see it without opening
      // the order — the whole point of requiring it.
      if (note) detail += ` — ${clean(profile?.full_name) || "Admin"}: ${note}`;

      // Status-update notifications go to the marketing-order managers, who work
      // in the internal app — pin the link there regardless of sending deployment.
      const orderUrl = internalAppUrl("/admin/marketing-orders");

      void sendPushToTool("marketing_order_status", {
        title: "Marketing order updated",
        body: detail,
        url: "/admin/marketing-orders",
        tag: `mo-status-${id}`,
      });
      void emailToolUsers("marketing_order_status", {
        subject: `Marketing order updated — ${label}`,
        text: `${detail}\n\nView the order: ${orderUrl}`,
        html: renderStatusEmail({
          label,
          status,
          shortId,
          orderUrl,
          projectedShipDate: finalProjected,
          delayNotes: finalNotes,
        }),
      });

      // Shipped is the one status the rep who placed the order has to act on:
      // only they can say it arrived. Everything above went to the fulfillment
      // team; this goes to them, with the ask attached. Best-effort throughout —
      // a mail or push failure must never un-ship the order.
      if (isPhaseMove && status === "shipped" && (current as any).created_by) {
        const repId = clean((current as any).created_by);
        const { data: repProfile } = await supabaseAdmin
          .from("profiles")
          .select("email,role")
          .eq("id", repId)
          .maybeSingle();
        const repRole = clean((repProfile as any)?.role) || null;

        void sendPushToUser(repId, {
          title: "Your marketing order has shipped",
          body: "Mark it as received in Anchor Co-Pilot when it arrives — that's what closes the order out.",
          url: "/marketing-orders",
          tag: `mo-shipped-${id}`,
        }).catch((pushErr) => {
          console.warn("shipped rep push failed", pushErr?.message || pushErr);
        });

        const repEmail = clean((repProfile as any)?.email);
        if (repEmail) {
          try {
            await sendOrderShippedEmail({
              orderId: id,
              to: repEmail,
              repRole,
              categories: current_categories,
              items: current_items,
              shippedByName: clean(profile?.full_name) || null,
            });
          } catch (mailErr: any) {
            console.warn("shipped rep email failed", mailErr?.message || mailErr);
          }
        }
      }
    }

    // Tagging an order as needing a custom run is a call someone made, so it goes
    // in the shared trail under their name — the same way phase moves and
    // assignments do. Best-effort; never fails the tag itself.
    if (customTagChanged) {
      const { data: tagAct } = await supabaseAdmin
        .from("marketing_order_activity")
        .insert({
          order_id: id,
          admin_id: auth.user.id,
          from_status: fromStatus,
          to_status: hasStatus && status ? status : fromStatus,
          note: needsCustomOrder
            ? "Tagged this order as a custom order — samples ordered in, marketing stock unchanged."
            : "Removed the custom-order tag — this one can be filled from stock.",
        })
        .select("id,from_status,to_status,note,created_at")
        .single();
      if (tagAct && !loggedActivity) {
        loggedActivity = {
          ...tagAct,
          admin_name: clean(profile?.full_name) || null,
          admin_email: clean(profile?.email) || null,
        };
      }

      // Tell the rep who placed it — the "your order will take a bit longer"
      // heads-up. Only when tagging; untagging is an internal correction and
      // doesn't warrant a second message. Best-effort throughout.
      if (needsCustomOrder && (current as any).created_by) {
        const repId = clean((current as any).created_by);

        void sendPushToUser(repId, {
          title: "Your order is a custom order",
          body: CUSTOM_ORDER_REP_NOTICE,
          url: "/marketing-orders",
          tag: `mo-custom-${id}`,
        }).catch((pushErr) => {
          console.warn("custom order rep push failed", pushErr?.message || pushErr);
        });

        const { data: repProfile } = await supabaseAdmin
          .from("profiles")
          .select("email")
          .eq("id", repId)
          .maybeSingle();
        const repEmail = clean((repProfile as any)?.email);
        if (repEmail) {
          try {
            await sendCustomOrderTaggedEmail({
              orderId: id,
              to: repEmail,
              taggedByName: clean(profile?.full_name) || null,
              categories: current_categories,
              items: current_items,
              neededBy: current_needed_by,
            });
          } catch (tagEmailErr: any) {
            console.warn("custom order rep email failed", tagEmailErr?.message || tagEmailErr);
          }
        }
      }
    }

    // Assignment side-effects: log it to the shared activity trail (so the team
    // sees who owns it) and, when handed to a real rep, tell that rep. All
    // best-effort — a notification failure must never fail the assignment write.
    if (assignmentChanged) {
      const adminName = clean(profile?.full_name) || "An admin";
      const assignNote = assignmentTarget
        ? `Assigned this order to ${assignmentTarget.full_name || assignmentTarget.email || "a rep"}.`
        : "Unassigned this order.";

      const { data: assignAct } = await supabaseAdmin
        .from("marketing_order_activity")
        .insert({
          order_id: id,
          admin_id: auth.user.id,
          from_status: fromStatus,
          to_status: hasStatus && status ? status : fromStatus,
          note: assignNote,
        })
        .select("id,from_status,to_status,note,created_at")
        .single();
      if (assignAct && !loggedActivity) {
        loggedActivity = {
          ...assignAct,
          admin_name: clean(profile?.full_name) || null,
          admin_email: clean(profile?.email) || null,
        };
      }

      if (assignmentTarget) {
        const shortId = String(id).slice(0, 8);
        void sendPushToUser(assignmentTarget.id, {
          title: "You've been assigned a marketing order",
          body: `${adminName} assigned you ${marketingCategoriesLabel(current_categories)}.`,
          url: "/admin/marketing-orders",
          tag: `mo-assigned-${id}`,
        }).catch((pushErr) => {
          console.warn("marketing order assignment push failed", pushErr?.message || pushErr);
        });

        if (assignmentTarget.email) {
          try {
            await sendMarketingOrderAssignedEmail({
              orderId: id,
              to: assignmentTarget.email,
              assignedByName: clean(profile?.full_name) || null,
              categories: current_categories,
              items: current_items,
              neededBy: current_needed_by,
            });
          } catch (assignEmailErr: any) {
            console.warn(
              "marketing order assignment email failed",
              assignEmailErr?.message || assignEmailErr
            );
          }
        }
      }
    }

    return NextResponse.json({ ok: true, order: data, activity: loggedActivity, consumption });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Failed to update order." }, { status: 500 });
  }
}

// Admin-only: permanently delete an order from history. id passed as ?id=.
export async function DELETE(req: Request) {
  try {
    const supabase = await supabaseRoute();
    const { data: auth, error: authErr } = await supabase.auth.getUser();
    if (authErr || !auth?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const profile = await getProfile(auth.user.id);
    if (clean(profile?.role) !== "admin") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const id = clean(new URL(req.url).searchParams.get("id"));
    if (!id) return NextResponse.json({ error: "Missing order id." }, { status: 400 });

    const { error } = await supabaseAdmin.from("marketing_orders").delete().eq("id", id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    return NextResponse.json({ ok: true, id });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Failed to delete order." }, { status: 500 });
  }
}
