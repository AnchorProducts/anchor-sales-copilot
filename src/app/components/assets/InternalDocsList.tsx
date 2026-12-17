"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { OEM_ONLY_MESSAGE, OEM_TOOL_KEY, isOemOnlyBox } from "@/lib/toolAccess";

type ProductRow = { id: string; name: string | null };

type AssetRow = {
  id: string;
  title: string | null;
  category_key: string | null;
  type: string | null;
  path: string;
  visibility: "public" | "internal";
  created_at: string;
  last_updated: string | null;
};

function docOpenHref(path: string, download = true) {
  const p = String(path || "").trim();
  return `/api/doc-open?path=${encodeURIComponent(p)}${download ? "&download=1" : ""}`;
}

function docViewerHref(path: string, title: string | null) {
  const qs = new URLSearchParams({
    path,
    from: typeof window !== "undefined" ? window.location.pathname : "/internal-assets",
    ...(title ? { title } : {}),
  });
  return `/docs/view?${qs.toString()}`;
}

function isMobileDevice() {
  if (typeof navigator === "undefined") return false;
  return /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}
function isDocxPath(path: string) {
  const p = String(path || "").toLowerCase().split("?")[0];
  return p.endsWith(".docx");
}

// "May 12, 2026" — used for the last-updated badge.
function formatDocDate(s: string | null) {
  if (!s) return "—";
  try {
    return new Date(s).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  } catch {
    return s;
  }
}

function shouldDownload(asset: AssetRow) {
  // Word should download, PDF should open
  // Use either category_key OR extension as fallback
  if (asset.category_key === "rep_agreement_docx") return true;
  if (asset.category_key === "rep_agreement_pdf") return false;
  return isDocxPath(asset.path);
}

const ghostBtn =
  "rounded-full px-3 py-1.5 text-[13px] font-semibold text-black/70 hover:bg-black/5 disabled:opacity-50";

