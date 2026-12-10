"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Button from "@/app/components/ui/Button";
import { Card } from "@/app/components/ui/Card";
import { Alert } from "@/app/components/ui/Alert";
import Sheet from "@/app/components/ui/Sheet";
import { PhotoTray, usePhotoUploads } from "@/app/components/showcase/PhotoTray";
import { PhotoTile, ReviewNote } from "@/app/components/showcase/ShowcaseBadges";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { calendarFetch } from "@/lib/showcase/calendarClient";
import { formatRange, place, type CalendarEvent } from "@/lib/showcase/calendar";
import {
  NO_ACCESS,
  photoSummary,
  showcaseFetch,
  today,
  useRefetchOnFocus,
  type StopPhoto,
} from "@/lib/showcase/client";

/* ============================================================================
 * Photos from the mobile showcase, booking by booking.
 *
 * Stops are the calendar's job now — added, moved and removed there. This tab
 * is only for the pictures: pick a booking whose day has come, add photos,
 * remove ones that aren't live. Each photo goes to anchorp.com and waits for
 * marketing, exactly as before; the first photos on a booking file its stop on
 * the website behind the scenes (see /api/showcase-calendar/photos).
 * ==========================================================================*/

type Loaded = {
  bookings: CalendarEvent[];
  /** Website stop id → its photos. */
  photos: Map<string, StopPhoto[]>;
  error: string | null;
};

/** Every photo the caller can see, by website stop. Keepers get the whole
 *  schedule; anyone else the stops they filed. */
async function loadPhotos(supabase: ReturnType<typeof supabaseBrowser>) {
  type WithPhotos = { id: string; photos?: StopPhoto[] };
  const all = await showcaseFetch<{ stops?: WithPhotos[] }>(supabase, "/api/showcase/stops");
  const fromList = (list: WithPhotos[] | undefined) =>
    new Map((list ?? []).map((s) => [s.id, Array.isArray(s.photos) ? s.photos : []]));
  if (all.ok) return { ok: true as const, photos: fromList(all.data.stops) };
  if (all.status === 403) {
    const mine = await showcaseFetch<{ submissions?: WithPhotos[] }>(supabase, "/api/showcase/submit");
    if (mine.ok) return { ok: true as const, photos: fromList(mine.data.submissions) };
    return { ok: false as const, error: mine.error };
  }
  return { ok: false as const, error: all.status === 401 ? NO_ACCESS : all.error };
}

export default function ShowcasePhotos() {
  const supabase = useMemo(() => supabaseBrowser(), []);
  const [data, setData] = useState<Loaded | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

  const fetchAll = useCallback(async (): Promise<Loaded> => {
    const [cal, pics] = await Promise.all([
      calendarFetch<{ events: CalendarEvent[] }>("/api/showcase-calendar"),
      loadPhotos(supabase),
    ]);
    return {
      bookings: cal.ok ? cal.data.events.filter((e) => e.kind === "booking") : [],
      photos: pics.ok ? pics.photos : new Map(),
      error: !cal.ok ? cal.error : !pics.ok ? pics.error : null,
    };
  }, [supabase]);

  const reload = useCallback(async () => setData(await fetchAll()), [fetchAll]);

  useEffect(() => {
    let alive = true;
    void fetchAll().then((next) => alive && setData(next));
    return () => {
      alive = false;
    };
  }, [fetchAll]);

  // Marketing's decisions don't notify anyone; coming back is how you find out.
  useRefetchOnFocus(useCallback(() => void reload(), [reload]));

  if (!data) return <p className="py-8 text-center text-sm text-[var(--anchor-gray)]">Loading photos…</p>;

  const day = today();
  const photosOf = (b: CalendarEvent) => (b.site_stop_id ? data.photos.get(b.site_stop_id) ?? [] : []);
  // Photos are of things that happened: bookings that have started, newest first.
  const due = data.bookings.filter((b) => b.start_date <= day).sort((a, b) => b.start_date.localeCompare(a.start_date));
  const needing = due.filter((b) => !photosOf(b).some((p) => p.status !== "declined"));
  const open = due.find((b) => b.id === openId) ?? null;

  return (
    <div className="space-y-4">
      {flash && <Alert tone="success">{flash}</Alert>}
      {data.error && <Alert tone="error">{data.error}</Alert>}

      <Card className="p-4 text-sm text-[var(--anchor-gray)]">
        Add photos from a showcase booking. Marketing reviews each one before it&apos;s on anchorp.com. Stops are added
        and removed on the Calendar tab; a booking shows up here once its day comes.
      </Card>

      {due.length === 0 ? (
        <p className="py-6 text-center text-sm text-[var(--anchor-gray)]">No bookings have happened yet.</p>
      ) : (
        <>
          {needing.length > 0 && (
            <BookingList
              title="Needs photos"
              note="Nothing from these days yet."
              bookings={needing}
              photosOf={photosOf}
              onOpen={setOpenId}
            />
          )}
          <BookingList title="All bookings" bookings={due} photosOf={photosOf} onOpen={setOpenId} />
        </>
      )}

      {open && (
        <BookingPhotos
          key={open.id}
          booking={open}
          photos={photosOf(open)}
          onClose={() => setOpenId(null)}
          onChanged={reload}
          onSent={(text) => {
            setOpenId(null);
            setFlash(text);
            void reload();
          }}
        />
      )}
    </div>
  );
}

