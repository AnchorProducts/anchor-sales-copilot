import { syncExternalRequests } from "@/lib/showcase/calendarServer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/* POST /api/showcase-calendar/requests/sync
 *
 * Pinged by the database the moment the anchorp.com mobile-showcase form is
 * submitted (trigger showcase_request_ping on site_form_lead). Copies the new
 * submission into showcase_requests and announces it: the Mobile Showcase
 * assignees and the territory's inside reps get a push.
 *
 * No auth, on purpose: the ping carries nothing and this reads the form table
 * itself, and each request is announced at most once (notified_at). Calling it
 * can only do what the next visit to the requests list would do anyway. */
export async function POST() {
  await syncExternalRequests();
  return Response.json({ ok: true });
}
