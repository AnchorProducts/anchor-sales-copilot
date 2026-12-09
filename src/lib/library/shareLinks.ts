// Server-only. Look up and serve share links (see migration 20261209_000001).

import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { externalAppUrl } from "@/lib/appUrl";
import { contentDisposition, contentTypeForPath, isShareablePath, niceFileName } from "@/lib/library/docNames";
import { signStorageUrl } from "@/lib/storage/signedLinks";

export type ShareItem = { path: string; name: string };
export type ShareLink = {
  code: string;
  title: string;
  items: ShareItem[];
  created_by: string | null;
  created_at: string;
};

/* A share link is just the document or package name:
 *     /s/Duct-Frame-Sales-Sheet
 *     /s/Duct-Frame-Documents      (and -2, -3 … for different carts given
 *                                   the same name)
 * The `code` column holds that slug. Matching ignores case, so a link typed
 * from an email still works. */
export const SHARE_CODE_RE = /^[A-Za-z0-9-]{1,100}$/;

export function shareSlug(title: string): string {
  const slug = String(title || "")
    .replace(/&/g, "and")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/, "");
  return slug || "Documents";
}

export function shareUrl(base: string, code: string): string {
  return `${base}/s/${code}`;
}

export async function getShareLink(param: string): Promise<ShareLink | null> {
  const code = String(param || "").trim();
  if (!SHARE_CODE_RE.test(code)) return null;
  // ilike is safe here: the slug alphabet has no % or _ wildcards.
  const { data, error } = await supabaseAdmin
    .from("share_links")
    .select("code,title,items,created_by,created_at")
    .ilike("code", code)
    .limit(1)
    .maybeSingle();
  if (error || !data) return null;
  const items = (Array.isArray(data.items) ? data.items : []).filter(
    (i: ShareItem) => i && isShareablePath(i.path),
  );
  return { ...(data as ShareLink), items };
}

/** Whether a shared file is still in storage (deleted sheets break links). */
export async function fileStillExists(path: string): Promise<boolean> {
  // A folder listing, not storage.exists(): exists() reports a missing file and
  // a storage hiccup the same way. Here a real failure comes back as an error,
  // and then we assume the file is there rather than tell a customer it's gone.
  const i = path.lastIndexOf("/");
  const dir = i > 0 ? path.slice(0, i) : "";
  const name = path.slice(i + 1);
  const { data, error } = await supabaseAdmin.storage.from("knowledge").list(dir, { search: name, limit: 100 });
  if (error) return true;
  return (data || []).some((f) => f.name === name);
}

/** Best-effort open counter; never blocks or fails the page. */
export function recordShareOpen(code: string) {
  void (async () => {
    try {
      const { data } = await supabaseAdmin.from("share_links").select("open_count").eq("code", code).maybeSingle();
      await supabaseAdmin
        .from("share_links")
        .update({ open_count: (data?.open_count ?? 0) + 1, last_opened_at: new Date().toISOString() })
        .eq("code", code);
    } catch {
      /* ignore */
    }
  })();
}

/** Base the public link is written on. Customers never see "internal" in it. */
export function shareBaseUrl(req: Request): string {
  const configured = String(process.env.NEXT_PUBLIC_SHARE_BASE_URL || "").trim();
  if (configured) return configured.replace(/\/+$/, "");
  const origin = new URL(req.url).origin;
  // Local dev: link to the dev server, where the code actually is.
  if (/localhost|127\.0\.0\.1/.test(origin)) return origin;
  return externalAppUrl("").replace(/\/+$/, "");
}

/**
 * Stream one stored file back under a readable name. Streamed, so a 20 MB sales
 * sheet isn't held to the 4.5 MB cap on a buffered function response.
 */
export async function streamStoredFile(
  path: string,
  displayName: string,
  disposition: "inline" | "attachment",
  extraHeaders: Record<string, string> = {},
): Promise<Response | null> {
  const signed = await signStorageUrl("knowledge", path);
  if (!signed) return null;
  const upstream = await fetch(signed);
  if (!upstream.ok || !upstream.body) return null;

  const fileName = niceFileName(displayName, path);
  const headers: Record<string, string> = {
    "Content-Type": contentTypeForPath(path),
    "Content-Disposition": contentDisposition(disposition, fileName),
    "X-Content-Type-Options": "nosniff",
    ...extraHeaders,
  };
  const len = upstream.headers.get("content-length");
  if (len) headers["Content-Length"] = len;
  // SVG can carry script; never let it run on our origin.
  if (path.toLowerCase().endsWith(".svg")) headers["Content-Security-Policy"] = "sandbox";
  return new Response(upstream.body, { status: 200, headers });
}
