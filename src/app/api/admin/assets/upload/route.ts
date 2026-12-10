import { NextRequest, NextResponse } from "next/server";
import { supabaseRoute } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { ingestStorageFile } from "@/lib/knowledge/ingestStorageFile";
import { isArchivePath, withArchivePrefix } from "@/lib/library/archive";
import { sendPushToTool } from "@/lib/push/send";
import { emailToolUsers } from "@/lib/push/recipients";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Maps the asset category to the filename token that tabFromPath() recognizes
// in ProductTackleBox. The tab grouping reads filenames, not folders, so we
// prefix uploaded files with the category token to guarantee they land on the
// right tab regardless of how the user named the source file.
// Keys here are the REAL `asset_categories.key` values, which the Anchor
// Internal Portal owns. They are not free-form labels: `assets.category_key`
// is NOT NULL with a foreign key onto that table, so a key that isn't a row
// there cannot be stored at all.
const CATEGORY_FILENAME_PREFIX: Record<string, string> = {
  spec_document: "spec-",
  spec: "spec-",
  data_sheet: "data-sheet-",
  sales_sheet: "sales-sheet-",
  install_guide: "install-sheet-",
  intake_form: "intake-",
  test_reports: "test-report-",
  pricebook: "pricebook-",
  manufacturer_approval_letters: "approval-",
  presentations: "presentation-",
  case_studies: "case-study-",
  internal_document: "internal-document-",
  fab_sheet: "fab-sheet-",
  assembly: "assembly-",
  cad: "cad-",
  pictures: "",
};

function normalizePrefix(p: string) {
  return String(p || "").trim().replace(/^\/+|\/+$/g, "");
}

