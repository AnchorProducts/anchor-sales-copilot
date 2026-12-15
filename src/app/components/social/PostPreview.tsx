"use client";

import { useRef, useState, type ReactNode } from "react";
import Sheet from "@/app/components/ui/Sheet";
import { Icon, Pill } from "@/app/components/ui/kit";
import { BRAND } from "@/app/components/social/ShareSheet";
import VideoThumb from "@/app/components/social/VideoThumb";
import type { SocialMedia, SocialPlatform, SocialPost } from "@/lib/social/shared";

// The whole post, the way it will look on the rep's own LinkedIn or Facebook
// page: their name on top, every word (link and hashtags included, the link
// already tagged with their name), and every picture or video uncropped.
// Posting starts from here too, so what they checked is what goes up.

/** "robert.alvarez@anchorp.com" -> "Robert Alvarez" — good enough for a
 *  preview; the real post shows their real profile name. */
function nameFromEmail(email: string) {
  const local = email.split("@")[0] ?? "";
  const words = local.split(/[^a-zA-Z]+/).filter(Boolean);
  if (!words.length) return "You";
  return words.map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).join(" ");
}

/** The words with links and hashtags in the platform's blue, as the feed
 *  shows them. */
function Words({ text, color }: { text: string; color: string }) {
  const parts = text.split(/(https?:\/\/\S+|#[\p{L}\p{N}_]+)/u);
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <span key={i} style={{ color }} className="font-semibold [overflow-wrap:anywhere]">
            {part}
          </span>
        ) : (
          <span key={i}>{part}</span>
        )
      )}
    </>
  );
}

