"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { cn } from "@/app/components/ui/cn";
import { calendarFetch } from "@/lib/showcase/calendarClient";
import { today } from "@/lib/showcase/client";
import {
  coversDay,
  formatRange,
  monthGrid,
  monthLabel,
  place,
  type CalendarEvent,
} from "@/lib/showcase/calendar";

/* ============================================================================
 * The mobile showcase calendar, on the dashboard of every internal user who
 * isn't on the Showcase Stop list (those people get the Mobile Showcase tile).
 * This month at a glance, what's coming up, and the way in to the full calendar
 * and the request form. Read-only here.
 * ==========================================================================*/

const WEEKDAYS = ["S", "M", "T", "W", "T", "F", "S"];
const UPCOMING = 4;

export default function ShowcaseCalendarCard({ className }: { className?: string }) {
  const [events, setEvents] = useState<CalendarEvent[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    void calendarFetch<{ events: CalendarEvent[] }>("/api/showcase-calendar").then((res) => {
      if (!alive) return;
      if (res.ok) setEvents(res.data.events);
      else setFailed(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  const day = today();
  const [y, m] = day.split("-").map(Number);
  const grid = monthGrid(y, m - 1);
  const monthPrefix = day.slice(0, 7);
  const list = useMemo(() => events ?? [], [events]);
  const upcoming = list.filter((e) => e.end_date >= day).slice(0, UPCOMING);

  // Nothing to say and couldn't load: stay out of the way rather than show an
  // error card on the busiest page in the app.
  if (failed) return null;

  return (
    <section
      className={cn("rounded-3xl border border-[var(--border-default)] bg-white p-4 shadow-sm sm:p-5", className)}
      aria-label="Mobile showcase calendar"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-[16px] font-bold tracking-tight text-black sm:text-[18px]">Mobile Showcase</h2>
          <p className="text-[12px] text-[var(--anchor-gray)]">Where the truck is booked · {monthLabel(y, m - 1)}</p>
        </div>
        <Link
          href="/dashboard/showcase"
          className="shrink-0 rounded-full bg-[var(--anchor-mint)] px-3 py-1.5 text-[12px] font-semibold text-[var(--anchor-deep)] transition hover:bg-[var(--anchor-green)] hover:text-white"
        >
          Open calendar
        </Link>
      </div>

      <div className="mt-3 grid gap-4 sm:grid-cols-[minmax(0,15rem)_1fr]">
        {/* This month: a dot on every booked day, a strike on blocked-out days. */}
        <div>
          <div className="grid grid-cols-7 text-center text-[10px] font-semibold text-[var(--anchor-gray)]">
            {WEEKDAYS.map((w, i) => (
              <div key={i}>{w}</div>
            ))}
          </div>
          <div className="mt-1 grid grid-cols-7 gap-y-0.5 text-center text-[11px]">
            {grid.map((d) => {
              const on = list.filter((e) => coversDay(e, d));
              const booked = on.some((e) => e.kind === "booking");
              const blocked = on.some((e) => e.kind === "blockout");
              const inMonth = d.startsWith(monthPrefix);
              return (
                <div
                  key={d}
                  title={on.map((e) => e.title).join(", ") || undefined}
                  className={cn(
                    "relative mx-auto flex h-7 w-7 items-center justify-center rounded-full",
                    !inMonth && "text-black/25",
                    d === day && "font-bold ring-1 ring-[var(--anchor-green)]",
                    booked && inMonth && "bg-[var(--anchor-green)] font-semibold text-white",
                    blocked && !booked && inMonth && "bg-[var(--mo-fill)] text-[var(--anchor-gray)] line-through"
                  )}
                >
                  {Number(d.slice(8))}
                </div>
              );
            })}
          </div>
        </div>

        <div className="min-w-0">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--anchor-gray)]">Coming up</div>
          {events === null ? (
            <p className="mt-2 text-[13px] text-[var(--anchor-gray)]">Loading…</p>
          ) : upcoming.length === 0 ? (
            <p className="mt-2 text-[13px] text-[var(--anchor-gray)]">Nothing booked yet.</p>
          ) : (
            <ul className="mt-1 divide-y divide-[var(--border-default)]">
              {upcoming.map((e) => (
                <li key={e.id} className="py-1.5">
                  <div className="truncate text-[13px] font-semibold text-[var(--anchor-deep)]">
                    {e.kind === "blockout" ? `Unavailable · ${e.title}` : e.title}
                  </div>
                  <div className="truncate text-[12px] text-[var(--anchor-gray)]">
                    {formatRange(e.start_date, e.end_date)}
                    {place(e) ? ` · ${place(e)}` : ""}
                  </div>
                </li>
              ))}
            </ul>
          )}
          <Link
            href="/dashboard/showcase?tab=requests"
            className="mt-2 inline-block text-[12px] font-semibold text-[var(--anchor-green)] hover:underline"
          >
            Request the showcase →
          </Link>
        </div>
      </div>
    </section>
  );
}
