"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { Icon, Pill, Segmented, Surface } from "@/app/components/ui/kit";
import ShareSheet, { BRAND, type Flow } from "@/app/components/social/ShareSheet";
import PostPreview from "@/app/components/social/PostPreview";
import { usePostFilters } from "@/app/components/social/usePostFilters";
import {
  SOCIAL_PLATFORMS,
  categoryLabel,
  composeUrl,
  monthRange,
  postText,
  taggedLink,
  type ShareAction,
  type SocialLibraryResponse,
  type SocialPlatform,
  type SocialPost,
} from "@/lib/social/shared";

// The Social Library as a rep sees it: pick LinkedIn or Facebook, find a post,
// press Post, finish it in LinkedIn or Facebook, and say so.
//
// We do NOT post through LinkedIn's or Facebook's APIs (LinkedIn tokens expire
// every ~2 months; Facebook can't post to personal profiles at all). The rep
// always presses Post in the real app. The Post button gets them there in as
// few taps as possible:
//
//   Phone   the share menu with the picture/video FILE and the words; the rep
//           picks LinkedIn or Facebook and the picture goes along. The words
//           are copied too — Facebook ignores shared text.
//   Desktop copy the words, download the file, and open LinkedIn with the
//           words filled in (unofficial, so they're copied anyway) or
//           Facebook's share page with the tagged link.
//
// Then "Did you post it?" -> "Yes, count it" logs 'posted', which counts
// toward the rep's goal and can be undone. Every other action is logged too,
// sent and forgotten so it never gets in the rep's way.

function log(postId: string, action: ShareAction, platform: SocialPlatform | null, undo = false) {
  return fetch("/api/social/share", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ postId, action, platform, undo }),
    keepalive: true,
  }).catch(() => undefined);
}

/** Files past this are left to the browser's own download rather than held
 *  in the page's memory for the share menu. */
const MAX_HELD_BYTES = 60 * 1024 * 1024;

const fmtDay = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** Start a download from a signed link (served as an attachment, so the page
 *  stays put). */
