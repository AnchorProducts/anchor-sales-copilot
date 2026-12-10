"use client";

// What came off the marketing-aisle shelf for one order: group-QR pickups the
// person matched to it. Shown when the order is shipped or fulfilled, in place
// of the old "Inventory used" picker — the stock is already off the count.

import { useEffect, useState } from "react";

type Pickup = {
  item_name: string;
  quantity: number;
  quantity_returned: number;
  by: string;
  email: string;
  at: string;
};

export default function AislePickups({ orderId }: { orderId: string }) {
  const [pickups, setPickups] = useState<Pickup[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    void fetch(`/api/marketing-orders/aisle-pickups?order=${encodeURIComponent(orderId)}`, { cache: "no-store" })
      .then(async (res) => {
        const json = await res.json().catch(() => null);
        if (!alive) return;
        if (res.ok) setPickups(json?.pickups || []);
        else setFailed(true);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [orderId]);

  return (
    <div className="mt-3 rounded-lg border border-[var(--border-default)] bg-white p-2.5">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--anchor-gray)]">
        Pulled from the marketing aisle
      </div>
      {failed ? (
        <p className="mt-1 text-[11px] text-[var(--anchor-gray)]">Couldn&apos;t load the pickups for this order.</p>
      ) : pickups === null ? (
        <p className="mt-1 text-[11px] text-[var(--anchor-gray)]">Loading…</p>
      ) : pickups.length === 0 ? (
        <p className="mt-1 text-[11px] text-amber-800">
          Nothing has been pulled for this order yet. Stock comes off when someone scans a marketing-aisle QR code and
          picks this order.
        </p>
      ) : (
        <ul className="mt-1 space-y-0.5 text-xs text-[var(--anchor-deep)]">
          {pickups.map((p, i) => (
            <li key={i}>
              <span className="font-semibold">
                {p.quantity} × {p.item_name}
              </span>
              {p.quantity_returned > 0 ? ` (${p.quantity_returned} returned)` : ""}
              <span className="text-[var(--anchor-gray)]">
                {" "}
                · {p.by || p.email} ·{" "}
                {new Date(p.at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
