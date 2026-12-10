import "server-only";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import {
  clean,
  consumeStock,
  kitPools,
  adjustPoolStock,
  isMissingKitColumn,
  type KitPools,
  type PackagingPools,
} from "@/lib/inventory/server";
import {
  isPackagingKit,
  itemSizes,
  findSize,
  takeFromSizes,
  normalizeComponents,
  PACKAGING_ROLES,
  type PackagingRole,
} from "@/lib/inventory";

/* ============================================================================
 * Taking stock off the marketing-aisle shelf, shared by the public pickup route
 * (an order, or a per-item QR) and the admin approval of a no-order checkout.
 * Every take is logged to marketing_item_grabs, with the order or the approved
 * checkout request it belongs to.
 * ==========================================================================*/

export const MAX_GRAB_QTY = 10_000; // sanity ceiling; real cap is the item's stock

/** What a take belongs to. At most one is set. */
export type GrabLink = { order_id?: string | null; checkout_request_id?: string | null };

// Normalize the requested lines into [{ item_id, quantity, kit, components }].
// Accepts a cart (`items: [...]`) or the legacy single-item shape (`item_id` +
// `quantity`). Component choices arrive as `components: ["pizza_box", …]`; the
// pre-kit booleans still work, with `pizza_box: true` meaning the whole kit —
// which is what "give me a pizza box" meant before the pieces were split out.
//
// `kit` is only consulted when the item itself has no kit set; an item that
// knows its own series always wins, so nobody can spend the wrong count by
// posting a different one.
// `size`: for swag that comes in sizes, which one ("" otherwise). The same item
// in two sizes is two lines.
export type Line = { item_id: string; quantity: number; kit: string | null; components: PackagingRole[]; size: string };

function lineComponents(o: Record<string, unknown>): PackagingRole[] {
  if (Array.isArray(o.components)) return normalizeComponents(o.components);
  const legacy: PackagingRole[] = [];
  if (o.pizza_box === true || o.pizza_box === "true") legacy.push(...PACKAGING_ROLES);
  if (o.plastic_overlay === true || o.plastic_overlay === "true") legacy.push("overlay");
  return normalizeComponents(legacy);
}

export function parseLines(body: Record<string, unknown>): Line[] {
  const raw = Array.isArray(body.items) ? (body.items as unknown[]) : [body];
  const lines: Line[] = [];
  for (const r of raw) {
    const o = (r || {}) as Record<string, unknown>;
    const id = clean(o.item_id);
    const qty = Math.floor(Number(o.quantity));
    if (!id) continue;
    if (!Number.isFinite(qty) || qty <= 0) continue;
    const components = lineComponents(o);
    const kit = isPackagingKit(clean(o.kit)) ? clean(o.kit) : null;
    const size = clean(o.size).slice(0, 20);
    // Collapse duplicate lines for the same item and size (a chosen piece stays chosen).
    const existing = lines.find((l) => l.item_id === id && l.size.toLowerCase() === size.toLowerCase());
    if (existing) {
      existing.quantity += qty;
      existing.components = normalizeComponents([...existing.components, ...components]);
      existing.kit = existing.kit || kit;
    } else {
      lines.push({ item_id: id, quantity: qty, kit, components, size });
    }
  }
  return lines;
}

// Which kit pieces this item may draw: the full kit when it's offered with a
// pizza box, the overlay alone when it's only offered an overlay — and never a
// piece that series doesn't stock as an item. A request for a piece the item
// doesn't offer is dropped rather than trusted.
function allowedComponents(
  item: { pizza_box?: boolean; plastic_overlay?: boolean },
  forKit: KitPools
): PackagingRole[] {
  const configured = PACKAGING_ROLES.filter((k) => forKit[k]);
  if (item.pizza_box) return configured;
  if (item.plastic_overlay) return configured.filter((k) => k === "overlay");
  return [];
}

export type GrabResult =
  | {
      ok: true;
      item_id: string;
      item_name: string;
      quantity: number;
      remaining: number;
      kit: string | null;
      components: PackagingRole[];
    }
  | { ok: false; item_id: string; item_name: string; quantity: number; error: string };

