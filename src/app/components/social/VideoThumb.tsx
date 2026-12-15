"use client";

import { useState } from "react";

// A video on a card, without loading the video.
//
// Supabase bandwidth is metered, so a card shows only the video's still
// (poster_path) — or a plain dark tile when the video has none yet — and the
// video itself is fetched only when someone presses play.
export default function VideoThumb({ url, posterUrl, label }: { url: string | null; posterUrl: string | null; label: string }) {
  const [playing, setPlaying] = useState(false);

  if (playing && url) {
    return <video src={url} poster={posterUrl ?? undefined} controls autoPlay playsInline preload="auto" className="h-full w-full bg-black object-contain" />;
  }

  return (
    <button
      type="button"
      onClick={() => setPlaying(true)}
      disabled={!url}
      aria-label={`Play video: ${label}`}
      className="group relative block h-full w-full bg-[#1c1c1e]"
    >
      {posterUrl && (
        // eslint-disable-next-line @next/next/no-img-element -- signed, short-lived storage link
        <img src={posterUrl} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
      )}
      <span className="absolute inset-0 flex items-center justify-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm transition group-hover:scale-105 group-active:scale-95">
          <svg viewBox="0 0 24 24" className="ml-1 h-6 w-6" fill="currentColor" aria-hidden>
            <path d="M7 4.5v15l12.5-7.5z" />
          </svg>
        </span>
      </span>
      {!posterUrl && (
        <span className="absolute bottom-2 left-3 right-3 truncate text-left text-[12px] font-medium text-white/70">Video</span>
      )}
    </button>
  );
}
