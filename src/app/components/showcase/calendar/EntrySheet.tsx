"use client";

import { useState } from "react";
import Sheet from "@/app/components/ui/Sheet";
import Button from "@/app/components/ui/Button";
import { Alert } from "@/app/components/ui/Alert";
import { Input, Textarea } from "@/app/components/ui/Field";
import { Segmented } from "@/app/components/ui/kit";
import { calendarFetch } from "@/lib/showcase/calendarClient";
import {
  MAX_FIELD,
  MAX_NOTES,
  MAX_TITLE,
  addDays,
  daysBetween,
  formatRange,
  overlaps,
  place,
  type CalendarEvent,
  type CalendarKind,
} from "@/lib/showcase/calendar";

/* ============================================================================
 * Add, edit, move or delete one calendar entry, or just read it.
 *
 * Moving a booking is changing its dates here (on a phone) or dragging it to
 * another day on the grid (on a computer). Both end in the same PATCH.
 * ==========================================================================*/

export type EntryDraft =
  | { mode: "new"; kind: CalendarKind; start: string }
  | { mode: "edit"; event: CalendarEvent };

const LABEL = "mb-1 block text-[13px] font-medium text-[var(--anchor-gray)]";

export default function EntrySheet({
  draft,
  canEdit,
  events,
  onClose,
  onSaved,
}: {
  draft: EntryDraft | null;
  canEdit: boolean;
  /** Everything loaded, to point out other bookings on the same days. */
  events: CalendarEvent[];
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  if (!draft) return null;
  const key = draft.mode === "edit" ? draft.event.id + draft.event.updated_at : `new-${draft.kind}-${draft.start}`;
  return (
    <Body key={key} draft={draft} canEdit={canEdit} events={events} onClose={onClose} onSaved={onSaved} />
  );
}

function Body({
  draft,
  canEdit,
  events,
  onClose,
  onSaved,
}: {
  draft: EntryDraft;
  canEdit: boolean;
  events: CalendarEvent[];
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const existing = draft.mode === "edit" ? draft.event : null;
  const [kind, setKind] = useState<CalendarKind>(existing?.kind ?? (draft.mode === "new" ? draft.kind : "booking"));
  const [title, setTitle] = useState(existing?.title ?? "");
  const [start, setStart] = useState(existing?.start_date ?? (draft.mode === "new" ? draft.start : ""));
  const [end, setEnd] = useState(existing?.end_date ?? (draft.mode === "new" ? draft.start : ""));
  const [city, setCity] = useState(existing?.city ?? "");
  const [state, setState] = useState(existing?.state ?? "");
  const [notes, setNotes] = useState(existing?.notes ?? "");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const fromRequest = Boolean(existing?.request_id);
  const readOnly = !canEdit;

  const clashes =
    start && end && end >= start
      ? events.filter((e) => e.id !== existing?.id && overlaps(e.start_date, e.end_date, start, end))
      : [];
  const blockouts = clashes.filter((e) => e.kind === "blockout");
  const bookings = clashes.filter((e) => e.kind === "booking");

  async function save() {
    setError(null);
    if (!title.trim()) return setError(kind === "blockout" ? "Say why these dates are blocked." : "Give the booking a title.");
    if (!start || !end) return setError("Pick a start and end date.");
    if (end < start) return setError("The end date is before the start date.");
    setBusy(true);
    const body = { kind, title, start_date: start, end_date: end, city, state, notes };
    const res = existing
      ? await calendarFetch("/api/showcase-calendar", { method: "PATCH", body: { id: existing.id, ...body } })
      : await calendarFetch("/api/showcase-calendar", { method: "POST", body });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    onSaved(existing ? "Saved." : kind === "blockout" ? "Dates blocked out." : "Booking added.");
  }

  async function remove() {
    if (!existing) return;
    setBusy(true);
    setError(null);
    const res = await calendarFetch<{ reopenedRequest?: boolean }>("/api/showcase-calendar", {
      method: "DELETE",
      body: { id: existing.id },
    });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    onSaved(res.data.reopenedRequest ? "Deleted. Its request is back in Pending." : "Deleted.");
  }

  if (readOnly && existing) {
    return (
      <Sheet open onClose={onClose} title={existing.title}>
        <div className="space-y-3 pt-1 text-[15px]">
          <KindBadge kind={existing.kind} />
          <p className="font-medium">{formatRange(existing.start_date, existing.end_date)}</p>
          {place(existing) && <p className="text-[var(--anchor-gray)]">{place(existing)}</p>}
          {existing.notes && <p className="whitespace-pre-wrap">{existing.notes}</p>}
        </div>
      </Sheet>
    );
  }

  const heading = existing
    ? existing.kind === "blockout"
      ? "Edit blockout"
      : "Edit booking"
    : kind === "blockout"
    ? "Block out dates"
    : "Add a booking";

  return (
    <Sheet
      open
      onClose={onClose}
      title={heading}
      footer={
        <div className="flex items-center justify-between gap-2">
          {existing ? (
            confirmDelete ? (
              <Button variant="destructive" onClick={remove} disabled={busy}>
                Delete for good
              </Button>
            ) : (
              <Button variant="ghost" onClick={() => setConfirmDelete(true)} disabled={busy}>
                Delete
              </Button>
            )
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button variant="secondary" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={save} disabled={busy}>
              {busy ? "Saving…" : "Save"}
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-4 pt-1">
        {!fromRequest && (
          <Segmented
            full
            ariaLabel="Entry type"
            value={kind}
            onChange={setKind}
            options={[
              { value: "booking", label: "Booking" },
              { value: "blockout", label: "Blockout" },
            ]}
          />
        )}
        {fromRequest && (
          <p className="text-[13px] text-[var(--anchor-gray)]">
            Booked from a request. Deleting it puts the request back in Pending.
          </p>
        )}

        <label className="block">
          <span className={LABEL}>{kind === "blockout" ? "Reason" : "Title"}</span>
          <Input
            value={title}
            maxLength={MAX_TITLE}
            placeholder={kind === "blockout" ? "Truck in for service" : "ABC Supply open house"}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className={LABEL}>Start</span>
            <Input
              type="date"
              value={start}
              onChange={(e) => {
                const next = e.target.value;
                // Moving the start keeps the length, the way dragging does.
                if (start && end && next && end >= start) setEnd(addDays(next, daysBetween(start, end)));
                else if (!end || end < next) setEnd(next);
                setStart(next);
              }}
            />
          </label>
          <label className="block">
            <span className={LABEL}>End</span>
            <Input type="date" value={end} min={start || undefined} onChange={(e) => setEnd(e.target.value)} />
          </label>
        </div>

        {kind === "booking" && (
          <div className="grid grid-cols-[1fr_6rem] gap-3">
            <label className="block">
              <span className={LABEL}>City</span>
              <Input value={city} maxLength={MAX_FIELD} onChange={(e) => setCity(e.target.value)} />
            </label>
            <label className="block">
              <span className={LABEL}>State</span>
              <Input value={state} maxLength={MAX_FIELD} onChange={(e) => setState(e.target.value)} />
            </label>
          </div>
        )}

        <label className="block">
          <span className={LABEL}>Notes</span>
          <Textarea rows={3} value={notes} maxLength={MAX_NOTES} onChange={(e) => setNotes(e.target.value)} />
        </label>

        {kind === "booking" && blockouts.length > 0 && (
          <Alert tone="error">
            {blockouts.map((b) => `${formatRange(b.start_date, b.end_date)} is blocked out (${b.title}).`).join(" ")}{" "}
            Move or remove the blockout first.
          </Alert>
        )}
        {bookings.length > 0 && (
          <Alert tone="neutral">
            Also booked on these days: {bookings.map((b) => `${b.title} (${formatRange(b.start_date, b.end_date)})`).join(", ")}.
          </Alert>
        )}
        {error && <Alert tone="error">{error}</Alert>}
      </div>
    </Sheet>
  );
}

export function KindBadge({ kind }: { kind: CalendarKind }) {
  return kind === "blockout" ? (
    <span className="inline-flex rounded-full bg-[var(--mo-fill)] px-2.5 py-0.5 text-[12px] font-semibold text-[var(--anchor-gray)]">
      Blocked out
    </span>
  ) : (
    <span className="inline-flex rounded-full bg-[var(--anchor-green)]/12 px-2.5 py-0.5 text-[12px] font-semibold text-[var(--anchor-green)]">
      Booked
    </span>
  );
}
