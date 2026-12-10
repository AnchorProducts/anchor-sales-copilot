/* ============================================================================
 * Readable names for library documents, and which documents may be shared.
 *
 * Files in the knowledge bucket carry storage names like "sales-sheet.pdf" or
 * "Data-Sheet.pdf" — the same name in every tackle box. A customer who
 * downloads three of them ends up with sales-sheet.pdf, sales-sheet (1).pdf and
 * sales-sheet (2).pdf. Everything a rep sends or downloads is named from the
 * tackle box it came from and the kind of document it is instead:
 *
 *     solutions/existing-mechanical-tie-down/sales-sheet.pdf
 *       → "Existing Mechanical Tie-Down Sales Sheet.pdf"
 *     solutions/existing-mechanical-tie-down/case-study-houston-space-center.pdf
 *       → "Existing Mechanical Tie-Down Case Study - Houston Space Center.pdf"
 *
 * Isomorphic: used by the tackle box, the share cart and the share routes.
 * ==========================================================================*/

import { categoryKeyFromPath, type AssetCategoryKey } from "@/lib/assets/categoryFromPath";
import { basename, extOf } from "@/lib/assets/storagePrefixes";
import { isArchivePath } from "@/lib/library/archive";

const KIND_LABELS: Record<AssetCategoryKey, string> = {
  spec_document: "Spec",
  data_sheet: "Data Sheet",
  sales_sheet: "Sales Sheet",
  install_guide: "Install Guide",
  assembly: "Assembly Instructions",
  cad: "CAD",
  intake_form: "Intake Form",
  test_reports: "Test Report",
  pricebook: "Pricebook",
  manufacturer_approval_letters: "Manufacturer Approval Letter",
  presentations: "Presentation",
  case_studies: "Case Study",
  pictures: "Photo",
  fab_sheet: "Fab Sheet",
  accessories: "Accessory Data Sheet",
};

// Kinds where a tackle box usually holds several different files, so the
// words the file's own name adds ("Houston Space Center") are worth keeping.
const KEEP_DETAIL = new Set<AssetCategoryKey>([
  "case_studies",
  "presentations",
  "manufacturer_approval_letters",
  "test_reports",
  "pictures",
  "cad",
  "assembly",
]);

// Words that only restate the kind of document or the brand. What is left of a
// file name after removing these (and the product's own words) is its detail.
const GENERIC_WORDS = new Set([
  "a", "an", "and", "the", "of", "for", "w", "o",
  "anchor", "products", "product", "guide", "spec", "specification",
  "data", "datasheet", "sheet", "sales", "salessheet", "install", "installation",
  "manual", "instructions", "assembly", "cad", "case", "study", "studies",
  "test", "report", "reports", "manufacturer", "approval", "letter",
  "presentation", "intake", "form", "image", "photo", "pic", "pics", "drawing",
  "pdf", "doc", "docx", "final", "rev", "v", "new", "copy", "archive", "video", "mp4",
]);

