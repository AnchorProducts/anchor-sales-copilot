"use client";

import type { ReactNode } from "react";
import Sheet from "@/app/components/ui/Sheet";
import { Icon, Pill } from "@/app/components/ui/kit";
import type { SocialPlatform, SocialPost } from "@/lib/social/shared";

// The sheet behind a post's "Post to ..." button. The button itself already
// did the work (see SocialLibrary.startPost) — this says what is ready, what
// the rep does next in LinkedIn or Facebook, and asks "Did you post it?",
// which is what counts toward their goal. Nothing is ever posted for them.

export type FlowStage =
  /** Phone: fetching the picture so the share menu can carry it. */
  | "preparing"
  /** Phone: picture ready — one more tap opens the share menu (a phone only
   *  opens it straight off a tap, not after waiting for a download). */
  | "ready"
  /** Phone that cannot share files: save it and open the platform by hand. */
  | "manual"
  /** Done — did they post it? */
  | "ask";

export type Flow = {
  post: SocialPost;
  platform: SocialPlatform;
  text: string;
  link: string | null;
  stage: FlowStage;
  /** Whether the words are on the clipboard; null while finding out. */
  copied: boolean | null;
  downloaded: boolean;
  opened: boolean;
  shared: boolean;
};

export const BRAND: Record<SocialPlatform, { name: string; color: string }> = {
  linkedin: { name: "LinkedIn", color: "#0a66c2" },
  facebook: { name: "Facebook", color: "#1877f2" },
};

