// The Social Library: what the browser and the server both need.
//
// anchorp.com owns the library (marketing edits posts under Admin -> Social
// library); this app only reads the posts and records what reps do with them,
// in the same tables of the same Supabase project.
//
// Everything here is copied from the website's src/lib/socialLibraryShared.ts
// and MUST stay identical to it. The rep tag in particular: the website counts
// each rep's visits by web_pageview.utm_campaign, so a link tagged differently
// here would be visits nobody is credited with.
//
// Framework-free with no server imports, so the page and the API routes can
// both use it.

export const SOCIAL_BUCKET = "social-library";

export const SOCIAL_CATEGORIES = [
  { value: "product", label: "Product" },
  { value: "project", label: "Project spotlight" },
  { value: "install", label: "How it installs" },
  { value: "tradeshow", label: "Trade show & events" },
  { value: "company", label: "Company news" },
  { value: "education", label: "Tips & education" },
  { value: "holiday", label: "Holiday & seasonal" },
] as const;

export const categoryLabel = (v: string) => SOCIAL_CATEGORIES.find((c) => c.value === v)?.label ?? v;

export const SOCIAL_PLATFORMS = [
  { value: "linkedin", label: "LinkedIn" },
  { value: "facebook", label: "Facebook" },
] as const;
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number]["value"];

export const isPlatform = (v: unknown): v is SocialPlatform => v === "linkedin" || v === "facebook";

export type ShareAction = "copy_caption" | "copy_link" | "download" | "open_platform" | "posted";
export const SHARE_ACTIONS: ShareAction[] = ["copy_caption", "copy_link", "download", "open_platform", "posted"];

/* THE REP'S TAG. A link a rep shares carries utm_campaign=rep-<their name>, so
 * the site's page-view log can say how many visits each rep's posts brought
 * in. Taken from the address before the @. Identical to the website's. */
export function repTag(email: string): string {
  const local = email.split("@")[0]?.toLowerCase() ?? "";
  return `rep-${local.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "unknown"}`;
}

const SITE = "https://www.anchorp.com";

/** The post's link, tagged for this rep and this platform. Null when the post
 *  has no link. */
export function taggedLink(linkPath: string, email: string, platform: SocialPlatform): string | null {
  const path = linkPath.trim();
  if (!path) return null;
  const url = new URL(path.startsWith("/") ? path : `/${path}`, SITE);
  url.searchParams.set("utm_source", platform);
  url.searchParams.set("utm_medium", "social");
  url.searchParams.set("utm_campaign", repTag(email));
  return url.toString();
}

/** The whole post as it is shared: caption, tagged link, hashtags — each
 *  trimmed, empty ones dropped, a blank line between them. */
export function postText(caption: string, link: string | null, hashtags: string): string {
  return [caption.trim(), (link ?? "").trim(), hashtags.trim()].filter(Boolean).join("\n\n");
}

/** Where a rep writes the post on a computer. LinkedIn's takes the words (an
 *  unofficial feature, so they are always copied as well); Facebook's share
 *  page takes only a link, and with none it is just Facebook. */
export function composeUrl(platform: SocialPlatform, text: string, link: string | null): string {
  if (platform === "linkedin") {
    return `https://www.linkedin.com/feed/?shareActive=true${text ? `&text=${encodeURIComponent(text)}` : ""}`;
  }
  return link ? `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(link)}` : "https://www.facebook.com/";
}

/* DATES. The company runs on Texas time. */

const ZONE = "America/Chicago";

/** Today where the company is, YYYY-MM-DD. */
export function todayInTexas(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** This month where the company is, YYYY-MM-01. */
export function currentMonth(now = new Date()): string {
  return `${todayInTexas(now).slice(0, 7)}-01`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Dec 1 – 31" — the year added when it is not this one. */
export function monthRange(month: string, thisYear?: number): string {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${MONTHS[m - 1]} 1 – ${last}${thisYear && y !== thisYear ? `, ${y}` : ""}`;
}

/* WHAT THE API HANDS THE PAGE. */

export type SocialMedia = {
  id: string;
  kind: "image" | "video";
  filename: string;
  bytes: number | null;
  /** Signed, for showing it (a video's is only loaded when played). */
  url: string | null;
  /** Signed, downloads under `filename`. */
  downloadUrl: string | null;
  /** Videos: a still frame, so a card need not load the video. */
  posterUrl: string | null;
};

export type SocialPost = {
  id: string;
  title: string;
  caption: string;
  hashtags: string;
  /** Where the post links (a path on anchorp.com), or "" for none. */
  link: string;
  itemId: string | null;
  somMonth: string | null;
  featuredItemId: string | null;
  /** The product, solution, or solution-of-the-month group it is about. */
  itemName: string | null;
  category: string;
  platforms: SocialPlatform[];
  postFrom: string | null;
  postUntil: string | null;
  /** A solution-of-the-month post whose item or month is live right now. */
  featuredNow: boolean;
  /** Its months on the schedule (YYYY-MM-01), this one on. */
  scheduledMonths: string[];
  solutionOfMonth: boolean;
  createdAt: string;
  media: SocialMedia[];
};

export type SocialRecord = {
  /** "posted" rows this year — what counts toward the rep's goal. */
  postedThisYear: number;
  /** `${postId}|${platform}` for each post they ever marked as posted. Those
   *  are locked: a rep posts a post once per platform. */
  posted: string[];
  visitsThisYear: number;
};

export type SocialLibraryResponse = {
  email: string;
  today: string;
  posts: SocialPost[];
  record: SocialRecord;
};
