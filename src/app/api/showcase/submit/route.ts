import { proxyToPortal } from "@/lib/showcase/portal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/* What I've filed, and what came of it. Scoped to the caller by the website.
 * Read by the Photos tab for people who don't keep the schedule.
 *
 * There's no POST any more: stops are added on the calendar, and a booking's
 * photos file its website stop through /api/showcase-calendar/photos. */
export async function GET(req: Request) {
  return proxyToPortal(req, "/api/showcase/submit", { method: "GET" });
}
