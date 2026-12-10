"use client";

import { useCallback, useEffect, useMemo, useState, type DragEvent, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Card } from "@/app/components/ui/Card";
import { Alert, Toast } from "@/app/components/ui/Alert";
import { Pill, SectionTitle, Segmented, Icon } from "@/app/components/ui/kit";
import Sheet from "@/app/components/ui/Sheet";
import { cn } from "@/app/components/ui/cn";
import EntrySheet, { KindBadge, type EntryDraft } from "@/app/components/showcase/calendar/EntrySheet";
import RequestsPanel from "@/app/components/showcase/calendar/RequestsPanel";
import RequestForm from "@/app/components/showcase/calendar/RequestForm";
import { calendarFetch } from "@/lib/showcase/calendarClient";
import { today, useRefetchOnFocus } from "@/lib/showcase/client";
import {
  addDays,
  coversDay,
  daysBetween,
  formatRange,
  monthGrid,
  monthLabel,
  place,
  type CalendarEvent,
  type ShowcaseRequest,
} from "@/lib/showcase/calendar";

/* ============================================================================
 * The mobile showcase calendar.
 *
 * Everyone internal sees the month grid and what's coming up. The keeper
 * (whoever is assigned to Mobile Showcase, admins included only if assigned) also gets:
 *   - tap a day → add a booking or block the day out
 *   - tap an entry → change it, move it, delete it
 *   - drag an entry to another day (computer) → moves it, keeping its length
 *   - Requests tab → approve (books it) or decline
 * Everyone else gets a Request tab instead, to ask for the truck.
 *
 * The server decides who is the keeper (`canEdit` on every response); this page
 * only draws what it's told.
 * ==========================================================================*/

type Tab = "calendar" | "requests" | "photos";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const PER_CELL = 3;

