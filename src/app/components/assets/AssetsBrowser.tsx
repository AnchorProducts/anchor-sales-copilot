"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { Card } from "@/app/components/ui/Card";
import { Alert } from "@/app/components/ui/Alert";
import { Input } from "@/app/components/ui/Field";
import { useTranslation } from "@/lib/i18n/useTranslation";
import { StackingFilesLoader } from "@/app/components/assets/StackingFilesLoader";
import {
  POTM_SUBGROUPS,
  SOLUTION_CATALOG,
  SOLUTION_CATEGORIES,
  potmSubgroupFor,
  type CatalogSolution,
} from "@/lib/solutions/solutionCatalog";
import {
  prefixCandidatesForProduct,
  sharedFilesForPrefixes,
  mergedFoldersForProduct,
  isFolderLike,
  anchorModelForName,
  siblingVariantFolders,
  collapseAnchorModelFiles,
} from "@/lib/assets/storagePrefixes";
import { getViewAs } from "@/lib/role/viewAs";
import { useToolAccess } from "@/lib/role/useToolAccess";
import { OEM_TOOL_KEY, isOemOnlyBox } from "@/lib/toolAccess";
import {
  PRODUCT_OF_MONTH_KEY,
  parseProductOfMonth,
  type ProductOfMonth,
} from "@/lib/settings/productOfMonth";

type ProductSection = "solution" | "anchor" | "internal_assets";

type ProductRow = {
  id: string;
  name: string;
  sku: string | null;
  series: string | null;
  section: ProductSection;
  internal_kind: "tacklebox" | "docs_list" | "contacts_list" | null;
  active: boolean;
  hidden?: boolean;
  // Group a hand-created (non-catalog) solution box is filed under. Null for
  // catalog-matched products, which the catalog groups instead.
  solution_group?: string | null;
};

type ProfileRow = { role: string };

type FilterKey = "all" | "solution" | "anchor" | "internal_assets";

function norm(v: string | null | undefined) {
  return String(v || "").toLowerCase().trim();
}

function matchesSearch(p: ProductRow, q: string) {
  const s = norm(q);
  if (!s) return true;
  const hay = [p.name, p.sku ?? "", p.series ?? "", p.section ?? ""].join(" ").toLowerCase();
  return hay.includes(s);
}

function catalogMatchesSearch(item: CatalogSolution, q: string) {
  const s = norm(q);
  if (!s) return true;
  return item.label.toLowerCase().includes(s);
}

function isInternalRole(role: string) {
  return role === "admin" || role === "anchor_rep";
}

function productHref(p: ProductRow) {
  if (p.section === "internal_assets") {
    if (p.internal_kind === "contacts_list") {
      return `/internal-assets/contacts/${encodeURIComponent(p.id)}`;
    }
    return `/internal-assets/docs/${encodeURIComponent(p.id)}`;
  }
  return `/assets/${encodeURIComponent(p.id)}`;
}

// The Product of the Month pill. Solid green so it reads as a highlight rather
// than another filter chip — the filter chips only go green when selected.
// The website's Solution of the Month, scheduled in its portal. A website item
// that is a whole family here (the app lists each pipe support separately).
const WEBSITE_URL = "https://anchorp.com";
const SITE_SLUG_FAMILY: Record<string, string> = {
  "pipe-support-securement": "Pipe & Conduit Supports",
};

const potmPillClass =
  "inline-flex max-w-full items-center gap-2 rounded-full bg-[var(--anchor-green)] px-4 py-2 text-left text-[12px] font-semibold text-white shadow-sm transition hover:opacity-90";

function PotmPillContent({ label, note }: { label: string; note?: string }) {
  return (
    <>
      <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="currentColor" aria-hidden>
        <path d="M12 2.5l2.9 5.9 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3-1.2-6.5L.1 9.3l6.6-.9z" />
      </svg>
      <span className="shrink-0 uppercase tracking-wide text-white/75">Product of the Month</span>
      <span aria-hidden className="shrink-0 text-white/40">
        •
      </span>
      <span className="truncate">{note ? `${label} — ${note}` : label}</span>
    </>
  );
}

function btnClass(on: boolean) {
  return [
    "rounded-full border px-4 py-2 text-[12px] font-semibold transition whitespace-nowrap duration-200",
    on
      ? "border-[var(--anchor-green)] bg-[var(--anchor-green)] text-white"
      : "border-black/10 bg-white text-black hover:bg-[var(--surface-soft)]",
  ].join(" ");
}

function slugify(input: string) {
  return String(input || "")
    .toLowerCase()
    .trim()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

// Count the public files inside a product's tackle box, using the SAME resolver
// the tackle box itself uses (prefixCandidatesForProduct + first non-empty
// prefix). This keeps the per-card badge in lock-step with the "N Public" chip
// shown once the tackle box is opened. (/api/knowledge-list returns public
// paths only, so this is the public count.)
async function fetchTackleBoxFileCount(product: ProductRow, accessToken: string): Promise<number> {
  const candidates = prefixCandidatesForProduct(product);

  const etags: Record<string, string> = {};
  const list = async (prefix: string): Promise<string[]> => {
    const res = await fetch(`/api/knowledge-list?prefix=${encodeURIComponent(prefix)}`, {
      method: "GET",
      credentials: "include",
      cache: "no-store",
      headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
    });
    if (!res.ok) return [];
    const json = await res.json().catch(() => ({}));
    Object.assign(etags, (json?.etags as Record<string, string>) || {});
    return ((json?.paths as string[]) || []).filter((p) => !isFolderLike(p));
  };

  let paths: string[] = [];
  for (const candidate of candidates) {
    try {
      const got = await list(candidate);
      if (got.length > 0) {
        paths = got;
        break;
      }
    } catch {
      // try next candidate
    }
  }
  for (const folder of mergedFoldersForProduct(product.name)) {
    try {
      paths = [...paths, ...(await list(folder))];
    } catch {
      // a missing merged folder just adds nothing
    }
  }

  // U-anchor model: every membrane variant's folder, identical sheets counted once.
  const anchorModel = anchorModelForName(product.name);
  if (anchorModel) {
    for (const folder of siblingVariantFolders(product.name)) {
      try {
        paths = [...paths, ...(await list(folder))];
      } catch {
        // a missing variant folder just adds nothing
      }
    }
    paths = collapseAnchorModelFiles(anchorModel, paths, etags).map((c) => c.path);
  }

  const unique = new Set<string>([...paths, ...sharedFilesForPrefixes(candidates)]);
  return unique.size;
}

async function mapWithLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let i = 0;

  const workers = new Array(Math.min(limit, items.length)).fill(0).map(async () => {
    while (true) {
      const idx = i++;
      if (idx >= items.length) break;
      results[idx] = await fn(items[idx]);
    }
  });

  await Promise.all(workers);
  return results;
}

