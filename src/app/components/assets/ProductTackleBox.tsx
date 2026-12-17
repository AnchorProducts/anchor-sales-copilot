// src/components/assets/ProductTackleBox.tsx
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { useRouter } from "next/navigation";
import { useTranslation } from "@/lib/i18n/useTranslation";
import { SOLUTION_CATALOG, SOLUTION_CATEGORIES } from "@/lib/solutions/solutionCatalog";
import {
  prefixCandidatesForProduct,
  sharedFilesForPrefixes,
  mergedFoldersForProduct,
  SHARED_FILE_TITLES,
  anchorModelForName,
  siblingVariantFolders,
  collapseAnchorModelFiles,
} from "@/lib/assets/storagePrefixes";
import { getViewAs } from "@/lib/role/viewAs";
import { compressImages } from "@/lib/media/compressImage";
import { isArchivePath, withArchivePrefix } from "@/lib/library/archive";
import { isShareablePath, isVideoPath, niceDocName } from "@/lib/library/docNames";
import { useShareCart, type CartItem } from "@/lib/library/shareCart";
import { ShareCartButton, ShareDialog } from "./ShareCart";
import { Segmented } from "../ui/kit";

function catalogDisplayName(rawName: string | undefined | null): string {
  if (!rawName) return "";
  // U-anchor membrane variants share one tackle box, titled by model ("U2400").
  const anchorModel = anchorModelForName(rawName);
  if (anchorModel) return anchorModel.title;
  const n = String(rawName).toLowerCase().trim();
  const slug = n.replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  // Prefer a catalog item whose label or legacyName matches this DB row,
  // so the tackle box title shows the new CEO-approved name.
  for (const item of SOLUTION_CATALOG) {
    if (item.label.toLowerCase().trim() === n) return item.label;
    if (item.legacyName && item.legacyName.toLowerCase().trim() === n) return item.label;
    const labelSlug = item.label.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    if (labelSlug === slug) return item.label;
    if (item.legacyName) {
      const legacySlug = item.legacyName.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
      if (legacySlug === slug) return item.label;
    }
  }
  return rawName;
}

/* ---------------------------------------------
   Types
--------------------------------------------- */

type ProductRow = {
  id: string;
  name: string;
  sku: string | null;
  series: string | null;
  section: string | null; // solution | anchor | internal_assets
  internal_kind: "tacklebox" | "docs_list" | "contacts_list" | null;
  active: boolean;
  solution_group: string | null;
};

type AssetRow = {
  id: string;
  product_id: string;
  title: string | null;
  type: string | null; // document | image | video | link
  category_key: string | null;
  path: string;
  visibility: "public" | "internal";
  created_at: string;
  // When the file was last written in storage (upload or Replace). Admin-only display.
  updated_at?: string | null;
};

type ProfileRow = { id: string; role: string };

/**
 * Tabs are auto-generated from what's actually in storage.
 * Tabs only render if they have >= 1 visible item (public users won't see internal-only tabs).
 */
type TabKey =
  | "all"
  | "spec"
  | "data"
  | "install"
  | "assembly"
  | "cad"
  | "sales"
  | "intake"
  | "test"
  | "pricebook"
  | "internal"
  | "fab"
  | "approval"
  | "presentation"
  | "pics"
  | "case"
  | "archive"
  | "other";

// TAB_LABELS is computed inside the component using t() so it translates

const TAB_ORDER: TabKey[] = [
  "all",
  "spec",
  "data",
  "install",
  "assembly",
  "cad",
  "sales",
  "intake",
  "test",
  "pricebook",
  "internal",
  "fab",
  "approval",
  "presentation",
  "pics",
  "case",
  "archive",
  "other",
];

/* The categories an admin can file a solution document under. These `key`
 * values are the real `asset_categories.key` rows — `assets.category_key` is
 * NOT NULL with a foreign key onto that table, so anything not listed there
 * cannot be saved. There is no "Other" because the table has no general
 * bucket; every document has to be filed somewhere real. */
const ASSET_CATEGORY_OPTIONS: { key: string; label: string }[] = [
  { key: "sales_sheet", label: "Sales Sheet" },
  { key: "data_sheet", label: "Data Sheet" },
  { key: "install_guide", label: "Install Guide" },
  { key: "assembly", label: "Assembly" },
  { key: "cad", label: "CAD" },
  { key: "spec_document", label: "Spec Document" },
  { key: "intake_form", label: "Intake Form" },
  { key: "test_reports", label: "Test Report" },
  { key: "pricebook", label: "Pricebook" },
  { key: "manufacturer_approval_letters", label: "Manufacturer Approval Letter" },
  { key: "presentations", label: "Presentation" },
  { key: "case_studies", label: "Case Study" },
  { key: "internal_document", label: "Internal Document" },
  { key: "fab_sheet", label: "Fab Sheet" },
];

// Categories that are internal by definition. Picking one locks Visibility to
// Internal — the upload route enforces the same rule server-side.
const INTERNAL_ONLY_CATEGORIES = new Set(["internal_document", "fab_sheet", "accessories"]);

// Tabs that should only appear for internal users. Archive is here because
// retired documents are for internal reference only — a customer-facing rep
// should never be handed a superseded sheet.
const INTERNAL_ONLY_TABS = new Set<TabKey>(["test", "pricebook", "internal", "fab", "archive"]);

const IMAGE_EXTS = new Set(["png", "jpg", "jpeg", "webp", "svg", "gif"]);
const PDF_EXTS = new Set(["pdf"]);
// Office docs have no native renderer on mobile — opened via the in-app
// viewer, which embeds the Microsoft Office Online viewer.
const OFFICE_EXTS = new Set(["doc", "docx", "ppt", "pptx", "xls", "xlsx"]);
// Drawing/model formats. None render in the browser, so they download — but
// they still file under the CAD tab even when uploaded without the "cad-" prefix.
const CAD_EXTS = new Set([
  "dwg", "dxf", "step", "stp", "iges", "igs", "sat", "x_t", "stl",
  "rvt", "rfa", "skp", "sldprt", "sldasm", "ipt", "iam",
]);

/* ---------------------------------------------
   Helpers
--------------------------------------------- */

function normalizePrefix(p: string) {
  return String(p || "").trim().replace(/^\/+|\/+$/g, "");
}

/**
 * IMPORTANT for iOS/app-like behavior:
 * - download=0 should open inline (Quick Look / in-app viewer) if your /api/doc-open supports it
 * - download=1 forces attachment download
 */
function docOpenHref(path: string, download: boolean) {
  const p = String(path || "").trim();
  return `/api/doc-open?path=${encodeURIComponent(p)}${download ? "&download=1" : "&download=0"}`;
}
// ✅ NEW: mobile-safe doc-open (adds token as query param when available)
async function docOpenHrefWithToken(
  supabase: ReturnType<typeof supabaseBrowser>,
  path: string,
  download: boolean
) {
  const p = String(path || "").trim();
  const { data } = await supabase.auth.getSession();
  const token = data?.session?.access_token || "";
  const t = token ? `&token=${encodeURIComponent(token)}` : "";
  return `/api/doc-open?path=${encodeURIComponent(p)}${download ? "&download=1" : "&download=0"}${t}`;
}

// Mobile detection — on phones we hand PDFs straight to the OS browser
// (Safari/Chrome) which has a proper native PDF viewer, instead of trying
// to embed via the in-app /docs/view wrapper (whose <object> fallback
// shows a useless "can't preview" screen on iOS).
function isMobileDevice() {
  if (typeof navigator === "undefined") return false;
  return /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}

function basename(path: string) {
  const clean = String(path || "").split("?")[0];
  return clean.split("/").pop() || clean;
}

function extOf(pathOrName: string) {
  const n = basename(pathOrName).toLowerCase();
  const m = n.match(/\.([a-z0-9]+)$/);
  return m ? m[1] : "";
}

function titleFromPath(path: string) {
  const base = basename(path);
  return base
    .replace(/\.[a-z0-9]+$/i, "")
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (m) => m.toUpperCase());
}

