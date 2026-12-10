"use client";

// The step after Take on a group QR code (whole aisle, or a category): match the
// stock to the marketing order it's for, or ask an admin to approve a checkout
// with no order. Then, for the no-order path, the wait for that admin.
//
// Public page, no login: everything goes through the aisle token.

import { useCallback, useEffect, useState } from "react";
import { Card } from "@/app/components/ui/Card";
import Button from "@/app/components/ui/Button";
import { Textarea } from "@/app/components/ui/Field";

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

function fmtDay(s: string | null): string {
  if (!s) return "";
  const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T12:00:00`) : new Date(s);
  return Number.isNaN(d.getTime()) ? s : d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function OrderPicker({
  token,
  summary,
  busy,
  error,
  onClose,
  onPickOrder,
  onAskApproval,
}: {
  token: string;
  /** "4 units · 2 items" — what they're about to take. */
  summary: string;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onPickOrder: (order: AisleOrder) => void;
  onAskApproval: (reason: string) => void;
}) {
  const [orders, setOrders] = useState<AisleOrder[] | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [reason, setReason] = useState("");

  useEffect(() => {
    let alive = true;
    void fetch(`/api/public/grab/orders?token=${encodeURIComponent(token)}`, { cache: "no-store" })
      .then(async (res) => {
        const json = await res.json().catch(() => null);
        if (!alive) return;
        if (!res.ok) setLoadErr(json?.error || "Couldn't load open orders.");
        else setOrders(json?.orders || []);
      })
      .catch(() => alive && setLoadErr("Couldn't reach the server. Check your connection and try again."));
    return () => {
      alive = false;
    };
  }, [token]);

  const order = orders?.find((o) => o.id === chosen) || null;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[var(--surface-soft,#f6f7f5)]" role="dialog" aria-modal="true">
      <div className="border-b border-black/10 bg-white px-4 py-3">
        <div className="mx-auto flex max-w-md items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-[var(--anchor-deep,#0f2e2a)]">Which order are you fulfilling?</h2>
            <p className="text-xs text-[var(--anchor-gray,#5b6b66)]">Taking {summary}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="shrink-0 text-sm font-semibold text-[var(--anchor-gray,#5b6b66)] underline"
          >
            Back
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-4">
        <div className="mx-auto max-w-md space-y-2">
          {loadErr ? (
            <Card className="border-red-200 bg-red-50 p-4 text-sm text-red-700">{loadErr}</Card>
          ) : orders === null ? (
            <Card className="p-5 text-sm text-black/60">Loading open orders…</Card>
          ) : orders.length === 0 ? (
            <Card className="p-5 text-sm text-[var(--anchor-gray,#5b6b66)]">
              No marketing orders are open right now.
            </Card>
          ) : (
            orders.map((o) => {
              const on = chosen === o.id;
              return (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => setChosen(on ? null : o.id)}
                  aria-pressed={on}
                  className={`block w-full rounded-xl border bg-white p-3 text-left text-sm transition ${
                    on ? "border-[var(--anchor-green,#1f8a4c)] ring-2 ring-[var(--anchor-green,#1f8a4c)]" : "border-black/10"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-semibold text-[var(--anchor-deep,#0f2e2a)]">
                      {o.requester}
                      {o.company ? <span className="font-normal text-black/55"> · {o.company}</span> : null}
                    </span>
                    <span className="shrink-0 font-mono text-[11px] text-black/45">#{o.short_id}</span>
                  </div>
                  {o.categories && <div className="mt-0.5 text-xs text-[var(--anchor-gray,#5b6b66)]">{o.categories}</div>}
                  {o.items && <div className="mt-1 line-clamp-2 text-xs text-black/70">{o.items}</div>}
                  <div className="mt-1 text-[11px] text-black/45">
                    Ordered {fmtDay(o.created_at)}
                    {o.needed_by ? ` · needed by ${fmtDay(o.needed_by)}` : ""}
                  </div>
                </button>
              );
            })
          )}

          {/* The way out when it isn't for an order: an admin has to say yes. */}
          <Card className={`mt-4 p-3 ${chosen === "none" ? "ring-2 ring-amber-500" : ""}`}>
            <button
              type="button"
              onClick={() => setChosen(chosen === "none" ? null : "none")}
              aria-pressed={chosen === "none"}
              className="block w-full text-left"
            >
              <div className="text-sm font-semibold text-[var(--anchor-deep,#0f2e2a)]">
                No order? Get your checkout approved
              </div>
              <div className="mt-0.5 text-xs text-[var(--anchor-gray,#5b6b66)]">
                An admin has to approve it before you take anything. Every admin is notified; one yes is enough.
              </div>
            </button>
            {chosen === "none" && (
              <label className="mt-3 block text-sm">
                <span className="font-medium">What&apos;s it for?</span>
                <Textarea
                  rows={3}
                  value={reason}
                  maxLength={1000}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g. Samples for a customer lunch-and-learn tomorrow"
                  className="mt-1"
                />
              </label>
            )}
          </Card>
        </div>
      </div>

      <div className="border-t border-black/10 bg-white/95 p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
        <div className="mx-auto max-w-md">
          {error && (
            <div role="alert" className="mb-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </div>
          )}
          {chosen === "none" ? (
            <Button className="w-full" disabled={busy || !reason.trim()} onClick={() => onAskApproval(reason.trim())}>
              {busy ? "Sending…" : "Ask an admin to approve"}
            </Button>
          ) : (
            <Button className="w-full" disabled={busy || !order} onClick={() => order && onPickOrder(order)}>
              {busy ? "Recording…" : order ? `Take for ${order.requester}'s order` : "Pick an order"}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

export type PendingCheckout = { id: string; poll: string };

type CheckoutView = {
  status: "pending" | "approved" | "denied" | "cancelled";
  lines: { item_name: string; quantity: number; size?: string }[];
  results: { item_name: string; quantity: number; ok: boolean; error?: string }[] | null;
  decided_by_name: string | null;
  decision_note: string | null;
};

/** Waiting for an admin. Polls every few seconds; the phone stays on this. */
export function ApprovalWait({
  token,
  pending,
  onFinished,
}: {
  token: string;
  pending: PendingCheckout;
  /** The person is done with this request (took the items, or gave up). */
  onFinished: () => void;
}) {
  const [view, setView] = useState<CheckoutView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const poll = useCallback(async () => {
    try {
      const res = await fetch(
        `/api/public/grab/checkout?token=${encodeURIComponent(token)}&id=${encodeURIComponent(pending.id)}&poll=${encodeURIComponent(pending.poll)}`,
        { cache: "no-store" }
      );
      const json = await res.json().catch(() => null);
      if (res.status === 404) {
        setError(json?.error || "That request is no longer there.");
        return;
      }
      if (res.ok && json?.request) {
        setView(json.request as CheckoutView);
        setError(null);
      }
    } catch {
      /* offline for a moment — the next poll tries again */
    }
  }, [token, pending]);

  useEffect(() => {
    let alive = true;
    const tick = () => alive && void poll();
    tick();
    const t = setInterval(tick, 4000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [poll]);

  async function cancel() {
    setCancelling(true);
    const res = await fetch("/api/public/grab/checkout", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, id: pending.id, poll: pending.poll }),
    }).catch(() => null);
    setCancelling(false);
    if (res?.ok) onFinished();
    else void poll(); // decided in the meantime — show that instead
  }

  const what = (view?.lines || []).map((l) => `${l.quantity} × ${l.item_name}`).join(", ");

  if (error) {
    return (
      <Card className="mb-4 border-red-200 bg-red-50 p-4 text-sm text-red-700">
        {error}
        <Button variant="secondary" className="mt-3 w-full" onClick={onFinished}>
          Start over
        </Button>
      </Card>
    );
  }

  if (!view || view.status === "pending") {
    return (
      <Card className="mb-4 border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
        <div className="flex items-center gap-2 font-semibold">
          <span className="inline-block h-2.5 w-2.5 animate-pulse rounded-full bg-amber-500" />
          Waiting for an admin to approve
        </div>
        <p className="mt-1">
          Don&apos;t take anything yet. Every admin has been notified, and this updates by itself the moment one of them
          answers.
        </p>
        {what && <p className="mt-2 text-xs text-amber-800">Asked for: {what}</p>}
        <Button variant="secondary" className="mt-3 w-full" disabled={cancelling} onClick={cancel}>
          {cancelling ? "Cancelling…" : "Cancel request"}
        </Button>
      </Card>
    );
  }

  if (view.status === "approved") {
    const ok = (view.results || []).filter((r) => r.ok);
    const failed = (view.results || []).filter((r) => !r.ok);
    return (
      <Card className="mb-4 border-green-200 bg-green-50 p-4 text-sm text-green-800">
        <div className="font-semibold">Approved{view.decided_by_name ? ` by ${view.decided_by_name}` : ""} — take your items.</div>
        {ok.length > 0 && <p className="mt-1">Recorded: {ok.map((r) => `${r.quantity} × ${r.item_name}`).join(", ")}.</p>}
        {failed.length > 0 && (
          <p className="mt-1 text-amber-800">
            Not available any more, so don&apos;t take: {failed.map((r) => `${r.item_name} (${r.error})`).join("; ")}.
          </p>
        )}
        {view.decision_note && <p className="mt-1">Note: {view.decision_note}</p>}
        <Button className="mt-3 w-full" onClick={onFinished}>
          Done
        </Button>
      </Card>
    );
  }

  return (
    <Card className="mb-4 border-red-200 bg-red-50 p-4 text-sm text-red-700">
      <div className="font-semibold">
        {view.status === "cancelled" ? "Request cancelled." : `Not approved${view.decided_by_name ? ` by ${view.decided_by_name}` : ""}.`}
      </div>
      {view.status === "denied" && <p className="mt-1">Please leave the items on the shelf.</p>}
      {view.decision_note && <p className="mt-1">Reason: {view.decision_note}</p>}
      <Button variant="secondary" className="mt-3 w-full" onClick={onFinished}>
        Done
      </Button>
    </Card>
  );
}