type AssetsBrowserProps = {
  // When true: hide the filter buttons, force the view to Solutions only,
  // and skip the anchors + internal assets sections entirely. Used by the
  // Knowledge admin tab so it mirrors the Resource Library catalog 1:1.
  solutionsOnly?: boolean;
};

export default function AssetsBrowser({ solutionsOnly = false }: AssetsBrowserProps = {}) {
  const supabase = useMemo(() => supabaseBrowser(), []);
  const { t } = useTranslation();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [allProducts, setProducts] = useState<ProductRow[]>([]);
  // Rep agreements and the manufacturer rep list are for OEM-tagged people
  // only (admins included). The database hides their contents too; this keeps
  // the boxes themselves off the shelf.
  const { grants } = useToolAccess();
  const oemTagged = grants.has(OEM_TOOL_KEY);
  const products = useMemo(
    () => (oemTagged ? allProducts : allProducts.filter((p) => !isOemOnlyBox(p.name))),
    [allProducts, oemTagged]
  );
  // product.id -> number of public files inside its tackle box
  const [counts, setCounts] = useState<Record<string, number>>({});
  // Normalized names/slugs of deleted (hidden) solution tackle boxes, so their
  // catalog card is suppressed entirely instead of reverting to a placeholder.
  const [hiddenSolutionKeys, setHiddenSolutionKeys] = useState<Set<string>>(new Set());

  const [q, setQ] = useState("");
  const [activeOnly] = useState(true);
  const [filter, setFilter] = useState<FilterKey>(solutionsOnly ? "solution" : "all");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const [isInternalUser, setIsInternalUser] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [creatingKey, setCreatingKey] = useState<string | null>(null);

  // Product of the Month: the setting, plus the featured product's own row.
  // That row is fetched on its own rather than read out of `products` so the
  // pill survives a section filter or a search that excludes it.
  const [potm, setPotm] = useState<ProductOfMonth | null>(null);
  const [potmProduct, setPotmProduct] = useState<ProductRow | null>(null);
  // anchorp.com's Solution of the Month, which the pill follows when it can
  // (see /api/product-of-month). null: not loaded, or the website has none.
  const [siteFeatured, setSiteFeatured] = useState<{ slug: string; name: string }[] | null>(null);
  const [potmOpen, setPotmOpen] = useState(false);
  // A featured family's tackle boxes, listed under the pill when it is tapped.
  const [potmFamilyOpen, setPotmFamilyOpen] = useState(false);
  const [potmSaving, setPotmSaving] = useState(false);
  const [potmMsg, setPotmMsg] = useState<string | null>(null);
  // Editor selection, encoded as "" | "product:<id>" | "group:<label>".
  const [potmDraft, setPotmDraft] = useState("");

  // Admin "New tacklebox" inline form
  const [showNewBox, setShowNewBox] = useState(false);
  const [creatingBox, setCreatingBox] = useState(false);
  const [newBoxMsg, setNewBoxMsg] = useState<string | null>(null);
  const [newBox, setNewBox] = useState<{
    name: string;
    section: ProductSection;
    series: string;
    sku: string;
    // Solution group: an existing group label, or the "__new__" sentinel while
    // the admin types a brand-new group name into `newGroup`.
    group: string;
    newGroup: string;
  }>({
    name: "",
    section: "solution",
    series: "",
    sku: "",
    group: "",
    newGroup: "",
  });

  const router = useRouter();

  function toggleCategory(key: string) {
    // Categories start collapsed; treat undefined as collapsed when toggling
    // so the first click expands.
    setCollapsed((prev) => ({ ...prev, [key]: !(prev[key] ?? true) }));
  }

  // Load the Product of the Month setting. A missing row, an unreadable value,
  // or a table that hasn't been migrated yet all just mean "no pill".
  useEffect(() => {
    let alive = true;
    (async () => {
      const { data } = await supabase
        .from("app_settings")
        .select("value")
        .eq("key", PRODUCT_OF_MONTH_KEY)
        .maybeSingle();
      if (!alive) return;
      setPotm(parseProductOfMonth((data as { value?: unknown } | null)?.value));
    })();
    return () => {
      alive = false;
    };
  }, [supabase]);

  // The website's featured set. Its schedule flips it on each month's 1st, so
  // reading it here keeps the library on the same solution with no second
  // schedule to keep up.
  useEffect(() => {
    let alive = true;
    fetch("/api/product-of-month", { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (alive) setSiteFeatured(Array.isArray(j?.featured) && j.featured.length ? j.featured : null);
      })
      .catch(() => null);
    return () => {
      alive = false;
    };
  }, []);

  // Resolve a featured product to its row. Hidden or deactivated boxes drop the
  // pill rather than linking people into a tackle box that isn't there.
  useEffect(() => {
    let alive = true;
    (async () => {
      if (!potm || potm.kind !== "product") {
        if (alive) setPotmProduct(null);
        return;
      }
      const { data } = await supabase
        .from("products")
        .select("id,name,sku,series,section,internal_kind,active,hidden,solution_group")
        .eq("id", potm.productId)
        .maybeSingle();
      if (!alive) return;
      const row = (data as ProductRow | null) ?? null;
      setPotmProduct(row && row.active !== false && !row.hidden ? row : null);
    })();
    return () => {
      alive = false;
    };
  }, [supabase, potm]);

  async function adminOpenComingSoon(item: CatalogSolution) {
    if (!isAdmin || creatingKey) return;
    setCreatingKey(item.key);
    try {
      // If a DB row already exists (race / repeat click), navigate to it.
      const existing = findProductForCatalog(item);
      if (existing) {
        router.push(`/assets/${encodeURIComponent(existing.id)}`);
        return;
      }
      const res = await fetch("/api/admin/products", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: item.label, section: "solution" }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.id) {
        setError(json?.error || "Could not create product row.");
        setCreatingKey(null);
        return;
      }
      router.push(`/assets/${encodeURIComponent(json.id)}`);
    } catch (e: any) {
      setError(e?.message || "Could not create product row.");
      setCreatingKey(null);
    }
  }

  async function createTacklebox() {
    if (!isAdmin || creatingBox) return;
    const name = newBox.name.trim();
    if (!name) {
      setNewBoxMsg("Name is required.");
      return;
    }
    // Resolve the chosen solution group: a new admin-typed name, or an existing
    // group label. Only sent for solution boxes.
    const solutionGroup =
      newBox.section === "solution"
        ? newBox.group === "__new__"
          ? newBox.newGroup.trim()
          : newBox.group.trim()
        : "";
    if (newBox.section === "solution" && newBox.group === "__new__" && !solutionGroup) {
      setNewBoxMsg("New group name is required.");
      return;
    }
    setCreatingBox(true);
    setNewBoxMsg(null);
    try {
      const res = await fetch("/api/admin/products", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          section: newBox.section,
          series: newBox.series.trim() || null,
          sku: newBox.sku.trim() || null,
          solutionGroup: solutionGroup || null,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.id) {
        setNewBoxMsg(json?.error || "Could not create tacklebox.");
        setCreatingBox(false);
        return;
      }
      // Land on the new (or existing) tacklebox.
      router.push(`/assets/${encodeURIComponent(json.id)}`);
    } catch (e) {
      setNewBoxMsg(e instanceof Error ? e.message : "Could not create tacklebox.");
      setCreatingBox(false);
    }
  }

  const searchParams = useSearchParams();
  useEffect(() => {
    const initialQ = searchParams.get("q");
    if (initialQ) setQ(initialQ);
  }, [searchParams]);

  useEffect(() => {
    let alive = true;

    (async () => {
      setLoading(true);
      setError(null);

      try {
        const { data: auth } = await supabase.auth.getUser();
        const user = auth.user;

        if (!user) {
          if (!alive) return;
          setError("Not signed in.");
          setProducts([]);
          setCounts({});
          setIsInternalUser(false);
          setIsAdmin(false);
          setLoading(false);
          return;
        }

        let internal = false;
        let admin = false;
        try {
          const { data: prof } = await supabase
            .from("profiles")
            .select("role")
            .eq("id", user.id)
            .maybeSingle();

          const actualRole = (prof as ProfileRow | null)?.role || "";
          // Respect admin "View app as" override so previewing as a rep
          // hides admin-only controls in the resource library.
          const viewAs = getViewAs();
          const role = actualRole === "admin" && viewAs ? viewAs : actualRole;
          internal = isInternalRole(role);
          admin = role === "admin";
        } catch {
          internal = false;
          admin = false;
        }

        if (!alive) return;
        setIsInternalUser(internal);
        setIsAdmin(admin);

        if (!internal && filter === "internal_assets") {
          setFilter("all");
        }

        const prodQuery = supabase
          .from("products")
          .select("id,name,sku,series,section,internal_kind,active,solution_group")
          .order("name", { ascending: true });

        if (activeOnly) prodQuery.eq("active", true);

        if (filter === "anchor" || filter === "internal_assets") {
          prodQuery.eq("section", filter);
        }

        if (!internal) {
          prodQuery.neq("section", "internal_assets");
        }

        const { data: prodRows, error: prodErr } = await prodQuery;

        if (!alive) return;

        if (prodErr) {
          setError(prodErr.message);
          setProducts([]);
          setCounts({});
          setLoading(false);
          return;
        }

        const list = (prodRows || []) as ProductRow[];
        setProducts(list);

        // Deleted solution tackle boxes leave a hidden=true tombstone (the
        // active-only query above excludes them). Fetch those names so the
        // catalog card they map to is dropped entirely — a plain active=false
        // would only revert the card to a "Coming soon" placeholder.
        const { data: hiddenRows } = await supabase
          .from("products")
          .select("name")
          .eq("section", "solution")
          .eq("hidden", true);
        if (alive) {
          const hset = new Set<string>();
          for (const r of (hiddenRows || []) as { name: string }[]) {
            if (!r?.name) continue;
            hset.add(norm(r.name));
            hset.add(slugify(r.name));
          }
          setHiddenSolutionKeys(hset);
        }

        const { data: sessionData } = await supabase.auth.getSession();
        const accessToken = sessionData?.session?.access_token || "";

        // Only solutions & anchors get a file-count badge. Internal-assets
        // products live behind internal/* paths that /api/knowledge-list hides,
        // and they render in their own docs/contacts pages anyway.
        const countable = list.filter((p) => p.section === "solution" || p.section === "anchor");

        const perProduct = await mapWithLimit(
          countable,
          6,
          async (p): Promise<[string, number]> => {
            const total = await fetchTackleBoxFileCount(p, accessToken);
            return [p.id, total];
          }
        );

        if (!alive) return;

        const map: Record<string, number> = {};
        for (const [id, c] of perProduct) map[id] = c;
        setCounts(map);

        setLoading(false);
      } catch (e: any) {
        if (!alive) return;
        setError(e?.message || "Failed to load resource library.");
        setProducts([]);
        setCounts({});
        setIsInternalUser(false);
        setIsAdmin(false);
        setLoading(false);
      }
    })();

    return () => {
      alive = false;
    };
  }, [supabase, activeOnly, filter]);

  // Lookup: catalog label (lowercased) → product row (for live catalog items)
  const productByLabel = useMemo(() => {
    const m = new Map<string, ProductRow>();
    for (const p of products) {
      if (p.section === "solution") {
        m.set(norm(p.name), p);
      }
    }
    return m;
  }, [products]);

  // Slug-based lookup so spelling variants (hyphens, extra spaces, & vs and)
  // resolve to the same product row.
  const productBySlug = useMemo(() => {
    const m = new Map<string, ProductRow>();
    for (const p of products) {
      if (p.section === "solution") {
        m.set(slugify(p.name), p);
      }
    }
    return m;
  }, [products]);

  function findProductForCatalog(item: CatalogSolution): ProductRow | undefined {
    return (
      productByLabel.get(norm(item.label)) ||
      productBySlug.get(slugify(item.label)) ||
      (item.legacyName
        ? productByLabel.get(norm(item.legacyName)) ||
          productBySlug.get(slugify(item.legacyName))
        : undefined)
    );
  }

  // A catalog item whose tackle box an admin deleted (hidden tombstone). Matched
  // the same way as findProductForCatalog so label / legacyName / slug variants
  // all resolve. Such items are dropped from the library entirely — no card, no
  // placeholder.
  function isItemHidden(item: CatalogSolution): boolean {
    if (hiddenSolutionKeys.size === 0) return false;
    // A card is the box of its backing product, so only that product's
    // tombstone hides it. When a legacyName backs the card, a deleted row that
    // merely shares the label (the old "Equipment Screen" and "Weather Station"
    // rows) must not take the live card down with it.
    const keys = item.legacyName
      ? [norm(item.legacyName), slugify(item.legacyName)]
      : [norm(item.label), slugify(item.label)];
    return keys.some((k) => hiddenSolutionKeys.has(k));
  }

  // A catalog item is "live" (renders as a clickable card, not a coming-soon
  // placeholder) when it has an active DB row AND either the catalog already
  // launched it OR its tacklebox actually contains files. counts[id] is now the
  // real public file count (no global spec padding), so > 0 means it has content.
  // (Inactive products are filtered out of `products`, so an admin can hide a
  // tacklebox with the Active switch and it reverts to a placeholder here.)
  function isItemLive(item: CatalogSolution): boolean {
    const product = findProductForCatalog(item);
    if (!product) return false;
    if (!item.comingSoon) return true;
    return (counts[product.id] ?? 0) > 0;
  }

  const nonSolutionProducts = useMemo(
    () => products.filter((p) => p.section !== "solution" && matchesSearch(p, q)),
    [products, q]
  );

  const showSolutions = filter === "all" || filter === "solution";
  const showAnchors = !solutionsOnly && (filter === "all" || filter === "anchor");
  const showInternal = !solutionsOnly && isInternalUser && (filter === "all" || filter === "internal_assets");

  // Group labels the pickers offer: catalog category labels + any custom group
  // an admin has already assigned to a product. "Other" is the ungrouped bucket
  // and is never offered as an explicit choice.
  const groupOptions = useMemo(() => {
    const labels: string[] = SOLUTION_CATEGORIES.map((c) => c.label);
    const seen = new Set(labels.map(norm));
    for (const p of products) {
      const g = (p.solution_group || "").trim();
      if (g && norm(g) !== norm("Other") && !seen.has(norm(g))) {
        seen.add(norm(g));
        labels.push(g);
      }
    }
    return labels;
  }, [products]);

  // The group a solution product actually renders under. `solution_group` is an
  // OVERRIDE: set it and the box moves there (this is how an admin relocates a
  // solution). Unset → a catalog box falls back to its catalog category, a
  // hand-created box to "Other".
  function effectiveGroupLabel(product: ProductRow, catalogLabel?: string): string {
    const override = (product.solution_group || "").trim();
    if (override) return override;
    if (catalogLabel) return catalogLabel;
    return "Other";
  }

  // Build the Solutions sections. Live product cards are placed by their
  // effective group (so overrides move them anywhere); coming-soon placeholders
  // stay in their catalog category. Catalog categories render first and in
  // order; custom groups follow in first-seen order.
  const solutionSections = useMemo(() => {
    const catLabelByKey = new Map(SOLUTION_CATEGORIES.map((c) => [c.key, c.label]));
    type Card = { key: string; product: ProductRow; displayName: string; subgroup?: string };
    type Group = { key: string; label: string; cards: Card[]; placeholders: CatalogSolution[] };
    const groups = new Map<string, Group>();
    const ensure = (label: string): Group => {
      const key = norm(label);
      let g = groups.get(key);
      if (!g) {
        g = { key, label, cards: [], placeholders: [] };
        groups.set(key, g);
      }
      return g;
    };
    // Seed catalog categories first so they keep their defined order.
    for (const c of SOLUTION_CATEGORIES) ensure(c.label);

    const matchedIds = new Set<string>();
    for (const item of SOLUTION_CATALOG) {
      if (!catalogMatchesSearch(item, q) || isItemHidden(item)) continue;
      const product = findProductForCatalog(item);
      if (product) matchedIds.add(product.id);
      if (product && isItemLive(item)) {
        const catLabel = catLabelByKey.get(item.category);
        const label = effectiveGroupLabel(product, catLabel);
        // The catalog sub-heading only applies while the box sits in its own
        // category; a box moved elsewhere renders ungrouped there.
        const subgroup = catLabel && norm(label) === norm(catLabel) ? item.subgroup : undefined;
        ensure(label).cards.push({ key: `cat:${item.key}`, product, displayName: item.label, subgroup });
      } else {
        // Coming-soon placeholder lives in the catalog category, not any override.
        ensure(catLabelByKey.get(item.category) ?? "Other").placeholders.push(item);
      }
    }

    // Hand-created (non-catalog) solution products, placed by their group.
    for (const p of products) {
      if (p.section !== "solution" || matchedIds.has(p.id) || !matchesSearch(p, q)) continue;
      ensure(effectiveGroupLabel(p)).cards.push({ key: `prod:${p.id}`, product: p, displayName: p.name });
    }

    return Array.from(groups.values());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, products, counts, hiddenSolutionKeys]);

  const anchorRows = useMemo(
    () => nonSolutionProducts.filter((p) => p.section === "anchor"),
    [nonSolutionProducts]
  );

  // Group anchors into U-Anchor 2000/3000/5000 series for the collapsible UI.
  const ANCHOR_CATEGORIES = useMemo(
    () => [
      { key: "u-anchor-2000", label: "U-Anchor 2000 Series", prefixes: ["U2", "u2", "2000"] },
      { key: "u-anchor-3000", label: "U-Anchor 3000 Series", prefixes: ["U3", "u3", "3000"] },
      { key: "u-anchor-5000", label: "U-Anchor 5000 Series", prefixes: ["U5", "u5", "5000"] },
    ],
    []
  );

  function classifyAnchor(p: ProductRow): string | null {
    const hay = `${p.name} ${p.sku || ""} ${p.series || ""}`.toLowerCase();
    for (const cat of ANCHOR_CATEGORIES) {
      if (cat.prefixes.some((pref) => hay.includes(pref.toLowerCase()))) {
        return cat.key;
      }
    }
    return null;
  }

  const anchorGroups = useMemo(() => {
    const groups: Record<string, ProductRow[]> = {};
    for (const cat of ANCHOR_CATEGORIES) groups[cat.key] = [];
    const other: ProductRow[] = [];
    // Membrane variants of one U-anchor model (U2400 EPDM/KEE/PVC/TPO) share
    // their documents, so they render as a single model card; it opens the
    // first variant's tackle box, which lists all variants' files.
    const rank = (p: ProductRow) => {
      const am = anchorModelForName(p.name);
      return am ? am.variants.findIndex((v) => v.name === p.name.trim()) : 0;
    };
    const modelPick = new Map<string, ProductRow>();
    for (const p of anchorRows) {
      const am = anchorModelForName(p.name);
      if (!am) continue;
      const cur = modelPick.get(am.model);
      if (!cur || rank(p) < rank(cur)) modelPick.set(am.model, p);
    }
    for (const p of anchorRows) {
      const am = anchorModelForName(p.name);
      if (am && modelPick.get(am.model) !== p) continue;
      const key = classifyAnchor(p);
      if (key && groups[key]) groups[key].push(p);
      else other.push(p);
    }
    return { groups, other };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anchorRows, ANCHOR_CATEGORIES]);
  const internalRows = useMemo(
    () => nonSolutionProducts.filter((p) => p.section === "internal_assets"),
    [nonSolutionProducts]
  );

  // Sections with something to show (a live card or a coming-soon placeholder).
  // Drives both the empty-state check and the render below so they never disagree.
  // The "Other" group is deactivated: it's still selectable in the create/move
  // pickers (a place to park a box) but never rendered in the library — for any
  // role — so ungrouped boxes stay hidden until an admin files them somewhere.
  const visibleSolutionSections = solutionSections.filter(
    (s) => (s.cards.length > 0 || s.placeholders.length > 0) && norm(s.label) !== "other"
  );

  // What the pill should actually say and do. A product links straight to its
  // tackle box; a group expands and scrolls to that section. Either resolves to
  // null — and the pill disappears — when its target is no longer on show.
  const potmView = useMemo(() => {
    // anchorp.com's Solution of the Month comes first. Its items are matched to
    // tackle boxes by catalog key (the website slug), then by name.
    if (siteFeatured) {
      const all = solutionSections.flatMap((s) => s.cards.map((c) => ({ ...c, section: s.label })));
      const picked: typeof all = [];
      for (const item of siteFeatured) {
        const family = SITE_SLUG_FAMILY[item.slug];
        const hits = family
          ? all.filter((c) => c.subgroup === family)
          : all.filter((c) => c.key === `cat:${item.slug}`).length
          ? all.filter((c) => c.key === `cat:${item.slug}`)
          : all.filter((c) => norm(c.displayName) === norm(item.name) || norm(c.product.name) === norm(item.name));
        for (const h of hits) if (!picked.some((p) => p.product.id === h.product.id)) picked.push(h);
      }
      if (picked.length === 1) {
        const only = picked[0];
        return { kind: "product" as const, label: only.displayName, href: productHref(only.product), note: undefined, synced: true };
      }
      if (picked.length > 1) {
        const sub = picked[0].subgroup;
        const sec = picked[0].section;
        const label =
          sub && picked.every((c) => c.subgroup === sub)
            ? sub
            : picked.length === 2
            ? `${picked[0].displayName} & ${picked[1].displayName}`
            : picked.every((c) => c.section === sec)
            ? sec
            : `${picked.length} solutions`;
        return { kind: "family" as const, label, cards: picked, note: undefined, synced: true };
      }
      // Nothing the library can show: fall back to the app's own setting.
    }
    if (potm?.kind === "group") {
      // A family (Wall & Box Frames, …) — also what an older saved name such as
      // "Electrical Box Frames" now means. Its tackle boxes open under the pill,
      // since the library itself has no sub-headings to scroll to.
      const family = potmSubgroupFor(potm.subgroup) ?? potmSubgroupFor(potm.group);
      if (family) {
        const cards = solutionSections.flatMap((s) => s.cards.filter((c) => c.subgroup === family));
        if (!cards.length) return null;
        return { kind: "family" as const, label: family, cards, note: potm.note };
      }
      const section = solutionSections.find((s) => norm(s.label) === norm(potm.group));
      if (!section || (section.cards.length === 0 && section.placeholders.length === 0)) return null;
      return { kind: "group" as const, label: section.label, sectionKey: section.key, note: potm.note };
    }
    if (!potmProduct) return null;
    // Prefer the catalog display name — a card's title can differ from the DB
    // name (see SPECIAL_PREFIXES_BY_NAME / legacyName in the solution catalog).
    let label = potmProduct.name;
    for (const s of solutionSections) {
      const card = s.cards.find((c) => c.product.id === potmProduct.id);
      if (card) {
        label = card.displayName;
        break;
      }
    }
    return { kind: "product" as const, label, href: productHref(potmProduct), note: potm?.note };
  }, [potm, potmProduct, solutionSections, siteFeatured]);
  const potmSynced = Boolean(potmView && "synced" in potmView && potmView.synced);

  function focusSolutionGroup(sectionKey: string) {
    setCollapsed((prev) => ({ ...prev, [sectionKey]: false }));
    // Wait for the expand to paint before scrolling, or we land at the old offset.
    requestAnimationFrame(() => {
      const target = document.getElementById(`solution-section-${sectionKey}`);
      target?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  function openPotmEditor() {
    // Clear the search first: the pickers below are built from the visible
    // sections, so a live query would silently offer a partial list.
    setQ("");
    setPotmMsg(null);
    setPotmDraft(
      potm?.kind === "product"
        ? `product:${potm.productId}`
        : potm?.kind === "group" && potmSubgroupFor(potm.subgroup ?? potm.group)
        ? `subgroup:${JSON.stringify([
            "Mechanical, Electrical & Plumbing",
            potmSubgroupFor(potm.subgroup ?? potm.group),
          ])}`
        : potm?.kind === "group"
        ? `group:${potm.group}`
        : ""
    );
    setPotmOpen(true);
  }

  async function savePotm() {
    setPotmSaving(true);
    setPotmMsg(null);
    const [kind, ...rest] = potmDraft.split(":");
    const rawValue = rest.join(":");
    let sub: [string, string] | null = null;
    if (kind === "subgroup") {
      try {
        sub = JSON.parse(rawValue);
      } catch {
        sub = null;
      }
    }
    const setting: ProductOfMonth | null =
      sub && sub[0] && sub[1]
        ? { kind: "group", group: sub[0], subgroup: sub[1] }
        : kind === "product" && rawValue
        ? { kind: "product", productId: rawValue }
        : kind === "group" && rawValue
        ? { kind: "group", group: rawValue }
        : null;

    try {
      const res = await fetch("/api/admin/product-of-month", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ setting }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || "Could not save.");
      setPotm(setting);
      setPotmOpen(false);
    } catch (e) {
      setPotmMsg(e instanceof Error ? e.message : "Could not save.");
    } finally {
      setPotmSaving(false);
    }
  }

  // When the anchors filter is active we always want to render the
  // category placeholders (so the "U-Anchor 5000 Series — coming soon"
  // category remains visible). Treat the anchors block as "having results"
  // whenever the user explicitly asks for anchors, even if no rows exist.
  const hasAnyResult =
    (showSolutions && visibleSolutionSections.length > 0) ||
    (showAnchors && (anchorRows.length > 0 || (filter === "anchor" && !q.trim()))) ||
    (showInternal && internalRows.length > 0);

  return (
    <Card className="p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="text-sm font-semibold text-black">{t("browseTackleBoxes")}</div>
          <div className="mt-1 text-sm text-[var(--anchor-gray)]">{t("specsNote")}</div>
        </div>

        <div data-tutorial="assets-search" className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-end">
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t("search")}
            className="h-10 w-full bg-[var(--surface-soft)] px-4 text-sm sm:w-[280px]"
          />
          {isAdmin && (
            <button
              type="button"
              onClick={() => {
                setNewBoxMsg(null);
                setShowNewBox((v) => !v);
              }}
              className="h-10 shrink-0 rounded-full border border-[var(--anchor-green)] bg-[var(--anchor-green)] px-4 text-[12px] font-semibold text-white transition hover:opacity-90"
            >
              {showNewBox ? "Close" : "+ New tacklebox"}
            </button>
          )}
        </div>
      </div>

      {isAdmin && showNewBox && (
        <div className="mt-4 rounded-[14px] border border-black/10 bg-[var(--surface-soft)] p-4">
          <div className="text-sm font-semibold text-black">New tacklebox</div>
          <div className="mt-1 text-[12px] text-[var(--anchor-gray)]">
            Creates a product record. Add files inside it afterward, or link a knowledge-bucket folder.
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="grid gap-1">
              <span className="text-[12px] font-semibold text-black/70">Name</span>
              <input
                value={newBox.name}
                onChange={(e) => setNewBox((s) => ({ ...s, name: e.target.value }))}
                placeholder="e.g. Roof Pipe Securement"
                className="h-10 rounded-[10px] border border-black/10 bg-white px-3 text-sm"
              />
            </label>
            <label className="grid gap-1">
              <span className="text-[12px] font-semibold text-black/70">Section</span>
              <select
                value={newBox.section}
                onChange={(e) => setNewBox((s) => ({ ...s, section: e.target.value as ProductSection }))}
                className="h-10 rounded-[10px] border border-black/10 bg-white px-3 text-sm"
              >
                <option value="solution">Solution</option>
                <option value="anchor">Anchor</option>
                <option value="internal_assets">Internal assets</option>
              </select>
            </label>
            <label className="grid gap-1">
              <span className="text-[12px] font-semibold text-black/70">Series (optional)</span>
              <input
                value={newBox.series}
                onChange={(e) => setNewBox((s) => ({ ...s, series: e.target.value }))}
                placeholder="e.g. Solutions"
                className="h-10 rounded-[10px] border border-black/10 bg-white px-3 text-sm"
              />
            </label>
            <label className="grid gap-1">
              <span className="text-[12px] font-semibold text-black/70">SKU (optional)</span>
              <input
                value={newBox.sku}
                onChange={(e) => setNewBox((s) => ({ ...s, sku: e.target.value }))}
                placeholder="e.g. RPS-0310"
                className="h-10 rounded-[10px] border border-black/10 bg-white px-3 text-sm"
              />
            </label>
          </div>

          {newBox.section === "solution" && (
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1">
                <span className="text-[12px] font-semibold text-black/70">Solution group</span>
                <select
                  value={newBox.group}
                  onChange={(e) => setNewBox((s) => ({ ...s, group: e.target.value }))}
                  className="h-10 rounded-[10px] border border-black/10 bg-white px-3 text-sm"
                >
                  <option value="">Other — hidden from library</option>
                  {groupOptions.map((label) => (
                    <option key={label} value={label}>
                      {label}
                    </option>
                  ))}
                  <option value="__new__">+ New group…</option>
                </select>
              </label>
              {newBox.group === "__new__" && (
                <label className="grid gap-1">
                  <span className="text-[12px] font-semibold text-black/70">New group name</span>
                  <input
                    value={newBox.newGroup}
                    onChange={(e) => setNewBox((s) => ({ ...s, newGroup: e.target.value }))}
                    placeholder="e.g. Accessories"
                    className="h-10 rounded-[10px] border border-black/10 bg-white px-3 text-sm"
                  />
                </label>
              )}
            </div>
          )}

          <div className="mt-3 flex items-center gap-3">
            <button
              type="button"
              onClick={createTacklebox}
              disabled={creatingBox || !newBox.name.trim()}
              className="inline-flex items-center justify-center rounded-[10px] bg-[var(--anchor-green)] px-4 py-2 text-[12px] font-semibold text-white transition hover:opacity-90 disabled:opacity-50"
            >
              {creatingBox ? "Creating…" : "Create & open"}
            </button>
            {newBoxMsg && <span className="text-[12px] text-red-600">{newBoxMsg}</span>}
          </div>
        </div>
      )}

      {!solutionsOnly && (
        <div className="mt-4 flex flex-col gap-2">
          <div className="flex items-center gap-2 overflow-x-auto whitespace-nowrap pb-1 [-webkit-overflow-scrolling:touch]">
            <button type="button" onClick={() => setFilter("all")} className={btnClass(filter === "all")}>{t("all")}</button>
            <button type="button" onClick={() => setFilter("solution")} className={btnClass(filter === "solution")}>{t("solutions")}</button>
            <button type="button" onClick={() => setFilter("anchor")} className={btnClass(filter === "anchor")}>{t("anchors")}</button>
            {isInternalUser && (
              <button type="button" onClick={() => setFilter("internal_assets")} className={btnClass(filter === "internal_assets")}>{t("internalAssets")}</button>
            )}
          </div>

          <div className="flex justify-end">
            <span className="inline-flex items-center rounded-full bg-[var(--surface-soft)] px-3 py-1 text-[12px] font-semibold text-[var(--anchor-deep)]">
              <span className="sm:hidden">{isInternalUser ? t("showingPubInt") : t("showingPub")}</span>
              <span className="hidden sm:inline">{isInternalUser ? t("showingPublicInternal") : t("showingPublic")}</span>
            </span>
          </div>
        </div>
      )}

      {(potmView || isAdmin) && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {potmView &&
            (potmView.kind === "product" ? (
              <Link href={potmView.href} className={potmPillClass}>
                <PotmPillContent label={potmView.label} note={potmView.note} />
              </Link>
            ) : potmView.kind === "family" ? (
              <button
                type="button"
                onClick={() => setPotmFamilyOpen((v) => !v)}
                aria-expanded={potmFamilyOpen}
                className={potmPillClass}
              >
                <PotmPillContent label={potmView.label} note={potmView.note} />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => focusSolutionGroup(potmView.sectionKey)}
                className={potmPillClass}
              >
                <PotmPillContent label={potmView.label} note={potmView.note} />
              </button>
            ))}

          {isAdmin && potmSynced && (
            <a
              href={`${WEBSITE_URL}/portal/marketing/catalog`}
              target="_blank"
              rel="noopener noreferrer"
              title="The library follows anchorp.com's Solution of the Month. Schedule it there."
              className="rounded-full border border-black/10 bg-white px-3 py-1.5 text-[12px] font-semibold text-black/60 transition hover:bg-[var(--surface-soft)]"
            >
              Synced with anchorp.com · Schedule ↗
            </a>
          )}
          {isAdmin && !potmSynced && (
            <button
              type="button"
              onClick={() => (potmOpen ? setPotmOpen(false) : openPotmEditor())}
              className="rounded-full border border-black/10 bg-white px-3 py-1.5 text-[12px] font-semibold text-black/60 transition hover:bg-[var(--surface-soft)]"
            >
              {potmOpen ? "Close" : potmView ? "Change" : "+ Set product of the month"}
            </button>
          )}
        </div>
      )}

      {potmView?.kind === "family" && potmFamilyOpen && (
        <div className="mt-3 grid gap-2 rounded-[14px] border border-[var(--anchor-green)]/30 bg-[var(--surface-soft)] p-3">
          {potmView.cards.map((card) => (
            <SolutionCard
              key={card.key}
              product={card.product}
              displayName={card.displayName}
              openLabel={t("open")}
              title={t("openTackleBox")}
              fileCount={counts[card.product.id]}
            />
          ))}
        </div>
      )}

      {isAdmin && potmOpen && !potmSynced && (
        <div className="mt-3 rounded-[14px] border border-black/10 bg-[var(--surface-soft)] p-4">
          <div className="text-sm font-semibold text-black">Product of the Month</div>
          <div className="mt-1 text-[12px] text-[var(--anchor-gray)]">
            Highlights one tackle box, or a whole group, at the top of the library for everyone. Used only while
            anchorp.com has no Solution of the Month; once it does, the library follows the website&apos;s schedule.
          </div>
          <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center">
            <select
              value={potmDraft}
              onChange={(e) => setPotmDraft(e.target.value)}
              className="h-10 w-full rounded-[10px] border border-black/10 bg-white px-3 text-sm sm:max-w-sm"
            >
              <option value="">— None (hide the pill) —</option>
              <optgroup label="Groups">
                {POTM_SUBGROUPS.map((family) => {
                  const section = solutionSections.find((s) => s.cards.some((c) => c.subgroup === family));
                  if (!section) return null;
                  return (
                    <option key={`sg:${family}`} value={`subgroup:${JSON.stringify([section.label, family])}`}>
                      {family}
                    </option>
                  );
                })}
              </optgroup>
              <optgroup label="Products">
                {visibleSolutionSections.flatMap((s) =>
                  s.cards.map((c) => (
                    <option key={`p:${c.product.id}`} value={`product:${c.product.id}`}>
                      {c.displayName} — {s.label}
                    </option>
                  ))
                )}
              </optgroup>
            </select>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={savePotm}
                disabled={potmSaving}
                className="inline-flex items-center justify-center rounded-[10px] bg-[var(--anchor-green)] px-4 py-2 text-[12px] font-semibold text-white transition hover:opacity-90 disabled:opacity-50"
              >
                {potmSaving ? "Saving…" : "Save"}
              </button>
              {potmMsg && <span className="text-[12px] text-red-600">{potmMsg}</span>}
            </div>
          </div>
        </div>
      )}

      <div className="mt-4">
        {error ? (
          <Alert tone="error">{error}</Alert>
        ) : loading ? (
          <StackingFilesLoader label={t("loading")} />
        ) : !hasAnyResult ? (
          <Alert tone="neutral">{t("noProductsFound")}</Alert>
        ) : (
          <div className="grid gap-6">
            {showSolutions &&
              visibleSolutionSections.map((section) => {
                const totalCount = section.cards.length + section.placeholders.length;
                // Auto-expand when searching so matches aren't hidden behind collapsed sections.
                const isCollapsed = q.trim() ? false : collapsed[section.key] ?? true;
                // "Coming soon" badge shows only when the group has no live card.
                const activeCount = section.cards.length;
                return (
                  <section
                    key={section.key}
                    id={`solution-section-${section.key}`}
                    // scroll-margin so the Product of the Month pill doesn't
                    // land the heading under the sticky page chrome.
                    className="grid gap-2 scroll-mt-20"
                  >
                    <button
                      type="button"
                      onClick={() => toggleCategory(section.key)}
                      className="flex w-full items-center justify-between gap-3 rounded-[12px] border border-black/10 bg-[var(--surface-soft)] px-4 py-3 text-left hover:bg-[var(--surface-soft)]/80"
                      aria-expanded={!isCollapsed}
                    >
                      <span className="flex items-center gap-2 text-[13px] font-semibold uppercase tracking-wide text-[var(--anchor-deep)]">
                        {section.label}
                        <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-black/60">
                          {totalCount}
                        </span>
                        {activeCount === 0 && (
                          <span className="rounded-full bg-black/10 px-2 py-0.5 text-[10px] font-semibold uppercase text-black/50">
                            Coming soon
                          </span>
                        )}
                      </span>
                      <span className="shrink-0 text-[11px] text-black/40">{isCollapsed ? "▾" : "▴"}</span>
                    </button>
                    {!isCollapsed && (
                      <div className="grid gap-2">
                        {/* Flat, in the website's order: the families (Wall & Box
                            Frames, …) exist only for the Product of the Month. */}
                        {section.cards.map((card) => (
                          <SolutionCard
                            key={card.key}
                            product={card.product}
                            displayName={card.displayName}
                            openLabel={t("open")}
                            title={t("openTackleBox")}
                            fileCount={counts[card.product.id]}
                          />
                        ))}
                        {section.placeholders.map((item) => (
                          <ComingSoonCard
                            key={item.key}
                            label={item.label}
                            isAdmin={isAdmin}
                            pending={creatingKey === item.key}
                            onAdminOpen={() => adminOpenComingSoon(item)}
                          />
                        ))}
                      </div>
                    )}
                  </section>
                );
              })}

            {showAnchors && (anchorRows.length > 0 || filter === "anchor" || filter === "all") && (
              <section className="grid gap-2">
                <h3 className="text-[13px] font-semibold uppercase tracking-wide text-[var(--anchor-deep)]">
                  {t("anchors")}
                </h3>
                <div className="grid gap-2">
                  {ANCHOR_CATEGORIES.map((cat) => {
                    const items = anchorGroups.groups[cat.key] || [];
                    // Hide an empty 5000-series only when not actively searching;
                    // when searching, the parent already filters out empties.
                    if (items.length === 0 && q.trim()) return null;
                    const isCollapsed = q.trim() ? false : collapsed[`anchor:${cat.key}`] ?? true;
                    return (
                      <div key={cat.key} className="grid gap-2">
                        <button
                          type="button"
                          onClick={() => toggleCategory(`anchor:${cat.key}`)}
                          className="flex w-full items-center justify-between gap-3 rounded-[12px] border border-black/10 bg-[var(--surface-soft)] px-4 py-3 text-left hover:bg-[var(--surface-soft)]/80"
                          aria-expanded={!isCollapsed}
                        >
                          <span className="flex items-center gap-2 text-[13px] font-semibold uppercase tracking-wide text-[var(--anchor-deep)]">
                            {cat.label}
                            <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-black/60">
                              {items.length}
                            </span>
                            {items.length === 0 && (
                              <span className="rounded-full bg-black/10 px-2 py-0.5 text-[10px] font-semibold uppercase text-black/50">
                                Coming soon
                              </span>
                            )}
                          </span>
                          <span className="shrink-0 text-[11px] text-black/40">{isCollapsed ? "▾" : "▴"}</span>
                        </button>
                        {!isCollapsed && (
                          <div className="grid gap-2">
                            {items.length > 0 ? (
                              items.map((p) => {
                                const am = anchorModelForName(p.name);
                                return (
                                  <SolutionCard
                                    key={p.id}
                                    product={p}
                                    openLabel={t("open")}
                                    title={t("openTackleBox")}
                                    displayName={am?.title}
                                    subtitle={
                                      am && am.variants.length > 1
                                        ? am.variants.map((v) => v.label).join(" · ")
                                        : undefined
                                    }
                                    fileCount={counts[p.id]}
                                  />
                                );
                              })
                            ) : (
                              <div className="rounded-[14px] border border-black/10 bg-[var(--surface-soft)] p-4 text-[12px] text-[var(--anchor-gray)]">
                                Coming soon — {cat.label} products will appear here.
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {anchorGroups.other.length > 0 && (
                    <div className="grid gap-2">
                      {anchorGroups.other.map((p) => (
                        <SolutionCard
                          key={p.id}
                          product={p}
                          openLabel={t("open")}
                          title={t("openTackleBox")}
                          fileCount={counts[p.id]}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </section>
            )}

            {showInternal && internalRows.length > 0 && (
              <section className="grid gap-2">
                <h3 className="text-[13px] font-semibold uppercase tracking-wide text-[var(--anchor-deep)]">
                  {t("internalAssets")}
                </h3>
                <div className="grid gap-2">
                  {internalRows.map((p) => (
                    <SolutionCard
                      key={p.id}
                      product={p}
                      openLabel={t("open")}
                      title={t("openTackleBox")}
                    />
                  ))}
                </div>
              </section>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}

function SolutionCard({
  product,
  openLabel,
  title,
  displayName,
  subtitle,
  fileCount,
}: {
  product: ProductRow;
  openLabel: string;
  title: string;
  displayName?: string;
  subtitle?: string;
  fileCount?: number;
}) {
  return (
    <Link
      href={productHref(product)}
      title={title}
      className="block w-full overflow-hidden rounded-[12px] border border-black/10 bg-white px-4 py-2.5 transition duration-200 hover:bg-[var(--surface-soft)]"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-black break-words">{displayName || product.name}</div>
          <div className="mt-0.5 text-[12px] text-[var(--anchor-gray)] truncate">
            {subtitle ?? (
              <>
                {product.series ? `Series: ${product.series}` : ""}
                {product.section ? ` • ${product.section}` : ""}
              </>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2.5">
          {typeof fileCount === "number" && (
            <span
              className="inline-flex items-center rounded-full bg-black/5 px-2.5 py-1 text-[11px] font-semibold text-black/60 whitespace-nowrap"
              title={`${fileCount} file${fileCount === 1 ? "" : "s"} in this tackle box`}
            >
              {fileCount} {fileCount === 1 ? "file" : "files"}
            </span>
          )}
          <div className="inline-flex items-center justify-center rounded-[10px] bg-[var(--anchor-green)] px-3 py-1.5 text-[12px] font-semibold text-white whitespace-nowrap">
            {openLabel}
          </div>
        </div>
      </div>
    </Link>
  );
}

function ComingSoonCard({
  label,
  isAdmin,
  pending,
  onAdminOpen,
}: {
  label: string;
  isAdmin?: boolean;
  pending?: boolean;
  onAdminOpen?: () => void;
}) {
  if (isAdmin && onAdminOpen) {
    return (
      <button
        type="button"
        onClick={onAdminOpen}
        disabled={pending}
        className="block w-full overflow-hidden rounded-[12px] border border-dashed border-[var(--anchor-green)]/60 bg-[var(--surface-soft)] px-4 py-2.5 text-left transition duration-200 hover:bg-white disabled:opacity-60"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-sm font-semibold text-black break-words">{label}</div>
            <div className="mt-0.5 text-[12px] text-[var(--anchor-gray)] truncate">
              Coming soon — click to add content
            </div>
          </div>

          <div className="shrink-0">
            <div className="inline-flex items-center justify-center rounded-[10px] bg-[var(--anchor-green)] px-3 py-1.5 text-[12px] font-semibold text-white whitespace-nowrap">
              {pending ? "Opening…" : "Add content"}
            </div>
          </div>
        </div>
      </button>
    );
  }

  return (
    <div
      aria-disabled="true"
      className="block w-full overflow-hidden rounded-[12px] border border-black/10 bg-[var(--surface-soft)] px-4 py-2.5 opacity-60 cursor-not-allowed select-none"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-black/60 break-words">{label}</div>
          <div className="mt-0.5 text-[12px] text-[var(--anchor-gray)] truncate">
            Solution materials in development
          </div>
        </div>

        <div className="shrink-0">
          <div className="inline-flex items-center justify-center rounded-[10px] bg-black/10 px-3 py-1.5 text-[12px] font-semibold text-black/50 whitespace-nowrap">
            Coming soon
          </div>
        </div>
      </div>
    </div>
  );
}
