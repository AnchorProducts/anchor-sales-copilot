import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { proxyToPortal } from "@/lib/showcase/portal";
import { place } from "@/lib/showcase/calendar";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/* Add photos to a showcase booking.
 *
 *   POST { eventId, photoPaths }   (bearer token, like every /api/showcase route)
 *
 * Photos are published on anchorp.com, which keeps them on a stop. A booking's
 * first photos file that stop (pending — marketing still decides) from the
 * booking's date, place and title, and the booking remembers it; later photos
 * are added to the same stop. Stops are never filed by hand any more: the
 * calendar is where they're added and removed.
 *
 * Who may: proxyToPortal checks the Mobile Showcase list, then the website its
 * own rules. The files went straight to storage first (see upload-url). */

type Booking = {
  id: string;
  kind: string;
  title: string;
  start_date: string;
  city: string | null;
  state: string | null;
  notes: string | null;
  site_stop_id: string | null;
};

export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Expected a JSON body." }, { status: 400 });
  }
  const eventId = String(body.eventId ?? "").trim();
  const photoPaths = Array.isArray(body.photoPaths)
    ? body.photoPaths.map((p) => String(p ?? "").trim()).filter(Boolean)
    : [];
  if (!eventId) return Response.json({ error: "A booking id is required." }, { status: 400 });
  if (!photoPaths.length) return Response.json({ error: "Add at least one photo." }, { status: 400 });

  const { data } = await supabaseAdmin
    .from("showcase_calendar_events")
    .select("id,kind,title,start_date,city,state,notes,site_stop_id")
    .eq("id", eventId)
    .maybeSingle();
  const booking = data as Booking | null;
  if (!booking || booking.kind !== "booking") {
    return Response.json({ error: "That booking is no longer on the calendar." }, { status: 404 });
  }

  // Already has a stop: add to it. A 404 means the website stop was removed
  // there; file a fresh one below.
  if (booking.site_stop_id) {
    const added = await proxyToPortal(req, "/api/showcase/photos", {
      method: "POST",
      body: { stopId: booking.site_stop_id, photoPaths },
    });
    if (added.status !== 404) return added;
  }

  const filed = await proxyToPortal(req, "/api/showcase/submit", {
    method: "POST",
    body: {
      date: booking.start_date,
      city: place(booking) || booking.title,
      event: booking.title,
      ...(booking.notes ? { note: booking.notes } : {}),
      photoPaths,
    },
  });
  if (!filed.ok) return filed;

  const json = (await filed.json().catch(() => null)) as { id?: unknown } | null;
  const stopId = typeof json?.id === "string" ? json.id : null;
  if (stopId) {
    await supabaseAdmin.from("showcase_calendar_events").update({ site_stop_id: stopId }).eq("id", booking.id);
  }
  return Response.json({ ok: true, stopId }, { status: 201 });
}