function slugifyName(name: string) {
  return String(name || "")
    .toLowerCase()
    .trim()
    .replace(/&/g, "and")
    .replace(/['"]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

// Defensive
function isFolderLike(path: string) {
  const p = String(path || "").trim();
  if (!p) return true;
  if (p.endsWith("/")) return true;
  const b = basename(p);
  return !b.includes(".");
}

/**
 * Make internal-only content disappear from public users everywhere (including "All").
 * We mark:
 * - anything under /internal/
 * - anything under /pricebook/ or /test/ or /test-reports/
 * as internal.
 */
function visibilityFromPath(path: string): "public" | "internal" {
  const p = String(path || "").toLowerCase();

  if (p.includes("/internal/") || p.startsWith("internal/")) return "internal";
  if (p.includes("/pricebook/") || p.includes("/test/") || p.includes("/test-reports/")) return "internal";
  if (basename(p).includes("internal-document")) return "internal";
  if (basename(p).startsWith("fab-sheet-")) return "internal";

  return "public";
}

function typeFromPath(path: string) {
  const ext = extOf(path);
  if (IMAGE_EXTS.has(ext)) return "image";
  if (isVideoPath(path)) return "video";
  if (ext === "pdf") return "document";
  return "document";
}

/* ---------------------------------------------
   Routing rules (SPECIAL_PREFIXES_BY_NAME / SERIES_ROOTS_BY_SERIES /
   prefixCandidatesForProduct) now live in @/lib/assets/storagePrefixes so the
   browse-page file-count badge stays in sync with the tackle box.
--------------------------------------------- */

/* ---------------------------------------------
   Tabs (auto-detect from filenames/folders)
--------------------------------------------- */

function tabFromPath(path: string): TabKey {
  const p = String(path || "").toLowerCase();
  const file = basename(p);

  // Internal documents — checked first, because the original filename that
  // follows the "internal-document-" prefix can contain any other token
  // ("…-spec.pdf", "…-pricing.pdf") and must not be filed under that tab.
  if (file.includes("internal-document")) return "internal";
  // Fab sheets — same reason: "fab-sheet-" prefix wins over any later token.
  if (file.startsWith("fab-sheet-")) return "fab";

  // Assembly and CAD — matched on the upload prefix (start of the filename) for
  // the same reason, and before "install"/"spec" so "cad-install-detail.dwg"
  // stays a CAD file. "cad" is only trusted as a prefix: as a bare substring it
  // would catch words like "cascade" or "decade".
  if (file.startsWith("assembly-") || file.includes("assembly-instructions") || p.includes("/assembly/"))
    return "assembly";
  if (file.startsWith("cad-") || p.includes("/cad/") || CAD_EXTS.has(extOf(file))) return "cad";

  // Spec — each solution's own admin-uploaded spec lands here. Spec docs are
  // uploaded with a "spec-" filename prefix (see admin/assets/upload), so the
  // filename check below catches them; the /spec/ folder check is a fallback.
  if (p.includes("/spec/") || file.includes("spec")) return "spec";

  // Data sheet
  if (
    file === "data-sheet.pdf" ||
    file === "product-data-sheet.pdf" ||
    file.includes("data-sheet") ||
    file.includes("datasheet")
  )
    return "data";

  // Sales sheet
  if (file === "sales-sheet.pdf" || file.includes("sales-sheet") || file.includes("salessheet")) return "sales";

  // Install
  if (
    file === "install-manual.pdf" ||
    file === "install-sheet.pdf" ||
    file.includes("install") ||
    file.includes("installation")
  )
    return "install";

  // Intake forms
  if (p.includes("/intake/") || file.includes("intake")) return "intake";

  // Test reports (internal)
  if (
    p.includes("/test/") ||
    p.includes("/test-reports/") ||
    file.includes("test-report") ||
    file.includes("test_report") ||
    file.includes("uplift") ||
    file.includes("astm") ||
    file.includes("fm-")
  )
    return "test";

  // Pricebook (internal)
  if (p.includes("/pricebook/") || file.includes("pricebook") || file.includes("pricing") || file.includes("price-book"))
    return "pricebook";

  // Manufacturer approval letters
  if (p.includes("/approval/") || p.includes("/approvals/") || file.includes("approval") || file.includes("letter"))
    return "approval";

  // Presentation
  if (file.endsWith(".ppt") || file.endsWith(".pptx") || p.includes("/presentation/") || file.includes("presentation"))
    return "presentation";

  // Case studies
  if (p.includes("/case-studies/") || file.includes("case-study") || file.includes("case_study")) return "case";

  // Pictures
  const ext = extOf(file);
  if (IMAGE_EXTS.has(ext)) return "pics";

  return "other";
}

/**
 * Optional badge (still useful for pipe-frame split / or any "attached/existing" subfolders)
 */
function groupBadgeFromPath(path: string): string | null {
  const p = String(path || "").toLowerCase();
  if (p.includes("/attached/")) return "Attached";
  if (p.includes("/existing/")) return "Existing";
  return null;
}

/* ---------------------------------------------
   API fetch
--------------------------------------------- */

async function fetchKnowledgePaths(supabase: ReturnType<typeof supabaseBrowser>, prefix: string) {
  const cleanPrefix = normalizePrefix(prefix);

  // ✅ mobile-safe: attach Bearer token
  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData?.session?.access_token || "";

  const res = await fetch(`/api/knowledge-list?prefix=${encodeURIComponent(cleanPrefix)}`, {
    method: "GET",
    credentials: "include", // keep cookies for desktop
    cache: "no-store",
    headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
  });

  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json?.error || `knowledge-list failed: ${res.status}`);

  const paths = ((json?.paths as string[]) || []).filter((p) => !isFolderLike(p));
  const dates = (json?.dates as Record<string, string>) || {};
  const etags = (json?.etags as Record<string, string>) || {};
  return { paths, dates, etags };
}

// "Nov 24, 2026" — the date a sheet was last uploaded or replaced.
function formatSheetDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}


/* ---------------------------------------------
   Prefix probing — prefixCandidatesForProduct imported from
   @/lib/assets/storagePrefixes (shared with the browse-page count badge)
--------------------------------------------- */

/* ---------------------------------------------
   Component
--------------------------------------------- */

/**
 * An install video that fetches nothing until it's tapped (they run 70–90 MB,
 * and a rep on a roof may be on cellular). Plays inline on a phone instead of
 * jumping to full screen; the browser's own controls handle full screen.
 * `src` is the inline doc-open address, which redirects to a signed storage
 * URL — storage answers the byte-range requests iPhones need to play video.
 */
function VideoPlayer({ src, title }: { src: string; title: string }) {
  const [playing, setPlaying] = useState(false);
  if (playing) {
    return (
      <video
        src={src}
        controls
        autoPlay
        playsInline
        preload="metadata"
        className="aspect-[4/3] w-full bg-black object-contain"
        aria-label={title}
      />
    );
  }
  return (
    <button
      type="button"
      onClick={() => setPlaying(true)}
      className="group flex aspect-[4/3] w-full items-center justify-center bg-[#063F23] text-white"
      aria-label={`Play ${title}`}
    >
      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white/90 text-[#047835] transition-transform group-hover:scale-105">
        <svg viewBox="0 0 24 24" className="ml-0.5 h-5 w-5" fill="currentColor" aria-hidden>
          <path d="M8 5v14l11-7z" />
        </svg>
      </span>
    </button>
  );
}

export default function ProductTackleBox({ productId }: { productId: string }) {
  const supabase = useMemo(() => supabaseBrowser(), []);
  const router = useRouter();
  const { t } = useTranslation();

  const TAB_LABELS: Record<TabKey, string> = {
    all: t("tabAll"), spec: t("tabSpec"), data: t("tabData"),
    install: t("tabInstall"), assembly: t("tabAssembly"), cad: t("tabCad"), sales: t("tabSales"), intake: t("tabIntake"),
    test: t("tabTest"), pricebook: t("tabPricebook"), internal: t("tabInternal"), fab: t("tabFab"), approval: t("tabApproval"),
    presentation: t("tabPresentation"), pics: t("tabPics"), case: t("tabCase"),
    archive: t("tabArchive"), other: t("tabOther"),
  };

  const [loading, setLoading] = useState(true);
  const [product, setProduct] = useState<ProductRow | null>(null);

  const [dbAssets, setDbAssets] = useState<AssetRow[]>([]);
  const [storageAssets, setStorageAssets] = useState<AssetRow[]>([]);
  // U-anchor models: path → the membranes a file applies to, when it is not
  // shared by all of them. Shown as a pill, and drives the membrane picker.
  const [variantTags, setVariantTags] = useState<Record<string, string[]>>({});
  const [membrane, setMembrane] = useState<string>("all");
  // U-anchor models: path → every identical copy of that file across the
  // membrane folders, so Replace and Delete act on all of them.
  const [copiesOf, setCopiesOf] = useState<Record<string, string[]>>({});
  const [storagePrefix, setStoragePrefix] = useState<string>("");

  const [activeTab, setActiveTab] = useState<TabKey>("all");
  const [error, setError] = useState<string | null>(null);

  const [isInternalUser, setIsInternalUser] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);

  const [triedPrefixes, setTriedPrefixes] = useState<string[]>([]);
  const [accessToken, setAccessToken] = useState("");

  const [adding, setAdding] = useState(false);
  const [uploadFiles, setUploadFiles] = useState<File[]>([]);
  const [deletingPath, setDeletingPath] = useState<string | null>(null);
  const [replacingPath, setReplacingPath] = useState<string | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const replaceTargetRef = useRef<AssetRow | null>(null);
  const [deletingBox, setDeletingBox] = useState(false);
  const [togglingActive, setTogglingActive] = useState(false);
  const [editingMeta, setEditingMeta] = useState(false);
  const [savingMeta, setSavingMeta] = useState(false);
  // `group` holds an existing group label or the "__new__" sentinel while the
  // admin types a brand-new group name into `newGroup`. "" = ungrouped (Other).
  const [metaForm, setMetaForm] = useState<{ name: string; sku: string; section: string; group: string; newGroup: string }>({ name: "", sku: "", section: "solution", group: "", newGroup: "" });
  // Custom solution-group labels already in use (for the move picker).
  const [customGroups, setCustomGroups] = useState<string[]>([]);

  // Options for the "move to group" picker: catalog categories + existing custom
  // groups + the product's current group (in case it isn't in either list yet).
  const groupSelectLabels = useMemo(() => {
    const labels: string[] = SOLUTION_CATEGORIES.map((c) => c.label);
    const seen = new Set(labels.map((l) => l.toLowerCase()));
    const add = (g: string | null | undefined) => {
      const v = (g || "").trim();
      if (v && v.toLowerCase() !== "other" && !seen.has(v.toLowerCase())) {
        seen.add(v.toLowerCase());
        labels.push(v);
      }
    };
    for (const g of customGroups) add(g);
    add(metaForm.group === "__new__" ? "" : metaForm.group);
    return labels;
  }, [customGroups, metaForm.group]);
  const [form, setForm] = useState({
    title: "",
    category_key: "data_sheet",
    type: "document",
    path: "",
    visibility: "public" as "public" | "internal",
    archive: false,
  });
  const [formMsg, setFormMsg] = useState<string | null>(null);

  const cart = useShareCart();
  // The single sheet whose Share dialog is open.
  const [sharing, setSharing] = useState<CartItem | null>(null);

  const [imageFiles, setImageFiles] = useState<File[]>([]);
  const [uploadingImages, setUploadingImages] = useState(false);
  const [imageUploadMsg, setImageUploadMsg] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    setTriedPrefixes([]);

    try {
      // Grab session token for mobile-safe image URLs
      const { data: sessionData } = await supabase.auth.getSession();
      setAccessToken(sessionData?.session?.access_token || "");

      // Auth / role
      const { data: auth } = await supabase.auth.getUser();
      const user = auth.user;

      if (user) {
        try {
          const { data: prof } = await supabase.from("profiles").select("id,role").eq("id", user.id).maybeSingle();
          const actualRole = (prof as ProfileRow | null)?.role || "";
          // Respect admin "View app as" override so previewing as a rep
          // hides admin-only controls in the tacklebox.
          const viewAs = getViewAs();
          const role = actualRole === "admin" && viewAs ? viewAs : actualRole;
          setIsInternalUser(role === "admin" || role === "anchor_rep");
          setIsAdmin(role === "admin");
        } catch {
          setIsInternalUser(false);
          setIsAdmin(false);
        }
      } else {
        setIsInternalUser(false);
        setIsAdmin(false);
      }

      // Product
      const { data: p, error: pErr } = await supabase
        .from("products")
        .select("id,name,sku,series,section,internal_kind,active,solution_group")
        .eq("id", productId)
        .maybeSingle();

      if (pErr) {
        setError(pErr.message);
        setLoading(false);
        return;
      }
      if (!p) {
        setError("Product not found.");
        setLoading(false);
        return;
      }

      // Internal assets redirect
      if (p.section === "internal_assets") {
        const kind = (p as ProductRow).internal_kind;
        if (kind === "contacts_list") router.replace(`/internal-assets/contacts/${encodeURIComponent(p.id)}`);
        else router.replace(`/internal-assets/docs/${encodeURIComponent(p.id)}`);
        setLoading(false);
        return;
      }

      // DB assets
      const { data: a, error: aErr } = await supabase
        .from("assets")
        .select("id,product_id,title,type,category_key,path,visibility,created_at")
        .eq("product_id", productId)
        .order("created_at", { ascending: false });

      if (aErr) {
        setError(aErr.message);
        setLoading(false);
        return;
      }

      setProduct(p as ProductRow);
      setDbAssets((a as AssetRow[]) ?? []);

      // Existing custom group labels (for the "move to group" picker). Best-effort.
      try {
        const { data: groupRows } = await supabase
          .from("products")
          .select("solution_group")
          .eq("section", "solution")
          .not("solution_group", "is", null);
        const seen = new Set<string>();
        const labels: string[] = [];
        for (const r of (groupRows || []) as Array<{ solution_group: string | null }>) {
          const g = (r.solution_group || "").trim();
          if (g && g.toLowerCase() !== "other" && !seen.has(g.toLowerCase())) {
            seen.add(g.toLowerCase());
            labels.push(g);
          }
        }
        setCustomGroups(labels);
      } catch {
        setCustomGroups([]);
      }

      // Probe storage prefixes
      const candidates = prefixCandidatesForProduct(p as ProductRow);
      setTriedPrefixes(candidates.map((x) => `${normalizePrefix(x)}/`));

      let pickedPrefix = candidates[0] || "";
      let paths: string[] = [];
      const dates: Record<string, string> = {};
      const etags: Record<string, string> = {};

      for (const candidate of candidates) {
        try {
          const got = await fetchKnowledgePaths(supabase, candidate);
          if (got.paths.length > 0) {
            pickedPrefix = candidate;
            paths = got.paths;
            Object.assign(dates, got.dates);
            Object.assign(etags, got.etags);
            break;
          }
        } catch (e) {
  console.warn("knowledge-list failed for prefix:", candidate, e);
}
      }

      setStoragePrefix(normalizePrefix(pickedPrefix));

      // A second folder this box also lists (one website page = two old boxes).
      for (const folder of mergedFoldersForProduct((p as ProductRow).name)) {
        try {
          const got = await fetchKnowledgePaths(supabase, folder);
          paths = [...paths, ...got.paths];
          Object.assign(dates, got.dates);
        } catch (e) {
          console.warn("knowledge-list failed for merged folder:", folder, e);
        }
      }

      // U-anchor model: the other membrane variants' folders, with identical
      // sheets collapsed and variant-specific files tagged ("Product Image — KEE").
      const anchorModel = anchorModelForName((p as ProductRow).name);
      const tags: Record<string, string[]> = {};
      const copies: Record<string, string[]> = {};
      if (anchorModel) {
        for (const folder of siblingVariantFolders((p as ProductRow).name)) {
          try {
            const got = await fetchKnowledgePaths(supabase, folder);
            paths = [...paths, ...got.paths];
            Object.assign(dates, got.dates);
            Object.assign(etags, got.etags);
          } catch (e) {
            console.warn("knowledge-list failed for variant folder:", folder, e);
          }
        }
        const collapsed = collapseAnchorModelFiles(anchorModel, paths, etags);
        paths = collapsed.map((c) => c.path);
        for (const c of collapsed) {
          if (c.variants) tags[c.path] = c.variants;
          if (c.copies.length > 1) copies[c.path] = c.copies;
        }
      }

      // Files shared across many tackle boxes (e.g. the U-anchor master spec)
      paths = Array.from(new Set([...paths, ...sharedFilesForPrefixes(candidates)]));

      // Build storage-derived assets
      const derived: AssetRow[] = paths.map((path) => ({
        id: `storage:${path}`,
        product_id: (p as ProductRow).id,
        title: SHARED_FILE_TITLES[path] || titleFromPath(path),
        type: typeFromPath(path),
        category_key: tabFromPath(path), // informational only
        path,
        visibility: visibilityFromPath(path),
        created_at: new Date().toISOString(),
        updated_at: dates[path] ?? null,
      }));

      // Each solution surfaces only its own spec — an admin uploads it via
      // "Add Asset → Spec Document", which lands under this product's folder
      // (prefixed "spec-") and is picked up as a derived asset above. No shared
      // global spec is injected, so a solution with no uploaded spec shows none.

      // De-dupe by path
      const seen = new Set<string>();
      const deduped = derived.filter((x) => {
        const path = String(x.path || "").trim();
        if (!path) return false;
        if (seen.has(path)) return false;
        seen.add(path);
        return true;
      });

      setStorageAssets(deduped);
      setVariantTags(tags);
      setCopiesOf(copies);
      setLoading(false);
    } catch (e: any) {
      setError(e?.message || "Failed to load tackle box.");
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productId]);

  // Storage first; DB rows override so admin-edited titles win.
  const assets = useMemo(() => {
    const byPath = new Map<string, AssetRow>();
    for (const s of storageAssets) byPath.set(s.path, s);
    // A DB row keeps the file's storage date; one with no file falls back to
    // when the row was created.
    for (const d of dbAssets) {
      const fromStorage = byPath.get(d.path)?.updated_at;
      byPath.set(d.path, { ...d, updated_at: fromStorage ?? d.created_at });
    }
    return Array.from(byPath.values());
  }, [storageAssets, dbAssets]);

  // Public users should not see internal assets at all
  const anchorModel = useMemo(() => anchorModelForName(product?.name), [product?.name]);
  const membraneOptions = useMemo(
    () => (anchorModel && anchorModel.variants.length > 1 ? anchorModel.variants.map((v) => v.label) : []),
    [anchorModel]
  );

  const visibleAssets = useMemo(() => {
    const roleOk = isInternalUser ? assets : assets.filter((a) => a.visibility !== "internal");
    if (membrane === "all") return roleOk;
    // A file tagged for other membranes only drops out; shared files stay.
    return roleOk.filter((a) => !variantTags[a.path] || variantTags[a.path].includes(membrane));
  }, [assets, isInternalUser, membrane, variantTags]);

  // Membrane pill: only while showing every membrane — once one is picked,
  // everything listed applies to it.
  // Where a new file goes. In a multi-membrane U-anchor box: every membrane
  // folder while "All" is picked, else just the picked membrane's folder.
  // The first folder takes the upload; the rest get copies (mirrorTo).
  function uploadFolders(fallback: string): string[] {
    if (!anchorModel || anchorModel.variants.length < 2) return [fallback];
    if (membrane === "all") return anchorModel.variants.map((v) => v.folder);
    const v = anchorModel.variants.find((x) => x.label === membrane);
    return v ? [v.folder] : [fallback];
  }

  async function mirrorTo(source: string, destinations: string[]): Promise<string | null> {
    const targets = destinations.filter((d) => d && d !== source);
    if (!targets.length) return null;
    try {
      const res = await fetch("/api/admin/assets/mirror", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source, destinations: targets }),
      });
      const json = await res.json().catch(() => ({}));
      return res.ok && res.status !== 207 ? null : json?.error || `copy to other membranes failed (HTTP ${res.status})`;
    } catch (e: any) {
      return e?.message || "copy to other membranes failed";
    }
  }

  function membraneFor(a: AssetRow): string | null {
    if (membrane !== "all") return null;
    const tag = variantTags[a.path];
    return tag?.length ? tag.join(" / ") : null;
  }

  // Counts for header chip
  const counts = useMemo(() => {
    const pub = visibleAssets.filter((a) => a.visibility === "public").length;
    const internal = isInternalUser ? visibleAssets.filter((a) => a.visibility === "internal").length : 0;
    return { pub, internal };
  }, [visibleAssets, isInternalUser]);

  // Auto-tab generation (only render tabs that have items)
  const tabCounts = useMemo(() => {
    const counts: Record<TabKey, number> = {
      all: visibleAssets.length,
      spec: 0,
      data: 0,
      install: 0,
      assembly: 0,
      cad: 0,
      sales: 0,
      intake: 0,
      test: 0,
      pricebook: 0,
      internal: 0,
      fab: 0,
      approval: 0,
      presentation: 0,
      pics: 0,
      case: 0,
      archive: 0,
      other: 0,
    };

    // Archive is a cross-cutting marker, not a category: an archived sales
    // sheet counts toward BOTH Sales and Archive, so filtering by Sales still
    // lists it.
    for (const a of visibleAssets) {
      const k = tabFromPath(a.path);
      counts[k] = (counts[k] || 0) + 1;
      if (isArchivePath(a.path)) counts.archive += 1;
    }

    // if not internal, force-hide internal-only tabs
    if (!isInternalUser) {
      for (const k of INTERNAL_ONLY_TABS) counts[k] = 0;
    }

    return counts;
  }, [visibleAssets, isInternalUser]);

  const availableTabs = useMemo(() => {
    return TAB_ORDER.filter((k) => k === "all" || tabCounts[k] > 0);
  }, [tabCounts]);

  // Keep activeTab valid if its tab disappears (e.g. switch user role)
  useEffect(() => {
    if (!availableTabs.includes(activeTab)) setActiveTab("all");
  }, [availableTabs, activeTab]);

  const filtered = useMemo(() => {
    if (activeTab === "all") return visibleAssets;
    if (activeTab === "archive") return visibleAssets.filter((a) => isArchivePath(a.path));
    return visibleAssets.filter((a) => tabFromPath(a.path) === activeTab);
  }, [visibleAssets, activeTab]);

  function isPdf(path: string) {
    return PDF_EXTS.has(extOf(path));
  }

  // Thumbnails ask for a 480px copy — the grid draws them at card size, and the
  // originals are full camera photos. Clicking opens the full-size file.
  function videoSrc(path: string) {
    const base = docOpenHref(path, false);
    return accessToken ? `${base}&token=${encodeURIComponent(accessToken)}` : base;
  }

  function imgSrc(path: string) {
    const base = `${docOpenHref(path, false)}&w=480`;
    return accessToken ? `${base}&token=${encodeURIComponent(accessToken)}` : base;
  }

  // "Open" on desktop routes through the in-app viewer (Back button etc.).
  // On mobile, open PDFs in a new tab so the phone's browser renders them in
  // its native viewer instead of the <object> fallback screen. Office docs
  // (no native mobile renderer) and images (SVG downloads instead of rendering
  // when opened directly — Supabase serves it as an attachment) always go
  // through the in-app viewer.
  // What this file is called when it is opened, sent or downloaded:
  // "Existing Mechanical Tie-Down Sales Sheet", not "sales-sheet".
  function nameFor(a: AssetRow): string {
    if (SHARED_FILE_TITLES[a.path]) return SHARED_FILE_TITLES[a.path];
    const base = niceDocName({ product: catalogDisplayName(product?.name), path: a.path, title: a.title });
    const tag = variantTags[a.path];
    return tag?.length ? `${base} (${tag.join(", ")})` : base;
  }

  function cartItemFor(a: AssetRow): CartItem {
    return { path: a.path, name: nameFor(a), product: catalogDisplayName(product?.name) };
  }

  function toggleCart(a: AssetRow) {
    if (cart.has(a.path)) cart.remove(a.path);
    else cart.add(cartItemFor(a));
  }

  function openInline(a: AssetRow) {
    const path = a.path;
    const ext = extOf(path);
    const isOffice = OFFICE_EXTS.has(ext);
    const isImage = IMAGE_EXTS.has(ext);
    if (isMobileDevice() && !isOffice && !isImage) {
      window.open(docOpenHref(path, false), "_blank", "noopener");
      return;
    }
    const qs = new URLSearchParams({
      path,
      from: window.location.pathname,
      title: nameFor(a),
    });
    window.location.href = `/docs/view?${qs.toString()}`;
  }

  async function shareAsset(a: AssetRow) {
    // Customer-facing files get a short public link with a readable name.
    if (isShareablePath(a.path)) {
      setSharing(cartItemFor(a));
      return;
    }

    // Internal files stay behind sign-in: share the in-app viewer instead.
    const qs = new URLSearchParams({ path: a.path, title: nameFor(a) });
    const url = new URL(`/docs/view?${qs.toString()}`, window.location.origin).toString();
    try {
      await navigator.clipboard.writeText(url);
      setFormMsg("Internal document — link copied (opens for signed-in Anchor staff only).");
      setTimeout(() => setFormMsg(null), 2500);
    } catch {
      setFormMsg("Couldn’t copy link.");
      setTimeout(() => setFormMsg(null), 1500);
    }
  }

  // How many share links already sent to customers include this file (or any
  // file in this folder). 0 if share links aren't set up or the check fails —
  // the warning is a courtesy, never a blocker.
  async function sentLinkCount(q: { path?: string; prefix?: string }): Promise<number> {
    try {
      const qs = new URLSearchParams(q.path ? { path: q.path } : { prefix: q.prefix || "" });
      const res = await fetch(`/api/admin/share-usage?${qs.toString()}`, { credentials: "include", cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      return res.ok ? Number(json?.count) || 0 : 0;
    } catch {
      return 0;
    }
  }

  async function deleteAsset(a: AssetRow) {
    if (!isAdmin) return;
    const label = a.title || basename(a.path);
    const sent = await sentLinkCount({ path: a.path });
    const ok = window.confirm(
      sent > 0
        ? `"${label}" is in ${sent} link${sent === 1 ? "" : "s"} already sent to customers. ` +
            `Deleting it breaks ${sent === 1 ? "that link" : "those links"} for this sheet.\n\n` +
            `To put out a new version, Cancel and use Replace instead — every sent link then shows the new file.\n\n` +
            `Delete anyway? This removes it from storage permanently.`
        : `Delete "${label}"? This removes it from storage permanently.`,
    );

    if (!ok) return;
    setDeletingPath(a.path);
    try {
      const res = await fetch("/api/admin/assets/delete", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: a.id, path: a.path, productId }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFormMsg(json?.error || "Delete failed.");
        setTimeout(() => setFormMsg(null), 3000);
        setDeletingPath(null);
        return;
      }
      // The same file kept in the other membrane folders goes too.
      for (const copy of (copiesOf[a.path] || []).filter((c) => c !== a.path)) {
        await fetch("/api/admin/assets/delete", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ path: copy, productId }),
        }).catch(() => null);
      }
      // Drop the row from local state immediately so the card disappears.
      setStorageAssets((prev) => prev.filter((row) => row.path !== a.path));
      setDbAssets((prev) => prev.filter((row) => row.path !== a.path));
      setFormMsg("Deleted.");
      setTimeout(() => setFormMsg(null), 1500);
    } catch (err: any) {
      setFormMsg(err?.message || "Delete failed.");
      setTimeout(() => setFormMsg(null), 3000);
    } finally {
      setDeletingPath(null);
    }
  }

  // Replace-in-place: swap the file behind an asset without changing its path,
  // so every link that points at it (Webflow CMS, share links) keeps working
  // and the new version shows up everywhere — including the copilot after
  // re-indexing. Opens the file picker; the chosen file overwrites a.path.
  function pickReplacement(a: AssetRow) {
    if (!isAdmin) return;
    replaceTargetRef.current = a;
    if (replaceInputRef.current) replaceInputRef.current.value = "";
    replaceInputRef.current?.click();
  }

  async function onReplacementChosen(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    const a = replaceTargetRef.current;
    replaceTargetRef.current = null;
    if (!file || !a) return;

    // Overwriting keeps the ORIGINAL path (incl. its extension), so warn if the
    // new file's type differs — the link would keep the old extension.
    const oldExt = extOf(a.path);
    const newExt = extOf(file.name);
    if (oldExt && newExt && oldExt !== newExt) {
      const ok = window.confirm(
        `The existing file is .${oldExt} but you picked a .${newExt}.\n\n` +
          `To keep the link working, it will be saved as .${oldExt} (same path). ` +
          `Continue?`,
      );
      if (!ok) return;
    }

    setReplacingPath(a.path);
    setFormMsg(null);
    try {
      // Phase 1: sign an upload URL bound to the existing path.
      const signRes = await fetch("/api/admin/assets/upload", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phase: "sign", replacePath: a.path }),
      });
      const sign = await signRes.json().catch(() => null);
      if (!signRes.ok || !sign?.token) {
        throw new Error(sign?.error || `HTTP ${signRes.status}`);
      }

      // Phase 2: push the bytes straight to Supabase Storage (overwrite).
      const { error: upErr } = await supabase.storage
        .from("knowledge")
        .uploadToSignedUrl(sign.path, sign.token, file, {
          contentType: file.type || "application/octet-stream",
          upsert: true,
        });
      if (upErr) throw new Error(upErr.message);

      // Phase 3: re-index so the copilot answers from the new file.
      const commitRes = await fetch("/api/admin/assets/upload", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phase: "commit", replace: true, path: a.path }),
      });
      const commit = await commitRes.json().catch(() => null);
      if (!commitRes.ok) throw new Error(commit?.error || `HTTP ${commitRes.status}`);

      // Same file in the other membrane folders gets the new version too.
      const mirrorErr = await mirrorTo(a.path, copiesOf[a.path] || []);
      if (mirrorErr) throw new Error(`Replaced, but ${mirrorErr}`);

      setFormMsg("File replaced — the link stays the same and now serves the new version everywhere.");
      setTimeout(() => setFormMsg(null), 3000);
      await load();
    } catch (err: any) {
      setFormMsg(err?.message || "Replace failed.");
      setTimeout(() => setFormMsg(null), 4000);
    } finally {
      setReplacingPath(null);
    }
  }

  async function toggleActive() {
    if (!isAdmin || !product || togglingActive) return;
    const next = !product.active;
    setTogglingActive(true);
    setFormMsg(null);
    try {
      const res = await fetch("/api/admin/products", {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: productId, active: next }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFormMsg(json?.error || "Update failed.");
        setTimeout(() => setFormMsg(null), 3000);
        setTogglingActive(false);
        return;
      }
      setProduct((p) => (p ? { ...p, active: next } : p));
      setFormMsg(next ? "Tacklebox is active." : "Tacklebox deactivated — hidden from the resource library.");
      setTimeout(() => setFormMsg(null), 2500);
    } catch (err) {
      setFormMsg(err instanceof Error ? err.message : "Update failed.");
      setTimeout(() => setFormMsg(null), 3000);
    } finally {
      setTogglingActive(false);
    }
  }

  function startEditMeta() {
    if (!isAdmin || !product) return;
    setMetaForm({
      name: product.name ?? "",
      sku: product.sku ?? "",
      section: product.section ?? "solution",
      group: (product.solution_group ?? "").trim(),
      newGroup: "",
    });
    setEditingMeta(true);
  }

  async function saveMeta() {
    if (!isAdmin || !product || savingMeta) return;
    const nextName = metaForm.name.trim();
    if (!nextName) {
      setFormMsg("Name can’t be empty.");
      setTimeout(() => setFormMsg(null), 3000);
      return;
    }
    const nextSku = metaForm.sku.trim() || null;
    const nextSection = metaForm.section;
    // Resolve the target group (only meaningful for solutions). "" clears it
    // back to the default (catalog category, or "Other" for hand-created boxes).
    const nextGroup =
      nextSection === "solution"
        ? metaForm.group === "__new__"
          ? metaForm.newGroup.trim()
          : metaForm.group.trim()
        : "";
    if (nextSection === "solution" && metaForm.group === "__new__" && !nextGroup) {
      setFormMsg("New group name is required.");
      setTimeout(() => setFormMsg(null), 3000);
      return;
    }
    setSavingMeta(true);
    setFormMsg(null);
    try {
      const res = await fetch("/api/admin/products", {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: productId, name: nextName, sku: nextSku, section: nextSection, solutionGroup: nextGroup || null }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFormMsg(json?.error || "Update failed.");
        setTimeout(() => setFormMsg(null), 3000);
        setSavingMeta(false);
        return;
      }
      setProduct((p) => (p ? { ...p, name: nextName, sku: nextSku, section: nextSection, solution_group: nextGroup || null } : p));
      setEditingMeta(false);
      setFormMsg("Saved.");
      setTimeout(() => setFormMsg(null), 1500);
    } catch (err) {
      setFormMsg(err instanceof Error ? err.message : "Update failed.");
      setTimeout(() => setFormMsg(null), 3000);
    } finally {
      setSavingMeta(false);
    }
  }

  async function deleteTacklebox() {
    if (!isAdmin || !product) return;
    const name = catalogDisplayName(product.name) || product.name;
    const folder = storagePrefix ? `\n\nThis will also permanently delete every file in the "${storagePrefix}" folder of the knowledge bucket.` : "";
    const sent = storagePrefix ? await sentLinkCount({ prefix: storagePrefix }) : 0;
    const links = sent > 0 ? `\n\n${sent} link${sent === 1 ? "" : "s"} already sent to customers include${sent === 1 ? "s" : ""} files from this tackle box and will stop working for them.` : "";
    const ok = window.confirm(
      `Delete the entire "${name}" tackle box?\n\nThis removes the tacklebox and all its asset records from the database.${folder}${links}\n\nThis cannot be undone.`
    );
    if (!ok) return;
    setDeletingBox(true);
    setFormMsg(null);
    try {
      const res = await fetch(`/api/admin/products?id=${encodeURIComponent(productId)}&purge=1`, {
        method: "DELETE",
        credentials: "include",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFormMsg(json?.error || "Delete failed.");
        setTimeout(() => setFormMsg(null), 4000);
        setDeletingBox(false);
        return;
      }
      // Gone — leave the page.
      router.push("/assets");
    } catch (err) {
      setFormMsg(err instanceof Error ? err.message : "Delete failed.");
      setTimeout(() => setFormMsg(null), 4000);
      setDeletingBox(false);
    }
  }

  // Upload files straight to Supabase Storage using the signed upload URLs the
  // server minted. Bytes go browser → Storage, never through our serverless
  // function, so we sidestep Vercel's ~4.5MB request-body cap that batches of
  // photos blow past ("Failed to parse body as FormData"). `uploads` is aligned
  // by index with `files`.
  async function uploadToStorage(
    uploads: { name: string; path: string; token?: string; signedUrl?: string; error?: string }[],
    files: File[]
  ) {
    const results: { name: string; path: string; contentType: string; size: number; ok: boolean; error?: string }[] = [];
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const u = uploads[i];
      const contentType = file.type || "application/octet-stream";
      if (!u || !u.token || u.error) {
        results.push({ name: file.name, path: u?.path || "", contentType, size: file.size, ok: false, error: u?.error || "No upload URL" });
        continue;
      }
      const { error } = await supabase.storage
        .from("knowledge")
        .uploadToSignedUrl(u.path, u.token, file, { contentType });
      results.push({ name: file.name, path: u.path, contentType, size: file.size, ok: !error, error: error?.message });
    }
    return results;
  }

  // Compress photos in the browser before they're held in state / uploaded.
  // Phone photos are frequently 5-25MB (48MP HEIC); shrinking them keeps the
  // signed-URL upload fast and well under Supabase's per-file cap. Non-images
  // and undecodable files pass through untouched.
  async function addImageFiles(incoming: File[]) {
    if (!incoming.length) return;
    const processed = await compressImages(incoming);
    setImageFiles((prev) => {
      const existing = new Set(prev.map((f) => f.name + f.size));
      return [...prev, ...processed.filter((f) => !existing.has(f.name + f.size))];
    });
  }

  async function uploadImages() {
    if (!imageFiles.length || !product) return;
    setUploadingImages(true);
    setImageUploadMsg(null);

    try {
      // Admins publish directly to the live folder. Non-admin internal users
      // (anchor_rep) submit to a pending folder for admin review instead.
      let uploaded: { name: string; ok: boolean; error?: string }[];

      if (isAdmin) {
        const [prefix, ...alsoTo] = uploadFolders(
          normalizePrefix(
            storagePrefix || prefixCandidatesForProduct(product)[0] || `solutions/${slugifyName(product.name)}`
          )
        );
        const signRes = await fetch("/api/assets/upload-images", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prefix, files: imageFiles.map((f) => ({ name: f.name })) }),
        });
        const signJson = await signRes.json().catch(() => ({}));
        if (!signRes.ok) {
          setImageUploadMsg(signJson?.error || "Upload failed.");
          setUploadingImages(false);
          return;
        }
        uploaded = await uploadToStorage(signJson.uploads || [], imageFiles);
        if (alsoTo.length) {
          for (const u of uploaded as { path?: string; ok: boolean }[]) {
            if (!u.ok || !u.path) continue;
            const name = u.path.slice(prefix.length + 1);
            await mirrorTo(u.path, alsoTo.map((f) => `${f}/${name}`));
          }
        }
      } else {
        const signRes = await fetch("/api/internal/asset-reviews/upload", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            phase: "sign",
            productId,
            files: imageFiles.map((f) => ({ name: f.name })),
          }),
        });
        const signJson = await signRes.json().catch(() => ({}));
        if (!signRes.ok) {
          setImageUploadMsg(signJson?.error || "Upload failed.");
          setUploadingImages(false);
          return;
        }
        const stored = await uploadToStorage(signJson.uploads || [], imageFiles);
        // Record the pending_uploads rows for the files that landed in storage.
        const commitRes = await fetch("/api/internal/asset-reviews/upload", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ phase: "commit", productId, uploaded: stored }),
        });
        const commitJson = await commitRes.json().catch(() => ({}));
        if (!commitRes.ok) {
          setImageUploadMsg(commitJson?.error || "Upload failed.");
          setUploadingImages(false);
          return;
        }
        uploaded = (commitJson.results as any[]) || [];
      }

      const failed = uploaded.filter((r) => !r.ok);
      const successCount = imageFiles.length - failed.length;
      const noun = isAdmin ? "uploaded" : "submitted for admin review";

      if (failed.length) {
        setImageUploadMsg(
          `${successCount} ${noun}. Failed: ${failed.map((f) => `${f.name} (${f.error})`).join("; ")}`
        );
        if (isAdmin && successCount > 0) await load();
      } else {
        setImageUploadMsg(`${successCount} image${successCount !== 1 ? "s" : ""} ${noun}.`);
        setImageFiles([]);
        if (isAdmin) await load();
      }
    } catch (e: any) {
      setImageUploadMsg(e?.message || "Upload failed.");
    }

    setUploadingImages(false);
  }

  // Uploads one file through the sign → upload → commit flow. Resolves to null
  // on success, or a short message describing what went wrong.
  async function uploadOneAsset(
    file: File,
    opts: { prefix: string; category_key: string; type: string; visibility: string; archive: boolean; title: string },
  ): Promise<{ error: string | null; path?: string }> {
    const { prefix, category_key, type, visibility, archive, title } = opts;
    const fail = (error: string) => ({ error });
    try {
      // Phase 1: ask the server to mint a signed upload URL (and resolve the
      // final storage path/name from category + visibility rules).
      const signRes = await fetch("/api/admin/assets/upload", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phase: "sign",
          prefix,
          category: category_key,
          visibility,
          archive,
          fileName: file.name,
        }),
      });
      const signText = await signRes.text();
      let sign: any = {};
      try { sign = signText ? JSON.parse(signText) : {}; } catch { /* keep text */ }
      if (!signRes.ok || !sign?.token || !sign?.path) {
        // eslint-disable-next-line no-console
        console.error("[Add asset] sign failed", { status: signRes.status, body: signText });
        return fail(sign?.error || (signText && signText.slice(0, 200)) || `HTTP ${signRes.status}`);
      }

      // Phase 2: upload the bytes straight to Supabase Storage.
      const { error: upErr } = await supabase.storage
        .from("knowledge")
        .uploadToSignedUrl(sign.path, sign.token, file, {
          contentType: file.type || "application/octet-stream",
        });
      if (upErr) return fail(upErr.message);

      // Phase 3: record the assets row + kick off ingestion.
      const res = await fetch("/api/admin/assets/upload", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phase: "commit",
          prefix,
          path: sign.path,
          name: sign.name,
          category: category_key,
          visibility,
          archive,
          productId,
          type,
          title,
        }),
      });
      const text = await res.text();
      let json: any = {};
      try { json = text ? JSON.parse(text) : {}; } catch { /* keep text */ }
      if (!res.ok || !json?.path) {
        // eslint-disable-next-line no-console
        console.error("[Add asset] commit failed", { status: res.status, body: text });
        return fail(json?.error || (text && text.slice(0, 200)) || `HTTP ${res.status}`);
      }
      if (json?.row && json.row.ok === false && json.row.error) {
        // Storage succeeded, server-side row insert had a known issue
        // (e.g. category_key FK). Surface it but keep the upload.
        return { error: `uploaded, but row insert failed: ${json.row.error}`, path: json.path };
      }
      return { error: null, path: json.path };
    } catch (err: any) {
      // eslint-disable-next-line no-console
      console.error("[Add asset] upload threw", err);
      return fail(err?.message || "network error");
    }
  }

  async function submitAddAsset(e: React.FormEvent) {
    e.preventDefault();
    setFormMsg(null);

    const category_key = form.category_key.trim();
    const type = form.type.trim();
    const archive = form.archive;
    // Archived material is superseded, so it is internal by definition — the
    // server enforces this too; mirroring it here keeps the UI honest.
    const visibility =
      archive || INTERNAL_ONLY_CATEGORIES.has(category_key) ? "internal" : form.visibility;
    const manualPath = form.path.trim();

    if (!category_key) {
      setFormMsg("Please choose a category.");
      return;
    }
    if (!uploadFiles.length && !manualPath) {
      setFormMsg("Choose a file to upload, or paste an existing storage path.");
      return;
    }

    setAdding(true);

    if (uploadFiles.length) {
      const basePrefix =
        storagePrefix ||
        (product ? prefixCandidatesForProduct(product)[0] : "") ||
        (product ? `solutions/${slugifyName(product.name)}` : "");
      if (!basePrefix) {
        setFormMsg("Could not determine a storage prefix for this product.");
        setAdding(false);
        return;
      }
      const [prefix, ...alsoTo] = uploadFolders(basePrefix);
      // A typed title only makes sense for a single file; with several, each
      // is titled from its own file name.
      const title = uploadFiles.length === 1 ? form.title.trim() : "";

      // One at a time, so each file's free name is resolved after the
      // previous one has landed.
      const failed: { file: File; error: string }[] = [];
      for (let i = 0; i < uploadFiles.length; i++) {
        const file = uploadFiles[i];
        if (uploadFiles.length > 1) setFormMsg(`Uploading ${i + 1} of ${uploadFiles.length}…`);
        const { error, path } = await uploadOneAsset(file, { prefix, category_key, type, visibility, archive, title });
        if (error) failed.push({ file, error });
        else if (path && alsoTo.length) {
          // Multi-membrane box: the same file goes into the other membrane folders.
          const name = path.slice(prefix.length + 1);
          const mirrorErr = await mirrorTo(path, alsoTo.map((f) => `${f}/${name}`));
          if (mirrorErr) failed.push({ file, error: `uploaded, but ${mirrorErr}` });
        }
      }

      await load();
      setAdding(false);
      if (failed.length) {
        // Keep only the failures selected so a retry doesn't duplicate the rest.
        setUploadFiles(failed.map((f) => f.file));
        const added = uploadFiles.length - failed.length;
        setFormMsg(
          (added ? `Added ${added}. ` : "") +
            failed.map((f) => `${f.file.name}: ${f.error}`).join(" · "),
        );
        return;
      }
      setUploadFiles([]);
      setForm({ title: "", category_key: "data_sheet", type: "document", path: "", visibility: "public", archive: false });
      setFormMsg(uploadFiles.length > 1 ? `Added ${uploadFiles.length} files.` : "Added!");
      return;
    }

    // Manual storage path was provided (no file uploaded). Fall back to a
    // client-side insert for that legacy "point at an existing object" path.
    const rawTitle = form.title.trim() || manualPath.split("/").pop() || "Asset";
    const title = archive ? withArchivePrefix(rawTitle) : rawTitle;
    const { error: insErr } = await supabase.from("assets").insert({
      product_id: productId,
      title,
      type,
      category_key,
      path: manualPath,
      visibility,
    });
    if (insErr) {
      setFormMsg(`Row insert failed: ${insErr.message}`);
      setAdding(false);
      return;
    }

    setForm({ title: "", category_key: "data_sheet", type: "document", path: "", visibility: "public", archive: false });
    setFormMsg("Added!");
    await load();
    setAdding(false);
  }

  return (
    <section className="rounded-3xl border border-black/10 bg-white p-5 shadow-sm">
      {error ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>
      ) : loading ? (
        <div className="rounded-2xl border border-black/10 bg-[#F6F7F8] p-4 text-sm text-black/60">Loading tackle box…</div>
      ) : (
        <>
          {/* Header */}
          <div className="rounded-3xl border border-black/10 bg-white p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <div className="text-[12px] font-semibold text-[#047835]">{t("tackleBox")}</div>
                <h1 className="mt-1 text-2xl font-semibold tracking-tight text-black break-words">{catalogDisplayName(product?.name)}</h1>

                {isAdmin && editingMeta ? (
                  <div className="mt-3 flex flex-wrap items-end gap-3">
                    <label className="grid gap-1">
                      <span className="text-[12px] font-semibold text-black/70">Name</span>
                      <input
                        value={metaForm.name}
                        onChange={(e) => setMetaForm((s) => ({ ...s, name: e.target.value }))}
                        placeholder="Tacklebox name"
                        className="h-9 w-72 max-w-full rounded-[10px] border border-black/10 bg-white px-3 text-sm"
                      />
                    </label>
                    <label className="grid gap-1">
                      <span className="text-[12px] font-semibold text-black/70">SKU</span>
                      <input
                        value={metaForm.sku}
                        onChange={(e) => setMetaForm((s) => ({ ...s, sku: e.target.value }))}
                        placeholder="e.g. PSS-0320"
                        className="h-9 w-48 rounded-[10px] border border-black/10 bg-white px-3 text-sm"
                      />
                    </label>
                    <label className="grid gap-1">
                      <span className="text-[12px] font-semibold text-black/70">Solution</span>
                      <select
                        value={metaForm.section}
                        onChange={(e) => setMetaForm((s) => ({ ...s, section: e.target.value }))}
                        className="h-9 rounded-[10px] border border-black/10 bg-white px-3 text-sm"
                      >
                        <option value="solution">Solution</option>
                        <option value="anchor">Anchor</option>
                        <option value="internal_assets">Internal assets</option>
                      </select>
                    </label>
                    {metaForm.section === "solution" && (
                      <label className="grid gap-1">
                        <span className="text-[12px] font-semibold text-black/70">Group</span>
                        <select
                          value={metaForm.group}
                          onChange={(e) => setMetaForm((s) => ({ ...s, group: e.target.value }))}
                          className="h-9 rounded-[10px] border border-black/10 bg-white px-3 text-sm"
                        >
                          <option value="">Other — hidden from library</option>
                          {groupSelectLabels.map((label) => (
                            <option key={label} value={label}>
                              {label}
                            </option>
                          ))}
                          <option value="__new__">+ New group…</option>
                        </select>
                      </label>
                    )}
                    {metaForm.section === "solution" && metaForm.group === "__new__" && (
                      <label className="grid gap-1">
                        <span className="text-[12px] font-semibold text-black/70">New group name</span>
                        <input
                          value={metaForm.newGroup}
                          onChange={(e) => setMetaForm((s) => ({ ...s, newGroup: e.target.value }))}
                          placeholder="e.g. Accessories"
                          className="h-9 w-48 rounded-[10px] border border-black/10 bg-white px-3 text-sm"
                        />
                      </label>
                    )}
                    <button
                      type="button"
                      onClick={saveMeta}
                      disabled={savingMeta}
                      className="inline-flex h-9 items-center rounded-full bg-[#047835] px-4 text-[12px] font-semibold text-white transition hover:opacity-90 disabled:opacity-60"
                    >
                      {savingMeta ? "Saving…" : "Save"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingMeta(false)}
                      disabled={savingMeta}
                      className="inline-flex h-9 items-center rounded-full bg-black/5 px-4 text-[12px] font-semibold text-black/60 transition hover:bg-black/10 disabled:opacity-60"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <div className="mt-2 flex items-center gap-2 text-sm text-[#76777B]">
                    <span>
                      {product?.sku ? `SKU: ${product.sku}` : t("noSku")}
                      {product?.series ? ` • Series: ${product.series}` : ""}
                      {product?.section ? ` • ${product.section}` : ""}
                      {product?.section === "solution" && product?.solution_group ? ` • Group: ${product.solution_group}` : ""}
                    </span>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={startEditMeta}
                        title="Edit SKU, group, and solution"
                        className="inline-flex items-center rounded-full bg-black/5 px-2.5 py-0.5 text-[11px] font-semibold text-black/55 transition hover:bg-black/10"
                      >
                        Edit
                      </button>
                    )}
                  </div>
                )}


              </div>

              <div className="shrink-0 flex flex-wrap items-center gap-2">
                {isAdmin ? (
                  <button
                    type="button"
                    onClick={toggleActive}
                    disabled={togglingActive}
                    role="switch"
                    aria-checked={!!product?.active}
                    title={product?.active ? "Active in the resource library — click to deactivate" : "Hidden from the resource library — click to activate"}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-semibold transition disabled:opacity-60 ${
                      product?.active
                        ? "bg-[#9CE2BB] text-[#11500F] hover:bg-[#8ad9ad]"
                        : "bg-black/5 text-black/55 hover:bg-black/10"
                    }`}
                  >
                    <span
                      className={`inline-block h-2 w-2 rounded-full ${product?.active ? "bg-[#11500F]" : "bg-black/40"}`}
                    />
                    {togglingActive ? "Saving…" : product?.active ? t("active") : t("inactive")}
                  </button>
                ) : (
                  <span
                    className={`inline-flex items-center rounded-full px-3 py-1 text-[12px] font-semibold ${
                      product?.active ? "bg-[#9CE2BB] text-[#11500F]" : "bg-black/5 text-black/55"
                    }`}
                  >
                    {product?.active ? t("active") : t("inactive")}
                  </span>
                )}

                <span className="inline-flex items-center rounded-full bg-black/5 px-3 py-1 text-[12px] font-semibold text-black/70">
                  {counts.pub} {t("public")}{isInternalUser ? ` • ${counts.internal} ${t("internal").toLowerCase()}` : ""}
                </span>

                <span className="inline-flex items-center rounded-full bg-black/5 px-3 py-1 text-[12px] font-semibold text-black/70">
                  {isInternalUser ? t("showingPublicInternal") : t("showingPublic")}
                </span>

                {isAdmin && (
                  <button
                    type="button"
                    onClick={deleteTacklebox}
                    disabled={deletingBox}
                    title="Delete this entire tackle box (database + files)"
                    className="inline-flex items-center rounded-full border border-red-200 bg-red-50 px-3 py-1 text-[12px] font-semibold text-red-700 transition hover:bg-red-100 disabled:opacity-60"
                  >
                    {deletingBox ? "Deleting…" : "Delete tacklebox"}
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Membrane picker — U-anchor models with more than one membrane */}
          {membraneOptions.length > 0 && (
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <span className="text-[12px] font-semibold text-black/55">Membrane</span>
              <div className="max-w-full overflow-x-auto">
                <Segmented
                  ariaLabel="Membrane"
                  size="sm"
                  value={membrane}
                  onChange={setMembrane}
                  options={[
                    { value: "all", label: "All" },
                    ...membraneOptions.map((m) => ({ value: m, label: m })),
                  ]}
                />
              </div>
            </div>
          )}

          {/* Tabs (auto-generated; only show tabs with content) */}
          <div className="mt-4 flex gap-2 overflow-x-auto pb-1">
            {availableTabs.map((key) => {
              const on = key === activeTab;
              return (
                <button
                  key={key}
                  onClick={() => setActiveTab(key)}
                  className={`shrink-0 rounded-full border px-4 py-2 text-[12px] font-semibold transition ${
                    on ? "border-[#047835] bg-[#047835] text-white" : "border-black/10 bg-white text-black hover:bg-black/[0.03]"
                  }`}
                  type="button"
                >
                  {TAB_LABELS[key]}
                </button>
              );
            })}
          </div>

          {/* Tab content */}
          <div className="mt-4">
            <div className="flex items-center justify-between gap-3">
              <div className="text-sm font-semibold text-black">{TAB_LABELS[activeTab]}</div>
              <div className="text-[12px] text-black/50 shrink-0">
                {filtered.length} item{filtered.length === 1 ? "" : "s"}
              </div>
            </div>

            {filtered.length === 0 ? (
              <div className="mt-4 rounded-2xl border border-black/10 bg-[#F6F7F8] p-4 text-sm text-black/60">
                {t("nothingInTab")}
              </div>
            ) : (() => {
              const isMedia = (a: AssetRow) => isVideoPath(a.path) || IMAGE_EXTS.has(extOf(a.path));
              // Videos first, then images — one grid, same card size.
              const media = [
                ...filtered.filter((a) => isVideoPath(a.path)),
                ...filtered.filter((a) => IMAGE_EXTS.has(extOf(a.path))),
              ];
              const docs = filtered.filter((a) => !isMedia(a));

              return (
                <div className="mt-4 space-y-4">
                  {/* ── Videos + images: one grid of matching cards ── */}
                  {media.length > 0 && (
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                      {media.map((a) => {
                        const video = isVideoPath(a.path);
                        const tag = membraneFor(a);
                        return (
                          <div
                            key={a.id}
                            className="flex flex-col overflow-hidden rounded-[16px] border border-[var(--mo-sep)] bg-[var(--surface-card)]"
                          >
                            {video ? (
                              <VideoPlayer src={videoSrc(a.path)} title={nameFor(a)} />
                            ) : (
                              <button
                                type="button"
                                onClick={() => openInline(a)}
                                // The picture is pinned inside a fixed 4:3 box and scaled
                                // to fit. In normal flow a tall drawing grew the box to its
                                // own height, which stretched every card in that row.
                                className="relative block aspect-[4/3] w-full overflow-hidden bg-white"
                                aria-label={`View ${a.title || basename(a.path)}`}
                              >
                                <img
                                  src={imgSrc(a.path)}
                                  alt={a.title || basename(a.path)}
                                  className="absolute inset-0 h-full w-full object-contain p-2"
                                  loading="lazy"
                                />
                              </button>
                            )}
                            <div className="flex flex-1 flex-col border-t border-[var(--mo-sep)] p-3">
                              <div className="truncate text-[13px] font-semibold text-black">
                                {a.title || basename(a.path)}
                              </div>
                              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                <span className="text-[11px] text-black/45">{video ? "Video" : "Image"}</span>
                                {tag && (
                                  <span className="rounded-full bg-[#047835]/10 px-2 py-0.5 text-[10px] font-semibold text-[#047835]">
                                    {tag}
                                  </span>
                                )}
                                {isArchivePath(a.path) ? (
                                  <span className="rounded-full bg-[#e5e7eb] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#4b5563]">
                                    {t("tabArchive")}
                                  </span>
                                ) : a.visibility === "internal" ? (
                                  <span className="rounded-full bg-black/5 px-2 py-0.5 text-[10px] font-semibold text-black/60">
                                    {t("internal")}
                                  </span>
                                ) : null}
                              </div>
                              {isAdmin && formatSheetDate(a.updated_at) && (
                                <div className="mt-0.5 text-[11px] text-black/45">Updated {formatSheetDate(a.updated_at)}</div>
                              )}
                              <div className="mt-auto flex gap-1.5 pt-2.5">
                                {video ? (
                                  <button
                                    type="button"
                                    onClick={() => shareAsset(a)}
                                    className="h-8 flex-1 rounded-lg bg-[#047835] text-[12px] font-semibold text-white"
                                  >
                                    Share
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => openInline(a)}
                                    className="h-8 flex-1 rounded-lg bg-[#047835] text-[12px] font-semibold text-white"
                                  >
                                    {t("view")}
                                  </button>
                                )}
                                {isShareablePath(a.path) && (
                                  <button
                                    type="button"
                                    onClick={() => toggleCart(a)}
                                    aria-pressed={cart.has(a.path)}
                                    title={cart.has(a.path) ? "Remove from cart" : "Add to cart"}
                                    className={`h-8 flex-1 rounded-lg border text-[12px] font-semibold ${
                                      cart.has(a.path)
                                        ? "border-[#047835] bg-[#F0FDF4] text-[#047835]"
                                        : "border-black/10 bg-white text-black"
                                    }`}
                                  >
                                    {cart.has(a.path) ? "In cart ✓" : "+ Cart"}
                                  </button>
                                )}
                              </div>
                              {isAdmin && (
                                <div className="mt-1.5 flex gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => pickReplacement(a)}
                                    disabled={replacingPath === a.path}
                                    className="h-7 flex-1 rounded-lg border border-black/10 bg-white text-[11px] font-semibold text-black hover:bg-black/[0.03] disabled:opacity-60"
                                  >
                                    {replacingPath === a.path ? "Replacing…" : "Replace"}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => deleteAsset(a)}
                                    disabled={deletingPath === a.path}
                                    className="h-7 flex-1 rounded-lg border border-red-200 bg-red-50 text-[11px] font-semibold text-red-700 hover:bg-red-100 disabled:opacity-60"
                                  >
                                    {deletingPath === a.path ? "Deleting…" : "Delete"}
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* ── Document list ───────────────────────────────── */}
                  {docs.length > 0 && (
                    <div className="grid gap-3">
                      {docs.map((a) => {
                        const badge = groupBadgeFromPath(a.path);
                        const tag = membraneFor(a);
                        return (
                          <div
                            key={a.id}
                            className="w-full overflow-hidden rounded-[20px] border border-[var(--mo-sep)] bg-[var(--surface-card)] p-4"
                          >
                            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <div className="text-sm font-semibold text-black truncate">{a.title || t("untitled")}</div>
                                  {badge && (
                                    <span className="shrink-0 rounded-full bg-black/5 px-2 py-0.5 text-[11px] font-semibold text-black/70">{badge}</span>
                                  )}
                                  {tag && (
                                    <span className="shrink-0 rounded-full bg-[#047835]/10 px-2 py-0.5 text-[11px] font-semibold text-[#047835]">{tag}</span>
                                  )}
                                  {isArchivePath(a.path) && (
                                    <span className="shrink-0 rounded-full bg-[#e5e7eb] px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-[#4b5563]">
                                      {t("tabArchive")}
                                    </span>
                                  )}
                                  {a.visibility === "internal" && !isArchivePath(a.path) && (
                                    <span className="shrink-0 rounded-full bg-black/5 px-2 py-0.5 text-[11px] font-semibold text-black/70">{t("internal")}</span>
                                  )}
                                </div>
                                <div className="mt-1 text-[12px] text-[#76777B] truncate">
                                  {typeFromPath(a.path)} • {a.path}
                                </div>
                                {isAdmin && formatSheetDate(a.updated_at) && (
                                  <div className="mt-0.5 text-[12px] text-[#76777B]">
                                    Updated {formatSheetDate(a.updated_at)}
                                  </div>
                                )}
                              </div>
                              <div className="flex w-full flex-wrap gap-2 sm:w-auto sm:flex-nowrap sm:justify-end">
                                <button
                                  type="button"
                                  onClick={() => openInline(a)}
                                  className="inline-flex flex-1 sm:flex-none items-center justify-center rounded-xl bg-[#047835] px-3 py-2 text-[12px] font-semibold text-white whitespace-nowrap"
                                >
                                  Open →
                                </button>
                                {isShareablePath(a.path) && (
                                  <button
                                    type="button"
                                    onClick={() => toggleCart(a)}
                                    aria-pressed={cart.has(a.path)}
                                    className={`inline-flex flex-1 sm:flex-none items-center justify-center rounded-xl border px-3 py-2 text-[12px] font-semibold whitespace-nowrap ${
                                      cart.has(a.path)
                                        ? "border-[#047835] bg-[#F0FDF4] text-[#047835]"
                                        : "border-black/10 bg-white text-black hover:bg-black/[0.03]"
                                    }`}
                                  >
                                    {cart.has(a.path) ? "In cart ✓" : "Add to cart"}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => shareAsset(a)}
                                  className="inline-flex flex-1 sm:flex-none items-center justify-center rounded-xl border border-black/10 bg-white px-3 py-2 text-[12px] font-semibold text-black whitespace-nowrap hover:bg-black/[0.03]"
                                >
                                  Share
                                </button>
                                {isAdmin && (
                                  <button
                                    type="button"
                                    onClick={() => pickReplacement(a)}
                                    disabled={replacingPath === a.path}
                                    className="inline-flex flex-1 sm:flex-none items-center justify-center rounded-xl border border-black/10 bg-white px-3 py-2 text-[12px] font-semibold text-black whitespace-nowrap hover:bg-black/[0.03] disabled:opacity-60"
                                    title="Swap this file in place — its link stays the same everywhere"
                                  >
                                    {replacingPath === a.path ? "Replacing…" : "Replace"}
                                  </button>
                                )}
                                {isAdmin && !SHARED_FILE_TITLES[a.path] && (
                                  <button
                                    type="button"
                                    onClick={() => deleteAsset(a)}
                                    disabled={deletingPath === a.path}
                                    className="inline-flex flex-1 sm:flex-none items-center justify-center rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[12px] font-semibold text-red-700 whitespace-nowrap hover:bg-red-100 disabled:opacity-60"
                                  >
                                    {deletingPath === a.path ? "Deleting…" : "Delete"}
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })()}
          </div>{/* end tab content */}

          {/* Shared, hidden picker for "Replace" on any asset. The target asset
              is set on click; the chosen file overwrites its exact path. */}
          {isAdmin && (
            <input
              ref={replaceInputRef}
              type="file"
              className="hidden"
              onChange={onReplacementChosen}
            />
          )}

          {/* Image upload — visible to all internal users.
              Admin uploads publish directly; anchor_rep uploads go to the
              admin review queue. External users see no upload UI. */}
          {isInternalUser && (
            <div className="mt-4 rounded-3xl border border-black/10 bg-white p-5">
              <div className="text-sm font-semibold text-black">
                {isAdmin ? t("uploadProductImages") : "Submit photos for review"}
              </div>
              <div className="mt-1 text-[12px] text-[#76777B]">
                {isAdmin
                  ? t("imagesUploadNote")
                  : "Photos go to an admin queue for review. Once approved, they appear on this tackle box."}
              </div>

              <label className="mt-4 block cursor-pointer">
                <input
                  type="file"
                  multiple
                  accept="image/*"
                  onChange={(e) => {
                    const incoming = Array.from(e.target.files || []);
                    e.target.value = "";
                    void addImageFiles(incoming);
                  }}
                  className="sr-only"
                />
                <div className="flex flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-black/15 bg-[#F6F7F8] px-4 py-6 text-center transition-colors hover:border-[#047835] hover:bg-[#F0FDF4] active:border-[#047835] active:bg-[#F0FDF4]">
                  <div className="flex items-center gap-2 text-black/30">
                    <svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/>
                      <circle cx="12" cy="13" r="3"/>
                    </svg>
                  </div>
                  <div>
                    <span className="text-sm font-semibold" style={{ color: "#047835" }}>{t("tapToSelectImages")}</span>
                    <span className="text-sm text-black/40"> or drag & drop</span>
                  </div>
                  <div className="text-[11px] text-black/35">{t("pngJpgAccepted")}</div>
                  <div className="text-[11px] text-black/35">Max ~4 MB per upload — resize large desktop photos first.</div>
                </div>
              </label>

              {imageFiles.length > 0 && (
                <div className="mt-3 grid gap-2">
                  {imageFiles.map((file, i) => (
                    <div
                      key={`${file.name}-${file.size}-${i}`}
                      className="flex items-center justify-between rounded-xl border border-black/10 px-3 py-2 text-[12px]"
                    >
                      <span className="truncate pr-3 text-black">{file.name}</span>
                      <button
                        type="button"
                        onClick={() => setImageFiles((prev) => prev.filter((_, idx) => idx !== i))}
                        className="shrink-0 rounded-lg border border-black/10 px-2.5 py-1 text-[11px] font-semibold text-black hover:bg-black/5"
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {imageFiles.length > 0 && (
                <button
                  type="button"
                  onClick={uploadImages}
                  disabled={uploadingImages}
                  className="mt-3 w-full rounded-2xl py-3 text-sm font-semibold text-white transition disabled:opacity-60 sm:w-auto sm:px-6"
                  style={{ backgroundColor: "#047835" }}
                >
                  {uploadingImages
                    ? isAdmin ? "Uploading…" : "Submitting…"
                    : isAdmin
                      ? `${t("uploadProductImages")} (${imageFiles.length})`
                      : `Submit for review (${imageFiles.length})`}
                </button>
              )}

              {imageUploadMsg && (
                <div className="mt-3 text-sm text-black/70">{imageUploadMsg}</div>
              )}
            </div>
          )}

          {/* Admin-only Add Asset */}
          {isAdmin && (
            <div className="mt-4 rounded-3xl border border-black/10 bg-white p-5">
              <div className="text-sm font-semibold text-black">{t("addAsset")}</div>
              <div className="mt-1 text-sm text-[#76777B]">{t("adminOnlyNote")}</div>
              {membraneOptions.length > 0 && (
                <div className="mt-3 inline-flex items-center gap-2 rounded-full bg-[#047835]/10 px-3 py-1 text-[12px] font-semibold text-[#047835]">
                  {membrane === "all"
                    ? `Adds to all membranes (${membraneOptions.join(", ")})`
                    : `Adds to ${membrane} only. Pick All at the top to add to every membrane.`}
                </div>
              )}

              <form onSubmit={submitAddAsset} className="mt-4 grid gap-3 sm:grid-cols-3">
                <label className="sm:col-span-3 grid gap-1 text-sm">
                  <span className="font-semibold text-black">File</span>
                  <input
                    type="file"
                    multiple
                    onChange={(e) => setUploadFiles(Array.from(e.target.files || []))}
                    className="block w-full rounded-2xl border border-dashed border-black/15 bg-[#F6F7F8] px-4 py-2 text-sm file:mr-3 file:rounded-xl file:border-0 file:bg-[#047835] file:px-3 file:py-1.5 file:text-white file:text-xs file:font-semibold"
                  />
                  {uploadFiles.map((f, i) => (
                    <span key={`${f.name}-${f.size}-${i}`} className="truncate text-[12px] text-black/60">
                      {f.name} · {(f.size / 1024).toFixed(1)} KB
                    </span>
                  ))}
                </label>

                <label className="grid min-w-0 gap-1 text-sm">
                  <span className="font-semibold text-black">Category</span>
                  <select
                    value={form.category_key}
                    onChange={(e) => setForm((s) => ({ ...s, category_key: e.target.value }))}
                    className="h-10 w-full min-w-0 rounded-2xl border border-black/10 bg-[#F6F7F8] px-4 text-sm outline-none focus:border-[#047835]"
                  >
                    {ASSET_CATEGORY_OPTIONS.map((c) => (
                      <option key={c.key} value={c.key}>{c.label}</option>
                    ))}
                  </select>
                </label>

                <label className="grid min-w-0 gap-1 text-sm">
                  <span className="font-semibold text-black">Type</span>
                  <select
                    value={form.type}
                    onChange={(e) => setForm((s) => ({ ...s, type: e.target.value }))}
                    className="h-10 w-full min-w-0 rounded-2xl border border-black/10 bg-[#F6F7F8] px-4 text-sm outline-none focus:border-[#047835]"
                  >
                    <option value="document">Document</option>
                    <option value="image">Image</option>
                    <option value="model">Model</option>
                    <option value="video">Video</option>
                    <option value="link">Link</option>
                  </select>
                </label>

                <label className="grid min-w-0 gap-1 text-sm">
                  <span className="font-semibold text-black">Visibility</span>
                  <select
                    value={
                      form.archive || INTERNAL_ONLY_CATEGORIES.has(form.category_key)
                        ? "internal"
                        : form.visibility
                    }
                    disabled={form.archive || INTERNAL_ONLY_CATEGORIES.has(form.category_key)}
                    onChange={(e) => setForm((s) => ({ ...s, visibility: e.target.value as any }))}
                    className="h-10 w-full min-w-0 rounded-2xl border border-black/10 bg-[#F6F7F8] px-4 text-sm outline-none focus:border-[#047835] disabled:opacity-60"
                  >
                    <option value="public">Public</option>
                    <option value="internal">Internal</option>
                  </select>
                </label>

                {/* Archive is a tag, not a category. The file keeps the category
                    chosen above, so it stays on that tab, and additionally
                    lands on the internal-only Archive tab. */}
                <label className="sm:col-span-3 flex items-start gap-2 rounded-2xl border border-black/10 bg-[#F6F7F8] px-4 py-3 text-sm">
                  <input
                    type="checkbox"
                    checked={form.archive}
                    onChange={(e) => setForm((s) => ({ ...s, archive: e.target.checked }))}
                    className="mt-0.5 h-4 w-4 accent-[#047835]"
                  />
                  <span>
                    <span className="font-semibold text-black">Archive this document</span>
                    <span className="mt-0.5 block text-[12px] text-black/60">
                      Saved as <code>ARCHIVE-&lt;name&gt;</code>, internal only, and left out of
                      the copilot&rsquo;s answers. It keeps its category, so it still appears
                      under {"\u201C"}{form.category_key.replace(/_/g, " ")}{"\u201D"} alongside the current file.
                    </span>
                  </span>
                </label>

                <label className="grid gap-1 text-sm">
                  <span className="font-semibold text-black">Title (optional)</span>
                  <input
                    value={form.title}
                    onChange={(e) => setForm((s) => ({ ...s, title: e.target.value }))}
                    disabled={uploadFiles.length > 1}
                    placeholder={uploadFiles.length > 1 ? "Each file uses its own name" : "Defaults to filename"}
                    className="h-10 rounded-2xl disabled:opacity-60 border border-black/10 bg-[#F6F7F8] px-4 text-sm outline-none focus:border-[#047835]"
                  />
                </label>

                <label className="sm:col-span-3 grid gap-1 text-sm">
                  <span className="font-semibold text-black">Storage path (only if not uploading a file)</span>
                  <input
                    value={form.path}
                    onChange={(e) => setForm((s) => ({ ...s, path: e.target.value }))}
                    placeholder={t("knowledgePathPlaceholder")}
                    className="h-10 rounded-2xl border border-black/10 bg-[#F6F7F8] px-4 text-sm outline-none focus:border-[#047835]"
                  />
                </label>

                <div className="sm:col-span-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <button
                    type="submit"
                    disabled={adding}
                    className="inline-flex h-10 items-center justify-center rounded-2xl bg-[#047835] px-4 text-sm font-semibold text-white disabled:opacity-60"
                  >
                    {adding ? t("adding") : t("addAsset")}
                  </button>

                  {formMsg ? (
                    <div className="text-sm text-black/70">{formMsg}</div>
                  ) : (
                    <div className="text-[12px] text-black/50">{t("tipStorage")}</div>
                  )}
                </div>
              </form>
            </div>
          )}
        </>
      )}
      <ShareCartButton />
      {sharing && <ShareDialog items={[sharing]} onClose={() => setSharing(null)} />}
    </section>
  );
}
