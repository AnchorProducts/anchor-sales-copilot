/* ============================================================================
 * Mobile showcase calendar: shapes and date arithmetic shared by the page and
 * the API routes. Framework-free.
 *
 * Every date here is a calendar day as "yyyy-mm-dd", never a timestamp. The
 * truck is somewhere for a day, not from midnight UTC, and string dates compare
 * correctly with < and > without any timezone in the way.
 * ==========================================================================*/

export type CalendarKind = "booking" | "blockout";

export type CalendarEvent = {
  id: string;
  kind: CalendarKind;
  title: string;
  start_date: string;
  end_date: string;
  city: string | null;
  state: string | null;
  notes: string | null;
  request_id: string | null;
  /** The anchorp.com stop this booking's photos are filed on, once it has any. */
  site_stop_id: string | null;
  updated_at: string;
};

export type RequestStatus = "pending" | "approved" | "declined";

export type ShowcaseRequest = {
  id: string;
  source: "internal" | "external";
  contact_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  company: string | null;
  event: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  preferred_date: string | null;
  alternate_date: string | null;
  notes: string | null;
  status: RequestStatus;
  decision_note: string | null;
  decided_at: string | null;
  created_at: string;
  /** Set by the requests API for the viewer: they sent it. */
  mine?: boolean;
  /** Set by the requests API: a website request in the viewer's inside-sales
   *  territory. */
  in_territory?: boolean;
};

export const MAX_TITLE = 120;
export const MAX_FIELD = 120;
export const MAX_NOTES = 1000;
/** Longest single entry. Stops a typo'd year from drawing a bar across a decade. */
export const MAX_SPAN_DAYS = 60;

const YMD = /^\d{4}-\d{2}-\d{2}$/;

/** A real calendar day as yyyy-mm-dd, or null. Rejects "2026-02-31". */
export function parseYmd(value: unknown): string | null {
  const s = String(value ?? "").trim();
  if (!YMD.test(s)) return null;
  const [y, m, d] = s.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return s;
}

function toUtc(ymd: string): Date {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function fromUtc(dt: Date): string {
  return dt.toISOString().slice(0, 10);
}

export function addDays(ymd: string, days: number): string {
  const dt = toUtc(ymd);
  dt.setUTCDate(dt.getUTCDate() + days);
  return fromUtc(dt);
}

/** Whole days from a to b (b − a). */
export function daysBetween(a: string, b: string): number {
  return Math.round((toUtc(b).getTime() - toUtc(a).getTime()) / 86_400_000);
}

/** Do two inclusive day ranges share at least one day? */
export function overlaps(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  return aStart <= bEnd && bStart <= aEnd;
}

export function coversDay(e: { start_date: string; end_date: string }, day: string): boolean {
  return e.start_date <= day && day <= e.end_date;
}

/** The 6×7 grid of days shown for a month, starting on Sunday. */
export function monthGrid(year: number, month0: number): string[] {
  const first = new Date(Date.UTC(year, month0, 1));
  const start = new Date(first);
  start.setUTCDate(1 - first.getUTCDay());
  const days: string[] = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(start);
    d.setUTCDate(start.getUTCDate() + i);
    days.push(fromUtc(d));
  }
  return days;
}

/** "Sep 14" or "Sep 14 – 16" or "Sep 30 – Oct 2". */
export function formatRange(start: string, end: string): string {
  const fmt = (ymd: string, opts: Intl.DateTimeFormatOptions) =>
    toUtc(ymd).toLocaleDateString(undefined, { timeZone: "UTC", ...opts });
  if (start === end) return fmt(start, { weekday: "short", month: "short", day: "numeric" });
  const sameMonth = start.slice(0, 7) === end.slice(0, 7);
  return `${fmt(start, { month: "short", day: "numeric" })} – ${fmt(
    end,
    sameMonth ? { day: "numeric" } : { month: "short", day: "numeric" }
  )}`;
}

export function monthLabel(year: number, month0: number): string {
  return new Date(Date.UTC(year, month0, 1)).toLocaleDateString(undefined, {
    timeZone: "UTC",
    month: "long",
    year: "numeric",
  });
}

/** "Dallas, TX", "Dallas", "TX" or "". */
export function place(item: { city?: string | null; state?: string | null }): string {
  return [item.city, item.state].map((s) => String(s ?? "").trim()).filter(Boolean).join(", ");
}

/** What a request is called on the list and on the booking it becomes. */
export function requestTitle(r: Pick<ShowcaseRequest, "event" | "company" | "contact_name" | "city">): string {
  return (
    String(r.event ?? "").trim() ||
    String(r.company ?? "").trim() ||
    String(r.contact_name ?? "").trim() ||
    (r.city ? `Showcase in ${r.city}` : "Showcase request")
  );
}
