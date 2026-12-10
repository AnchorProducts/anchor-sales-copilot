"use client";

// Admin: no-order checkouts from the marketing aisle. Someone at a group QR code
// said the stock isn't for an order; nothing leaves the shelf until one admin
// approves. Every admin was notified; the first to decide wins, and the
// person's phone (which is waiting on this) updates by itself.

import { useCallback, useEffect, useState } from "react";
import { Card } from "@/app/components/ui/Card";
import Button from "@/app/components/ui/Button";
import { Textarea } from "@/app/components/ui/Field";

type Request = {
  id: string;
  status: "pending" | "approved" | "denied" | "cancelled";
  requested_name: string;
  requested_email: string;
  reason: string;
  lines: { item_name: string; quantity: number; size?: string }[];
  results: { item_name: string; quantity: number; ok: boolean; error?: string }[] | null;
  decided_by_name: string | null;
  decided_at: string | null;
  decision_note: string | null;
  created_at: string;
};

function when(s: string | null): string {
  if (!s) return "";
  return new Date(s).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function lineText(l: { item_name: string; quantity: number; size?: string }): string {
  const sized = l.size && !l.item_name.includes(`(${l.size})`) ? ` (${l.size})` : "";
  return `${l.quantity} × ${l.item_name}${sized}`;
}

const STATUS_STYLE: Record<Request["status"], string> = {
  pending: "bg-amber-100 text-amber-900",
  approved: "bg-green-100 text-green-800",
  denied: "bg-red-100 text-red-700",
  cancelled: "bg-black/5 text-black/55",
};

export default function AisleApprovalsPanel() {
  const [requests, setRequests] = useState<Request[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fetchList = useCallback(async (): Promise<{ list?: Request[]; error?: string }> => {
    try {
      const res = await fetch("/api/inventory/checkout-requests", { cache: "no-store" });
      const json = await res.json().catch(() => null);
      if (!res.ok) return { error: json?.error || "Couldn't load requests." };
      return { list: json?.requests || [] };
    } catch {
      return { error: "Couldn't reach the server." };
    }
  }, []);

  const apply = useCallback((r: { list?: Request[]; error?: string }) => {
    if (r.list) {
      setRequests(r.list);
      setError(null);
    } else setError(r.error || null);
  }, []);

  const reload = useCallback(async () => apply(await fetchList()), [apply, fetchList]);

  // Someone is standing at the shelf waiting on this, so keep it current.
  useEffect(() => {
    let alive = true;
    const tick = () => void fetchList().then((r) => alive && apply(r));
    tick();
    const t = setInterval(tick, 15000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [fetchList, apply]);

  if (requests === null) {
    return error ? (
      <Card className="border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</Card>
    ) : (
      <Card className="p-5 text-sm text-black/60">Loading…</Card>
    );
  }

  const pending = requests.filter((r) => r.status === "pending");
  const decided = requests.filter((r) => r.status !== "pending").slice(0, 30);

  return (
    <div className="space-y-6 pt-2">
      {error && <Card className="border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</Card>}

      <section className="space-y-3">
        <h2 className="text-base font-bold text-[var(--anchor-deep)]">Waiting for approval</h2>
        <p className="text-xs text-[var(--anchor-gray)]">
          Stock someone wants from the marketing aisle with no order behind it. Nothing has left the shelf. Approving
          takes it off inventory; one admin is enough.
        </p>
        {pending.length === 0 ? (
          <Card className="p-5 text-sm text-[var(--anchor-gray)]">Nothing waiting.</Card>
        ) : (
          pending.map((r) => <PendingCard key={r.id} request={r} onDecided={reload} />)
        )}
      </section>

      {decided.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-base font-bold text-[var(--anchor-deep)]">Recent</h2>
          {decided.map((r) => (
            <Card key={r.id} className="p-3 text-sm">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-semibold">{r.requested_name}</div>
                  <div className="text-xs text-[var(--anchor-gray)]">{r.lines.map(lineText).join(", ")}</div>
                </div>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize ${STATUS_STYLE[r.status]}`}>
                  {r.status}
                </span>
              </div>
              <div className="mt-1 text-xs text-[var(--anchor-gray)]">
                {r.status === "cancelled"
                  ? `Cancelled by ${r.requested_name}`
                  : `${r.decided_by_name || "An admin"}`}{" "}
                · {when(r.decided_at)}
                {r.decision_note ? ` · “${r.decision_note}”` : ""}
              </div>
              {r.results?.some((x) => !x.ok) && (
                <div className="mt-1 text-xs text-amber-800">
                  Not taken: {r.results.filter((x) => !x.ok).map((x) => `${x.item_name} (${x.error})`).join("; ")}
                </div>
              )}
            </Card>
          ))}
        </section>
      )}
    </div>
  );
}

function PendingCard({ request: r, onDecided }: { request: Request; onDecided: () => Promise<void> }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<"approve" | "deny" | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function decide(action: "approve" | "deny") {
    setBusy(action);
    setErr(null);
    try {
      const res = await fetch("/api/inventory/checkout-requests", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: r.id, action, note }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) setErr(json?.error || "Couldn't save that.");
      await onDecided(); // also picks up another admin's decision
    } catch {
      setErr("Couldn't reach the server.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card className="space-y-3 border-amber-200 p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="font-semibold text-[var(--anchor-deep)]">{r.requested_name}</div>
          <div className="truncate text-xs text-[var(--anchor-gray)]">{r.requested_email}</div>
        </div>
        <span className="shrink-0 text-xs text-[var(--anchor-gray)]">{when(r.created_at)}</span>
      </div>
      <ul className="list-disc pl-5 text-sm">
        {r.lines.map((l, i) => (
          <li key={i}>{lineText(l)}</li>
        ))}
      </ul>
      <div className="rounded-lg bg-[var(--surface-soft)] p-2.5 text-sm">
        <span className="text-xs font-semibold uppercase tracking-wide text-[var(--anchor-gray)]">What it&apos;s for</span>
        <p className="mt-0.5 whitespace-pre-wrap">{r.reason}</p>
      </div>
      <Textarea
        rows={2}
        value={note}
        maxLength={1000}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Note (optional). They see it on their phone."
        className="text-sm"
      />
      {err && <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>}
      <div className="flex gap-2">
        <Button onClick={() => decide("approve")} disabled={busy !== null}>
          {busy === "approve" ? "Approving…" : "Approve"}
        </Button>
        <Button variant="destructive" onClick={() => decide("deny")} disabled={busy !== null}>
          {busy === "deny" ? "Denying…" : "Deny"}
        </Button>
      </div>
    </Card>
  );
}
