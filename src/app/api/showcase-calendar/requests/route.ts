import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { sendPushToUser } from "@/lib/push/send";
import {
  NOT_KEEPER,
  blockingBlockout,
  calendarCaller,
  deny,
  announceRequest,
  emailCustomerDecision,
  notes,
  readJson,
  requestsInTerritory,
  syncExternalRequests,
  text,
} from "@/lib/showcase/calendarServer";
import {
  MAX_SPAN_DAYS,
  MAX_TITLE,
  daysBetween,
  formatRange,
  parseYmd,
  requestTitle,
  type ShowcaseRequest,
} from "@/lib/showcase/calendar";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/* Requests for the mobile showcase.
 *
 *   GET    any internal user: every request, internal and external (the
 *          website form is pulled in first), each marked `mine` and
 *          `in_territory` (a website request in the viewer's inside-sales
 *          territory). Only the keeper can act on them.
 *   POST   any internal user asks for the truck. The keeper gets a push.
 *   PATCH  keeper: { id, action: "approve", start_date, end_date?, title?, notes? }
 *                  puts a booking on the calendar.
 *                  { id, action: "decline", note }   — a reason is required.
 *                  The requester hears either way: a push for an internal
 *                  request, an email for a website one. */

const COLUMNS =
  "id,source,contact_name,contact_email,contact_phone,company,event,city,state,zip,preferred_date,alternate_date,notes,status,decision_note,decided_at,created_at";

export async function GET() {
  const caller = await calendarCaller();
  if ("error" in caller) return deny(caller);

  await syncExternalRequests();
  const { data, error } = await supabaseAdmin
    .from("showcase_requests")
    .select(`${COLUMNS},requested_by`)
    .order("created_at", { ascending: false })
    .limit(300);
  if (error) return Response.json({ error: "Couldn't load requests." }, { status: 500 });

  const rows = (data ?? []) as (ShowcaseRequest & { requested_by: string | null })[];
  const territory = await requestsInTerritory(rows, caller.email);
  const requests: ShowcaseRequest[] = rows.map(({ requested_by, ...r }) => ({
    ...r,
    mine: requested_by === caller.userId,
    in_territory: territory.has(r.id),
  }));
  return Response.json({ requests, canEdit: caller.canEdit });
}

export async function POST(req: Request) {
  const caller = await calendarCaller();
  if ("error" in caller) return deny(caller);

  const body = await readJson(req);
  if (!body) return Response.json({ error: "Expected a JSON body." }, { status: 400 });

  const row = {
    source: "internal",
    requested_by: caller.userId,
    contact_name: text(body.contact_name) ?? caller.name,
    contact_email: text(body.contact_email) ?? caller.email,
    contact_phone: text(body.contact_phone),
    company: text(body.company),
    event: text(body.event),
    city: text(body.city),
    state: text(body.state),
    zip: text(body.zip, 20),
    preferred_date: parseYmd(body.preferred_date),
    alternate_date: parseYmd(body.alternate_date),
    notes: notes(body.notes),
  };

  if (!row.event && !row.company) return Response.json({ error: "Say who or what the showcase is for." }, { status: 400 });
  if (!row.city) return Response.json({ error: "Add the city." }, { status: 400 });
  if (!row.preferred_date) return Response.json({ error: "Pick a preferred date." }, { status: 400 });

  const { data, error } = await supabaseAdmin.from("showcase_requests").insert(row).select(COLUMNS).single();
  if (error) return Response.json({ error: "Couldn't send the request. Try again." }, { status: 500 });

  const r = data as ShowcaseRequest;
  await announceRequest(r.id, caller.name);

  return Response.json({ request: { ...r, mine: true, in_territory: false } }, { status: 201 });
}

