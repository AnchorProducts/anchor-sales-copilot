"use client";

import { useMemo, useState } from "react";
import { Icon } from "@/app/components/ui/kit";
import { SOCIAL_CATEGORIES, type SocialPost } from "@/lib/social/shared";

// Search, sort and filters for the Social Library — the same rules as the
// website's PostFilters (rep view). Everything runs in the browser: the list
// is already loaded and a few hundred posts sort instantly.

export type SortKey = "suggested" | "newest" | "oldest" | "az" | "za";

const SORTS: { value: SortKey; label: string }[] = [
  { value: "suggested", label: "Suggested" },
  { value: "newest", label: "Newest first" },
  { value: "oldest", label: "Oldest first" },
  { value: "az", label: "Name A–Z" },
  { value: "za", label: "Name Z–A" },
];

type Kind = "all" | "image" | "video" | "text";

/** What a post is about, as one key: its item, its solution-of-the-month
 *  month, or nothing. */
const aboutOf = (p: SocialPost) =>
  p.itemId ? `item:${p.itemId}` : p.somMonth ? `month:${p.somMonth}` : p.featuredItemId ? `item:${p.featuredItemId}` : "";

const selectCls =
  "h-9 min-w-0 max-w-[220px] truncate rounded-full border-0 bg-[var(--mo-fill)] pl-3.5 pr-8 text-[13px] font-medium text-black outline-none focus:ring-2 focus:ring-[var(--anchor-green)]/40";

/** `posts` arrive in the Suggested order (see SocialLibrary). */
export function usePostFilters(posts: SocialPost[]) {
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<SortKey>("suggested");
  const [about, setAbout] = useState("all");
  const [category, setCategory] = useState("all");
  const [kind, setKind] = useState<Kind>("all");

  /* Only what these posts actually use, so no option leads to nothing. Hidden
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

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = posts.filter((p) => {
      if (needle && !`${p.title}\n${p.caption}\n${p.hashtags}\n${p.itemName ?? ""}`.toLowerCase().includes(needle)) return false;
      if (about === "som" && !p.solutionOfMonth) return false;
      if (about !== "all" && about !== "som" && aboutOf(p) !== about) return false;
      if (category !== "all" && p.category !== category) return false;
      if (kind === "text" && p.media.length) return false;
      if ((kind === "image" || kind === "video") && !p.media.some((m) => m.kind === kind)) return false;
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
  }, [posts, q, sort, about, category, kind]);

  const active = Boolean(q.trim()) || about !== "all" || category !== "all" || kind !== "all";
  const clear = () => {
    setQ("");
    setAbout("all");
    setCategory("all");
    setKind("all");
  };

  const bar = (
    <div className="flex flex-wrap items-center gap-2">
      <label className="relative min-w-0 flex-1 basis-[200px] sm:max-w-[260px]">
        <span className="sr-only">Search posts</span>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--anchor-gray)]">
          <circle cx="11" cy="11" r="7" />
          <path d="M20 20l-3.5-3.5" />
        </svg>
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search"
          className="h-9 w-full rounded-full border-0 bg-[var(--mo-fill)] pl-9 pr-3 text-[14px] text-black outline-none placeholder:text-[var(--anchor-gray)] focus:ring-2 focus:ring-[var(--anchor-green)]/40"
        />
      </label>
      <select aria-label="Sort" className={selectCls} value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
        {SORTS.map((s) => (
          <option key={s.value} value={s.value}>
            {s.label}
          </option>
        ))}
      </select>
      {(aboutOptions.length > 0 || hasSom) && (
        <select aria-label="Product or solution" className={selectCls} value={about} onChange={(e) => setAbout(e.target.value)}>
          <option value="all">All products &amp; solutions</option>
          {hasSom && <option value="som">★ Solution of the month</option>}
          {aboutOptions.map(([key, name]) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </select>
      )}
      {categories.length > 1 && (
        <select aria-label="Category" className={selectCls} value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="all">All categories</option>
          {categories.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
      )}
      <select aria-label="Type" className={selectCls} value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
        <option value="all">Pictures &amp; videos</option>
        <option value="image">Pictures</option>
        <option value="video">Videos</option>
        <option value="text">Text only</option>
      </select>
      {active && (
        <button
          type="button"
          onClick={clear}
          className="inline-flex h-9 items-center gap-1 rounded-full px-2.5 text-[13px] font-semibold text-[var(--anchor-green)] hover:opacity-70"
        >
          <Icon name="xmark" className="h-3.5 w-3.5" strokeWidth={2.2} />
          Clear
        </button>
      )}
    </div>
  );

  return { shown, bar, active };
}