// Decrement one item with optimistic-concurrency retries; log the pickup and
// draw down each kit piece the person asked for.
export async function grabOne(
  line: Line,
  who: { name: string; email: string; ip: string },
  pools: PackagingPools,
  link: GrabLink = {}
): Promise<GrabResult> {
  if (line.quantity > MAX_GRAB_QTY) {
    return { ok: false, item_id: line.item_id, item_name: "", quantity: line.quantity, error: "Quantity too large." };
  }

  let itemName = "";
  for (let attempt = 0; attempt < 4; attempt++) {
    const readItem = (cols: string) =>
      supabaseAdmin.from("marketing_inventory_items").select(cols).eq("id", line.item_id).maybeSingle();
    let { data: item, error: itemErr } = await readItem(
      "id,name,category,quantity_available,pizza_box,plastic_overlay,packaging_kit,sizes"
    );
    if (itemErr && /sizes/.test(itemErr.message || "")) {
      ({ data: item, error: itemErr } = await readItem(
        "id,name,category,quantity_available,pizza_box,plastic_overlay,packaging_kit"
      ));
    }
    if (isMissingKitColumn(itemErr)) {
      ({ data: item } = await readItem("id,name,quantity_available,pizza_box,plastic_overlay"));
    }
    if (!item) {
      return { ok: false, item_id: line.item_id, item_name: "", quantity: line.quantity, error: "No longer exists." };
    }
    itemName = clean((item as any).name);
    const available = (item as any).quantity_available as number;
    // Sized swag: the size has to be one of the item's, and that size's count
    // is what caps the pickup.
    const sizes = itemSizes(item as any);
    const size = sizes.length ? findSize(sizes, line.size) : null;
    if (sizes.length && !size) {
      return { ok: false, item_id: line.item_id, item_name: itemName, quantity: line.quantity, error: "Pick a size." };
    }
    if (size) itemName = `${itemName} (${size.label})`;
    if (size && line.quantity > size.quantity) {
      return {
        ok: false,
        item_id: line.item_id,
        item_name: itemName,
        quantity: line.quantity,
        error: size.quantity > 0 ? `Only ${size.quantity} left in ${size.label}.` : `${size.label} is out of stock.`,
      };
    }
    if (line.quantity > available) {
      return {
        ok: false,
        item_id: line.item_id,
        item_name: itemName,
        quantity: line.quantity,
        error: available > 0 ? `Only ${available} left.` : "Out of stock.",
      };
    }

    const moved = await consumeStock(
      line.item_id,
      line.quantity,
      available,
      size ? takeFromSizes(sizes, line.quantity, { [size.label]: line.quantity }) : undefined
    );
    if (moved.ok) {
      // The item's own series is authoritative; the request's kit only fills in
      // for an item nobody has assigned one to yet.
      const kit = clean((item as any).packaging_kit) || line.kit;
      const forKit = kitPools(pools, kit);
      const components = normalizeComponents(line.components, allowedComponents(item as any, forKit));

      const logRow = {
        item_id: line.item_id,
        item_name: itemName,
        grabbed_by_name: who.name,
        grabbed_by_email: who.email,
        quantity: line.quantity,
        components,
        packaging_kit: components.length ? kit : null,
        // Kept in step with `components` so the pre-kit reading of the log —
        // "did a box / an overlay go with this?" — still answers correctly.
        pizza_box: components.includes("pizza_box"),
        plastic_overlay: components.includes("overlay"),
        ip: who.ip,
        ...(size ? { size: size.label } : {}),
        ...(link.order_id ? { order_id: link.order_id } : {}),
        ...(link.checkout_request_id ? { checkout_request_id: link.checkout_request_id } : {}),
      };
      let { error: logErr } = await supabaseAdmin.from("marketing_item_grabs").insert(logRow);
      // Before 20261210_000002 there's no order / request column. Stock has
      // moved, so keep the record without the link rather than lose it.
      if (logErr && /order_id|checkout_request_id/.test(logErr.message || "")) {
        delete (logRow as Record<string, unknown>).order_id;
        delete (logRow as Record<string, unknown>).checkout_request_id;
        ({ error: logErr } = await supabaseAdmin.from("marketing_item_grabs").insert(logRow));
      }
      // The size is in item_name too, so before 20261103_000001 drop the column
      // and keep the record.
      if (logErr && /size/.test(logErr.message || "") && "size" in logRow) {
        const { size: _s, ...rest } = logRow as typeof logRow & { size?: string };
        ({ error: logErr } = await supabaseAdmin.from("marketing_item_grabs").insert(rest));
      }
      // Stock has already moved, so the pickup MUST be logged. Pre-migration,
      // log it without the kit columns rather than lose the record.
      if (isMissingKitColumn(logErr)) {
        const { components: _c, packaging_kit: _k, ...legacy } = logRow;
        await supabaseAdmin.from("marketing_item_grabs").insert(legacy);
      }

      for (const key of components) await adjustPoolStock(forKit[key]?.id, -line.quantity);

      return {
        ok: true,
        item_id: line.item_id,
        item_name: itemName,
        quantity: line.quantity,
        remaining: moved.available,
        kit: components.length ? kit : null,
        components,
      };
    }
    // conflict → retry with a fresh read
  }
  return { ok: false, item_id: line.item_id, item_name: itemName, quantity: line.quantity, error: "Stock changed — retry." };
}

