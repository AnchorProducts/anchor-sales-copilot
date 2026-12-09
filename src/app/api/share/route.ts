// POST /api/share — turn one document, or a cart of them, into a short link.
//
//   body: { title: string, items: [{ path, name }] }
//   → { code, url }      url = <share base>/s/<code>
//
// Any signed-in user (internal or external rep). Only customer-facing library
// files are accepted — the link is public to whoever receives it.

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { supabaseRoute } from "@/lib/supabase/server";
import { isShareablePath, safeFileStem } from "@/lib/library/docNames";
import { shareBaseUrl, shareSlug, shareUrl } from "@/lib/library/shareLinks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_ITEMS = 60;
async function currentUserId(req: Request): Promise<string | null> {
  try {
    const supabase = await supabaseRoute();
    const { data } = await supabase.auth.getUser();
    if (data?.user) return data.user.id;
  } catch {
    /* fall through to bearer */
  }
  const h = req.headers.get("authorization") || "";
  const token = h.toLowerCase().startsWith("bearer ") ? h.slice(7).trim() : "";
  if (!token) return null;
  const { data } = await supabaseAdmin.auth.getUser(token);
  return data?.user?.id ?? null;
}

function dbError(error: { code?: string }) {
  // 42P01 / PGRST205: the table isn't there yet (migration not run).
  const missing = error.code === "42P01" || error.code === "PGRST205";
  console.error("[share] database error", error);
  return NextResponse.json(
    { error: missing ? "Share links aren't set up yet (database migration pending)." : "Couldn't create the link." },
    { status: 500 },
  );
}

export async function POST(req: Request) {
  const userId = await currentUserId(req);
  if (!userId) return NextResponse.json({ error: "Sign in to share documents." }, { status: 401 });

  const body = await req.json().catch(() => null);
  const rawItems: unknown[] = Array.isArray(body?.items) ? body.items : [];
  if (!rawItems.length) return NextResponse.json({ error: "Nothing to share." }, { status: 400 });
  if (rawItems.length > MAX_ITEMS) {
    return NextResponse.json({ error: `Up to ${MAX_ITEMS} documents per link.` }, { status: 400 });
  }

  const seen = new Set<string>();
  const items: { path: string; name: string }[] = [];
  for (const raw of rawItems) {
    const r = raw as { path?: unknown; name?: unknown };
    const path = String(r?.path ?? "").trim();
    if (!isShareablePath(path)) {
      return NextResponse.json(
        { error: "Internal documents can't be shared outside Anchor." },
        { status: 400 },
      );
    }
    if (seen.has(path)) continue;
    seen.add(path);
    items.push({ path, name: safeFileStem(String(r?.name ?? "")) });
  }

  const title = safeFileStem(String(body?.title ?? "")) || "Anchor Products Documents";

  const base = shareSlug(title);
  // Compared as [path, name] pairs: Postgres hands jsonb back with its keys reordered.
  const pairs = (list: unknown) =>
    JSON.stringify((Array.isArray(list) ? list : []).map((i: { path?: string; name?: string }) => [i?.path, i?.name]));
  const sameItems = pairs(items);

  // Links already using this name: <base>, <base>-2, <base>-3 …
  const { data: taken, error: takenErr } = await supabaseAdmin
    .from("share_links")
    .select("code,items,created_by")
    .ilike("code", `${base}%`);
  if (takenErr) return dbError(takenErr);

  const numbered = new RegExp(`^${base}(?:-(\\d+))?$`, "i");
  const used = new Set<number>();
  for (const row of taken || []) {
    const m = String(row.code).match(numbered);
    if (!m) continue;
    // The same rep sending the same documents under the same name: hand back
    // the link they already have, so one sheet doesn't pile up -2, -3, -4.
    // Another rep gets their own link, which names them as the sender.
    if (row.created_by === userId && pairs(row.items) === sameItems) {
      return NextResponse.json({ code: row.code, url: shareUrl(shareBaseUrl(req), row.code) });
    }
    used.add(m[1] ? Number(m[1]) : 1);
  }

  // First free number (1 = no number). Retry past a race with another rep.
  let n = 1;
  for (let attempt = 0; attempt < 5; attempt++) {
    while (used.has(n)) n++;
    const code = n === 1 ? base : `${base}-${n}`;
    const { error } = await supabaseAdmin
      .from("share_links")
      .insert({ code, title, items, created_by: userId });
    if (!error) return NextResponse.json({ code, url: shareUrl(shareBaseUrl(req), code) });
    if (error.code !== "23505") return dbError(error);
    used.add(n);
  }
  return NextResponse.json({ error: "Couldn't create the link." }, { status: 500 });
}