/** Every file, uncropped. More than one swipes sideways, as in the feed. */
function Gallery({ media, title }: { media: SocialMedia[]; title: string }) {
  const track = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const go = (i: number) => {
    const el = track.current;
    if (el) el.scrollTo({ left: i * el.clientWidth, behavior: "smooth" });
  };

  return (
    <div className="relative bg-black">
      <div
        ref={track}
        onScroll={(e) => {
          const el = e.currentTarget;
          setAt(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)));
        }}
        className="flex snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {media.map((m) => (
          <div key={m.id} className="flex w-full shrink-0 snap-center items-center justify-center">
            {m.kind === "video" ? (
              <div className="aspect-video w-full">
                <VideoThumb url={m.url} posterUrl={m.posterUrl} label={title} />
              </div>
            ) : m.url ? (
              // eslint-disable-next-line @next/next/no-img-element -- signed, short-lived storage link
              <img src={m.url} alt="" decoding="async" className="max-h-[55vh] w-full object-contain" />
            ) : (
              <div className="flex aspect-video w-full items-center justify-center text-[13px] text-white/60">Picture unavailable</div>
            )}
          </div>
        ))}
      </div>

      {media.length > 1 && (
        <>
          <span className="pointer-events-none absolute right-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-[11.5px] font-semibold text-white tabular-nums">
            {at + 1} / {media.length}
          </span>
          {at > 0 && (
            <button
              type="button"
              aria-label="Previous"
              onClick={() => go(at - 1)}
              className="absolute left-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-black shadow"
            >
              <Icon name="chevronLeft" className="h-4 w-4" strokeWidth={2.4} />
            </button>
          )}
          {at < media.length - 1 && (
            <button
              type="button"
              aria-label="Next"
              onClick={() => go(at + 1)}
              className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-black shadow"
            >
              <Icon name="chevronRight" className="h-4 w-4" strokeWidth={2.4} />
            </button>
          )}
          <div className="pointer-events-none absolute bottom-2 left-0 right-0 flex justify-center gap-1.5">
            {media.map((m, i) => (
              <span key={m.id} className={`h-1.5 w-1.5 rounded-full ${i === at ? "bg-white" : "bg-white/45"}`} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export default function PostPreview({
  post,
  platform,
  email,
  text,
  link,
  isPosted,
  badges,
  copiedKey,
  onPost,
  onCopy,
  onDownload,
  onTogglePosted,
  onClose,
}: {
  post: SocialPost;
  platform: SocialPlatform;
  email: string;
  text: string;
  link: string | null;
  isPosted: boolean;
  badges: ReactNode;
  copiedKey: string | null;
  onPost: () => void;
  onCopy: (value: string, key: string, action: "copy_caption" | "copy_link") => void;
  onDownload: () => void;
  onTogglePosted: () => void;
  onClose: () => void;
}) {
  const brand = BRAND[platform];
  const who = nameFromEmail(email);
  const initials = who
    .split(" ")
    .map((w) => w[0])
    .slice(0, 2)
    .join("");
  const files = post.media.filter((m) => m.downloadUrl);

  return (
    <Sheet
      open
      onClose={onClose}
      title={`Preview on ${brand.name}`}
      className="sm:w-[min(100%,36rem)]"
      footer={
        isPosted ? (
          <div className="text-center">
            <div className="flex h-11 items-center justify-center gap-1.5 rounded-full bg-[var(--anchor-green)]/12 text-[15px] font-semibold text-[var(--anchor-green)]">
              <Icon name="check" className="h-4 w-4" strokeWidth={2.6} />
              Already on your {brand.name} page
            </div>
            <button type="button" onClick={onTogglePosted} className="mt-2 text-[12.5px] font-medium text-[var(--anchor-gray)] hover:text-black">
              Not posted? Undo
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={onPost}
            className="flex h-12 w-full items-center justify-center rounded-full text-[16px] font-semibold text-white transition hover:brightness-110 active:scale-[0.98]"
            style={{ background: brand.color }}
          >
            Post to {brand.name}
          </button>
        )
      }
    >
      <div className="flex flex-wrap items-center gap-1.5">{badges}</div>
      <h3 className="mt-2 text-[17px] font-semibold leading-snug tracking-[-0.01em] text-black">{post.title}</h3>
      {post.itemName && <div className="mt-0.5 text-[12.5px] text-[var(--anchor-gray)]">{post.itemName}</div>}

      {/* The post as the feed will show it */}
      <div className="mt-4 overflow-hidden rounded-2xl border border-[var(--border-default)] bg-white">
        <div className="flex items-center gap-2.5 px-4 pb-2 pt-3.5">
          <span
            aria-hidden
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[14px] font-semibold text-white"
            style={{ background: brand.color }}
          >
            {initials}
          </span>
          <div className="min-w-0">
            <div className="truncate text-[14px] font-semibold text-black">{who}</div>
            <div className="flex items-center gap-1 text-[12px] text-[var(--anchor-gray)]">
              Now ·
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="h-3 w-3" aria-label="Public">
                <circle cx="12" cy="12" r="9" />
                <path d="M3 12h18M12 3c2.5 2.7 2.5 15.3 0 18M12 3c-2.5 2.7-2.5 15.3 0 18" />
              </svg>
            </div>
          </div>
        </div>
        <div className="whitespace-pre-wrap px-4 pb-3 text-[14px] leading-relaxed text-black [overflow-wrap:anywhere]">
          {text ? <Words text={text} color={brand.color} /> : <span className="text-[var(--anchor-gray)]">No caption — add your own words.</span>}
        </div>
        {post.media.length > 0 && <Gallery media={post.media} title={post.title} />}
      </div>

      <p className="mt-2.5 text-[12px] leading-relaxed text-[var(--anchor-gray)]">
        Your name and photo come from your own {brand.name} profile. The link is tagged with your name, so the visits it brings count for you.
      </p>

      {/* Doing it by hand, or after the fact */}
      {!isPosted && (
        <div className="mt-4 flex flex-wrap gap-1.5">
          {text && (
            <Pill size="sm" variant="gray" onClick={() => onCopy(text, `${post.id}-text`, "copy_caption")}>
              {copiedKey === `${post.id}-text` ? "Copied" : "Copy post text"}
            </Pill>
          )}
          {link && (
            <Pill size="sm" variant="gray" onClick={() => onCopy(link, `${post.id}-link`, "copy_link")}>
              <Icon name="link" className="h-4 w-4" />
              {copiedKey === `${post.id}-link` ? "Copied" : "Copy link"}
            </Pill>
          )}
          {files.map((m, i) => (
            <a
              key={m.id}
              href={m.downloadUrl!}
              onClick={onDownload}
              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--mo-fill)] px-3.5 text-[13px] font-semibold text-black hover:bg-[var(--mo-fill-strong)]"
            >
              <Icon name="download" className="h-4 w-4" />
              {m.kind === "video" ? "Video" : "Picture"}
              {files.length > 1 ? ` ${i + 1}` : ""}
            </a>
          ))}
          <Pill size="sm" variant="gray" onClick={onTogglePosted}>
            I already posted this
          </Pill>
        </div>
      )}
    </Sheet>
  );
}
