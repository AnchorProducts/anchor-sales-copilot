"use client";

/* Sending documents to a customer.
 *
 *   ShareDialog     — one sheet ("Share" on a tackle box row) or the whole cart:
 *                     makes a short link, then Copy / Email / Share / Download.
 *   ShareCartButton — the floating "Cart · 3" pill that opens the cart. Mounted
 *                     on the library and every tackle box; the cart itself lives
 *                     in localStorage (lib/library/shareCart).
 *
 * The link is made first and the actions come after it, on purpose: iOS only
 * allows copy-to-clipboard and the share sheet straight from a tap, not after
 * waiting on the network. */

import { useEffect, useMemo, useRef, useState } from "react";
import { useDialogBody, useDialogEscape } from "@/app/components/ui/useDialogBody";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { niceFileName } from "@/lib/library/docNames";
import {
  defaultPackageTitle,
  readCartTitle,
  useShareCart,
  writeCartTitle,
  type CartItem,
} from "@/lib/library/shareCart";
import { downloadZip, saveBlob } from "@/lib/library/zipDownload";

async function authHeaders(): Promise<Record<string, string>> {
  const { data } = await supabaseBrowser().auth.getSession();
  const t = data?.session?.access_token;
  return t ? { Authorization: `Bearer ${t}` } : {};
}

async function accessToken(): Promise<string> {
  const { data } = await supabaseBrowser().auth.getSession();
  return data?.session?.access_token || "";
}

function downloadUrl(item: CartItem, token: string) {
  const q = new URLSearchParams({ path: item.path, download: "1", name: item.name });
  if (token) q.set("token", token);
  return `/api/doc-open?${q.toString()}`;
}

/* Outlook (new Outlook for Mac especially) won't open a draft for a mailto:
 * link with no recipient: it just comes to the front. It also cuts off long
 * links. So the link carries the address the rep typed, uses CRLF line breaks
 * (what Outlook expects), and the file list is left out once it would push the
 * link past ~1,800 characters. */
function cleanRecipients(to: string): string {
  return to
    .split(/[\s,;]+/)
    .map((x) => x.trim())
    .filter((x) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x))
    .join(",");
}

function emailBodies(title: string, url: string, items: CartItem[]) {
  const intro =
    items.length === 1
      ? `Here is the ${items[0].name} from Anchor Products:`
      : `Here are the Anchor Products documents we discussed (${title}):`;
  const list = items.map((i) => `  - ${niceFileName(i.name, i.path)}`).join("\n");
  const full = `Hi,\n\n${intro}\n\n${url}\n${items.length > 1 ? `\nIncluded:\n${list}\n` : ""}\nLet me know if you have any questions.\n`;
  const short = `Hi,\n\n${intro}\n\n${url}\n\nLet me know if you have any questions.\n`;
  return { full, short };
}

/** A desktop mail app (Outlook for Mac/Windows, Apple Mail). */
function emailHref(to: string, title: string, url: string, items: CartItem[]) {
  const enc = (v: string) => encodeURIComponent(v.replace(/\r?\n/g, "\r\n"));
  const { full, short } = emailBodies(title, url, items);
  const head = `mailto:${cleanRecipients(to)}?subject=${enc(title)}&body=`;
  const long = head + enc(full);
  return long.length <= 1800 ? long : head + enc(short);
}

/* Outlook on the web (Microsoft 365). Its compose address opens a NEW,
 * filled-in message — a mailto: link handed to Outlook on the web lands on the
 * inbox instead — and it goes in a new tab so the app stays open. */
function outlookWebHref(to: string, title: string, url: string, items: CartItem[]) {
  const { full, short } = emailBodies(title, url, items);
  const make = (body: string) =>
    "https://outlook.office.com/mail/deeplink/compose?" +
    new URLSearchParams({ to: cleanRecipients(to), subject: title, body }).toString().replace(/\+/g, "%20");
  const long = make(full);
  return long.length <= 7000 ? long : make(short);
}

const btn =
  "inline-flex items-center justify-center rounded-xl px-3 py-2 text-[13px] font-semibold whitespace-nowrap transition disabled:opacity-60";
const btnPrimary = `${btn} bg-[#047835] text-white hover:opacity-90`;
const btnGhost = `${btn} border border-black/10 bg-white text-black hover:bg-black/[0.03]`;

