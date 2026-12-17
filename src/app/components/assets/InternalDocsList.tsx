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

export default function InternalDocsList({ productId }: { productId: string }) {
  const supabase = useMemo(() => supabaseBrowser(), []);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [product, setProduct] = useState<ProductRow | null>(null);
  const [assets, setAssets] = useState<AssetRow[]>([]);

  // Session token for mobile/new-tab doc opens — a new tab can't send the auth
  // cookie/header, so /api/doc-open accepts it as a ?token= query param.
  const [accessToken, setAccessToken] = useState("");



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
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-[17px] font-semibold text-black">Documents</h2>
            <div className="shrink-0 text-[12px] text-black/50">
              {!loading && !error ? `${assets.length} item${assets.length === 1 ? "" : "s"}` : ""}
            </div>
          </div>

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

    </div>
  );
})}

              </div>
            )}
          </div>
        </section>

        {/* Accessories fills itself from its storage folder, so it gets a note
            instead of the rep-agreement upload form. */}
        {isAccessories && (
          <section className="rounded-[20px] border border-black/[0.07] bg-white p-4 text-sm text-[#76777B] shadow-sm sm:p-5">
            Every accessory data sheet, internal only. New sheets show up here as soon as they&apos;re added to the{" "}
            <span className="font-semibold text-black">accessories-fastners</span> folder in storage.
          </section>
        )}

      </div>
    </main>
  );
}
