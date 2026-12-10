"use client";

import { useState } from "react";
import Button from "@/app/components/ui/Button";
import { Card } from "@/app/components/ui/Card";
import { Alert } from "@/app/components/ui/Alert";
import { Input, Textarea } from "@/app/components/ui/Field";
import { Segmented } from "@/app/components/ui/kit";
import { calendarFetch } from "@/lib/showcase/calendarClient";
import {
  MAX_NOTES,
  MAX_TITLE,
  addDays,
  daysBetween,
  formatRange,
  overlaps,
  place,
  requestTitle,
  type CalendarEvent,
  type RequestStatus,
  type ShowcaseRequest,
} from "@/lib/showcase/calendar";

/* ============================================================================
 * Every showcase request: internal ones from the app and external ones from
 * the anchorp.com form, side by side. Everyone internal sees the list; only
 * the keeper (canEdit) gets Approve / Decline. Approve picks the dates and
 * puts a booking on the calendar; decline needs a reason, which the requester
 * gets (a push, or an email for a website request).
 * ==========================================================================*/

const LABEL = "mb-1 block text-[13px] font-medium text-[var(--anchor-gray)]";

export default function RequestsPanel({
  requests,
  events,
  canEdit,
  onChanged,
}: {
  requests: ShowcaseRequest[];
  events: CalendarEvent[];
  canEdit: boolean;
  onChanged: (message: string) => void;
}) {
  const [filter, setFilter] = useState<RequestStatus>("pending");
  const [mineOnly, setMineOnly] = useState(false);
  const territoryCount = requests.filter((r) => r.in_territory).length;
  const scoped = mineOnly ? requests.filter((r) => r.in_territory) : requests;
  const shown = scoped.filter((r) => r.status === filter);
  const count = (s: RequestStatus) => scoped.filter((r) => r.status === s).length;

  return (
    <div className="space-y-4">
      {territoryCount > 0 && (
        <label className="flex items-center gap-2 text-[14px]">
          <input type="checkbox" checked={mineOnly} onChange={(e) => setMineOnly(e.target.checked)} />
          Only website requests in my territory ({territoryCount})
        </label>
      )}
      <Segmented
        full
        ariaLabel="Request status"
        value={filter}
        onChange={setFilter}
        options={[
          { value: "pending", label: `Pending (${count("pending")})` },
          { value: "approved", label: `Approved (${count("approved")})` },
          { value: "declined", label: `Declined (${count("declined")})` },
        ]}
      />
      {shown.length === 0 ? (
        <p className="py-8 text-center text-[14px] text-[var(--anchor-gray)]">
          {filter === "pending" ? "No requests waiting." : `Nothing ${filter} yet.`}
        </p>
      ) : (
        shown.map((r) => <RequestCard key={r.id} request={r} events={events} canEdit={canEdit} onChanged={onChanged} />)
      )}
    </div>
  );
}

export function SourceBadge({ source }: { source: ShowcaseRequest["source"] }) {
  return (
    <span className="inline-flex rounded-full bg-[var(--mo-fill)] px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--anchor-gray)]">
      {source === "external" ? "Website" : "Internal"}
    </span>
  );
}

export function RequestDetails({ r }: { r: ShowcaseRequest }) {
  const rows: [string, string | null][] = [
    ["Where", [place(r), r.zip].filter(Boolean).join(" ") || null],
    ["Preferred", r.preferred_date ? formatRange(r.preferred_date, r.preferred_date) : "No date given"],
    ["Alternate", r.alternate_date ? formatRange(r.alternate_date, r.alternate_date) : null],
    ["Company", r.company],
    ["Contact", [r.contact_name, r.contact_phone, r.contact_email].filter(Boolean).join(" · ") || null],
  ];
  return (
    <dl className="grid grid-cols-[5.5rem_1fr] gap-x-3 gap-y-1 text-[14px]">
      {rows
        .filter(([, v]) => v)
        .map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-[var(--anchor-gray)]">{k}</dt>
            <dd className="min-w-0 break-words">{v}</dd>
          </div>
        ))}
      {r.notes && (
        <div className="contents">
          <dt className="text-[var(--anchor-gray)]">Notes</dt>
          <dd className="min-w-0 whitespace-pre-wrap break-words">{r.notes}</dd>
        </div>
      )}
    </dl>
  );
}