export default function ShowcaseCalendar({ photos }: { photos?: ReactNode }) {
  const router = useRouter();
  const params = useSearchParams();
  // `photos` is the photo half of the page, for the people on the Mobile
  // Showcase list: a third tab here rather than a second tab bar above this one.
  const asked = params.get("tab");
  const tab: Tab = asked === "requests" ? "requests" : asked === "photos" && photos ? "photos" : "calendar";
  const setTab = (t: Tab) => router.replace(t === "calendar" ? "?" : `?tab=${t}`, { scroll: false });

  const todayYmd = today();
  const [cursor, setCursor] = useState(() => {
    const [y, m] = todayYmd.split("-").map(Number);
    return { year: y, month0: m - 1 };
  });

  const [events, setEvents] = useState<CalendarEvent[] | null>(null);
  const [requests, setRequests] = useState<ShowcaseRequest[]>([]);
  const [canEdit, setCanEdit] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

  const [draft, setDraft] = useState<EntryDraft | null>(null);
  const [openDay, setOpenDay] = useState<string | null>(null);
  const [dragging, setDragging] = useState<{ id: string; from: string } | null>(null);
  const [dropDay, setDropDay] = useState<string | null>(null);

  type Loaded =
    | { ok: true; events: CalendarEvent[]; canEdit: boolean; requests: ShowcaseRequest[] | null }
    | { ok: false; error: string };

  const fetchAll = useCallback(async (): Promise<Loaded> => {
    const [cal, req] = await Promise.all([
      calendarFetch<{ events: CalendarEvent[]; canEdit: boolean }>("/api/showcase-calendar"),
      calendarFetch<{ requests: ShowcaseRequest[] }>("/api/showcase-calendar/requests"),
    ]);
    if (!cal.ok) return { ok: false, error: cal.error };
    return { ok: true, events: cal.data.events, canEdit: cal.data.canEdit, requests: req.ok ? req.data.requests : null };
  }, []);

  // A failed reload keeps what's on screen and says why.
  const apply = useCallback((next: Loaded) => {
    if (!next.ok) {
      setError(next.error);
      return;
    }
    setError(null);
    setEvents(next.events);
    setCanEdit(next.canEdit);
    if (next.requests) setRequests(next.requests);
  }, []);

  const load = useCallback(async () => apply(await fetchAll()), [apply, fetchAll]);

  useEffect(() => {
    let alive = true;
    void fetchAll().then((next) => {
      if (alive) apply(next);
    });
    return () => {
      alive = false;
    };
  }, [fetchAll, apply]);
  useRefetchOnFocus(load);

  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 4000);
    return () => clearTimeout(t);
  }, [flash]);

  const done = useCallback(
    (message: string) => {
      setDraft(null);
      setOpenDay(null);
      setFlash(message);
      void load();
    },
    [load]
  );

  const grid = useMemo(() => monthGrid(cursor.year, cursor.month0), [cursor]);
  const monthPrefix = `${cursor.year}-${String(cursor.month0 + 1).padStart(2, "0")}`;
  const list = useMemo(() => events ?? [], [events]);

  const byDay = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const day of grid) {
      map.set(
        day,
        list
          .filter((e) => coversDay(e, day))
          // Blockouts first: they're what stops a booking.
          .sort((a, b) => (a.kind === b.kind ? a.start_date.localeCompare(b.start_date) : a.kind === "blockout" ? -1 : 1))
      );
    }
    return map;
  }, [grid, list]);

  const upcoming = useMemo(
    () => list.filter((e) => e.end_date >= todayYmd).slice(0, 12),
    [list, todayYmd]
  );
  const dayItems = openDay ? list.filter((e) => coversDay(e, openDay)) : [];
  const pending = requests.filter((r) => r.status === "pending").length;

  function shiftMonth(delta: number) {
    setCursor(({ year, month0 }) => {
      const m = month0 + delta;
      return { year: year + Math.floor(m / 12), month0: ((m % 12) + 12) % 12 };
    });
  }

  function goToday() {
    const [y, m] = todayYmd.split("-").map(Number);
    setCursor({ year: y, month0: m - 1 });
  }

  /* Drag to move, keeping the entry's length. Optimistic, with a reload to put
   * it back if the server refuses (a blockout in the way). */
  async function moveTo(day: string) {
    const d = dragging;
    setDragging(null);
    setDropDay(null);
    if (!d) return;
    const ev = list.find((e) => e.id === d.id);
    const delta = daysBetween(d.from, day);
    if (!ev || delta === 0) return;
    const start_date = addDays(ev.start_date, delta);
    const end_date = addDays(ev.end_date, delta);
    setEvents((prev) => (prev ?? []).map((e) => (e.id === ev.id ? { ...e, start_date, end_date } : e)));
    const res = await calendarFetch("/api/showcase-calendar", {
      method: "PATCH",
      body: { id: ev.id, start_date, end_date },
    });
    if (!res.ok) {
      setError(res.error);
      void load();
      return;
    }
    setError(null);
    setFlash(`Moved ${ev.title} to ${formatRange(start_date, end_date)}.`);
    void load();
  }

  if (events === null && !error) {
    return <p className="py-10 text-center text-[14px] text-[var(--anchor-gray)]">Loading the calendar…</p>;
  }

  return (
    <div className="space-y-5">
      {flash && <Toast tone="success">{flash}</Toast>}

      <Segmented
        full
        ariaLabel="View"
        value={tab}
        onChange={setTab}
        options={[
          { value: "calendar", label: "Calendar" },
          { value: "requests", label: `Requests${pending ? ` (${pending})` : ""}` },
          ...(photos ? [{ value: "photos" as const, label: "Photos" }] : []),
        ]}
      />

      {error && <Alert tone="error">{error}</Alert>}

      {tab === "photos" ? (
        photos
      ) : tab === "requests" ? (
        canEdit ? (
          <RequestsPanel requests={requests} events={list} canEdit onChanged={done} />
        ) : (
          <div className="space-y-6">
            <RequestForm mine={requests.filter((r) => r.mine)} onSent={done} />
            <section className="space-y-3">
              <h2 className="px-1 text-[17px] font-semibold">All requests</h2>
              <RequestsPanel requests={requests} events={list} canEdit={false} onChanged={done} />
            </section>
          </div>
        )
      ) : (
        <>
          <Card className="p-3 sm:p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-[18px] font-semibold tracking-[-0.01em]">{monthLabel(cursor.year, cursor.month0)}</h2>
              <div className="flex items-center gap-1">
                <Pill variant="gray" size="sm" onClick={goToday}>
                  Today
                </Pill>
                <button
                  type="button"
                  aria-label="Previous month"
                  onClick={() => shiftMonth(-1)}
                  className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-[var(--mo-fill)]"
                >
                  <Icon name="chevronLeft" className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  aria-label="Next month"
                  onClick={() => shiftMonth(1)}
                  className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-[var(--mo-fill)]"
                >
                  <Icon name="chevronRight" className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-7 text-center text-[11px] font-semibold uppercase tracking-wide text-[var(--anchor-gray)]">
              {WEEKDAYS.map((w) => (
                <div key={w} className="pb-1">
                  <span className="sm:hidden">{w[0]}</span>
                  <span className="hidden sm:inline">{w}</span>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 overflow-hidden rounded-xl border border-[var(--border-default)]">
              {grid.map((day, i) => {
                const items = byDay.get(day) ?? [];
                const inMonth = day.startsWith(monthPrefix);
                const blocked = items.some((e) => e.kind === "blockout");
                return (
                  <div
                    key={day}
                    role="button"
                    tabIndex={0}
                    aria-label={`${formatRange(day, day)}${items.length ? `, ${items.length} on the calendar` : ""}`}
                    onClick={() => setOpenDay(day)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setOpenDay(day);
                      }
                    }}
                    onDragOver={
                      canEdit && dragging
                        ? (e: DragEvent) => {
                            e.preventDefault();
                            if (dropDay !== day) setDropDay(day);
                          }
                        : undefined
                    }
                    onDrop={
                      canEdit && dragging
                        ? (e: DragEvent) => {
                            e.preventDefault();
                            void moveTo(day);
                          }
                        : undefined
                    }
                    className={cn(
                      "min-h-[64px] cursor-pointer border-[var(--border-default)] p-1 text-left transition sm:min-h-[96px] sm:p-1.5",
                      i % 7 !== 6 && "border-r",
                      i < 35 && "border-b",
                      !inMonth && "bg-[var(--mo-fill)]/40 text-[var(--anchor-gray)]",
                      blocked && "bg-[repeating-linear-gradient(135deg,transparent,transparent_6px,rgba(0,0,0,0.04)_6px,rgba(0,0,0,0.04)_12px)]",
                      dropDay === day && "bg-[var(--anchor-green)]/15 ring-2 ring-inset ring-[var(--anchor-green)]",
                      "hover:bg-[var(--mo-fill)]/60"
                    )}
                  >
                    <div
                      className={cn(
                        "mb-0.5 inline-flex h-6 w-6 items-center justify-center rounded-full text-[12px] font-semibold",
                        day === todayYmd && "bg-[var(--anchor-green)] text-white"
                      )}
                    >
                      {Number(day.slice(8))}
                    </div>
                    <div className="space-y-0.5">
                      {items.slice(0, PER_CELL).map((e) => (
                        <div
                          key={e.id}
                          draggable={canEdit}
                          onDragStart={(ev) => {
                            ev.stopPropagation();
                            ev.dataTransfer.effectAllowed = "move";
                            ev.dataTransfer.setData("text/plain", e.id);
                            setDragging({ id: e.id, from: day });
                          }}
                          onDragEnd={() => {
                            setDragging(null);
                            setDropDay(null);
                          }}
                          onClick={(ev) => {
                            ev.stopPropagation();
                            setDraft({ mode: "edit", event: e });
                          }}
                          title={`${e.title} · ${formatRange(e.start_date, e.end_date)}`}
                          className={cn(
                            "truncate rounded px-1 py-[1px] text-[10px] font-semibold leading-tight sm:text-[11px]",
                            e.kind === "blockout"
                              ? "bg-[var(--anchor-gray)]/20 text-[var(--anchor-gray)]"
                              : "bg-[var(--anchor-green)] text-white",
                            canEdit && "cursor-grab active:cursor-grabbing",
                            dragging?.id === e.id && "opacity-50"
                          )}
                        >
                          {e.kind === "blockout" ? `✕ ${e.title}` : e.title}
                        </div>
                      ))}
                      {items.length > PER_CELL && (
                        <div className="px-1 text-[10px] font-semibold text-[var(--anchor-gray)]">
                          +{items.length - PER_CELL} more
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-[var(--anchor-gray)]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-[var(--anchor-green)]" /> Booked
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-[var(--anchor-gray)]/30" /> Blocked out
              </span>
              {canEdit ? (
                <span className="hidden sm:inline">Tap a day to add. Drag an entry to move it.</span>
              ) : (
                <span>View only</span>
              )}
            </div>
          </Card>

          {canEdit && (
            <div className="flex flex-wrap gap-2">
              <Pill onClick={() => setDraft({ mode: "new", kind: "booking", start: todayYmd })}>Add booking</Pill>
              <Pill variant="gray" onClick={() => setDraft({ mode: "new", kind: "blockout", start: todayYmd })}>
                Block out dates
              </Pill>
            </div>
          )}

          <section className="space-y-3">
            <SectionTitle title="Coming up" />
            {upcoming.length === 0 ? (
              <p className="text-[14px] text-[var(--anchor-gray)]">Nothing on the calendar yet.</p>
            ) : (
              <Card className="divide-y divide-[var(--border-default)]">
                {upcoming.map((e) => (
                  <button
                    key={e.id}
                    type="button"
                    onClick={() => setDraft({ mode: "edit", event: e })}
                    className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-[var(--mo-fill)]/50"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-[15px] font-semibold">{e.title}</p>
                      <p className="truncate text-[13px] text-[var(--anchor-gray)]">
                        {formatRange(e.start_date, e.end_date)}
                        {place(e) ? ` · ${place(e)}` : ""}
                      </p>
                    </div>
                    <KindBadge kind={e.kind} />
                  </button>
                ))}
              </Card>
            )}
          </section>
        </>
      )}

      <EntrySheet draft={draft} canEdit={canEdit} events={list} onClose={() => setDraft(null)} onSaved={done} />

      <Sheet open={openDay !== null} onClose={() => setOpenDay(null)} title={openDay ? formatRange(openDay, openDay) : ""}>
        {openDay && (
          <div className="space-y-3 pt-1">
            {dayItems.length === 0 ? (
              <p className="text-[14px] text-[var(--anchor-gray)]">Nothing on this day.</p>
            ) : (
              dayItems.map((e) => (
                <button
                  key={e.id}
                  type="button"
                  onClick={() => {
                    setOpenDay(null);
                    setDraft({ mode: "edit", event: e });
                  }}
                  className="flex w-full items-center justify-between gap-3 rounded-xl bg-[var(--mo-fill)]/60 px-3 py-2.5 text-left"
                >
                  <div className="min-w-0">
                    <p className="truncate text-[15px] font-semibold">{e.title}</p>
                    <p className="truncate text-[13px] text-[var(--anchor-gray)]">
                      {formatRange(e.start_date, e.end_date)}
                      {place(e) ? ` · ${place(e)}` : ""}
                    </p>
                  </div>
                  <KindBadge kind={e.kind} />
                </button>
              ))
            )}
            {canEdit && (
              <div className="flex gap-2 pt-1">
                <Pill
                  size="sm"
                  onClick={() => {
                    const day = openDay;
                    setOpenDay(null);
                    setDraft({ mode: "new", kind: "booking", start: day });
                  }}
                >
                  Add booking
                </Pill>
                <Pill
                  size="sm"
                  variant="gray"
                  onClick={() => {
                    const day = openDay;
                    setOpenDay(null);
                    setDraft({ mode: "new", kind: "blockout", start: day });
                  }}
                >
                  Block out
                </Pill>
              </div>
            )}
          </div>
        )}
      </Sheet>
    </div>
  );
}
