// src/app/api/admin/announcements/route.ts
//
// GET  ?audience=everyone|internal|external → reach (people, push devices,
//      emails) for the preview, plus the recent send history.
// POST { title, body, path?, audience, push, email } → sends the announcement.
// Admin only.
import { NextRequest, NextResponse } from "next/server";
import { supabaseRoute } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { audienceReach, isAudience, sendAnnouncement } from "@/lib/announcements/send";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function requireAdmin() {
  const supabase = await supabaseRoute();
  const { data: auth, error } = await supabase.auth.getUser();
  if (error || !auth?.user) return { error: "Unauthorized", status: 401 as const };
  const { data: prof } = await supabaseAdmin.from("profiles").select("role").eq("id", auth.user.id).maybeSingle();
  if (String((prof as { role?: string } | null)?.role || "") !== "admin") return { error: "Forbidden", status: 403 as const };
  return { user: auth.user };
}

export async function GET(req: NextRequest) {
  const gate = await requireAdmin();
  if ("error" in gate) return NextResponse.json({ error: gate.error }, { status: gate.status });

  const audience = new URL(req.url).searchParams.get("audience") || "everyone";
  if (!isAudience(audience)) return NextResponse.json({ error: "bad audience" }, { status: 400 });

  const reach = await audienceReach(audience);
  const { data: history, error } = await supabaseAdmin
    .from("announcements")
    .select("id,title,body,link_path,audience,via_push,via_email,people,push_devices,emails_sent,created_at,sent_by")
    .order("created_at", { ascending: false })
    .limit(20);

  return NextResponse.json({ reach, history: error ? [] : history || [], historyReady: !error });
}

export async function POST(req: NextRequest) {
  const gate = await requireAdmin();
  if ("error" in gate) return NextResponse.json({ error: gate.error }, { status: gate.status });

  const b = await req.json().catch(() => ({}));
  const title = String(b?.title || "").trim().slice(0, 120);
  const body = String(b?.body || "").trim().slice(0, 2000);
  const rawPath = String(b?.path || "").trim();
  const path = rawPath ? (rawPath.startsWith("/") ? rawPath : `/${rawPath}`) : null;
  const audience = b?.audience;
  const push = !!b?.push;
  const email = !!b?.email;

  if (!title || !body) return NextResponse.json({ error: "Title and message are required." }, { status: 400 });
  if (!isAudience(audience)) return NextResponse.json({ error: "Pick an audience." }, { status: 400 });
  if (!push && !email) return NextResponse.json({ error: "Pick push, email, or both." }, { status: 400 });
  if (path && !/^\/[A-Za-z0-9/_\-?=&.%]*$/.test(path)) {
    return NextResponse.json({ error: "Link must be an in-app path like /assets." }, { status: 400 });
  }

  const result = await sendAnnouncement({ title, body, path, audience, push, email, sentBy: gate.user.id });
  return NextResponse.json({ result });
}