function RequestCard({
  request: r,
  events,
  canEdit,
  onChanged,
}: {
  request: ShowcaseRequest;
  events: CalendarEvent[];
  canEdit: boolean;
  onChanged: (message: string) => void;
}) {
  const [mode, setMode] = useState<"idle" | "approve" | "decline">("idle");
  const [start, setStart] = useState(r.preferred_date ?? "");
  const [end, setEnd] = useState(r.preferred_date ?? "");
  const [title, setTitle] = useState(requestTitle(r));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const clashes =
    mode === "approve" && start && end && end >= start
      ? events.filter((e) => overlaps(e.start_date, e.end_date, start, end))
      : [];

  async function decide(action: "approve" | "decline") {
    setError(null);
    if (action === "approve") {
      if (!start) return setError("Pick the date for this booking.");
      if (end && end < start) return setError("The end date is before the start date.");
    } else if (!note.trim()) {
      return setError("Say why it's declined.");
    }
    setBusy(true);
    const res = await calendarFetch("/api/showcase-calendar/requests", {
      method: "PATCH",
      body:
        action === "approve"
          ? { id: r.id, action, start_date: start, end_date: end || start, title }
          : { id: r.id, action, note },
    });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    onChanged(action === "approve" ? `Approved. ${title} is on the calendar.` : "Declined.");
  }

  return (
    <Card className="space-y-3 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[16px] font-semibold leading-snug">{requestTitle(r)}</h3>
          <p className="text-[12px] text-[var(--anchor-gray)]">
            Received {new Date(r.created_at).toLocaleDateString()}
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <SourceBadge source={r.source} />
          {r.in_territory && (
            <span className="inline-flex rounded-full bg-[var(--anchor-mint)]/50 px-2 py-0.5 text-[11px] font-semibold text-[var(--anchor-deep)]">
              Your territory
            </span>
          )}
          {r.mine && <span className="text-[11px] font-semibold text-[var(--anchor-gray)]">Your request</span>}
        </div>
      </div>

      <RequestDetails r={r} />

      {r.status !== "pending" && r.decision_note && (
        <p className="text-[13px] text-[var(--anchor-gray)]">
          {r.status === "declined" ? "Reason" : "Note"}: {r.decision_note}
        </p>
      )}

      {canEdit && r.status === "pending" && mode === "idle" && (
        <div className="flex gap-2">
          <Button onClick={() => setMode("approve")}>Approve</Button>
          <Button variant="secondary" onClick={() => setMode("decline")}>
            Decline
          </Button>
        </div>
      )}

      {mode === "approve" && (
        <div className="space-y-3 rounded-xl bg-[var(--mo-fill)]/60 p-3">
          <label className="block">
            <span className={LABEL}>Title on the calendar</span>
            <Input value={title} maxLength={MAX_TITLE} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className={LABEL}>Start</span>
              <Input
                type="date"
                value={start}
                onChange={(e) => {
                  const next = e.target.value;
                  if (start && end && next && end >= start) setEnd(addDays(next, daysBetween(start, end)));
                  else setEnd(next);
                  setStart(next);
                }}
              />
            </label>
            <label className="block">
              <span className={LABEL}>End</span>
              <Input type="date" value={end} min={start || undefined} onChange={(e) => setEnd(e.target.value)} />
            </label>
          </div>
          {r.alternate_date && r.alternate_date !== start && (
            <button
              type="button"
              className="text-[13px] font-semibold text-[var(--anchor-green)]"
              onClick={() => {
                setStart(r.alternate_date!);
                setEnd(r.alternate_date!);
              }}
            >
              Use the alternate date ({formatRange(r.alternate_date, r.alternate_date)})
            </button>
          )}
          {clashes.length > 0 && (
            <Alert tone={clashes.some((c) => c.kind === "blockout") ? "error" : "neutral"}>
              Already on the calendar then:{" "}
              {clashes
                .map((c) => `${c.kind === "blockout" ? "blocked out, " : ""}${c.title} (${formatRange(c.start_date, c.end_date)})`)
                .join("; ")}
              .
            </Alert>
          )}
          <div className="flex gap-2">
            <Button onClick={() => decide("approve")} disabled={busy}>
              {busy ? "Adding…" : "Approve and add to calendar"}
            </Button>
            <Button variant="ghost" onClick={() => setMode("idle")} disabled={busy}>
              Cancel
            </Button>
          </div>
        </div>
      )}

      {mode === "decline" && (
        <div className="space-y-3 rounded-xl bg-[var(--mo-fill)]/60 p-3">
          <label className="block">
            <span className={LABEL}>
              Reason (required.{" "}
              {r.source === "external"
                ? "It's emailed to the customer, so write it for them"
                : "The requester sees it"}
              )
            </span>
            <Textarea rows={2} value={note} maxLength={MAX_NOTES} onChange={(e) => setNote(e.target.value)} />
          </label>
          <div className="flex gap-2">
            <Button variant="destructive" onClick={() => decide("decline")} disabled={busy || !note.trim()}>
              {busy ? "Declining…" : "Decline"}
            </Button>
            <Button variant="ghost" onClick={() => setMode("idle")} disabled={busy}>
              Cancel
            </Button>
          </div>
        </div>
      )}

      {error && <Alert tone="error">{error}</Alert>}
    </Card>
  );
}
