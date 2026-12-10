import "server-only";
import { supabaseRoute } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { userHasToolAccess } from "@/lib/toolAccessServer";
import { sendPushToUser, type PushPayload } from "@/lib/push/send";
import { SHOWCASE_TOOL_KEY } from "@/lib/showcase/portal";
import { Resend } from "resend";
import {
  MAX_FIELD,
  MAX_NOTES,
  formatRange,
  parseYmd,
  place,
  requestTitle,
  type ShowcaseRequest,
} from "@/lib/showcase/calendar";
import { loadAllSalesReps } from "@/lib/sales/regions";
import { insideRepsFor } from "@/lib/marketing/territory";

/* ============================================================================
 * Server side of the showcase calendar: who the caller is, what they may do,
 * and pulling the website's request form into the requests table.
 *
 * Booking, moving, blocking out, deleting and approving are for whoever holds
 * the 'showcase' grant (Warren) — and only them: an admin who isn't assigned
 * to Mobile Showcase is like any other internal user. Everyone else internal
 * gets the calendar and every request view-only, and can send a request.
 * External reps get nothing. Fails closed.
 * ==========================================================================*/

export type CalendarCaller = {
  userId: string;
  email: string | null;
  name: string | null;
  canEdit: boolean;
};

export type CallerResult = CalendarCaller | { error: string; status: 401 | 403 };

export async function calendarCaller(): Promise<CallerResult> {
  const supabase = await supabaseRoute();
  const { data: auth, error } = await supabase.auth.getUser();
  if (error || !auth?.user) return { error: "Not signed in.", status: 401 };

  const { data: profile } = await supabaseAdmin
    .from("profiles")
    .select("role,full_name,email")
    .eq("id", auth.user.id)
    .maybeSingle();
  const role = String((profile as { role?: string } | null)?.role ?? "");
  if (role !== "admin" && role !== "anchor_rep") {
    return { error: "The showcase calendar is for Anchor staff.", status: 403 };
  }

  const canEdit = await userHasToolAccess(auth.user.id, SHOWCASE_TOOL_KEY);
  const p = profile as { full_name?: string | null; email?: string | null } | null;
  return {
    userId: auth.user.id,
    email: p?.email || auth.user.email || null,
    name: p?.full_name || null,
    canEdit,
  };
}

export function deny(result: { error: string; status: number }): Response {
  return Response.json({ error: result.error }, { status: result.status });
}

export const NOT_KEEPER = { error: "Only the showcase calendar keeper can change it.", status: 403 as const };

