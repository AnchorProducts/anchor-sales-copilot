// src/lib/assets/storagePrefixes.ts
//
// Single source of truth for mapping a product (solution / anchor / internal)
// to the knowledge-bucket folder prefixes that hold its files.
//
// Both the tackle box (ProductTackleBox) and the asset library browse page
// (AssetsBrowser, for the per-card file-count badge) import from here so the
// number shown on a card always matches what opens inside the tackle box.
// When you connect a product to a new folder, edit SPECIAL_PREFIXES_BY_NAME
// here and both places update together.

export const IMAGE_EXTS = new Set(["png", "jpg", "jpeg", "webp", "svg", "gif"]);

export type ProductLike = {
  name: string;
  series?: string | null;
  section?: string | null;
};

export function normalizePrefix(p: string) {
  return String(p || "").trim().replace(/^\/+|\/+$/g, "");
}

export function slugifyName(name: string) {
  return String(name || "")
    .toLowerCase()
    .trim()
    .replace(/&/g, "and")
    .replace(/['"]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

export function basename(path: string) {
  const clean = String(path || "").split("?")[0];
  return clean.split("/").pop() || clean;
}

export function extOf(pathOrName: string) {
  const n = basename(pathOrName).toLowerCase();
  const m = n.match(/\.([a-z0-9]+)$/);
  return m ? m[1] : "";
}

// A path with no file extension (or trailing slash) is a folder, not a file.
export function isFolderLike(path: string) {
  const p = String(path || "").trim();
  if (!p) return true;
  if (p.endsWith("/")) return true;
  return !basename(p).includes(".");
}

// Mirrors the /api/knowledge-list server filter: internal/pricebook/test
// content is non-public. (knowledge-list already strips these, so for browse
// counts everything returned is public — this stays for parity / reuse.)
export function visibilityFromPath(path: string): "public" | "internal" {
  const p = String(path || "").toLowerCase();
  if (p.includes("/internal/") || p.startsWith("internal/")) return "internal";
  // Accessory data sheets: staff only, kept in their own top-level folder.
  if (p.startsWith("accessories-fastners/")) return "internal";
  if (p.includes("/pricebook/") || p.includes("/test/") || p.includes("/test-reports/")) return "internal";
  return "public";
}

/* ---------------------------------------------
   Routing rules
   Exact-name overrides win (best for anchors and any product whose folder
   doesn't match its slug). Otherwise fall back to series roots, then the
   generic section/<slug> layout, then bare-slug fallbacks.
--------------------------------------------- */

export const SPECIAL_PREFIXES_BY_NAME: Record<string, string[]> = {
  // Solutions
  "2-Pipe Snow Fence": ["solutions/snow-retention/2-pipe-snow-fence"],
  "Unitized Snow Fence": ["2pipe/snow-fence", "solutions/snow-retention/unitized-snow-fence"],
  "Existing Mechanical Tie-Down": ["solutions/existing-mechanical-tie-down"],
  "Camera w/ Mounting Plate": ["solutions/camera-mount"],
  "Roof Mount & Wall Mount Light w/o Mounting Plate": ["solutions/light-mount"],
  // Anchors-section box for the warranty PDFs the website library also lists.
  Warranties: ["anchor/warranties"],
  "Roof-Mounted Elevated Stack Securement": ["solutions/elevated-stack/roof-stack"],
  "Wall-Mounted Elevated Stack Securement": ["solutions/elevated-stack/wall-stack"],
  "Tower/Stack Securement - 2000 Series U-Anchor": ["solutions/elevated-stack/Tower"],
  "Tower Securement, Non Penetrating Base - 2000 Series U-Anchor": ["solutions/elevated-stack/wall-stack"],
  "Roof Mounted Box": ["solutions/roof-box"],
  "Attached Pipe Frame": ["pipe-frame/attached", "solutions/pipe-frame/attached", "attached"],
  "Existing Pipe Frame": ["solutions/pipe-frame/exisiting"],
  "Roof Mounted Guardrail": ["solutions/roof-guardrail"],
  "Wall Mounted Guardrail": ["solutions/wall-guardrail"],
  "Wall Mounted Box": ["solutions/wall-box"],
  "Weather Stations": ["solutions/weather-station"],
  // Folders the website reads for these pages (anchorp-website
  // src/lib/literatureLinks.ts). The H-frame rows were renamed on the website
  // 11/24; the folders kept their old paths because those paths are links.
  "Roof Mounted H-Frame": ["solutions/pipe-frame/attached"],
  "Existing H-Frame": ["solutions/pipe-frame/exisiting"],
  "Duct Frame": ["solutions/duct-securement"],
  "2 Pipe Snow Retention": ["solutions/snow-retention-system"],
  "Crossover & Stair Securements": ["solutions/roof-stairs-walkways"],

  // Anchors
  "U2000 KEE": ["anchor/u-anchors/u2000/kee"],
  "U2000 PVC": ["anchor/u-anchors/u2000/pvc"],
  "U2000 TPO": ["anchor/u-anchors/u2000/tpo"],
  "U2200 Plate": ["anchor/u-anchors/u2200/plate"],
  "U2400 EPDM": ["anchor/u-anchors/u2400/epdm"],
  "U2400 KEE": ["anchor/u-anchors/u2400/kee"],
  "U2400 PVC": ["anchor/u-anchors/u2400/pvc"],
  "U2400 TPO": ["anchor/u-anchors/u2400/tpo"],
  "U2600 APP": ["anchor/u-anchors/u2600/app"],
  "U2600 SBS": ["anchor/u-anchors/u2600/sbs"],
  "U2600 SBS Torch": ["anchor/u-anchors/u2600/sbs-torch"],
  "U2800 Coatings": ["anchor/u-anchors/u2800/coatings"],
  "U3200 Plate": ["anchor/u-anchors/u3200/plate"],
  "U3400 EPDM": ["anchor/u-anchors/u3400/epdm"],
  "U3400 KEE": ["anchor/u-anchors/u3400/kee"],
  "U3400 PVC": ["anchor/u-anchors/u3400/pvc"],
  "U3400 TPO": ["anchor/u-anchors/u3400/tpo"],
  "U3600 APP": ["anchor/u-anchors/u3600/app"],
  "U3600 SBS": ["anchor/u-anchors/u3600/sbs"],
  "U3600 SBS Torch": ["anchor/u-anchors/u3600/sbs-torch"],
  "U3800 Coatings": ["anchor/u-anchors/u3800/coatings"],
  "U5200 Plate": ["anchor/u-anchors/u5200/plate"],
  "U5400 EPDM": ["anchor/u-anchors/u5400/epdm"],
  "U5400 KEE": ["anchor/u-anchors/u5400/kee"],
  "U5400 PVC": ["anchor/u-anchors/u5400/pvc"],
  "U5400 TPO": ["anchor/u-anchors/u5400/tpo"],
  "U5600 APP": ["anchor/u-anchors/u5600/app"],
  "U5600 SBS": ["anchor/u-anchors/u5600/sbs"],
  "U5600 SBS Torch": ["anchor/u-anchors/u5600/sbs-torch"],
  "U5800 Coatings": ["anchor/u-anchors/u5800/coatings"],
};

/* ---------------------------------------------
   Shared files
   One file that belongs to many products' tackle boxes without being copied
   into each folder. The U-anchor master spec covers every 2000 and 3000
   series anchor, so it lives once at anchor/u-anchors/spec.docx and is added
   to any product whose folder sits under anchor/u-anchors/.
--------------------------------------------- */

export const U_ANCHOR_SPEC_PATH = "anchor/u-anchors/spec.docx";

export const SHARED_FILE_TITLES: Record<string, string> = {
  [U_ANCHOR_SPEC_PATH]: "U2000 / U3000 Series Spec",
};

// The master spec covers only the 2000 and 3000 series, so 5000-series boxes
// (anchor/u-anchors/u5xxx/) don't get it; each gets its own uploaded spec.
export function sharedFilesForPrefixes(prefixes: string[]): string[] {
  const hit = prefixes.some((p) => /^anchor\/u-anchors\/u[23]\d{3}\//.test(normalizePrefix(p) + "/"));
  return hit ? [U_ANCHOR_SPEC_PATH] : [];
}

/* ---------------------------------------------
   Merged folders
   One tackle box that also lists a second folder's files, for a website page
   that covers two old boxes. Camera & Light Mount is one page on anchorp.com
   (camera-mount + light-mount); its box is the light-mount product, and this
   adds the camera sheets to it.
--------------------------------------------- */

export const MERGED_FOLDERS_BY_NAME: Record<string, string[]> = {
  "Roof Mount & Wall Mount Light w/o Mounting Plate": ["solutions/camera-mount"],
  // The box's own folder (solutions/lightning-securement) holds only jobsite
  // photos; the sales sheet, case study and drawing live in solutions/lightning.
  "Lightning Securement": ["solutions/lightning"],
};

export function mergedFoldersForProduct(name: string): string[] {
  return MERGED_FOLDERS_BY_NAME[name] ?? [];
}

/* ---------------------------------------------
   U-anchor models
   Each model (U2000, U2400, ...) comes in membrane variants (KEE, PVC, TPO,
   EPDM, ...) that are separate product rows with their own folders. The
   variants share almost every document — only the product image and a few
   case studies / install videos differ — so the library shows ONE card per
   model, and its tackle box lists every variant folder with identical files
   collapsed (see collapseAnchorModelFiles).
--------------------------------------------- */

export type AnchorVariant = { name: string; label: string; folder: string };
export type AnchorModel = { model: string; title: string; variants: AnchorVariant[] };

const ANCHOR_NAME_RE = /^(U\d{4})\s+(.+)$/i;

const ANCHOR_MODELS: Record<string, AnchorModel> = (() => {
  const out: Record<string, AnchorModel> = {};
  for (const [name, folders] of Object.entries(SPECIAL_PREFIXES_BY_NAME)) {
    const m = name.match(ANCHOR_NAME_RE);
    const folder = normalizePrefix(folders[0] || "");
    if (!m || !folder.startsWith("anchor/u-anchors/")) continue;
    const model = m[1].toUpperCase();
    (out[model] ??= { model, title: model, variants: [] }).variants.push({ name, label: m[2], folder });
  }
  // A one-variant model keeps its full name ("U2200 Plate", "U2800 Coatings").
  for (const am of Object.values(out)) if (am.variants.length === 1) am.title = am.variants[0].name;
  return out;
})();

export function anchorModelForName(name: string | null | undefined): AnchorModel | null {
  const m = String(name || "").trim().match(ANCHOR_NAME_RE);
  if (!m) return null;
  const am = ANCHOR_MODELS[m[1].toUpperCase()];
  return am && am.variants.some((v) => v.name === String(name).trim()) ? am : null;
}

// The other variant folders a product's tackle box also lists.
export function siblingVariantFolders(name: string): string[] {
  const am = anchorModelForName(name);
  if (!am) return [];
  return am.variants.filter((v) => v.name !== String(name).trim()).map((v) => v.folder);
}

/**
 * Collapse a model's files across its variant folders. Files with the same
 * name and identical content (storage eTag) are shown once. When copies
 * differ, or a file exists in only some variants, each copy is kept and
 * tagged with the variants it belongs to ("KEE", "PVC / TPO").
 * Paths outside the variant folders (e.g. the shared spec) pass through.
 */
export function collapseAnchorModelFiles(
  model: AnchorModel,
  paths: string[],
  etags: Record<string, string>
): Array<{ path: string; variants: string[] | null; copies: string[] }> {
  const variantOf = (path: string) => model.variants.find((v) => path.startsWith(v.folder + "/"));
  const groups = new Map<string, { path: string; labels: string[]; copies: string[] }>();
  const out: Array<{ path: string; variants: string[] | null; copies: string[] }> = [];

  for (const path of paths) {
    const v = variantOf(path);
    if (!v) {
      out.push({ path, variants: null, copies: [path] });
      continue;
    }
    const rel = path.slice(v.folder.length + 1).toLowerCase();
    const key = `${rel}|${etags[path] || `path:${path}`}`;
    const g = groups.get(key);
    if (g) {
      if (!g.labels.includes(v.label)) g.labels.push(v.label);
      g.copies.push(path);
    } else groups.set(key, { path, labels: [v.label], copies: [path] });
  }

  const all = model.variants.length;
  const order = (label: string) => model.variants.findIndex((v) => v.label === label);
  for (const g of groups.values()) {
    const labels = g.labels.sort((a, b) => order(a) - order(b));
    out.push({ path: g.path, variants: labels.length >= all ? null : labels, copies: g.copies });
  }
  return out;
}

export const SERIES_ROOTS_BY_SERIES: Record<string, string[]> = {
  // Solutions
  HVAC: ["solutions/hvac"],
  "HVAC Solutions": ["solutions/hvac"],
  "Snow Retention": ["2pipe", "solutions/snow-retention", "solutions/2pipe"],
  "Snow Retention Solutions": ["2pipe", "solutions/snow-retention", "solutions/2pipe"],
  "2 Pipe": ["2pipe", "solutions/snow-retention", "solutions/2pipe"],

  // Anchors
  "U-Anchors": ["anchor/u-anchors"],
  "U Anchors": ["anchor/u-anchors"],
  Anchors: ["anchor"],
};

export function prefixCandidatesForProduct(p: ProductLike): string[] {
  const out: string[] = [];
  const push = (x: string) => {
    const clean = normalizePrefix(x);
    if (clean) out.push(clean);
  };

  // 1) Exact overrides (best for anchors)
  const specials = SPECIAL_PREFIXES_BY_NAME[p.name];
  if (specials?.length) return Array.from(new Set(specials.map(normalizePrefix)));

  const slug = slugifyName(p.name);
  const seriesKey = String(p.series || "").trim();
  const section = String(p.section || "").toLowerCase().trim();

  // 2) Series roots
  const roots = SERIES_ROOTS_BY_SERIES[seriesKey] || [];
  for (const root of roots) {
    push(`${root}/${slug}`);
    push(`${root}/${slug}/${slug}`);
  }

  // 3) Generic layouts
  if (section === "solution" || section === "solutions") {
    push(`solutions/${slug}`);
    push(`solutions/${slug}/${slug}`);
  }

  if (section === "anchor" || section === "anchors") {
    // NOTE: bucket uses "anchor/..." not "anchors/..."
    push(`anchor/${slug}`);
    push(`anchor/${slug}/${slug}`);
  }

  if (section === "internal" || section === "internal_assets") {
    push(`internal/${slug}`);
    push(`internal/${slug}/${slug}`);
  }

  // 4) Extra fallbacks
  push(`${slug}`);
  push(`${slug}/${slug}`);

  return Array.from(new Set(out));
}
