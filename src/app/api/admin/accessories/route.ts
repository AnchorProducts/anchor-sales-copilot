import { NextRequest, NextResponse } from "next/server";
import { supabaseRoute } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { ingestStorageFile, removeKnowledgeForPath } from "@/lib/knowledge/ingestStorageFile";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/admin/accessories — manage the Accessories sheets from the app.
// Admins only.
//
// The sheets are the files in knowledge/accessories-fastners/. A database
// trigger (migration 20261210_000004) keeps the `assets` list in step with that
// folder — a file added is listed under its own name, a rename follows, a
// delete unlists it — so every action here works on the FILE and lets the
// trigger do the listing. Same as dropping files in the Supabase dashboard, but
// from the Accessories page.
//
//   { action: "sign",    name }          signed URL to upload a new sheet
//   { action: "replace", path }          signed URL to overwrite one (same name)
//   { action: "done",    path }          after an upload: date it, index it
//   { action: "rename",  path, title }   rename the file (the title follows)
//   { action: "delete",  path }          remove the file (and the listing)
//
// Bytes go browser -> Storage on the signed URL, never through this function,
// so big PDFs don't hit Vercel's request-size cap.

const BUCKET = "knowledge";
const FOLDER = "accessories-fastners/";

async function requireAdmin() {
  const supabase = await supabaseRoute();
  const { data: auth, error } = await supabase.auth.getUser();
  if (error || !auth?.user) return { error: "Unauthorized", status: 401 as const };
  const { data: prof } = await supabaseAdmin.from("profiles").select("role").eq("id", auth.user.id).maybeSingle();
  if (String((prof as { role?: string } | null)?.role || "") !== "admin") return { error: "Forbidden", status: 403 as const };
  return { user: auth.user };
}

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

/** A path inside the Accessories folder, or null. One level only. */
function sheetPath(raw: unknown): string | null {
  const p = String(raw ?? "").trim();
  if (!p.startsWith(FOLDER) || p.includes("..")) return null;
  const file = p.slice(FOLDER.length);
  if (!file || file.includes("/")) return null;
  return p;
}

const extOf = (name: string) => {
  const m = name.match(/\.([A-Za-z0-9]+)$/);
  return m ? m[1].toLowerCase() : "";
};

/** What reps will read as the title, made safe for a storage key. */
function cleanTitle(raw: unknown): string {
  return String(raw ?? "")
    .replace(/\.[A-Za-z0-9]+$/, "") // an extension typed by hand
    .replace(/[^A-Za-z0-9 _\-().,&'+]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 150);
}

async function exists(path: string): Promise<boolean> {
  const file = path.slice(FOLDER.length);
  const { data } = await supabaseAdmin.storage.from(BUCKET).list(FOLDER.slice(0, -1), { search: file, limit: 100 });
  return (data ?? []).some((o) => o.name === file);
}

function titleOf(path: string) {
  return path.slice(FOLDER.length).replace(/\.[A-Za-z0-9]+$/, "");
}

/** Index for the copilot, in the background, as other uploads are. */
function index(path: string, userId: string) {
  ingestStorageFile({ path, title: titleOf(path), category: "accessories", productTags: [], createdBy: userId }).catch((err) =>
    console.warn("[admin/accessories] ingestion failed:", err)
  );
}

export async function POST(req: NextRequest) {
  const gate = await requireAdmin();
  if ("error" in gate) return NextResponse.json({ error: gate.error }, { status: gate.status });
  const userId = gate.user.id;

  const body = await req.json().catch(() => null);
  const action = String(body?.action || "");

  if (action === "sign") {
    const name = String(body?.name || "");
    const ext = extOf(name);
    const title = cleanTitle(name);
    if (!ext || !title) return bad("That file needs a name and an extension, like .pdf.");
    const path = `${FOLDER}${title}.${ext}`;
    if (await exists(path)) {
      return bad(`There's already a sheet called "${title}". Use Replace on it to put up a new version.`, 409);
    }
    const { data, error } = await supabaseAdmin.storage.from(BUCKET).createSignedUploadUrl(path);
    if (error || !data) return bad(error?.message || "Could not start the upload.", 500);
    return NextResponse.json({ path, token: data.token });
  }

  if (action === "replace") {
    const path = sheetPath(body?.path);
    if (!path) return bad("Not an Accessories sheet.");
    if (!(await exists(path))) return bad("That sheet isn't there any more.", 404);
    const { data, error } = await supabaseAdmin.storage.from(BUCKET).createSignedUploadUrl(path, { upsert: true });
    if (error || !data) return bad(error?.message || "Could not start the upload.", 500);
    return NextResponse.json({ path, token: data.token });
  }

  if (action === "done") {
    const path = sheetPath(body?.path);
    if (!path) return bad("Not an Accessories sheet.");
    // The trigger lists a new file on its own; a replace keeps the same row,
    // so date it here — that is the "Updated" reps see.
    await supabaseAdmin.from("assets").update({ last_updated: new Date().toISOString() }).eq("path", path);
    index(path, userId);
    return NextResponse.json({ ok: true });
  }

  if (action === "rename") {
    const path = sheetPath(body?.path);
    if (!path) return bad("Not an Accessories sheet.");
    const title = cleanTitle(body?.title);
    if (!title) return bad("Give it a name.");
    const next = `${FOLDER}${title}.${extOf(path)}`;
    if (next === path) return NextResponse.json({ ok: true, path });
    if (next.toLowerCase() !== path.toLowerCase() && (await exists(next))) {
      return bad(`There's already a sheet called "${title}".`, 409);
    }
    const { error } = await supabaseAdmin.storage.from(BUCKET).move(path, next);
    if (error) return bad(error.message, 500);
    await removeKnowledgeForPath(path).catch(() => null);
    index(next, userId);
    return NextResponse.json({ ok: true, path: next });
  }

  if (action === "delete") {
    const path = sheetPath(body?.path);
    if (!path) return bad("Not an Accessories sheet.");
    const { error } = await supabaseAdmin.storage.from(BUCKET).remove([path]);
    if (error) return bad(error.message, 500);
    // The trigger unlists it; this is belt and braces for a row it missed.
    await supabaseAdmin.from("assets").delete().eq("path", path);
    await removeKnowledgeForPath(path).catch(() => null);
    return NextResponse.json({ ok: true });
  }

  return bad("Unknown action.");
}
