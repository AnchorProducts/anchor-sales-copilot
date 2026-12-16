// src/app/api/admin/assets/mirror/route.ts
//
// Copies one stored file to other paths, overwriting what is there. A U-anchor
// model's tackle box lists every membrane folder (u2400/epdm, u2400/kee, ...),
// and a document that covers all membranes is kept as identical copies in each
// folder: the website reads them per folder, and the tackle box collapses the
// copies into one card. Uploads and replacements made in the tackle box land in
// one folder and are mirrored to the rest through here.
import { NextRequest, NextResponse } from "next/server";
import { supabaseRoute } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Only the U-anchor membrane folders (and their subfolders) are mirrored.
const ALLOWED = /^anchor\/u-anchors\/u\d{4}\/[a-z0-9-]+\/(?!.*\.\.)[^?#]+$/i;

async function requireAdmin() {
  const supabase = await supabaseRoute();
  const { data: auth, error } = await supabase.auth.getUser();
  if (error || !auth?.user) return { error: "Unauthorized", status: 401 as const };
  const { data: prof } = await supabaseAdmin.from("profiles").select("role").eq("id", auth.user.id).maybeSingle();
  if (String((prof as { role?: string } | null)?.role || "") !== "admin") return { error: "Forbidden", status: 403 as const };
  return { user: auth.user };
}

export async function POST(req: NextRequest) {
  const gate = await requireAdmin();
  if ("error" in gate) return NextResponse.json({ error: gate.error }, { status: gate.status });

  const body = await req.json().catch(() => ({}));
  const source = String(body?.source || "").replace(/^\/+/, "");
  const destinations: string[] = Array.isArray(body?.destinations)
    ? body.destinations.map((d: unknown) => String(d || "").replace(/^\/+/, ""))
    : [];

  if (!ALLOWED.test(source)) return NextResponse.json({ error: "source is not a U-anchor file" }, { status: 400 });
  const targets = Array.from(new Set(destinations)).filter((d) => d && d !== source);
  if (!targets.length) return NextResponse.json({ results: [] });
  if (targets.some((d) => !ALLOWED.test(d))) {
    return NextResponse.json({ error: "destinations must be U-anchor files" }, { status: 400 });
  }

  const bucket = supabaseAdmin.storage.from("knowledge");
  const results: { path: string; ok: boolean; error?: string }[] = [];
  for (const dest of targets) {
    // Storage copy will not overwrite, so clear the destination first.
    await bucket.remove([dest]);
    const { error } = await bucket.copy(source, dest);
    results.push({ path: dest, ok: !error, error: error?.message });
  }

  const failed = results.filter((r) => !r.ok);
  return NextResponse.json(
    { results, ...(failed.length ? { error: failed.map((f) => `${f.path}: ${f.error}`).join("; ") } : {}) },
    { status: failed.length ? 207 : 200 }
  );
}
