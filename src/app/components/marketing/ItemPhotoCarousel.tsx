"use client";

// A store card's photos, swiped side to side. Native scroll-snap, so it feels
// right on a phone or trackpad; arrows on hover (and keyboard focus) for a
// mouse. The cover comes with the catalog — the rest are signed per item, so
// they're only fetched once the card nears the screen.

import { useEffect, useRef, useState } from "react";
import { Icon } from "@/app/components/ui/kit";
import { authedFetch } from "@/lib/supabase/sessionSync";
import type { ItemPhoto } from "@/lib/inventory";

type SignedPhoto = ItemPhoto & { url: string | null; thumb_url: string | null };

export default function ItemPhotoCarousel({
  itemId,
  name,
  coverUrl,
  coverPath,
  photos,
}: {
  itemId: string;
  name: string;
  coverUrl: string;
  coverPath?: string | null;
  photos: ItemPhoto[];
}) {
  const track = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [signed, setSigned] = useState<Record<string, string>>({});
  const [index, setIndex] = useState(0);

  // Cover first, so the slide that's already showing never changes.
  const cover = photos.find((p) => p.path === coverPath) || photos[0];
  const slides = [cover, ...photos.filter((p) => p !== cover)];

  useEffect(() => {
    const el = track.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") {
      const t = window.setTimeout(() => setNear(true), 0);
      return () => window.clearTimeout(t);
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setNear(true);
      },
      { rootMargin: "200px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!near) return;
    let alive = true;
    (async () => {
      const res = await authedFetch(`/api/inventory/${encodeURIComponent(itemId)}/image`, { cache: "no-store" }).catch(() => null);
      const json = res?.ok ? await res.json().catch(() => null) : null;
      if (!alive || !json) return;
      const next: Record<string, string> = {};
      for (const p of (json.photos || []) as SignedPhoto[]) {
        const src = p.thumb_url || p.url;
        if (src) next[p.path] = src;
      }
      setSigned(next);
    })();
    return () => {
      alive = false;
    };
  }, [near, itemId]);

  function go(to: number) {
    const el = track.current;
    if (!el) return;
    el.scrollTo({ left: Math.max(0, Math.min(to, slides.length - 1)) * el.clientWidth, behavior: "smooth" });
  }

  const arrow =
    "absolute top-1/2 hidden h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-black opacity-0 shadow-sm transition focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:hover)]:flex";

  return (
    <div role="group" aria-roledescription="carousel" aria-label={`${name} photos`} className="h-full w-full">
      <div
        ref={track}
        onScroll={(e) => {
          const el = e.currentTarget;
          if (el.clientWidth) setIndex(Math.round(el.scrollLeft / el.clientWidth));
        }}
        className="flex h-full w-full snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {slides.map((p, i) => {
          const src = i === 0 ? coverUrl : signed[p.path];
          return (
            <div key={p.path} className="h-full w-full shrink-0 snap-center snap-always">
              {src ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={src}
                  alt={i === 0 ? name : `${name}, photo ${i + 1}`}
                  draggable={false}
                  className="h-full w-full object-contain"
                />
              ) : null}
            </div>
          );
        })}
      </div>

      {index > 0 && (
        <button type="button" aria-label={`Previous photo of ${name}`} onClick={() => go(index - 1)} className={`${arrow} left-2`}>
          <Icon name="chevronLeft" className="h-4 w-4" strokeWidth={2.2} />
        </button>
      )}
      {index < slides.length - 1 && (
        <button type="button" aria-label={`Next photo of ${name}`} onClick={() => go(index + 1)} className={`${arrow} right-2`}>
          <Icon name="chevronRight" className="h-4 w-4" strokeWidth={2.2} />
        </button>
      )}

      <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-2.5 flex justify-center gap-1.5">
        {slides.map((p, i) => (
          <span key={p.path} className={`h-1.5 w-1.5 rounded-full transition-colors ${i === index ? "bg-black/70" : "bg-black/20"}`} />
        ))}
      </div>
    </div>
  );
}
