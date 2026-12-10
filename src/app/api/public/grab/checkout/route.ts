// PUBLIC (aisle token) — taking stock from a group QR code with no order.
//
//   POST   { token, name, email, reason, items: [...] , website? }
//          → { id, poll } creates a pending request and notifies every admin.
//          Nothing leaves the shelf until an admin approves.
//   GET    ?token=&id=&poll=  → { request } so the waiting phone sees the decision
//   DELETE { token, id, poll } → cancel while still pending
//
// `poll` is a per-request secret returned only to the phone that created it, so
// one person can't read or cancel another's request by guessing ids.

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { clean } from "@/lib/inventory/server";
import { parseLines } from "@/lib/inventory/grab";
import { aisleTokenOk, getRequest, nameLines, notifyAdminsOfRequest } from "@/lib/inventory/checkout";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const INVALID = { error: "This pickup link is invalid or disabled." };

const HITS = new Map<string, number[]>();
function rateLimited(ip: string): boolean {
  const now = Date.now();
  const recent = (HITS.get(ip) || []).filter((t) => now - t < 60_000);
  recent.push(now);
  HITS.set(ip, recent);
  return recent.length > 10;
}

function clientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for") || "";
  return clean(fwd.split(",")[0]) || clean(req.headers.get("x-real-ip")) || "unknown";
}

async function owned(id: string, poll: string): Promise<boolean> {
  if (!id || !poll) return false;
  const { data } = await supabaseAdmin
    .from("marketing_checkout_requests")
    .select("poll_token")
    .eq("id", id)
    .maybeSingle();
  return Boolean(data && (data as { poll_token: string }).poll_token === poll);
}

export async function POST(req: Request) {
  const ip = clientIp(req);
  if (rateLimited(ip)) {
    return NextResponse.json({ error: "Too many requests too fast — try again in a minute." }, { status: 429 });
  }
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  if (clean(body.website)) return NextResponse.json({ ok: true }); // honeypot
  if (!(await aisleTokenOk(clean(body.token)))) return NextResponse.json(INVALID, { status: 404 });

  const name = clean(body.name).slice(0, 120);
  const email = clean(body.email).slice(0, 200);
  const reason = clean(body.reason).slice(0, 1000);
  if (!name) return NextResponse.json({ error: "Enter your name." }, { status: 400 });
  if (!EMAIL_RE.test(email)) return NextResponse.json({ error: "Enter a valid email." }, { status: 400 });
  if (!reason) return NextResponse.json({ error: "Say what it's for, so an admin can approve it." }, { status: 400 });

  const parsed = parseLines(body);
  if (!parsed.length) return NextResponse.json({ error: "Pick at least one item." }, { status: 400 });
  if (parsed.length > 100) return NextResponse.json({ error: "Too many items at once." }, { status: 400 });
  const lines = await nameLines(parsed);
  if (!lines.length) return NextResponse.json({ error: "Those items are no longer stocked." }, { status: 409 });

  const { data, error } = await supabaseAdmin
    .from("marketing_checkout_requests")
    .insert({ requested_name: name, requested_email: email, reason, lines, ip })
    .select("id,poll_token")
    .single();
  if (error || !data) return NextResponse.json({ error: "Couldn't send the request. Try again." }, { status: 500 });

  const row = data as { id: string; poll_token: string };
  await notifyAdminsOfRequest({ id: row.id, requested_name: name, requested_email: email, reason, lines });
  return NextResponse.json({ id: row.id, poll: row.poll_token }, { status: 201 });
}

export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  if (!(await aisleTokenOk(clean(p.get("token"))))) return NextResponse.json(INVALID, { status: 404 });
  const id = clean(p.get("id"));
  if (!(await owned(id, clean(p.get("poll"))))) {
    return NextResponse.json({ error: "That request isn't yours." }, { status: 404 });
  }
  const request = await getRequest(id);
  if (!request) return NextResponse.json({ error: "That request is no longer there." }, { status: 404 });
  // The phone already knows its own email; don't echo it.
  return NextResponse.json({ request: { ...request, requested_email: undefined } });
}

export async function DELETE(req: Request) {
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || !(await aisleTokenOk(clean(body.token)))) return NextResponse.json(INVALID, { status: 404 });
  const id = clean(body.id);
  if (!(await owned(id, clean(body.poll)))) {
    return NextResponse.json({ error: "That request isn't yours." }, { status: 404 });
  }
  const { data } = await supabaseAdmin
    .from("marketing_checkout_requests")
    .update({ status: "cancelled", decided_at: new Date().toISOString() })
    .eq("id", id)
    .eq("status", "pending")
    .select("id")
    .maybeSingle();
  if (!data) return NextResponse.json({ error: "An admin already decided it." }, { status: 409 });
  return NextResponse.json({ ok: true });
}