function sanitizeFilename(name: string) {
  return String(name || "")
    .replace(/[^a-zA-Z0-9._-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function cleanPath(p: string) {
  return String(p || "")
    .trim()
    .replace(/^\/+/, "")
    .replace(/\\/g, "/");
}

function basename(p: string) {
  const s = String(p || "");
  const i = s.lastIndexOf("/");
  return i >= 0 ? s.slice(i + 1) : s;
}

function extensionOf(name: string) {
  const dot = String(name || "").lastIndexOf(".");
  return dot > 0 ? String(name).slice(dot) : "";
}

// True only if a storage object already exists at exactly this path. Replace
// may only overwrite an existing library item — never create a new file — so a
// stale path can't be used to smuggle bytes into an unexpected location.
async function storageFileExists(path: string): Promise<boolean> {
  const slash = path.lastIndexOf("/");
  const dir = slash >= 0 ? path.slice(0, slash) : "";
  const name = slash >= 0 ? path.slice(slash + 1) : path;
  if (!name) return false;
  const { data, error } = await supabaseAdmin.storage
    .from("knowledge")
    .list(dir, { limit: 1000, search: name });
  if (error || !data) return false;
  return data.some((e: any) => String(e?.name) === name);
}

// A new upload never overwrites anything: if the name is taken in this folder
// (a product can carry several sales/data/install sheets), it gets the first
// free "-2", "-3"… suffix. Overwriting an existing file is what Replace is for.
async function firstFreePath(folder: string, name: string): Promise<string> {
  const { data } = await supabaseAdmin.storage
    .from("knowledge")
    .list(folder, { limit: 1000 });
  const taken = new Set((data ?? []).map((e: any) => String(e?.name).toLowerCase()));
  if (!taken.has(name.toLowerCase())) return `${folder}/${name}`;
  const ext = extensionOf(name);
  const stem = ext ? name.slice(0, -ext.length) : name;
  for (let n = 2; ; n++) {
    const candidate = `${stem}-${n}${ext}`;
    if (!taken.has(candidate.toLowerCase())) return `${folder}/${candidate}`;
  }
}

// Older clients (and this route's own earlier guesses) used names that were
// never rows in asset_categories — "install_sheet", "intake_forms",
// "approval_letters", "other". Translate those to the real key rather than
// failing the insert, so an admin on a cached page still gets a usable row.
// There is deliberately no entry for "other": the table has no general bucket,
// so a caller sending it must pick a real category.
const CATEGORY_ALIASES: Record<string, string> = {
  install_sheet: "install_guide",
  install_manual: "install_guide",
  install: "install_guide",
  intake_forms: "intake_form",
  intake: "intake_form",
  approval_letters: "manufacturer_approval_letters",
  approval: "manufacturer_approval_letters",
  presentation: "presentations",
  case_study: "case_studies",
  case: "case_studies",
  internal: "internal_document",
  internal_doc: "internal_document",
  fab: "fab_sheet",
  fab_sheets: "fab_sheet",
  fabrication: "fab_sheet",
  assembly_instructions: "assembly",
  cad_file: "cad",
  cad_files: "cad",
  drawings: "cad",
  sales: "sales_sheet",
  data: "data_sheet",
  test: "test_reports",
  pricing: "pricebook",
  pics: "pictures",
};

/** Resolve whatever the client sent to a key that really exists, or null.
 *  Returns the live key list too, so a failure can say what IS available
 *  instead of only what was tried. */
async function resolveValidCategoryKey(
  category: string,
): Promise<{ key: string | null; available: string[] }> {
  const { data, error } = await supabaseAdmin.from("asset_categories").select("key");
  if (error || !Array.isArray(data)) return { key: null, available: [] };

  const valid = new Set(data.map((r: any) => String(r.key)));
  const available = Array.from(valid).sort();

  const raw = String(category || "").trim();
  // An exact key always wins, so a value that is genuinely a row (e.g. "spec",
  // which exists alongside "spec_document") is never rewritten by an alias.
  if (valid.has(raw)) return { key: raw, available };

  const alias = CATEGORY_ALIASES[raw];
  if (alias && valid.has(alias)) return { key: alias, available };

  return { key: null, available };
}

export async function POST(req: NextRequest) {
  try {
    if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
      return NextResponse.json(
        { error: "Server is missing SUPABASE_SERVICE_ROLE_KEY — admin uploads cannot bypass RLS." },
        { status: 500 }
      );
    }

    const supabase = await supabaseRoute();
    const { data: { user }, error: authErr } = await supabase.auth.getUser();
    if (authErr || !user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { data: prof } = await supabaseAdmin
      .from("profiles")
      .select("role, full_name")
      .eq("id", user.id)
      .maybeSingle();

    const role = String((prof as any)?.role || "");
    if (role !== "admin") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    // Two-phase JSON flow. The browser uploads the file bytes straight to
    // Supabase Storage via a signed upload URL ("sign" phase), then calls back
    // so we can record the assets row and kick off ingestion ("commit" phase).
    // Keeping bytes off this serverless function dodges Vercel's ~4.5MB
    // request-body cap that large docs/photos exceed.
    const body = await req.json().catch(() => null);
    const phase = String(body?.phase || "").trim();
    const prefix = normalizePrefix(String(body?.prefix || ""));
    const category = String(body?.category || "other").trim();

    // Archiving is orthogonal to category: the file keeps its category (a
    // retired sales sheet is still a sales sheet) and additionally carries the
    // ARCHIVE- name marker. Archived material is internal by definition — it is
    // superseded, so it must never reach a customer — which also keeps it out
    // of the public Webflow feed via the existing internal-path gate.
    const archive = body?.archive === true;
    // Internal documents and fab sheets are internal by definition, whatever
    // the client sent.
    const visibility =
      archive || category === "internal_document" || category === "fab_sheet" || category === "accessories"
        ? "internal"
        : String(body?.visibility || "public").trim();

    // ── Replace-in-place ──────────────────────────────────────────────────
    // Overwrite the bytes of an EXISTING library file at its exact path. The
    // path never changes, so every link pointing at it (Webflow CMS, share
    // links) keeps resolving — the doc just updates everywhere at once. No new
    // assets row is created; the existing one already points at this path. We
    // re-ingest so the copilot answers from the new content. Handled before the
    // prefix guard because a replace targets a full path, not a folder prefix.
    const replacePath = cleanPath(String(body?.replacePath || (body?.replace ? body?.path : "")));
    if (phase === "sign" && replacePath) {
      if (replacePath.includes("..")) {
        return NextResponse.json({ error: "Invalid path" }, { status: 400 });
      }
      if (!(await storageFileExists(replacePath))) {
        return NextResponse.json(
          { error: "No existing file at that path to replace." },
          { status: 404 },
        );
      }
      const { data, error } = await supabaseAdmin.storage
        .from("knowledge")
        .createSignedUploadUrl(replacePath, { upsert: true });
      if (error || !data) {
        return NextResponse.json(
          { error: error?.message || "Could not create upload URL" },
          { status: 500 },
        );
      }
      return NextResponse.json({
        path: replacePath,
        name: basename(replacePath),
        token: data.token,
        signedUrl: data.signedUrl,
        replace: true,
      });
    }
    if (phase === "commit" && body?.replace === true) {
      if (!replacePath) {
        return NextResponse.json({ error: "Missing path" }, { status: 400 });
      }
      // Re-index the freshly overwritten file (idempotent — drops stale chunks,
      // re-embeds, refreshes updated_at). Reuse the existing row's title/
      // category when we have one so the doc's identity is preserved.
      try {
        const { data: kd } = await supabaseAdmin
          .from("knowledge_documents")
          .select("title,category")
          .eq("source_path", replacePath)
          .maybeSingle();
        ingestStorageFile({
          path: replacePath,
          title: String((kd as any)?.title || basename(replacePath)),
          category: (kd as any)?.category ?? (category === "other" ? null : category),
          productTags: [],
          createdBy: user.id,
        }).catch((err) => console.warn("[admin/assets/upload] replace ingestion failed:", err));
      } catch (err) {
        console.warn("[admin/assets/upload] replace ingestion threw:", err);
      }

      // Tell whoever is assigned to "Document replaced". Fired here rather than
      // from a DB trigger so it goes exactly once per completed replace, and can
      // name the file and the person who did it. Best-effort: a notification
      // failure must never fail the replace, which has already happened.
      try {
        const name = basename(replacePath);
        const who = String((prof as any)?.full_name || "").trim() || user.email || "Someone";
        void sendPushToTool("document_replaced", {
          title: "Document replaced",
          body: `${who} replaced ${name}.`,
          url: "/admin/knowledge",
          tag: `doc-replaced-${replacePath}`,
        });
        void emailToolUsers("document_replaced", {
          subject: `Document replaced — ${name}`,
          text:
            `${who} replaced a document in the resource library.\n\n` +
            `File: ${name}\nPath: ${replacePath}\n\n` +
            `The link is unchanged — anyone opening it now gets the new version.`,
        });
      } catch (err) {
        console.warn("[admin/assets/upload] replace notify failed:", err);
      }

      return NextResponse.json({ path: replacePath, name: basename(replacePath), replaced: true });
    }

    if (!prefix) {
      return NextResponse.json({ error: "Missing prefix" }, { status: 400 });
    }

    // ── Phase 1: mint a signed upload URL ─────────────────────────────────
    if (phase === "sign") {
      const fileName = String(body?.fileName || "").trim();
      if (!fileName) {
        return NextResponse.json({ error: "Missing file" }, { status: 400 });
      }

      const baseName = sanitizeFilename(fileName);

      // The category token goes in the name so tabFromPath() files it under
      // Sales/Data/etc. — and stays there when archived, so an archived sales
      // sheet still shows up when someone filters for sales sheets.
      const categoryPrefix = CATEGORY_FILENAME_PREFIX[category] ?? "";
      const alreadyTagged =
        categoryPrefix &&
        baseName.toLowerCase().includes(categoryPrefix.replace(/-$/, ""));
      let finalName = alreadyTagged ? baseName : `${categoryPrefix}${baseName}`;
      if (archive) finalName = withArchivePrefix(finalName);

      const folder = visibility === "internal" ? `${prefix}/internal` : prefix;
      const path = await firstFreePath(folder, finalName);
      finalName = basename(path);

      const { data, error } = await supabaseAdmin.storage
        .from("knowledge")
        .createSignedUploadUrl(path);

      if (error || !data) {
        return NextResponse.json(
          { error: error?.message || "Could not create upload URL" },
          { status: 500 }
        );
      }

      return NextResponse.json({
        path,
        name: finalName,
        token: data.token,
        signedUrl: data.signedUrl,
      });
    }

    // ── Phase 2: record the assets row + ingest the uploaded file ─────────
    const productId = String(body?.productId || "").trim() || null;
    const userTitle = String(body?.title || "").trim();
    const assetType = String(body?.type || "document").trim();
    const path = String(body?.path || "").trim();
    const finalName = String(body?.name || "").trim() || (path.split("/").pop() || "");

    if (!path) {
      return NextResponse.json({ error: "Missing path" }, { status: 400 });
    }
    // Guard: the committed path must live under the prefix we'd sign for.
    const folder = visibility === "internal" ? `${prefix}/internal` : prefix;
    if (!path.startsWith(`${folder}/`)) {
      return NextResponse.json({ error: "Invalid storage path" }, { status: 400 });
    }
    // The commit must agree with what we signed. Without this, an archive
    // commit could attach a plain title to an ARCHIVE- file (or the reverse),
    // and the two halves of the library would disagree about what's archived.
    if (archive !== isArchivePath(path)) {
      return NextResponse.json({ error: "Archive flag does not match the file name." }, { status: 400 });
    }

    // The title carries the marker too, because the All Documents list shows
    // titles, not file names.
    const displayTitle = archive
      ? withArchivePrefix(userTitle || finalName)
      : userTitle || finalName;

    // Insert the assets-table row server-side so the FK to asset_categories
    // can be satisfied with a value we *know* exists. Done via supabaseAdmin
    // so RLS doesn't block. Non-fatal: if it fails, the storage file is
    // already in place and the library will still surface it via folder
    // listing.
    let rowResult: { ok: boolean; error?: string; id?: string; category_key?: string } = { ok: false };
    if (productId) {
      const { key: resolvedKey, available } = await resolveValidCategoryKey(category);
      if (!resolvedKey) {
        rowResult = {
          ok: false,
          error:
            `"${category}" is not an asset category. Valid categories are: ` +
            `${available.join(", ") || "(none — asset_categories is empty or unreadable)"}`,
        };
      } else {
        const { data: ins, error: insErr } = await supabaseAdmin
          .from("assets")
          .insert({
            product_id: productId,
            title: displayTitle,
            type: assetType,
            category_key: resolvedKey,
            path,
            visibility,
          })
          .select("id")
          .single();
        if (insErr) {
          console.error("[admin/assets/upload] assets row insert failed:", insErr);
          rowResult = { ok: false, error: insErr.message };
        } else {
          rowResult = { ok: true, id: ins?.id, category_key: resolvedKey };
        }
      }
    }

    // Fire-and-forget RAG ingestion: extract text, chunk, embed, and persist
    // to knowledge_documents/knowledge_chunks so the chatbot can quote from
    // newly uploaded docs. Non-text files (images, CAD, PDFs, etc.) short-
    // circuit inside the helper — they don't get embedded. Wrapped in
    // try/catch AND .catch so neither a synchronous throw at call-site nor
    // an async rejection can ever fail the upload response.
    //
    // Archived docs are deliberately NOT ingested. They are superseded by
    // definition, so letting the copilot quote them would put retired numbers
    // in front of a rep. They stay browsable and downloadable in the library —
    // they just aren't an answer source.
    if (!archive) {
      try {
        ingestStorageFile({
          path,
          title: displayTitle,
          category,
          productTags: [],
          createdBy: user.id,
        }).catch((err) => console.warn("[admin/assets/upload] ingestion failed:", err));
      } catch (err) {
        console.warn("[admin/assets/upload] ingestion threw synchronously:", err);
      }
    }

    return NextResponse.json({
      path,
      name: finalName,
      archive,
      row: rowResult,
    });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Upload failed" }, { status: 500 });
  }
}