function startDownload(url: string) {
  const a = document.createElement("a");
  a.href = url;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function isAbort(err: unknown) {
  return err instanceof DOMException && err.name === "AbortError";
}

export default function SocialLibrary({ data }: { data: SocialLibraryResponse }) {
  const { email, today, record } = data;
  const [platform, setPlatform] = useState<SocialPlatform>("linkedin");
  const [posted, setPosted] = useState(() => new Set(record.posted));
  const [count, setCount] = useState(record.postedThisYear);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [flow, setFlow] = useState<Flow | null>(null);
  /** The post open in the full preview. */
  const [preview, setPreview] = useState<string | null>(null);
  /** Files fetched for the share menu, per post — a second share is instant. */
  const files = useRef(new Map<string, File[] | "manual">());

  // A phone (or tablet) whose share menu can take files.
  const [phone] = useState(
    () =>
      typeof window !== "undefined" &&
      typeof navigator.share === "function" &&
      window.matchMedia("(pointer: coarse)").matches
  );

  const name = BRAND[platform].name;
  const inSeason = (p: SocialPost) => (!p.postFrom || p.postFrom <= today) && (!p.postUntil || p.postUntil >= today);

  /* Suggested order: live solution-of-the-month posts, then posts in season,
     then everything else — newest first within each (the server's order). */
  const forPlatform = useMemo(
    () =>
      data.posts
        .filter((p) => p.platforms.includes(platform))
        .map((p, i) => ({ p, i }))
        .sort(
          (a, b) =>
            Number(b.p.featuredNow) - Number(a.p.featuredNow) ||
            Number(inSeason(b.p)) - Number(inSeason(a.p)) ||
            a.i - b.i
        )
        .map(({ p }) => p),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data.posts, platform, today]
  );
  const isPostedHere = useCallback((p: SocialPost) => posted.has(`${p.id}|${platform}`), [posted, platform]);
  const { shown, bar, active, clear } = usePostFilters(forPlatform, isPostedHere);

  const patchFlow = (postId: string, patch: Partial<Flow>) =>
    setFlow((f) => (f && f.post.id === postId ? { ...f, ...patch } : f));

  /* ---- the pieces of posting ------------------------------------------- */

  const copyWords = (p: SocialPost, text: string, plat: SocialPlatform) => {
    if (!text) {
      patchFlow(p.id, { copied: null });
      return;
    }
    navigator.clipboard
      .writeText(text)
      .then(() => {
        patchFlow(p.id, { copied: true });
        void log(p.id, "copy_caption", plat);
      })
      .catch(() => patchFlow(p.id, { copied: false }));
  };

  const openPlatform = (p: SocialPost, text: string, link: string | null, plat: SocialPlatform) => {
    window.open(composeUrl(plat, text, link), "_blank", "noopener,noreferrer");
    patchFlow(p.id, { opened: true });
    void log(p.id, "open_platform", plat);
  };

  const downloadAll = (p: SocialPost, plat: SocialPlatform) => {
    const media = p.media.filter((m) => m.downloadUrl);
    if (!media.length) return;
    // The first inside the click itself; any more a beat apart so the browser
    // doesn't fold them into one.
    media.forEach((m, i) => (i === 0 ? startDownload(m.downloadUrl!) : window.setTimeout(() => startDownload(m.downloadUrl!), i * 400)));
    patchFlow(p.id, { downloaded: true });
    void log(p.id, "download", plat);
  };

  /** Phone: the share menu, with files when there are any. Must run straight
   *  off a tap. */
  const shareNow = (p: SocialPost, text: string, plat: SocialPlatform, held: File[] | null) => {
    const payload: ShareData = held?.length ? { files: held, text } : { text };
    navigator
      .share(payload)
      .then(() => {
        patchFlow(p.id, { stage: "ask", shared: true });
        void log(p.id, "open_platform", plat);
      })
      .catch((err) => {
        if (isAbort(err)) {
          // Closed the menu: let them try again (or close the sheet if there
          // was nothing to wait for).
          if (held?.length) patchFlow(p.id, { stage: "ready" });
          else setFlow((f) => (f && f.post.id === p.id && !f.shared ? null : f));
          return;
        }
        patchFlow(p.id, { stage: "manual" });
      });
  };

  /** Phone: fetch the files once so the share menu can carry them. */
  const prepareFiles = async (p: SocialPost) => {
    const media = p.media.filter((m) => m.url);
    const tooBig = media.some((m) => (m.bytes ?? (m.kind === "image" ? 0 : Infinity)) > MAX_HELD_BYTES);
    let result: File[] | "manual" = "manual";
    if (!tooBig) {
      try {
        const got = await Promise.all(
          media.map(async (m) => {
            const res = await fetch(m.url!);
            if (!res.ok) throw new Error(String(res.status));
            const blob = await res.blob();
            return new File([blob], m.filename || `post.${m.kind === "video" ? "mp4" : "jpg"}`, { type: blob.type });
          })
        );
        if (navigator.canShare?.({ files: got })) result = got;
      } catch {
        result = "manual";
      }
    }
    files.current.set(p.id, result);
    patchFlow(p.id, { stage: result === "manual" ? "manual" : "ready" });
  };

  /** The Post button. Everything that needs the tap (copying, opening a tab
   *  or the share menu) happens right here, before anything is awaited. */
  const startPost = (p: SocialPost) => {
    if (posted.has(`${p.id}|${platform}`)) return; // once per platform
    const link = taggedLink(p.link, email, platform);
    const text = postText(p.caption, link, p.hashtags);
    const base: Flow = { post: p, platform, text, link, stage: "ask", copied: null, downloaded: false, opened: false, shared: false };
    const media = p.media.filter((m) => m.url);

    if (phone) {
      const held = files.current.get(p.id);
      if (!media.length || Array.isArray(held)) {
        setFlow({ ...base, stage: "ask" });
        copyWords(p, text, platform);
        shareNow(p, text, platform, Array.isArray(held) ? held : null);
      } else if (held === "manual") {
        setFlow({ ...base, stage: "manual" });
        copyWords(p, text, platform);
      } else {
        setFlow({ ...base, stage: "preparing" });
        copyWords(p, text, platform);
        void prepareFiles(p);
      }
      return;
    }

    // Desktop: the tab first, while the click still counts as the rep's own.
    setFlow(base);
    openPlatform(p, text, link, platform);
    copyWords(p, text, platform);
    downloadAll(p, platform);
  };

  const togglePosted = (postId: string, plat: SocialPlatform) => {
    const key = `${postId}|${plat}`;
    const was = posted.has(key);
    setPosted((s) => {
      const n = new Set(s);
      if (was) n.delete(key);
      else n.add(key);
      return n;
    });
    setCount((c) => Math.max(0, c + (was ? -1 : 1)));
    void log(postId, "posted", plat, was);
  };

  const copyOne = (value: string, key: string, postId: string, action: ShareAction) => {
    navigator.clipboard
      .writeText(value)
      .then(() => {
        setCopiedKey(key);
        window.setTimeout(() => setCopiedKey((k) => (k === key ? null : k)), 1800);
      })
      .catch(() => window.prompt("Copy this:", value));
    void log(postId, action, platform);
  };

  /* ---- the screen ------------------------------------------------------ */

  const badgesFor = (p: SocialPost) => {
    const outOfSeason = !p.solutionOfMonth && ((p.postFrom && p.postFrom > today) || (p.postUntil && p.postUntil < today));
    return (
      <>
        {p.featuredNow && (
          <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11.5px] font-semibold text-amber-800">
            ★ Solution of the month
            {p.scheduledMonths[0] === `${today.slice(0, 7)}-01` ? ` · ${monthRange(p.scheduledMonths[0])}` : ""}
          </span>
        )}
        <span className="rounded-full bg-[var(--anchor-green)]/12 px-2.5 py-0.5 text-[11.5px] font-semibold text-[var(--anchor-green)]">
          {categoryLabel(p.category)}
        </span>
        {!p.featuredNow && p.solutionOfMonth && p.scheduledMonths[0] && (
          <span className="text-[11.5px] font-medium text-amber-700">
            Solution of the month {monthRange(p.scheduledMonths[0], Number(today.slice(0, 4)))}
          </span>
        )}
        {!p.solutionOfMonth && (p.postFrom || p.postUntil) && (
          <span className={`text-[11.5px] font-medium ${outOfSeason ? "text-amber-700" : "text-[var(--anchor-gray)]"}`}>
            {outOfSeason ? "Best posted " : "Post "}
            {p.postFrom && p.postUntil
              ? `${fmtDay(p.postFrom)} – ${fmtDay(p.postUntil)}`
              : p.postFrom
                ? `from ${fmtDay(p.postFrom)}`
                : `until ${fmtDay(p.postUntil!)}`}
          </span>
        )}
      </>
    );
  };

  const previewPost = preview ? data.posts.find((p) => p.id === preview) ?? null : null;

  return (
    <div>
      {/* The rep's own year */}
      <div className="grid grid-cols-2 gap-3 sm:max-w-[520px]">
        <Surface className="px-4 py-3.5">
          <div className="text-[12.5px] font-medium text-[var(--anchor-gray)]">Posts you&rsquo;ve shared this year</div>
          <div className="mt-1 text-[30px] font-bold leading-none tracking-[-0.03em] text-black tabular-nums">{count}</div>
        </Surface>
        <Surface className="px-4 py-3.5">
          <div className="text-[12.5px] font-medium text-[var(--anchor-gray)]">Visits from your links</div>
          <div className="mt-1 text-[30px] font-bold leading-none tracking-[-0.03em] text-black tabular-nums">
            {record.visitsThisYear.toLocaleString()}
          </div>
        </Surface>
      </div>

      {/* Where they're posting, then finding a post */}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <Segmented
          ariaLabel="Where you're posting"
          options={SOCIAL_PLATFORMS.map((p) => ({ value: p.value, label: p.label }))}
          value={platform}
          onChange={setPlatform}
        />
        <p className="text-[12.5px] text-[var(--anchor-gray)]">Tap a post to see it in full before you post it.</p>
      </div>
      <div className="mt-3 max-w-[720px]">{bar}</div>

      {shown.length > 0 && (
        <div className="mt-3 flex items-center gap-2 text-[12.5px] text-[var(--anchor-gray)]">
          {shown.length === 1 ? "1 post" : `${shown.length} posts`}
          {active && (
            <button type="button" onClick={clear} className="font-semibold text-[var(--anchor-green)] hover:opacity-70">
              Clear filters
            </button>
          )}
        </div>
      )}

      {shown.length === 0 ? (
        <Surface className="mt-5 px-6 py-12 text-center text-[14px] text-[var(--anchor-gray)]">
          {data.posts.length === 0
            ? "Nothing in the library yet — marketing is adding posts."
            : active
              ? (
                  <>
                    No posts match.{" "}
                    <button type="button" onClick={clear} className="font-semibold text-[var(--anchor-green)] hover:opacity-70">
                      Clear filters
                    </button>
                  </>
                )
              : `No ${name} posts here yet.`}
        </Surface>
      ) : (
        <div className="mt-3 grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {shown.map((p) => {
            const link = taggedLink(p.link, email, platform);
            const text = postText(p.caption, link, p.hashtags);
            const isPosted = posted.has(`${p.id}|${platform}`);
            const lead = p.media[0];
            const open = () => setPreview(p.id);
            return (
              <Surface key={p.id} className="flex min-w-0 flex-col overflow-hidden">
                {/* The picture (or the video's still) — tap for the whole post.
                    Videos load only in the preview, when played. */}
                <button
                  type="button"
                  onClick={open}
                  aria-label={`Preview: ${p.title}`}
                  className="group relative block aspect-[1.91/1] shrink-0 overflow-hidden bg-[var(--mo-fill)]"
                >
                  {lead?.kind === "video" ? (
                    <span className="absolute inset-0 bg-[#1c1c1e]">
                      {lead.posterUrl && (
                        // eslint-disable-next-line @next/next/no-img-element -- signed, short-lived storage link
                        <img src={lead.posterUrl} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                      )}
                      <span className="absolute inset-0 flex items-center justify-center">
                        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm">
                          <svg viewBox="0 0 24 24" className="ml-0.5 h-5 w-5" fill="currentColor" aria-hidden>
                            <path d="M7 4.5v15l12.5-7.5z" />
                          </svg>
                        </span>
                      </span>
                    </span>
                  ) : lead?.url ? (
                    // eslint-disable-next-line @next/next/no-img-element -- signed, short-lived storage link
                    <img src={lead.url} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.02]" />
                  ) : (
                    <span className="flex h-full items-center justify-center text-[13px] text-[var(--anchor-gray)]">Text-only post</span>
                  )}
                  {p.media.length > 1 && (
                    <span className="pointer-events-none absolute bottom-2 right-2 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-semibold text-white">
                      1 of {p.media.length}
                    </span>
                  )}
                  {isPosted && (
                    <span className="pointer-events-none absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-white/95 px-2 py-0.5 text-[11.5px] font-semibold text-[var(--anchor-green)] shadow-sm">
                      <Icon name="check" className="h-3 w-3" strokeWidth={2.8} />
                      Posted
                    </span>
                  )}
                </button>

                <div className="flex flex-1 flex-col p-4">
                  <div className="flex flex-wrap items-center gap-1.5">{badgesFor(p)}</div>

                  <button type="button" onClick={open} className="mt-2 text-left">
                    <h2 className="text-[16px] font-semibold leading-snug tracking-[-0.01em] text-black">{p.title}</h2>
                    {p.itemName && <div className="mt-0.5 text-[12.5px] text-[var(--anchor-gray)]">{p.itemName}</div>}
                    <p className="mt-2 line-clamp-3 whitespace-pre-line text-[13.5px] leading-relaxed text-[#3a3a3c] [overflow-wrap:anywhere]">
                      {text || "No caption — add your own words."}
                    </p>
                    <span className="mt-1 inline-block text-[13px] font-semibold text-[var(--anchor-green)]">See full post</span>
                  </button>

                  <div className="mt-auto flex gap-2 pt-4">
                    <Pill size="md" variant="gray" className="flex-1 sm:flex-none" onClick={open}>
                      Preview
                    </Pill>
                    {isPosted ? (
                      <div className="flex h-10 flex-[2] items-center justify-center gap-1.5 rounded-full bg-[var(--anchor-green)]/12 text-[14px] font-semibold text-[var(--anchor-green)]">
                        <Icon name="check" className="h-4 w-4" strokeWidth={2.6} />
                        Posted to {name}
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => startPost(p)}
                        className="flex h-10 flex-[2] items-center justify-center rounded-full text-[15px] font-semibold text-white transition hover:brightness-110 active:scale-[0.98]"
                        style={{ background: BRAND[platform].color }}
                      >
                        Post to {name}
                      </button>
                    )}
                  </div>
                </div>
              </Surface>
            );
          })}
        </div>
      )}

      {previewPost && !flow && (() => {
        const link = taggedLink(previewPost.link, email, platform);
        const text = postText(previewPost.caption, link, previewPost.hashtags);
        return (
          <PostPreview
            post={previewPost}
            platform={platform}
            email={email}
            text={text}
            link={link}
            isPosted={posted.has(`${previewPost.id}|${platform}`)}
            badges={badgesFor(previewPost)}
            copiedKey={copiedKey}
            onPost={() => {
              // Straight off the tap: the share menu / new tab need it.
              startPost(previewPost);
              setPreview(null);
            }}
            onCopy={(value, key, action) => copyOne(value, key, previewPost.id, action)}
            onDownload={() => void log(previewPost.id, "download", platform)}
            onTogglePosted={() => togglePosted(previewPost.id, platform)}
            onClose={() => setPreview(null)}
          />
        );
      })()}

      {flow && (
        <ShareSheet
          flow={flow}
          isPosted={posted.has(`${flow.post.id}|${flow.platform}`)}
          onShare={() => {
            const held = files.current.get(flow.post.id);
            shareNow(flow.post, flow.text, flow.platform, Array.isArray(held) ? held : null);
          }}
          onCopy={() => copyWords(flow.post, flow.text, flow.platform)}
          onOpenPlatform={() => {
            openPlatform(flow.post, flow.text, flow.link, flow.platform);
            if (flow.stage === "manual") patchFlow(flow.post.id, { stage: "ask" });
          }}
          onDownload={() => downloadAll(flow.post, flow.platform)}
          onDownloadLink={() => {
            patchFlow(flow.post.id, { downloaded: true });
            void log(flow.post.id, "download", flow.platform);
          }}
          onTogglePosted={() => togglePosted(flow.post.id, flow.platform)}
          onClose={() => setFlow(null)}
        />
      )}
    </div>
  );
}
