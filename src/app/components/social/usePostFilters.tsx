"use client";

import { useMemo, useState, type ReactNode } from "react";
import Sheet from "@/app/components/ui/Sheet";
import { Icon } from "@/app/components/ui/kit";
import { SOCIAL_CATEGORIES, type SocialPost } from "@/lib/social/shared";

// Finding a post in the Social Library. The same filters as the website's rep
// view (search, product or solution, solution of the month, category, type,
// sort), laid out so the common choices are one tap:
//
//   search  +  Filters (everything else, in a sheet)
//   All · Solution of the month · Not posted yet   (quick chips)
//
// Everything runs in the browser: the list is already loaded.

export type SortKey = "suggested" | "newest" | "oldest" | "az" | "za";

const SORTS: { value: SortKey; label: string }[] = [
  { value: "suggested", label: "Suggested" },
  { value: "newest", label: "Newest" },
  { value: "oldest", label: "Oldest" },
  { value: "az", label: "A–Z" },
  { value: "za", label: "Z–A" },
];

type Kind = "all" | "image" | "video" | "text";
const KINDS: { value: Kind; label: string }[] = [
  { value: "all", label: "Any" },
  { value: "image", label: "Pictures" },
  { value: "video", label: "Videos" },
  { value: "text", label: "Text only" },
];

type View = "all" | "som" | "open";

/** What a post is about, as one key: its item, its solution-of-the-month
 *  month, or nothing. */