function Step({ done, children }: { done: boolean | null; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span
        aria-hidden
        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
          done ? "bg-[var(--anchor-green)] text-white" : "bg-[var(--mo-fill)] text-[var(--anchor-gray)]"
        }`}
      >
        {done ? <Icon name="check" className="h-3 w-3" strokeWidth={3} /> : <span className="h-1.5 w-1.5 rounded-full bg-current" />}
      </span>
      <div className="min-w-0 text-[14px] leading-snug text-black">{children}</div>
    </li>
  );
}

export default function ShareSheet({
  flow,
  isPosted,
  onShare,
  onCopy,
  onOpenPlatform,
  onDownload,
  onDownloadLink,
  onTogglePosted,
  onClose,
}: {
  flow: Flow;
  isPosted: boolean;
  /** Phone: open the share menu with the picture(s) and words. */
  onShare: () => void;
  onCopy: () => void;
  onOpenPlatform: () => void;
  /** Download every file. */
  onDownload: () => void;
  /** A download link was pressed (it downloads by itself): just note it. */
  onDownloadLink: () => void;
  onTogglePosted: () => void;
  onClose: () => void;
}) {
  const { post, platform, stage } = flow;
  const brand = BRAND[platform];
  const media = post.media.filter((m) => m.downloadUrl);
  const hasVideo = media.some((m) => m.kind === "video");
  const what = hasVideo ? (media.length > 1 ? "files" : "video") : media.length > 1 ? "pictures" : "picture";
  const pasteHint =
    platform === "facebook"
      ? "Facebook drops the words other apps send it, so paste them in (they're copied)."
      : "If the words aren't there, paste them in (they're copied).";

  const copiedStep = (
    <Step done={flow.copied}>
      {flow.copied === false ? (
        <>
          Couldn&rsquo;t copy the words.{" "}
          <button type="button" onClick={onCopy} className="font-semibold text-[var(--anchor-green)]">
            Copy them
          </button>
        </>
      ) : (
        "Post text copied — caption, your tagged link and hashtags"
      )}
    </Step>
  );

  return (
    <Sheet open onClose={onClose} title={`Post to ${brand.name}`}>
      <p className="mb-3 truncate text-[13px] text-[var(--anchor-gray)]">{post.title}</p>

      {stage === "preparing" && (
        <ul className="space-y-3">
          {copiedStep}
          <Step done={false}>
            <span className="inline-flex items-center gap-2">
              Getting the {what} ready
              <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-[var(--mo-fill-strong)] border-t-[var(--anchor-green)]" />
            </span>
          </Step>
        </ul>
      )}

      {stage === "ready" && (
        <>
          <ul className="space-y-3">
            {copiedStep}
            <Step done>The {what} {media.length > 1 || hasVideo ? "are" : "is"} ready</Step>
          </ul>
          <button
            type="button"
            onClick={onShare}
            className="mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-full text-[16px] font-semibold text-white transition active:scale-[0.98]"
            style={{ background: brand.color }}
          >
            <Icon name="upload" className="h-5 w-5" strokeWidth={2.2} />
            Share to {brand.name}
          </button>
          <p className="mt-2.5 text-center text-[12.5px] leading-snug text-[var(--anchor-gray)]">
            Pick {brand.name} in the menu. {pasteHint}
          </p>
        </>
      )}

      {stage === "manual" && (
        <>
          <ul className="space-y-3">
            {copiedStep}
            <Step done={flow.downloaded}>
              Save the {what}:{" "}
              {media.map((m, i) => (
                <a
                  key={m.id}
                  href={m.downloadUrl!}
                  onClick={onDownloadLink}
                  className="mr-2 font-semibold text-[var(--anchor-green)]"
                >
                  {m.kind === "video" ? "Video" : "Picture"}
                  {media.length > 1 ? ` ${i + 1}` : ""}
                </a>
              ))}
            </Step>
            <Step done={flow.opened}>
              Open {brand.name}, add the {what} and paste the words
            </Step>
          </ul>
          <button
            type="button"
            onClick={onOpenPlatform}
            className="mt-5 flex h-12 w-full items-center justify-center rounded-full text-[16px] font-semibold text-white transition active:scale-[0.98]"
            style={{ background: brand.color }}
          >
            Open {brand.name}
          </button>
        </>
      )}

      {stage === "ask" && (
        <>
          <ul className="space-y-3">
            {copiedStep}
            {flow.shared ? (
              <Step done>
                Sent to the share menu{media.length ? ` with the ${what}` : ""}. {pasteHint}
              </Step>
            ) : (
              <>
                {media.length > 0 && (
                  <Step done={flow.downloaded}>
                    {flow.downloaded ? `The ${what} downloaded — add ${media.length > 1 ? "them" : "it"} to your post` : `Download the ${what}`}
                  </Step>
                )}
                <Step done={flow.opened}>
                  {platform === "linkedin"
                    ? "LinkedIn opened in a new tab with the words filled in"
                    : flow.link
                      ? "Facebook opened in a new tab with your link — paste the words above it"
                      : "Facebook opened in a new tab — paste the words"}
                </Step>
              </>
            )}
            <Step done={isPosted}>Press Post in {brand.name} yourself</Step>
          </ul>

          <div className="mt-5 rounded-2xl bg-[var(--mo-thin)] p-4 text-center">
            {isPosted ? (
              <>
                <div className="flex items-center justify-center gap-1.5 text-[15px] font-semibold text-[var(--anchor-green)]">
                  <Icon name="check" className="h-4 w-4" strokeWidth={2.6} />
                  Counted toward your goal
                </div>
                <button type="button" onClick={onTogglePosted} className="mt-1.5 text-[13px] font-medium text-[var(--anchor-gray)] hover:text-black">
                  Undo
                </button>
              </>
            ) : (
              <>
                <div className="text-[16px] font-semibold text-black">Did you post it?</div>
                <p className="mt-0.5 text-[12.5px] text-[var(--anchor-gray)]">Come back once it&rsquo;s live on your page.</p>
                <Pill size="md" className="mt-3 w-full" onClick={onTogglePosted}>
                  Yes, count it
                </Pill>
              </>
            )}
          </div>

          {/* Once counted, the post is done on this platform: nothing to redo. */}
          {!isPosted && (
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <Pill size="sm" variant="gray" onClick={onCopy}>
              Copy text again
            </Pill>
            {flow.shared ? (
              <Pill size="sm" variant="gray" onClick={onShare}>
                Share again
              </Pill>
            ) : (
              <>
                {media.length > 0 && (
                  <Pill size="sm" variant="gray" onClick={onDownload}>
                    <Icon name="download" className="h-4 w-4" />
                    Download again
                  </Pill>
                )}
                <Pill size="sm" variant="gray" onClick={onOpenPlatform}>
                  Open {brand.name} again
                </Pill>
              </>
            )}
          </div>
          )}
        </>
      )}
    </Sheet>
  );
}