export async function readJson(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const body = await req.json();
    return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Trimmed text capped at `max`, or null when empty. */
export function text(value: unknown, max = MAX_FIELD): string | null {
  const s = String(value ?? "").trim();
  return s ? s.slice(0, max) : null;
}

export function notes(value: unknown): string | null {
  return text(value, MAX_NOTES);
}

/** A blockout that shares a day with this range, if any. */
export async function blockingBlockout(
  start: string,
  end: string,
  ignoreId?: string
): Promise<{ title: string; start_date: string; end_date: string } | null> {
  let q = supabaseAdmin
    .from("showcase_calendar_events")
    .select("id,title,start_date,end_date")
    .eq("kind", "blockout")
    .lte("start_date", end)
    .gte("end_date", start)
    .limit(1);
  if (ignoreId) q = q.neq("id", ignoreId);
  const { data } = await q;
  return (data?.[0] as { title: string; start_date: string; end_date: string } | undefined) ?? null;
}

/* ── External requests ─────────────────────────────────────────────────────
 * The anchorp.com "mobile-showcase" form writes to site_form_lead. Copy any
 * submission not seen yet, then announce anything not yet announced. Runs when
 * a website form lands (the site_form_lead trigger pings /requests/sync) and
 * whenever anyone loads the requests list, as the fallback. Best-effort: a
 * failure here must not stop the list from loading. */

const FORM_SLUG = "mobile-showcase";

type FormLead = {
  id: string;
  created_at: string;
  email: string | null;
  name: string | null;
  phone_digits: string | null;
  facts: Record<string, { value?: unknown } | undefined> | null;
};

function fact(lead: FormLead, ...keys: string[]): string | null {
  for (const k of keys) {
    const v = text(lead.facts?.[k]?.value, MAX_NOTES);
    if (v) return v;
  }
  return null;
}

export async function syncExternalRequests(): Promise<void> {
  try {
    const { data: leads, error } = await supabaseAdmin
      .from("site_form_lead")
      .select("id,created_at,email,name,phone_digits,facts")
      .eq("form_slug", FORM_SLUG)
      .order("created_at", { ascending: false })
      .limit(500);
    if (error || !leads?.length) return;

    const ids = (leads as FormLead[]).map((l) => l.id);
    const { data: seen } = await supabaseAdmin
      .from("showcase_requests")
      .select("form_lead_id")
      .in("form_lead_id", ids);
    const known = new Set((seen ?? []).map((r: { form_lead_id: string }) => r.form_lead_id));

    const rows = (leads as FormLead[])
      .filter((l) => !known.has(l.id))
      .map((l) => ({
        source: "external",
        form_lead_id: l.id,
        contact_name: text(l.name) ?? fact(l, "name"),
        contact_email: text(l.email) ?? fact(l, "email"),
        contact_phone: text(l.phone_digits) ?? fact(l, "phone"),
        company: fact(l, "company"),
        event: fact(l, "event", "event_name"),
        city: fact(l, "city"),
        state: fact(l, "state"),
        zip: fact(l, "zip"),
        // The form has no date field today. If the website adds one, it's used.
        preferred_date: parseYmd(fact(l, "preferred_date", "date", "requested_date")),
        notes: fact(l, "message", "notes", "comments", "details"),
        created_at: l.created_at,
      }));
    if (rows.length) {
      // ignoreDuplicates: two people opening the list at once both try to insert.
      await supabaseAdmin
        .from("showcase_requests")
        .upsert(rows, { onConflict: "form_lead_id", ignoreDuplicates: true });
    }
  } catch (e) {
    console.warn("[showcase-calendar] external request sync failed", e);
  }
  await announcePending();
}

/* ── Announcing a request ──────────────────────────────────────────────────
 * Every new request — from the app or the website — goes to the Mobile
 * Showcase assignees. A website request also goes to the inside sales rep(s)
 * for its territory (state, narrowed by ZIP where a state is split), so they
 * know a customer of theirs asked for the truck.
 *
 * Each request is announced once: whoever sets notified_at first sends it. */

const REQUEST_COLUMNS =
  "id,source,contact_name,contact_email,contact_phone,company,event,city,state,zip,preferred_date,alternate_date,notes,status,decision_note,decided_at,created_at";

/** Don't announce anything older than this, e.g. a lead that sat unsynced. */
const ANNOUNCE_WITHIN_MS = 7 * 24 * 60 * 60 * 1000;

async function announcePending(): Promise<void> {
  try {
    const since = new Date(Date.now() - ANNOUNCE_WITHIN_MS).toISOString();
    const { data } = await supabaseAdmin
      .from("showcase_requests")
      .select("id")
      .is("notified_at", null)
      .gte("created_at", since)
      .limit(50);
    for (const r of (data ?? []) as { id: string }[]) await announceRequest(r.id);
  } catch (e) {
    console.warn("[showcase-calendar] announce failed", e);
  }
}

/** Tell the keepers (and, for a website request, the territory's inside reps)
 *  about one request. No-op if it was already announced. */
export async function announceRequest(id: string, fromName?: string | null): Promise<void> {
  const { data: claimed } = await supabaseAdmin
    .from("showcase_requests")
    .update({ notified_at: new Date().toISOString() })
    .eq("id", id)
    .is("notified_at", null)
    .select(REQUEST_COLUMNS)
    .maybeSingle();
  if (!claimed) return;
  const r = claimed as ShowcaseRequest;

  const when = r.preferred_date ? formatRange(r.preferred_date, r.preferred_date) : "no date given";
  const where = place(r) || "—";
  const payload: PushPayload = {
    title: r.source === "external" ? "New showcase request from the website" : "New showcase request",
    body: `${requestTitle(r)} · ${where} · ${when}${fromName ? ` — from ${fromName}` : ""}`,
    url: "/dashboard/showcase?tab=requests",
    tag: `showcase-request-${r.id}`,
  };

  const keepers = await keeperIds();
  const territory = r.source === "external" ? await territoryRepIds(r.state, r.zip) : [];
  const everyone = new Set([...keepers, ...territory]);
  await Promise.all(
    [...everyone].map((uid) =>
      sendPushToUser(
        uid,
        keepers.has(uid)
          ? payload
          : { ...payload, title: "Showcase request in your territory" }
      ).catch(() => 0)
    )
  );
}

/* ── Territory ─────────────────────────────────────────────────────────────*/

/** Emails (lowercased) of the inside reps covering a state/ZIP. */
export async function territoryRepEmails(state: string | null, zip: string | null): Promise<Set<string>> {
  const out = new Set<string>();
  const st = String(state || "").trim();
  if (!st) return out;
  try {
    const reps = await loadAllSalesReps();
    for (const rep of insideRepsFor(reps, [st], zip)) {
      const email = String(rep.email || "").trim().toLowerCase();
      if (email) out.add(email);
    }
  } catch (e) {
    console.warn("[showcase-calendar] territory lookup failed", e);
  }
  return out;
}

async function territoryRepIds(state: string | null, zip: string | null): Promise<string[]> {
  const emails = [...(await territoryRepEmails(state, zip))];
  if (!emails.length) return [];
  const { data } = await supabaseAdmin
    .from("profiles")
    .select("id,email")
    .in("email", emails);
  return ((data ?? []) as { id: string }[]).map((p) => p.id);
}

/** For a list of requests: which are in the viewer's territory (as an inside
 *  rep). Loads the rep list once. */
export async function requestsInTerritory(
  requests: ShowcaseRequest[],
  viewerEmail: string | null
): Promise<Set<string>> {
  const ids = new Set<string>();
  const me = String(viewerEmail || "").trim().toLowerCase();
  if (!me) return ids;
  try {
    const reps = await loadAllSalesReps();
    for (const r of requests) {
      if (r.source !== "external" || !r.state) continue;
      const inside = insideRepsFor(reps, [r.state], r.zip);
      if (inside.some((rep) => String(rep.email || "").trim().toLowerCase() === me)) ids.add(r.id);
    }
  } catch (e) {
    console.warn("[showcase-calendar] territory lookup failed", e);
  }
  return ids;
}

/* ── Telling the requester ─────────────────────────────────────────────────
 * Internal requests: a push to the person who asked. Website requests: an
 * email to the customer at the address they gave, with the dates or the
 * reason. */
export async function emailCustomerDecision(
  r: ShowcaseRequest,
  decision: { approved: true; start: string; end: string } | { approved: false; reason: string }
): Promise<void> {
  const to = String(r.contact_email || "").trim();
  const key = String(process.env.RESEND_API_KEY || "").trim();
  if (!to || !key) return;
  const from = String(process.env.LEAD_NOTIFICATIONS_FROM || "").trim() || "Anchor Products <reports@anchorp.com>";
  const hello = r.contact_name ? `Hi ${r.contact_name},` : "Hello,";
  const what = r.event || r.company || "your event";
  const text = decision.approved
    ? `${hello}\n\nGood news: the Anchor Products mobile showcase is booked for ${what}` +
      `${place(r) ? ` in ${place(r)}` : ""} on ${formatRange(decision.start, decision.end)}.\n\n` +
      `We'll be in touch with the details. Thanks for inviting us.\n\nAnchor Products`
    : `${hello}\n\nThanks for asking for the Anchor Products mobile showcase for ${what}. ` +
      `Unfortunately we can't bring it this time.\n\n${decision.reason}\n\nAnchor Products`;
  try {
    await new Resend(key).emails.send({
      from,
      to,
      subject: decision.approved ? "Your mobile showcase is booked" : "Your mobile showcase request",
      text,
    });
  } catch (e) {
    console.warn("[showcase-calendar] customer email failed", e);
  }
}

/* ── Notifications ─────────────────────────────────────────────────────────*/

/** Push to everyone who keeps the calendar: the showcase grant holders, plus
 *  anyone an admin assigned to the showcase_request notification. */
export async function notifyKeepers(payload: PushPayload): Promise<void> {
  try {
    const ids = await keeperIds();
    await Promise.all([...ids].map((id) => sendPushToUser(id, payload).catch(() => 0)));
  } catch (e) {
    console.warn("[showcase-calendar] keeper push failed", e);
  }
}

async function keeperIds(): Promise<Set<string>> {
  const [grants, assigned] = await Promise.all([
    supabaseAdmin.from("tool_user_access").select("user_id").eq("tool_key", SHOWCASE_TOOL_KEY),
    supabaseAdmin.from("notification_tool_assignments").select("user_id").eq("tool_key", "showcase_request"),
  ]);
  const ids = new Set<string>();
  for (const r of [...(grants.data ?? []), ...(assigned.data ?? [])]) ids.add((r as { user_id: string }).user_id);
  return ids;
}
