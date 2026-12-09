// GET /api/admin/share-usage?path=<file>     — share links that include this file
// GET /api/admin/share-usage?prefix=<folder> — share links with any file in this folder
//   → { count, links: ["Duct-Frame-Documents", …] }
//
// Asked before an admin deletes a sheet (or a whole tackle box), so they can
// use Replace instead and keep links already sent to customers working.
// Best-effort: if share links aren't set up yet it answers 0.

import { NextResponse } from "next/server";
import { supabaseRoute } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const supabase = await supabaseRoute();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { data: prof } = await supabaseAdmin.from("profiles").select("role").eq("id", auth.user.id).maybeSingle();
  if ((prof as { role?: string } | null)?.role !== "admin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const url = new URL(req.url);
  const path = (url.searchParams.get("path") || "").trim();
  const prefix = (url.searchParams.get("prefix") || "").trim().replace(/\/+$/, "");
  if (!path && !prefix) return NextResponse.json({ error: "path or prefix required" }, { status: 400 });

  // The table stays small (one row per link a rep makes), so filter here
  // rather than lean on jsonb operators for the folder case.
  const { data, error } = await supabaseAdmin.from("share_links").select("code,items");
  if (error) return NextResponse.json({ count: 0, links: [] });

  const hits = (data || []).filter((row) =>
    (Array.isArray(row.items) ? row.items : []).some((i: { path?: string }) => {
      const p = String(i?.path || "");
      return path ? p === path : p.startsWith(`${prefix}/`);
    }),
  );
  return NextResponse.json({ count: hits.length, links: hits.map((h) => h.code) });
}
