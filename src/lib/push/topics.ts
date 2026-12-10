// The "tools" admins can assign users to for push notifications. Each key is a
// stable identifier used in notification_tool_assignments.tool_key and in the
// sendPushToTool() calls inside the event routes. Add a tool here + an
// assignment row + a send call to make a new event notifiable.
//
// Keys must never change once shipped, or existing assignments would orphan.

export type NotificationTool = {
  key: string;
  label: string;
  description: string;
};

export const NOTIFICATION_TOOLS: NotificationTool[] = [
  {
    key: "new_consult",
    label: "New consult",
    description: "A rep submits a new consult / opportunity.",
  },
  {
    key: "marketing_order",
    label: "Marketing order placed",
    description: "A rep submits a marketing order (samples, printables, swag, …).",
  },
  {
    key: "marketing_order_status",
    label: "Marketing order status change",
    description: "An order moves to processing, shipped, fulfilled, or cancelled.",
  },
  {
    key: "commission_claim",
    label: "Commission claim",
    description: "An external rep submits a commission claim.",
  },
  {
    key: "notable_project",
    label: "Notable project",
    description: "A rep submits a notable installation with photos.",
  },
  {
    key: "support_request",
    label: "Support request",
    description: "A rep files an in-app help / support request.",
  },
  {
    key: "asset_review",
    label: "Photo for review",
    description: "An internal rep uploads a tackle-box photo awaiting approval.",
  },
  {
    key: "weekly_report",
    label: "Weekly analytics report",
    description: "The Friday analytics summary — email + push.",
  },
  {
    key: "document_replaced",
    label: "Document replaced",
    description:
      "A library document is replaced with a new file — same link, new contents. (Renamed from document_revision in 20260729_000003; existing recipients were carried over.)",
  },
  {
    key: "inventory_low_stock",
    label: "Inventory low stock",
    description: "A marketing inventory item drops to or below its low-stock threshold.",
  },
  {
    key: "inventory_grab",
    label: "Marketing aisle pickup",
    description: "Someone scans the aisle QR and grabs stock (name, item, quantity).",
  },
  {
    key: "fm_intake",
    label: "Rooftop Equipment Intake (FM)",
    description: "A Rooftop Equipment Intake (FM form) is submitted for review.",
  },
  {
    // Whoever is assigned to Mobile Showcase is notified regardless; this is for
    // anyone else who should hear about new requests.
    key: "showcase_request",
    label: "Mobile showcase request",
    description: "An Anchor rep asks for the mobile showcase truck. Mobile Showcase assignees are always notified.",
  },
];

export const NOTIFICATION_TOOL_KEYS = NOTIFICATION_TOOLS.map((t) => t.key);

// Per-region marketing-order tools are generated dynamically — one per internal
// (inside-sales) rep, so an admin can name a manager per region in the same
// settings UI. The key embeds the rep's stable id, so routing reuses the
// existing outside-rep → inside-rep territory resolution: an order resolves to
// its inside rep, and that rep's region tool is the recipient list (the manager).
export const MARKETING_REGION_TOOL_PREFIX = "marketing_order_region:";

export function marketingRegionToolKey(repId: string): string {
  return `${MARKETING_REGION_TOOL_PREFIX}${repId}`;
}

export function isMarketingRegionTool(key: string): boolean {
  return (
    key.startsWith(MARKETING_REGION_TOOL_PREFIX) &&
    key.length > MARKETING_REGION_TOOL_PREFIX.length
  );
}

export function marketingRegionToolRepId(key: string): string | null {
  return isMarketingRegionTool(key) ? key.slice(MARKETING_REGION_TOOL_PREFIX.length) : null;
}

export function isNotificationTool(key: string): boolean {
  return NOTIFICATION_TOOL_KEYS.includes(key) || isMarketingRegionTool(key);
}