export default function InternalDocsList({ productId }: { productId: string }) {
  const supabase = useMemo(() => supabaseBrowser(), []);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [product, setProduct] = useState<ProductRow | null>(null);
  const [assets, setAssets] = useState<AssetRow[]>([]);

  // Session token for mobile/new-tab doc opens — a new tab can't send the auth
  // cookie/header, so /api/doc-open accepts it as a ?token= query param.
  const [accessToken, setAccessToken] = useState("");

  // Admins manage the Accessories sheets right here: upload, replace, rename,
  // delete. See /api/admin/accessories.
  const [isAdmin, setIsAdmin] = useState(false);
  const [busy, setBusy] = useState<string | null>(null); // a path, or "upload"
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [renaming, setRenaming] = useState<{ path: string; value: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);



  async function load() {
    setLoading(true);
    setError(null);

    try {
      if (!productId) {
        setError("Missing product id.");
        setLoading(false);
        return;
      }

      const { data: auth } = await supabase.auth.getUser();
      const user = auth.user;
      if (!user) {
        setError("Not signed in.");
        setLoading(false);
        return;
      }

      const { data: me } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
      setIsAdmin(String((me as { role?: string } | null)?.role || "") === "admin");

      // Capture the access token so mobile/new-tab doc links can authenticate.
      const { data: sessionData } = await supabase.auth.getSession();
      setAccessToken(sessionData?.session?.access_token || "");

      // product title
      const { data: p, error: pErr } = await supabase
        .from("products")
        .select("id,name")
        .eq("id", productId)
        .maybeSingle();

      if (pErr || !p) {
        setError(pErr?.message || "Internal list not found.");
        setLoading(false);
        return;
      }

      // Rep agreements are for OEM-tagged people only, admins included. The
      // database enforces it too; this just says so plainly.
      if (isOemOnlyBox((p as ProductRow).name)) {
        const { data: grant } = await supabase
          .from("tool_user_access")
          .select("tool_key")
          .eq("tool_key", OEM_TOOL_KEY)
          .eq("user_id", user.id)
          .maybeSingle();
        if (!grant) {
          setError(OEM_ONLY_MESSAGE);
          setLoading(false);
          return;
        }
      }

      // docs for this internal list
      const { data: a, error: aErr } = await supabase
        .from("assets")
        .select("id,title,category_key,type,path,visibility,created_at,last_updated")
        .eq("product_id", productId)
        .eq("visibility", "internal")
        .order("created_at", { ascending: false });

      if (aErr) {
        setError(aErr.message);
        setLoading(false);
        return;
      }

      setProduct(p as ProductRow);
      setAssets(((a as AssetRow[]) ?? []) as AssetRow[]);
      setLoading(false);
    } catch (e: any) {
      setError(e?.message || "Failed to load internal documents.");
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productId]);

  const isAccessories = (product?.name || "").trim().toLowerCase() === "accessories";
  const canManage = isAccessories && isAdmin;

  async function accessories(body: Record<string, unknown>) {
    const res = await fetch("/api/admin/accessories", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json?.error || `HTTP ${res.status}`);
    return json as { path?: string; token?: string };
  }

  /** Bytes go straight to Storage on a signed URL; the folder's trigger lists them. */
  async function pushFile(path: string, token: string, file: File, upsert: boolean) {
    const { error: upErr } = await supabase.storage
      .from("knowledge")
      .uploadToSignedUrl(path, token, file, { contentType: file.type || "application/octet-stream", upsert });
    if (upErr) throw new Error(upErr.message);
    await accessories({ action: "done", path });
  }

  function flash(ok: boolean, text: string) {
    setMsg({ ok, text });
    setTimeout(() => setMsg(null), ok ? 2500 : 6000);
  }

  async function uploadSheets(files: FileList | null) {
    if (!files?.length) return;
    setBusy("upload");
    const failed: string[] = [];
    let done = 0;
    for (const file of Array.from(files)) {
      try {
        const sign = await accessories({ action: "sign", name: file.name });
        await pushFile(String(sign.path), String(sign.token), file, false);
        done++;
      } catch (e) {
        failed.push(`${file.name}: ${e instanceof Error ? e.message : "failed"}`);
      }
    }
    setBusy(null);
    await load();
    if (failed.length) flash(false, `${done ? `Added ${done}. ` : ""}${failed.join(" · ")}`);
    else flash(true, done === 1 ? "Sheet added." : `${done} sheets added.`);
  }

  async function replaceSheet(a: AssetRow, file: File | undefined) {
    if (!file) return;
    const want = (a.path.match(/\.([A-Za-z0-9]+)$/)?.[1] || "").toLowerCase();
    const got = (file.name.match(/\.([A-Za-z0-9]+)$/)?.[1] || "").toLowerCase();
    if (want && got !== want) {
      flash(false, `Replace with a .${want} file. For a different kind of file, upload it and delete this one.`);
      return;
    }
    setBusy(a.path);
    try {
      const sign = await accessories({ action: "replace", path: a.path });
      await pushFile(String(sign.path), String(sign.token), file, true);
      await load();
      flash(true, "Replaced. Same sheet, new file.");
    } catch (e) {
      flash(false, e instanceof Error ? e.message : "Replace failed.");
    } finally {
      setBusy(null);
    }
  }

  async function renameSheet() {
    if (!renaming) return;
    const { path, value } = renaming;
    setBusy(path);
    try {
      await accessories({ action: "rename", path, title: value });
      setRenaming(null);
      await load();
      flash(true, "Renamed.");
    } catch (e) {
      flash(false, e instanceof Error ? e.message : "Rename failed.");
    } finally {
      setBusy(null);
    }
  }

  async function deleteSheet(path: string) {
    setBusy(path);
    try {
      await accessories({ action: "delete", path });
      setConfirmDelete(null);
      setAssets((prev) => prev.filter((x) => x.path !== path));
      flash(true, "Deleted.");
    } catch (e) {
      flash(false, e instanceof Error ? e.message : "Delete failed.");
    } finally {
      setBusy(null);
    }
  }

  return (
    // ds-page: clears the desktop sidebar and, on phones, the status bar and the
    // bottom nav — this page used to draw its own full-width header and sat
    // under the sidebar.
    <main className="ds-page">
      <div className="mx-auto max-w-5xl space-y-5 px-4 py-6 sm:px-6">
        <header className="min-w-0">
          <Link
            href="/assets"
            className="hidden text-[13px] font-semibold text-[var(--anchor-green)] hover:underline lg:inline-block"
          >
            ← Resource Library
          </Link>
          <h1 className="mt-1 break-words text-[28px] font-bold leading-tight tracking-[-0.035em] text-black sm:text-[34px]">
            {product?.name || "Internal documents"}
          </h1>
          <p className="mt-1 text-[15px] leading-snug text-[var(--anchor-gray)]">Internal only. Tap a document to open it.</p>
        </header>

        <section className="rounded-[20px] border border-black/[0.07] bg-white p-4 shadow-sm sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-baseline gap-3">
              <h2 className="text-[17px] font-semibold text-black">Documents</h2>
              <span className="text-[12px] text-black/50">
                {!loading && !error ? `${assets.length} item${assets.length === 1 ? "" : "s"}` : ""}
              </span>
            </div>
            {canManage && (
              <label
                className={`inline-flex cursor-pointer items-center rounded-full bg-[#047835] px-4 py-2 text-[13px] font-semibold text-white hover:brightness-110 ${
                  busy ? "pointer-events-none opacity-50" : ""
                }`}
              >
                {busy === "upload" ? "Uploading…" : "+ Upload sheets"}
                <input
                  type="file"
                  multiple
                  accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.png,.jpg,.jpeg,.webp"
                  className="sr-only"
                  onChange={(e) => {
                    uploadSheets(e.target.files);
                    e.target.value = "";
                  }}
                />
              </label>
            )}
          </div>
          {msg && (
            <p role="status" className={`mt-3 text-[13px] font-medium ${msg.ok ? "text-[#047835]" : "text-red-700"}`}>
              {msg.text}
            </p>
          )}

          <div className="mt-4">
            {error ? (
              <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>
            ) : loading ? (
              <div className="rounded-2xl border border-black/10 bg-[#F6F7F8] p-4 text-sm text-black/60">Loading…</div>
            ) : assets.length === 0 ? (
              <div className="rounded-2xl border border-black/10 bg-[#F6F7F8] p-4 text-sm text-black/60">
                No documents yet.
              </div>
            ) : (
              <div className="grid gap-3">
                {assets.map((a) => {
  const isPdf = (p: string) => p.toLowerCase().endsWith(".pdf");

  const isPreviewable = isPdf(a.path);
  // On desktop, PDFs route through the in-app viewer (with a Back button).
  // On mobile, hand the URL straight to the phone's browser so its native
  // PDF viewer renders the file instead of the in-app <object> fallback.
  // Non-PDFs (DOCX, etc.) always go straight to the download URL.
  const mobile = isMobileDevice();
  // New-tab / direct-file opens (mobile preview + downloads) can't send the auth
  // cookie, so append the session token. The in-app viewer (desktop) uses cookies.
  const tokenQS = accessToken ? `&token=${encodeURIComponent(accessToken)}` : "";
  const href = isPreviewable
    ? (mobile ? docOpenHref(a.path, false) + tokenQS : docViewerHref(a.path, a.title))
    : docOpenHref(a.path, true) + tokenQS;
  // Open in a new tab on mobile (or whenever we're going straight to the
  // file URL), so the user can swipe back to the app afterward.
  const openInNewTab = !isPreviewable || mobile;

  return (
    <div
      key={a.id}
      className="w-full overflow-hidden rounded-[20px] border border-[var(--mo-sep)] bg-[var(--surface-card)]"
    >
      <a
        href={href}
        {...(openInNewTab ? { target: "_blank", rel: "noopener noreferrer" } : {})}
        className="block w-full p-4 text-left transition hover:bg-black/[0.03]"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="break-words text-[15px] font-semibold text-black">{a.title || "Untitled"}</div>
            <div className="mt-1 text-[12px] text-[#76777B] truncate">
              {a.category_key || a.type} • {a.visibility}
            </div>
            <div className="mt-1 text-[11px] text-[#76777B]">
              Updated {formatDocDate(a.last_updated ?? a.created_at)}
            </div>
          </div>

          <div className="w-full sm:w-auto sm:shrink-0">
            <div className="inline-flex w-full items-center justify-center rounded-xl bg-[#047835] px-3 py-2 text-[12px] font-semibold text-white whitespace-nowrap sm:w-auto">
              {isPreviewable ? "Open →" : "Download →"}
            </div>
          </div>
        </div>
      </a>

      {canManage && (
        <div className="border-t border-black/5 px-4 py-2.5">
          {renaming?.path === a.path ? (
            <form
              className="flex flex-wrap items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                renameSheet();
              }}
            >
              <label className="sr-only" htmlFor={`rename-${a.id}`}>
                New name
              </label>
              <input
                id={`rename-${a.id}`}
                autoFocus
                value={renaming.value}
                onChange={(e) => setRenaming({ path: a.path, value: e.target.value })}
                className="h-9 min-w-[200px] flex-1 rounded-[10px] border border-black/10 bg-white px-3 text-[14px] outline-none focus:border-[#047835]"
              />
              <button type="button" onClick={() => setRenaming(null)} className={ghostBtn}>
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy === a.path || !renaming.value.trim()}
                className="rounded-full bg-[#047835] px-3.5 py-1.5 text-[13px] font-semibold text-white disabled:opacity-50"
              >
                {busy === a.path ? "Saving…" : "Save name"}
              </button>
            </form>
          ) : confirmDelete === a.path ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="mr-auto text-[13px] text-red-700">Delete this sheet for everyone? It can&apos;t be undone.</span>
              <button type="button" onClick={() => setConfirmDelete(null)} className={ghostBtn}>
                Keep
              </button>
              <button
                type="button"
                disabled={busy === a.path}
                onClick={() => deleteSheet(a.path)}
                className="rounded-full bg-red-600 px-3.5 py-1.5 text-[13px] font-semibold text-white hover:bg-red-700 disabled:opacity-50"
              >
                {busy === a.path ? "Deleting…" : "Yes, delete"}
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-1">
              <label className={`${ghostBtn} cursor-pointer ${busy ? "pointer-events-none opacity-50" : ""}`}>
                {busy === a.path ? "Replacing…" : "Replace"}
                <input
                  type="file"
                  className="sr-only"
                  onChange={(e) => {
                    replaceSheet(a, e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
              </label>
              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={() => {
                  setConfirmDelete(null);
                  setRenaming({ path: a.path, value: a.title || "" });
                }}
                className={ghostBtn}
              >
                Rename
              </button>
              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={() => {
                  setRenaming(null);
                  setConfirmDelete(a.path);
                }}
                className={`${ghostBtn} text-red-700 hover:bg-red-50`}
              >
                Delete
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
})}

              </div>
            )}
          </div>
        </section>

        {/* Accessories lists whatever is in its storage folder; admins manage
            the files with the buttons above. */}
        {isAccessories && (
          <section className="rounded-[20px] border border-black/[0.07] bg-white p-4 text-sm text-[#76777B] shadow-sm sm:p-5">
            Every accessory data sheet, internal only. {canManage
              ? "A sheet's file name is the title reps see, so name it the way it should read. Replace keeps the same sheet and swaps in the new file."
              : "Ask an admin to add or update a sheet."}
          </section>
        )}

      </div>
    </main>
  );
}