function BookingList({
  title,
  note,
  bookings,
  photosOf,
  onOpen,
}: {
  title: string;
  note?: string;
  bookings: CalendarEvent[];
  photosOf: (b: CalendarEvent) => StopPhoto[];
  onOpen: (id: string) => void;
}) {
  return (
    <section>
      <h2 className="px-1 text-sm font-semibold text-black">
        {title} <span className="font-normal text-[var(--anchor-gray)]">{bookings.length}</span>
      </h2>
      {note && <p className="px-1 text-xs text-[var(--anchor-gray)]">{note}</p>}
      <Card className="mt-2 divide-y divide-[var(--border-default)]">
        {bookings.map((b) => {
          const photos = photosOf(b);
          const cover = photos.find((p) => p.url)?.url ?? null;
          return (
            <button
              key={b.id}
              type="button"
              onClick={() => onOpen(b.id)}
              className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-[var(--mo-fill)]/50"
            >
              <span className="h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-[var(--surface-strong)]">
                {cover && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={cover} alt="" loading="lazy" className="h-full w-full object-cover" />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-semibold">{b.title}</span>
                <span className="block truncate text-[13px] text-[var(--anchor-gray)]">
                  {formatRange(b.start_date, b.end_date)}
                  {place(b) ? ` · ${place(b)}` : ""}
                </span>
                <span className="block text-[12px] text-[var(--anchor-gray)]">{photoSummary(photos)}</span>
              </span>
              <span className="shrink-0 text-[13px] font-semibold text-[var(--anchor-green)]">Photos ›</span>
            </button>
          );
        })}
      </Card>
    </section>
  );
}

function BookingPhotos({
  booking,
  photos,
  onClose,
  onChanged,
  onSent,
}: {
  booking: CalendarEvent;
  photos: StopPhoto[];
  onClose: () => void;
  onChanged: () => Promise<void>;
  onSent: (message: string) => void;
}) {
  const supabase = useMemo(() => supabaseBrowser(), []);
  const uploads = usePhotoUploads();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<StopPhoto | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);

  async function send() {
    setError(null);
    if (uploads.busy) return setError("Photos are still uploading — give them a moment.");
    if (uploads.failed) return setError("Some photos didn't upload. Try them again or remove them first.");
    if (!uploads.paths.length) return setError("Add at least one photo.");
    setSending(true);
    const res = await showcaseFetch(supabase, "/api/showcase-calendar/photos", {
      method: "POST",
      body: { eventId: booking.id, photoPaths: uploads.paths },
    });
    setSending(false);
    if (!res.ok) return setError(res.error); // the uploaded photos stay in the tray for a retry
    const n = uploads.paths.length;
    uploads.clear();
    onSent(`${n} photo${n === 1 ? "" : "s"} sent to marketing for review.`);
  }

  async function remove() {
    if (!removing) return;
    setRemoveBusy(true);
    setError(null);
    const res = await showcaseFetch(supabase, "/api/showcase/photos", { method: "DELETE", body: { id: removing.id } });
    // 404: already gone, which is what was asked for.
    if (!res.ok && res.status !== 404) setError(res.error);
    await onChanged();
    setRemoveBusy(false);
    setRemoving(null);
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={booking.title}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={sending}>
            Close
          </Button>
          <Button onClick={send} disabled={sending || uploads.busy || !uploads.paths.length}>
            {sending ? "Sending…" : uploads.paths.length ? `Send ${uploads.paths.length} photo${uploads.paths.length === 1 ? "" : "s"}` : "Send photos"}
          </Button>
        </div>
      }
    >
      <div className="space-y-4 pt-1">
        <p className="text-[13px] text-[var(--anchor-gray)]">
          {formatRange(booking.start_date, booking.end_date)}
          {place(booking) ? ` · ${place(booking)}` : ""}
        </p>

        {photos.length > 0 && (
          <div>
            <div className="text-[12px] font-semibold uppercase tracking-wide text-[var(--anchor-gray)]">
              {photoSummary(photos)}
            </div>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {photos.map((p) => (
                <div key={p.id} className="space-y-1">
                  <PhotoTile photo={p} />
                  {p.status !== "published" && (
                    <button
                      type="button"
                      onClick={() => setRemoving(p)}
                      className="text-[11px] font-semibold text-red-700 hover:underline"
                    >
                      Remove
                    </button>
                  )}
                  {p.reviewNote && <ReviewNote note={p.reviewNote} />}
                </div>
              ))}
            </div>
          </div>
        )}

        <PhotoTray uploads={uploads} hint="Each photo uploads as soon as you pick it. Live photos can only be changed by marketing." />

        {removing && (
          <Alert tone="neutral">
            Remove this photo{removing.status === "pending" ? " before marketing reviews it" : ""}?
            <div className="mt-2 flex gap-2">
              <Button variant="destructive" onClick={remove} disabled={removeBusy}>
                {removeBusy ? "Removing…" : "Remove"}
              </Button>
              <Button variant="ghost" onClick={() => setRemoving(null)} disabled={removeBusy}>
                Keep it
              </Button>
            </div>
          </Alert>
        )}
        {error && <Alert tone="error">{error}</Alert>}
      </div>
    </Sheet>
  );
}