export function ShareDialog({
  items,
  cartMode = false,
  onClose,
}: {
  items: CartItem[];
  /** The whole cart: editable name, removable rows, "Clear cart". */
  cartMode?: boolean;
  onClose: () => void;
}) {
  const cart = useShareCart();
  const suggested = useMemo(
    () => (items.length === 1 ? items[0].name : defaultPackageTitle(items)),
    [items],
  );
  const [title, setTitle] = useState(() => (cartMode && readCartTitle()) || suggested);
  const [to, setTo] = useState("");
  const [link, setLink] = useState<{ key: string; url: string } | null>(null);
  const [busy, setBusy] = useState<"" | "link" | "zip">("");
  const [msg, setMsg] = useState<string | null>(null);

  const key = useMemo(
    () => JSON.stringify([title.trim(), items.map((i) => [i.path, i.name])]),
    [title, items],
  );
  const current = link && link.key === key ? link.url : null;

  // Hides the bottom menu (and other floating chrome) and stops the page
  // scrolling while the dialog is up — the menu covered its last links.
  useDialogBody(true);
  useDialogEscape(true, onClose);

  useEffect(() => {
    if (cartMode) writeCartTitle(title);
  }, [cartMode, title]);

  // A single sheet needs no naming step: make its link as soon as it opens.
  const autoCreated = useRef(false);
  useEffect(() => {
    if (autoCreated.current || cartMode || items.length !== 1) return;
    autoCreated.current = true;
    void createLink();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function createLink() {
    if (!items.length) return;
    setBusy("link");
    setMsg(null);
    try {
      const res = await fetch("/api/share", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", ...(await authHeaders()) },
        body: JSON.stringify({
          title: title.trim() || suggested,
          items: items.map((i) => ({ path: i.path, name: i.name })),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.url) throw new Error(json?.error || `HTTP ${res.status}`);
      setLink({ key, url: json.url });
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Couldn't create the link.");
    } finally {
      setBusy("");
    }
  }

  async function copy() {
    if (!current) return;
    try {
      await navigator.clipboard.writeText(current);
      setMsg("Link copied.");
    } catch {
      setMsg("Press and hold the link above to copy it.");
    }
  }

  async function nativeShare() {
    if (!current) return;
    try {
      await navigator.share({ title: title.trim() || suggested, url: current });
    } catch {
      /* cancelled */
    }
  }

  async function download() {
    if (!items.length) return;
    setBusy("zip");
    setMsg(null);
    try {
      const token = await accessToken();
      if (items.length === 1) {
        const res = await fetch(downloadUrl(items[0], token), { credentials: "include" });
        if (!res.ok) throw new Error(`Download failed (${res.status})`);
        saveBlob(await res.blob(), niceFileName(items[0].name, items[0].path));
      } else {
        await downloadZip(
          title.trim() || suggested,
          items.map((i) => ({ url: downloadUrl(i, token), fileName: niceFileName(i.name, i.path) })),
          (done, total) => setMsg(`Preparing ${Math.min(done + 1, total)} of ${total}…`),
        );
        setMsg(null);
      }
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Download failed.");
    } finally {
      setBusy("");
    }
  }

  const canNativeShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  return (
    <div className="fixed inset-0 z-[95] flex items-end justify-center bg-black/30 sm:items-center" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={cartMode ? "Documents to send" : "Share document"}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[88dvh] w-full overflow-y-auto rounded-t-[24px] bg-white p-5 shadow-xl sm:max-w-lg sm:rounded-[24px]"
        style={{ paddingBottom: "calc(1.25rem + env(safe-area-inset-bottom))" }}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-[12px] font-semibold text-[#047835]">{cartMode ? "Cart" : "Share"}</div>
            <div className="text-lg font-semibold text-black">
              {cartMode ? `Documents to send (${items.length})` : "Send this document"}
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-full p-2 text-black/50 hover:bg-black/5">
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>

        {cartMode && (
          <label className="mt-4 grid gap-1 text-sm">
            <span className="font-semibold text-black">Name</span>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={suggested}
              className="h-10 rounded-2xl border border-black/10 bg-[#F6F7F8] px-4 text-sm outline-none focus:border-[#047835]"
            />
            <span className="text-[12px] text-black/50">
              Used for the email subject, the link&rsquo;s page and the zip file name.
            </span>
          </label>
        )}

        <ul className="mt-4 grid gap-1.5">
          {items.map((i) => (
            <li key={i.path} className="flex items-center justify-between gap-3 rounded-xl bg-[#F6F7F8] px-3 py-2">
              <span className="min-w-0 break-words text-[13px] text-black">{niceFileName(i.name, i.path)}</span>
              {cartMode && (
                <button
                  type="button"
                  onClick={() => cart.remove(i.path)}
                  className="shrink-0 rounded-lg px-2 py-1 text-[12px] font-semibold text-black/50 hover:bg-black/5"
                >
                  Remove
                </button>
              )}
            </li>
          ))}
          {items.length === 0 && (
            <li className="rounded-xl bg-[#F6F7F8] px-3 py-3 text-[13px] text-black/60">
              The cart is empty. Use <b>Add to cart</b> on any document in a tackle box.
            </li>
          )}
        </ul>

        {items.length > 0 && (
          <div className="mt-4 grid gap-3">
            {current ? (
              <input
                readOnly
                value={current}
                onFocus={(e) => e.currentTarget.select()}
                className="h-10 w-full rounded-2xl border border-[#047835]/40 bg-[#F0FDF4] px-4 text-[13px] font-semibold text-[#11500F]"
              />
            ) : (
              <button type="button" onClick={createLink} disabled={busy !== ""} className={btnPrimary}>
                {busy === "link" ? "Creating link…" : "Create link"}
              </button>
            )}

            <label className="grid gap-1 text-sm">
              <span className="font-semibold text-black">Email to</span>
              <input
                type="email"
                inputMode="email"
                autoComplete="email"
                multiple
                value={to}
                onChange={(e) => setTo(e.target.value)}
                placeholder="customer@company.com"
                className="h-10 rounded-2xl border border-black/10 bg-[#F6F7F8] px-4 text-sm outline-none focus:border-[#047835]"
              />
              <span className="text-[12px] text-black/50">
                Email opens a new Outlook message in a new tab, addressed and ready to send.
                Separate several addresses with commas.
              </span>
            </label>

            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={copy} disabled={!current} className={current ? btnPrimary : btnGhost}>
                Copy link
              </button>
              <a
                href={current ? outlookWebHref(to, title.trim() || suggested, current, items) : undefined}
                target="_blank"
                rel="noopener noreferrer"
                aria-disabled={!current}
                className={`${btnGhost} ${current ? "" : "pointer-events-none opacity-60"}`}
              >
                Email
              </a>
              {canNativeShare && (
                <button type="button" onClick={nativeShare} disabled={!current} className={btnGhost}>
                  Share…
                </button>
              )}
              <button type="button" onClick={download} disabled={busy !== ""} className={btnGhost}>
                {busy === "zip" ? "Preparing…" : items.length === 1 ? "Download" : "Download .zip"}
              </button>
            </div>
          </div>
        )}

        {current && (
          <a
            href={emailHref(to, title.trim() || suggested, current, items)}
            className="mt-3 inline-block text-[12px] font-semibold text-black/50 underline hover:text-black/70"
          >
            Use another email app instead (Outlook desktop, Apple Mail)
          </a>
        )}

        {msg && <div className="mt-3 text-[13px] text-black/70">{msg}</div>}

        {cartMode && items.length > 0 && (
          <button
            type="button"
            onClick={() => {
              cart.clear();
              onClose();
            }}
            className="mt-4 text-[12px] font-semibold text-red-700 hover:underline"
          >
            Clear cart
          </button>
        )}
      </div>
    </div>
  );
}

export function ShareCartButton() {
  const { items } = useShareCart();
  const [open, setOpen] = useState(false);

  if (!items.length && !open) return null;

  return (
    <>
      {items.length > 0 && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          data-floating-chrome
          className="fixed bottom-24 right-20 z-[85] inline-flex h-12 items-center gap-2 rounded-full bg-[#047835] px-4 text-sm font-semibold text-white shadow-[0_10px_30px_-8px_rgba(0,0,0,0.35)] lg:bottom-6"
          aria-label={`Cart, ${items.length} document${items.length === 1 ? "" : "s"}`}
        >
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M3 4h2l2.4 11.2a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.5L21 8H6" />
            <circle cx="10" cy="20" r="1.3" />
            <circle cx="17" cy="20" r="1.3" />
          </svg>
          Cart · {items.length}
        </button>
      )}
      {open && <ShareDialog items={items} cartMode onClose={() => setOpen(false)} />}
    </>
  );
}