const aboutOf = (p: SocialPost) =>
  p.itemId ? `item:${p.itemId}` : p.somMonth ? `month:${p.somMonth}` : p.featuredItemId ? `item:${p.featuredItemId}` : "";

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-3.5 text-[13px] font-semibold transition active:scale-[0.97] ${
        on ? "bg-black text-white" : "bg-[var(--mo-fill)] text-black hover:bg-[var(--mo-fill-strong)]"
      }`}
    >
      {children}
    </button>
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="mt-5 first:mt-1">
      <div className="mb-2 text-[12.5px] font-semibold text-[var(--anchor-gray)]">{label}</div>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  );
}

/** `posts` arrive in the Suggested order (see SocialLibrary); `isPosted` says
 *  whether the rep already posted one on the platform they're looking at. */
export function usePostFilters(posts: SocialPost[], isPosted: (p: SocialPost) => boolean) {
  const [q, setQ] = useState("");
  const [view, setView] = useState<View>("all");
  const [sort, setSort] = useState<SortKey>("suggested");
  const [about, setAbout] = useState("all");
  const [category, setCategory] = useState("all");
  const [kind, setKind] = useState<Kind>("all");
  const [sheet, setSheet] = useState(false);

  /* Only what these posts actually use, so no choice leads to nothing. Hidden
     catalog items come without a name, so they are never offered. */
  const aboutOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const p of posts) {
      const key = aboutOf(p);
      if (key && p.itemName && !seen.has(key)) seen.set(key, p.itemName);
    }
    return [...seen.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [posts]);
  const hasSom = posts.some((p) => p.solutionOfMonth);
  const categories = SOCIAL_CATEGORIES.filter((c) => posts.some((p) => p.category === c.value));
  const kinds = KINDS.filter(
    (k) => k.value === "all" || (k.value === "text" ? posts.some((p) => !p.media.length) : posts.some((p) => p.media.some((m) => m.kind === k.value)))
  );

  const filter = (list: SocialPost[], opts: { about: string; category: string; kind: Kind }) =>
    list.filter((p) => {
      if (opts.about !== "all" && aboutOf(p) !== opts.about) return false;
      if (opts.category !== "all" && p.category !== opts.category) return false;
      if (opts.kind === "text" && p.media.length) return false;
      if ((opts.kind === "image" || opts.kind === "video") && !p.media.some((m) => m.kind === opts.kind)) return false;
      return true;
    });

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = filter(posts, { about, category, kind }).filter((p) => {
      if (needle && !`${p.title}\n${p.caption}\n${p.hashtags}\n${p.itemName ?? ""}`.toLowerCase().includes(needle)) return false;
      if (view === "som" && !p.solutionOfMonth) return false;
      if (view === "open" && isPosted(p)) return false;
      return true;
    });
    const byName = (a: SocialPost, b: SocialPost) => a.title.localeCompare(b.title, undefined, { numeric: true });
    switch (sort) {
      case "newest":
        return [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      case "oldest":
        return [...list].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      case "az":
        return [...list].sort(byName);
      case "za":
        return [...list].sort((a, b) => byName(b, a));
      default:
        return list;
    }
  }, [posts, q, view, sort, about, category, kind, isPosted]);

  /** How many filters in the sheet are set (sort included: it changes what
   *  you see first). */
  const sheetCount = Number(about !== "all") + Number(category !== "all") + Number(kind !== "all") + Number(sort !== "suggested");
  const active = Boolean(q.trim()) || view !== "all" || sheetCount > 0;

  const resetSheet = () => {
    setAbout("all");
    setCategory("all");
    setKind("all");
    setSort("suggested");
  };
  const clear = () => {
    setQ("");
    setView("all");
    resetSheet();
  };

  /** What the sheet's "Show" button will give (the list updates as they pick). */
  const sheetResult = shown.length;

  const bar = (
    <div>
      <div className="flex items-center gap-2">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Search posts</span>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--anchor-gray)]">
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-3.5-3.5" />
          </svg>
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search posts"
            className="h-10 w-full rounded-full border-0 bg-[var(--mo-fill)] pl-9 pr-3 text-[15px] text-black outline-none placeholder:text-[var(--anchor-gray)] focus:ring-2 focus:ring-[var(--anchor-green)]/40"
          />
        </label>
        <button
          type="button"
          onClick={() => setSheet(true)}
          className={`inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full px-4 text-[14px] font-semibold transition active:scale-[0.97] ${
            sheetCount ? "bg-black text-white" : "bg-[var(--mo-fill)] text-black hover:bg-[var(--mo-fill-strong)]"
          }`}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" className="h-4 w-4" aria-hidden>
            <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
            <circle cx="16" cy="7" r="2" />
            <circle cx="10" cy="17" r="2" />
          </svg>
          Filters
          {sheetCount > 0 && (
            <span className="ml-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-white px-1 text-[11.5px] font-bold text-black tabular-nums">
              {sheetCount}
            </span>
          )}
        </button>
      </div>

      <div className="-mx-1 mt-2.5 flex gap-1.5 overflow-x-auto px-1 pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <Chip on={view === "all"} onClick={() => setView("all")}>
          All posts
        </Chip>
        {hasSom && (
          <Chip on={view === "som"} onClick={() => setView(view === "som" ? "all" : "som")}>
            ★ Solution of the month
          </Chip>
        )}
        <Chip on={view === "open"} onClick={() => setView(view === "open" ? "all" : "open")}>
          Not posted yet
        </Chip>
      </div>

      {sheet && (
        <Sheet
          open
          onClose={() => setSheet(false)}
          title="Filters"
          footer={
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={resetSheet}
                disabled={!sheetCount}
                className="h-11 rounded-full px-4 text-[15px] font-semibold text-[var(--anchor-green)] disabled:opacity-40"
              >
                Reset
              </button>
              <button
                type="button"
                onClick={() => setSheet(false)}
                className="h-11 flex-1 rounded-full bg-black text-[15px] font-semibold text-white active:scale-[0.98]"
              >
                {sheetResult === 1 ? "Show 1 post" : `Show ${sheetResult} posts`}
              </button>
            </div>
          }
        >
          <Group label="Sort by">
            {SORTS.map((s) => (
              <Chip key={s.value} on={sort === s.value} onClick={() => setSort(s.value)}>
                {s.label}
              </Chip>
            ))}
          </Group>

          {aboutOptions.length > 0 && (
            <div className="mt-5">
              <label htmlFor="social-about" className="mb-2 block text-[12.5px] font-semibold text-[var(--anchor-gray)]">
                Product or solution
              </label>
              <div className="relative">
                <select
                  id="social-about"
                  value={about}
                  onChange={(e) => setAbout(e.target.value)}
                  className="h-11 w-full appearance-none truncate rounded-xl border-0 bg-[var(--mo-fill)] pl-3.5 pr-9 text-[15px] text-black outline-none focus:ring-2 focus:ring-[var(--anchor-green)]/40"
                >
                  <option value="all">All products &amp; solutions</option>
                  {aboutOptions.map(([key, name]) => (
                    <option key={key} value={key}>
                      {name}
                    </option>
                  ))}
                </select>
                <Icon name="chevronDown" className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--anchor-gray)]" />
              </div>
            </div>
          )}

          {categories.length > 1 && (
            <Group label="Category">
              <Chip on={category === "all"} onClick={() => setCategory("all")}>
                All
              </Chip>
              {categories.map((c) => (
                <Chip key={c.value} on={category === c.value} onClick={() => setCategory(c.value)}>
                  {c.label}
                </Chip>
              ))}
            </Group>
          )}

          {kinds.length > 2 && (
            <Group label="Type">
              {kinds.map((k) => (
                <Chip key={k.value} on={kind === k.value} onClick={() => setKind(k.value)}>
                  {k.label}
                </Chip>
              ))}
            </Group>
          )}
        </Sheet>
      )}
    </div>
  );

  return { shown, bar, active, clear };
}
