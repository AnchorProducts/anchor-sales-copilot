import { supabaseAdmin } from "@/lib/supabaseAdmin";
import {
  NOT_KEEPER,
  blockingBlockout,
  calendarCaller,
  deny,
  notes,
  readJson,
  text,
} from "@/lib/showcase/calendarServer";
import {
  MAX_SPAN_DAYS,
  MAX_TITLE,
  daysBetween,
  formatRange,
  parseYmd,
  type CalendarEvent,
} from "@/lib/showcase/calendar";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/* The mobile showcase calendar.
 *
 *   GET     any internal user — entries overlapping ?from=&to= (both optional)
 *   POST    keeper — add a booking or a blockout
 *   PATCH   keeper — change one: move, resize, retitle, convert
 *   DELETE  keeper — remove one. A booking that came from a request puts that
 *           request back to pending, so it isn't lost.
 *
 * A booking may not share a day with a blockout; the keeper moves or removes
 * the blockout first. Two bookings on one day are allowed (two yards in one
 * town), and the page points it out. */

const COLUMNS = "id,kind,title,start_date,end_date,city,state,notes,request_id,site_stop_id,updated_at";

export async function GET(req: Request) {
  const caller = await calendarCaller();
  if ("error" in caller) return deny(caller);

  const url = new URL(req.url);
  const from = parseYmd(url.searchParams.get("from"));
  const to = parseYmd(url.searchParams.get("to"));

  let q = supabaseAdmin.from("showcase_calendar_events").select(COLUMNS).order("start_date").limit(1000);
  if (to) q = q.lte("start_date", to);
  if (from) q = q.gte("end_date", from);
  const { data, error } = await q;
  if (error) return Response.json({ error: "Couldn't load the calendar." }, { status: 500 });

  return Response.json({ events: (data ?? []) as CalendarEvent[], canEdit: caller.canEdit });
}

type Fields = {
  kind: "booking" | "blockout";
  title: string;
  start_date: string;
  end_date: string;
  city: string | null;
  state: string | null;
  notes: string | null;
};

/** Validate a full set of fields, after merging any PATCH into the current row. */
async function check(f: Fields, ignoreId?: string): Promise<string | null> {
  if (f.kind !== "booking" && f.kind !== "blockout") return "Choose a booking or a blockout.";
  if (!f.title) return "Give it a title.";
  if (!f.start_date || !f.end_date) return "Pick a start and end date.";
  if (f.end_date < f.start_date) return "The end date is before the start date.";
  if (daysBetween(f.start_date, f.end_date) >= MAX_SPAN_DAYS) {
    return `One entry can cover at most ${MAX_SPAN_DAYS} days.`;
  }
  if (f.kind === "booking") {
    const block = await blockingBlockout(f.start_date, f.end_date, ignoreId);
    if (block) {
      return `${formatRange(block.start_date, block.end_date)} is blocked out (${block.title}). Move or remove the blockout first.`;
    }
  }
  return null;
}

function fieldsFrom(body: Record<string, unknown>, base?: Fields): Fields {
  const pick = <K extends keyof Fields>(key: K, read: (v: unknown) => Fields[K]): Fields[K] =>
    body[key] !== undefined ? read(body[key]) : (base?.[key] as Fields[K]);
  return {
    kind: pick("kind", (v) => (v === "blockout" ? "blockout" : v === "booking" ? "booking" : (String(v) as Fields["kind"]))),
    title: pick("title", (v) => text(v, MAX_TITLE) ?? ""),
    start_date: pick("start_date", (v) => parseYmd(v) ?? ""),
    end_date: pick("end_date", (v) => parseYmd(v) ?? ""),
    city: pick("city", (v) => text(v)),
    state: pick("state", (v) => text(v)),
    notes: pick("notes", (v) => notes(v)),
  };
}

export async function POST(req: Request) {
  const caller = await calendarCaller();
  if ("error" in caller) return deny(caller);
  if (!caller.canEdit) return deny(NOT_KEEPER);

  const body = await readJson(req);
  if (!body) return Response.json({ error: "Expected a JSON body." }, { status: 400 });

  const f = fieldsFrom(body);
  if (!f.end_date && f.start_date) f.end_date = f.start_date;
  const problem = await check(f);
  if (problem) return Response.json({ error: problem }, { status: 400 });

  const { data, error } = await supabaseAdmin
    .from("showcase_calendar_events")
    .insert({ ...f, created_by: caller.userId, updated_by: caller.userId })
    .select(COLUMNS)
    .single();
  if (error) return Response.json({ error: "Couldn't save that. Try again." }, { status: 500 });
  return Response.json({ event: data }, { status: 201 });
}

export async function PATCH(req: Request) {
  const caller = await calendarCaller();
  if ("error" in caller) return deny(caller);
  if (!caller.canEdit) return deny(NOT_KEEPER);

  const body = await readJson(req);
  const id = String(body?.id ?? "").trim();
  if (!body || !id) return Response.json({ error: "An entry id is required." }, { status: 400 });

  const { data: current } = await supabaseAdmin
    .from("showcase_calendar_events")
    .select(COLUMNS)
    .eq("id", id)
    .maybeSingle();
  if (!current) return Response.json({ error: "That entry is no longer on the calendar." }, { status: 404 });

  const f = fieldsFrom(body, current as Fields);
  if ((current as CalendarEvent).request_id && f.kind !== "booking") {
    return Response.json(
      { error: "This booking came from a request. Delete it instead of turning it into a blockout." },
      { status: 400 }
    );
  }
  const problem = await check(f, id);
  if (problem) return Response.json({ error: problem }, { status: 400 });

  const { data, error } = await supabaseAdmin
    .from("showcase_calendar_events")
    .update({ ...f, updated_by: caller.userId, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select(COLUMNS)
    .single();
  if (error) return Response.json({ error: "Couldn't save that. Try again." }, { status: 500 });
  return Response.json({ event: data });
}

export async function DELETE(req: Request) {
  const caller = await calendarCaller();
  if ("error" in caller) return deny(caller);
  if (!caller.canEdit) return deny(NOT_KEEPER);

  const body = await readJson(req);
  const id = String(body?.id ?? "").trim();
  if (!id) return Response.json({ error: "An entry id is required." }, { status: 400 });

  const { data: removed, error } = await supabaseAdmin
    .from("showcase_calendar_events")
    .delete()
    .eq("id", id)
    .select("request_id")
    .maybeSingle();
  if (error) return Response.json({ error: "Couldn't delete that. Try again." }, { status: 500 });

  const requestId = (removed as { request_id: string | null } | null)?.request_id;
  if (requestId) {
    await supabaseAdmin
      .from("showcase_requests")
      .update({
        status: "pending",
        decided_by: null,
        decided_at: null,
        decision_note: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", requestId);
  }
  return Response.json({ ok: true, reopenedRequest: Boolean(requestId) });
}
