import "server-only";
import { supabaseRoute } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { userHasToolAccess } from "@/lib/toolAccessServer";
import { sendPushToUser, type PushPayload } from "@/lib/push/send";
import { SHOWCASE_TOOL_KEY } from "@/lib/showcase/portal";
import { MAX_FIELD, MAX_NOTES, parseYmd } from "@/lib/showcase/calendar";

/* ============================================================================
 * Server side of the showcase calendar: who the caller is, what they may do,
 * and pulling the website's request form into the requests table.
 *
 * Editing is for whoever holds the 'showcase' grant (Warren) and for admins.
 * Every other internal user (anchor_rep) gets the calendar view-only and can
 * send a request. External reps get nothing. Fails closed.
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

  const canEdit = role === "admin" || (await userHasToolAccess(auth.user.id, SHOWCASE_TOOL_KEY));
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
 * submission not seen yet. Runs when the keeper loads the requests list, so a
 * new website request is there the next time Warren looks. Best-effort: a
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
    if (!rows.length) return;

    // ignoreDuplicates: two keepers opening the list at once both try to insert.
    await supabaseAdmin
      .from("showcase_requests")
      .upsert(rows, { onConflict: "form_lead_id", ignoreDuplicates: true });
  } catch (e) {
    console.warn("[showcase-calendar] external request sync failed", e);
  }
}

/* ── Notifications ─────────────────────────────────────────────────────────*/

/** Push to everyone who keeps the calendar: the showcase grant holders, plus
 *  anyone an admin assigned to the showcase_request notification. */
export async function notifyKeepers(payload: PushPayload): Promise<void> {
  try {
    const [grants, assigned] = await Promise.all([
      supabaseAdmin.from("tool_user_access").select("user_id").eq("tool_key", SHOWCASE_TOOL_KEY),
      supabaseAdmin.from("notification_tool_assignments").select("user_id").eq("tool_key", "showcase_request"),
    ]);
    const ids = new Set<string>();
    for (const r of [...(grants.data ?? []), ...(assigned.data ?? [])]) ids.add((r as { user_id: string }).user_id);
    await Promise.all([...ids].map((id) => sendPushToUser(id, payload).catch(() => 0)));
  } catch (e) {
    console.warn("[showcase-calendar] keeper push failed", e);
  }
}
