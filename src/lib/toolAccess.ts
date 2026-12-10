// Tools that are not for everyone.
//
// Most sales tools are gated only by audience (internal vs external) through
// admin_tools. A RESTRICTED tool adds a second gate: an explicit list of people
// an admin names in Manage Tools, stored in public.tool_user_access.
//
// Both gates must pass. Switching the tool off hides it from everyone; being
// off the list hides it from you. Framework-free so client, server, and route
// handlers can all import it.

/** Tool keys that require a per-user grant. Keys match the sales-tool registry. */
export const RESTRICTED_TOOL_KEYS = ["showcase", "oem"] as const;

export type RestrictedToolKey = (typeof RESTRICTED_TOOL_KEYS)[number];

export function isRestrictedTool(key: string): key is RestrictedToolKey {
  return (RESTRICTED_TOOL_KEYS as readonly string[]).includes(key);
}

/** Does this grant list allow the tool? Unrestricted tools need no grant. */
/* ---------------------------------------------------------------------------
 * The OEM tag: rep agreements and the manufacturer rep list.
 *
 * Not a dashboard tile: holding the "oem" grant is what lets someone see the
 * Independent Rep Agreements and Manufacturer Rep List boxes in the Resource
 * Library, admins included. The database enforces the same rule (migration
 * 20261210_000005_oem_tag.sql); these helpers keep the app's screens and
 * server routes in step with it.
 * -------------------------------------------------------------------------*/
export const OEM_TOOL_KEY = "oem" as const;

/** The internal-asset boxes only OEM-tagged people see, by product name. */
export const OEM_ONLY_BOXES = ["Independent Rep Agreements", "Manufacturer Rep List"] as const;

export const OEM_ONLY_MESSAGE =
  "This list is only for people with the OEM tag. Ask an admin to add you in Manage Tools.";

export function isOemOnlyBox(name: string | null | undefined): boolean {
  const n = String(name || "").trim().toLowerCase();
  return OEM_ONLY_BOXES.some((b) => b.toLowerCase() === n);
}

/** Rep agreement files: their categories and storage folder. */
export const OEM_ONLY_CATEGORIES = ["rep_agreement_pdf", "rep_agreement_docx"] as const;

export function isOemOnlyPath(path: string | null | undefined): boolean {
  const p = String(path || "").toLowerCase().replace(/^\/+/, "");
  return p.startsWith("internal/rep-agreements/") || p.startsWith("rep-agreements/");
}

export function hasToolAccess(key: string, grants: Iterable<string>): boolean {
  if (!isRestrictedTool(key)) return true;
  for (const g of grants) if (g === key) return true;
  return false;
}