function words(s: string): string[] {
  return String(s || "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

function titleCase(ws: string[]): string {
  return ws
    .map((w) => (/^[a-z]\d|^\d/.test(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ");
}

export const VIDEO_EXTS = new Set(["mp4", "mov", "m4v", "webm"]);

/** A video file (install videos live as install-video.mp4 next to the sheets). */
export function isVideoPath(path: string): boolean {
  const m = String(path || "").toLowerCase().split("?")[0].match(/\.([a-z0-9]+)$/);
  return !!m && VIDEO_EXTS.has(m[1]);
}

/** "Sales Sheet", "Spec", … — or null when the path doesn't say. */
export function docKindLabel(path: string): string | null {
  const key = categoryKeyFromPath(path);
  return key ? KIND_LABELS[key] : null;
}

function stemOf(path: string): string {
  return basename(path).replace(/\.[a-z0-9]+$/i, "").replace(/^archive[-_ ]/i, "");
}

/**
 * The name a document should travel under, without extension.
 * `product` is the tackle box's display name; `title` its admin-set title, if any.
 */
export function niceDocName(opts: { product?: string | null; path: string; title?: string | null }): string {
  const product = String(opts.product || "").trim();
  const path = String(opts.path || "");
  const key = categoryKeyFromPath(path);
  // "install-video.mp4" would otherwise read as an Install Guide.
  const video = isVideoPath(path);
  const kind = video ? (/install/i.test(basename(path)) ? "Install Video" : "Video") : key ? KIND_LABELS[key] : null;

  // A title an admin typed beats the storage name; a title that is just the
  // storage file name ("Data-Sheet.pdf") is no better than the path.
  const rawTitle = String(opts.title || "").trim();
  const titleIsFileName = !rawTitle || /\.[a-z0-9]{2,5}$/i.test(rawTitle);
  const source = titleIsFileName ? stemOf(path) : rawTitle.replace(/^archive[-_ ]/i, "");

  const productWords = new Set(words(product));
  const detail = words(source).filter((w) => !GENERIC_WORDS.has(w) && !productWords.has(w));

  if (!product) {
    const own = titleCase(words(source));
    return own || kind || "Document";
  }

  if (video) return detail.length ? `${product} ${kind} - ${titleCase(detail)}` : `${product} ${kind}`;

  if (kind && key !== "pictures") {
    const base = `${product} ${kind}`;
    return detail.length && KEEP_DETAIL.has(key!) ? `${base} - ${titleCase(detail)}` : base;
  }

  // Photos and files of no known kind: the product plus whatever the file says.
  if (detail.length) return `${product} - ${titleCase(detail)}`;
  return kind ? `${product} ${kind}` : product;
}

/** Strip characters file systems and mail clients refuse; keep it readable. */
export function safeFileStem(name: string): string {
  const s = String(name || "")
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-")
    .replace(/\s+/g, " ")
    .replace(/^[\s.-]+|[\s.-]+$/g, "")
    .slice(0, 120)
    .trim();
  return s || "Document";
}

/** Full file name: readable stem + the stored file's real extension. */
export function niceFileName(name: string, path: string): string {
  const ext = extOf(path);
  return ext ? `${safeFileStem(name)}.${ext}` : safeFileStem(name);
}

/** URL-path form of a name: "U2000 TPO Sales Sheet.pdf" → "U2000-TPO-Sales-Sheet.pdf". */
export function urlFileName(fileName: string): string {
  return (
    String(fileName || "")
      .replace(/[^A-Za-z0-9._-]+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-(?=\.)|-$/g, "") || "document"
  );
}

/* ---------------------------------------------------------------------------
 * Sharing rules. A share link is public — whoever holds it can open the file —
 * so only customer-facing library files qualify: under one of the public
 * top-level folders, and not internal, test, pricebook or archived.
 * ------------------------------------------------------------------------- */

const SHAREABLE_PREFIXES = ["solutions/", "anchor/", "spec/"];

function isInternalPath(path: string) {
  const p = path.toLowerCase();
  return (
    p.includes("/internal/") ||
    p.startsWith("internal/") ||
    p.startsWith("accessories-fastners/") ||
    p.includes("/pricebook/") ||
    p.includes("/test/") ||
    p.includes("/test-reports/") ||
    p.includes("internal-document") ||
    // Fab sheets are internal-only (fabrication detail), like the public routes treat them.
    p.includes("fab-sheet-")
  );
}

export function isShareablePath(path: string | null | undefined): boolean {
  const p = String(path || "").trim();
  if (!p || p.includes("..") || p.startsWith("/") || p.includes("\\")) return false;
  const lower = p.toLowerCase();
  if (!SHAREABLE_PREFIXES.some((pre) => lower.startsWith(pre))) return false;
  if (isInternalPath(p) || isArchivePath(p)) return false;
  return !!extOf(p);
}

const CONTENT_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  svg: "image/svg+xml",
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};

export function contentTypeForPath(path: string): string {
  return CONTENT_TYPES[extOf(path)] || "application/octet-stream";
}

/** Content-Disposition with a readable name that survives non-ASCII. */
export function contentDisposition(kind: "inline" | "attachment", fileName: string): string {
  const ascii = fileName.replace(/[^\x20-\x7e]+/g, "-").replace(/["\\]/g, "");
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}
