import { proxyToPortal } from "@/lib/showcase/portal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/* The whole showcase schedule, with every photo, for the people who keep it —
 * read by the Photos tab to show each booking's photos.
 *
 * Who counts as a keeper is decided by the website (403 for everyone else), not
 * here — this route only adds our own assigned-list gate in front of it. Stops
 * are no longer edited from the app: bookings live on the calendar, and photos
 * go through /api/showcase-calendar/photos. */

export async function GET(req: Request) {
  return proxyToPortal(req, "/api/showcase/stops", { method: "GET" });
}