export async function PATCH(req: Request) {
  const caller = await calendarCaller();
  if ("error" in caller) return deny(caller);
  if (!caller.canEdit) return deny(NOT_KEEPER);

  const body = await readJson(req);
  const id = String(body?.id ?? "").trim();
  const action = String(body?.action ?? "");
  if (!body || !id) return Response.json({ error: "A request id is required." }, { status: 400 });
  if (action !== "approve" && action !== "decline") {
    return Response.json({ error: "Approve or decline." }, { status: 400 });
  }
  const reason = notes(body.note);
  if (action === "decline" && !reason) {
    return Response.json({ error: "Say why it's declined. The requester sees the reason." }, { status: 400 });
  }

  const { data: found } = await supabaseAdmin
    .from("showcase_requests")
    .select(`${COLUMNS},requested_by`)
    .eq("id", id)
    .maybeSingle();
  if (!found) return Response.json({ error: "That request is no longer there." }, { status: 404 });
  const request = found as ShowcaseRequest & { requested_by: string | null };
  if (request.status !== "pending") {
    return Response.json({ error: `That request was already ${request.status}.` }, { status: 409 });
  }

  const now = new Date().toISOString();
  let eventId: string | null = null;
  let start = "";
  let end = "";

  if (action === "approve") {
    start = parseYmd(body.start_date) ?? request.preferred_date ?? "";
    end = parseYmd(body.end_date) ?? start;
    if (!start) return Response.json({ error: "Pick the date for this booking." }, { status: 400 });
    if (end < start) return Response.json({ error: "The end date is before the start date." }, { status: 400 });
    if (daysBetween(start, end) >= MAX_SPAN_DAYS) {
      return Response.json({ error: `One booking can cover at most ${MAX_SPAN_DAYS} days.` }, { status: 400 });
    }
    const block = await blockingBlockout(start, end);
    if (block) {
      return Response.json(
        { error: `${formatRange(block.start_date, block.end_date)} is blocked out (${block.title}). Pick another date or remove the blockout.` },
        { status: 409 }
      );
    }

    // Claim the request first, so a double tap can't book it twice.
    const { data: claimed } = await supabaseAdmin
      .from("showcase_requests")
      .update({ status: "approved", decided_by: caller.userId, decided_at: now, decision_note: notes(body.note), updated_at: now })
      .eq("id", id)
      .eq("status", "pending")
      .select("id");
    if (!claimed?.length) return Response.json({ error: "That request was just decided." }, { status: 409 });

    const { data: created, error } = await supabaseAdmin
      .from("showcase_calendar_events")
      .insert({
        kind: "booking",
        title: text(body.title, MAX_TITLE) ?? requestTitle(request),
        start_date: start,
        end_date: end,
        city: request.city,
        state: request.state,
        notes: notes(body.notes) ?? request.notes,
        request_id: id,
        created_by: caller.userId,
        updated_by: caller.userId,
      })
      .select("id")
      .single();
    if (error || !created) {
      // Put it back so it can be approved again.
      await supabaseAdmin
        .from("showcase_requests")
        .update({ status: "pending", decided_by: null, decided_at: null, decision_note: null, updated_at: now })
        .eq("id", id);
      return Response.json({ error: "Couldn't add it to the calendar. Try again." }, { status: 500 });
    }
    eventId = (created as { id: string }).id;
  } else {
    const { data: claimed } = await supabaseAdmin
      .from("showcase_requests")
      .update({ status: "declined", decided_by: caller.userId, decided_at: now, decision_note: reason, updated_at: now })
      .eq("id", id)
      .eq("status", "pending")
      .select("id");
    if (!claimed?.length) return Response.json({ error: "That request was just decided." }, { status: 409 });
  }

  // Tell whoever asked. Internal: a push (even if the keeper asked, so the
  // phone agrees with the screen). Website: an email to the customer.
  if (request.source === "internal" && request.requested_by) {
    await sendPushToUser(request.requested_by, {
      title: action === "approve" ? "Showcase request approved" : "Showcase request declined",
      body:
        action === "approve"
          ? `${requestTitle(request)} is on the calendar for ${formatRange(start, end)}.`
          : `${requestTitle(request)} — ${reason}`,
      url: "/dashboard/showcase?tab=requests",
      tag: `showcase-request-${id}`,
    }).catch(() => 0);
  } else if (request.source === "external") {
    await emailCustomerDecision(
      request,
      action === "approve" ? { approved: true, start, end } : { approved: false, reason: reason! }
    );
  }

  const { data: updated } = await supabaseAdmin.from("showcase_requests").select(COLUMNS).eq("id", id).single();
  return Response.json({ request: updated, eventId });
}
