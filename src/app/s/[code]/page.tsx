// /s/<code> — the public page a share link opens.
//
// One PDF or image: straight to the file, under its readable name.
// Anything else: a short Anchor-branded list — view or download each document,
// or all of them as one zip named after the package.
//
// Public: whoever has the link is usually a customer with no account, so the
// app's chrome (nav, install gate, help) is kept off /s/* — see the
// HIDE_PREFIXES lists and lib/installGate.

import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { extOf } from "@/lib/assets/storagePrefixes";
import { niceFileName, urlFileName } from "@/lib/library/docNames";
import { fileStillExists, getShareLink, recordShareOpen } from "@/lib/library/shareLinks";
import DownloadAllButton from "./DownloadAllButton";

export const dynamic = "force-dynamic";

const OPENS_IN_BROWSER = new Set(["pdf", "png", "jpg", "jpeg", "webp", "gif"]);
// Videos play on this page (preload="none": nothing is fetched until Play).
const VIDEO_EXTS = new Set(["mp4", "mov", "m4v", "webm"]);

function fileHref(code: string, n: number, fileName: string, download = false) {
  return `/s/${code}/${n}/${urlFileName(fileName)}${download ? "?download=1" : ""}`;
}

export async function generateMetadata({ params }: { params: Promise<{ code: string }> }): Promise<Metadata> {
  const { code } = await params;
  const link = await getShareLink(code);
  return {
    title: link ? `${link.title} | Anchor Products` : "Anchor Products",
    robots: { index: false, follow: false },
  };
}

export default async function SharePage({ params }: { params: Promise<{ code: string }> }) {
  // The segment is the link's name ("Duct-Frame-Documents-2"); matched ignoring case.
  const { code: param } = await params;
  const link = await getShareLink(param);
  if (!link || link.items.length === 0) notFound();
  const code = link.code;

  // A sheet deleted since the link was sent (rather than Replaced) is marked
  // "No longer available" instead of offering buttons that fail.
  const present = await Promise.all(link.items.map((it) => fileStillExists(it.path)));
  const files = link.items.map((it, i) => ({
    n: i + 1,
    fileName: niceFileName(it.name, it.path),
    ext: extOf(it.path),
    available: present[i],
  }));
  const available = files.filter((f) => f.available);

  if (files.length === 1 && files[0].available && OPENS_IN_BROWSER.has(files[0].ext)) {
    redirect(fileHref(code, 1, files[0].fileName));
  }

  recordShareOpen(code);

  let sender = "";
  if (link.created_by) {
    const { data } = await supabaseAdmin
      .from("profiles")
      .select("full_name")
      .eq("id", link.created_by)
      .maybeSingle();
    sender = String(data?.full_name || "").trim();
  }

  return (
    <main className="min-h-dvh bg-[var(--surface-page)] px-4 pb-16" style={{ paddingTop: "calc(env(safe-area-inset-top) + 2rem)" }}>
      <div className="mx-auto max-w-2xl">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/anchorp.svg" alt="Anchor Products" className="h-8 w-auto" />

        <h1 className="mt-6 text-2xl font-semibold tracking-tight text-[var(--anchor-deep)]">{link.title}</h1>
        <p className="mt-1 text-sm text-[var(--anchor-gray)]">
          {files.length} document{files.length === 1 ? "" : "s"}
          {sender ? ` · Sent by ${sender}, Anchor Products` : " · From Anchor Products"}
        </p>

        {available.length < files.length && (
          <div className="mt-5 rounded-[14px] border border-[var(--border-default)] bg-[var(--surface-card)] p-4 text-sm text-[var(--anchor-gray)]">
            {available.length === 0
              ? "These documents are no longer available. They may have been updated — please ask "
              : "Some of these documents are no longer available. For the current version, please ask "}
            {sender || "your Anchor Products representative"} for a new link.
          </div>
        )}

        {available.length > 1 && (
          <div className="mt-5">
            <DownloadAllButton
              title={link.title}
              entries={available.map((f) => ({ url: fileHref(code, f.n, f.fileName, true), fileName: f.fileName }))}
            />
          </div>
        )}

        <ul className="mt-5 grid gap-2">
          {files.map((f) => (
            <li
              key={f.n}
              className="overflow-hidden rounded-[18px] border border-[var(--border-default)] bg-[var(--surface-card)]"
            >
              {f.available && VIDEO_EXTS.has(f.ext) && (
                <video
                  src={fileHref(code, f.n, f.fileName)}
                  controls
                  playsInline
                  preload="none"
                  className="aspect-video w-full bg-black"
                  aria-label={f.fileName}
                />
              )}
              <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div className={`break-words text-sm font-semibold ${f.available ? "text-[var(--anchor-deep)]" : "text-[var(--anchor-gray)]"}`}>
                  {f.fileName}
                </div>
                <div className="mt-0.5 text-[12px] uppercase tracking-wide text-[var(--anchor-gray)]">{f.ext}</div>
              </div>
              {!f.available ? (
                <span className="shrink-0 rounded-full bg-black/5 px-3 py-1.5 text-[12px] font-semibold text-[var(--anchor-gray)]">
                  No longer available
                </span>
              ) : (
              <div className="flex shrink-0 gap-2">
                {OPENS_IN_BROWSER.has(f.ext) && (
                  <a
                    href={fileHref(code, f.n, f.fileName)}
                    className="inline-flex flex-1 items-center justify-center rounded-xl bg-[var(--anchor-green)] px-4 py-2 text-[13px] font-semibold text-white sm:flex-none"
                  >
                    View
                  </a>
                )}
                <a
                  href={fileHref(code, f.n, f.fileName, true)}
                  download={f.fileName}
                  className="inline-flex flex-1 items-center justify-center rounded-xl border border-[var(--anchor-green)] px-4 py-2 text-[13px] font-semibold text-[var(--anchor-green)] sm:flex-none"
                >
                  Download
                </a>
              </div>
              )}
              </div>
            </li>
          ))}
        </ul>

        <p className="mt-8 text-[12px] text-[var(--anchor-gray)]">
          Questions? Reply to the email this link came in, or visit{" "}
          <a href="https://www.anchorp.com" className="underline">anchorp.com</a>.
        </p>
      </div>
    </main>
  );
}
