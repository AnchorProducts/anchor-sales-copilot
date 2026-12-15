// The Social Library, server side. NEVER import this from a client component:
// it uses the service role.
//
// The website (anchorp-website) owns these tables and is where marketing
// edits posts. All three social_library_* tables have RLS on with no policies,
// so only the service role reads them — here, behind requireInternalStaff().
// This app never writes a post or a media row. Its only writes are inserts and
// deletes in social_library_share for the signed-in rep, made exactly as the
// website's logShare / unmarkPosted make them, so the website's leaderboard
// counts App activity too.
//
// Mirrors the website's src/lib/socialLibrary.ts (listPosts, monthGroups,
// myRecord). Keep the link rule and the solution-of-the-month rules in step
// with it.

import { supabaseRoute } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import {
  SOCIAL_BUCKET,
  currentMonth,
  isPlatform,
  repTag,
  todayInTexas,
  type ShareAction,
  type SocialPlatform,
  type SocialPost,
  type SocialRecord,
} from "@/lib/social/shared";

const LINK_HOURS = 6;

/* ---- who may use it ------------------------------------------------------ */

export type SocialUser = { userId: string; email: string };

/** The signed-in user, if they are internal Anchor staff: their real
 *  profiles.role is anchor_rep or admin. ("View as" is a browser-only preview
 *  and never reaches here.) Outside reps get 403. */
export async function requireInternalStaff(): Promise<{ user: SocialUser } | { status: 401 | 403 }> {
  const supabase = await supabaseRoute();
  const { data: auth, error } = await supabase.auth.getUser();
  if (error || !auth?.user) return { status: 401 };
  const { data: profile } = await supabaseAdmin
    .from("profiles")
    .select("role,email")
    .eq("id", auth.user.id)
    .maybeSingle();
  const role = String((profile as { role?: string } | null)?.role || "");
  if (role !== "anchor_rep" && role !== "admin") return { status: 403 };
  const email = String(auth.user.email || (profile as { email?: string } | null)?.email || "")
    .trim()
    .toLowerCase();
  if (!email) return { status: 403 };
  return { user: { userId: auth.user.id, email } };
}

/* ---- what the website hides ------------------------------------------------
 * Copied from the website's src/lib/catalog/hidden.ts. Keep in step with it.
 * Hidden items are left out of the product filter, of search by product name
 * and of the solution-of-the-month group names. A post about one stays in the
 * library and keeps the link the website gives it (/solutions/weather-station
 * redirects to Elevated Tower Securement). */

const HIDDEN_GROUPS: Record<"product" | "solution", string[]> = {
  product: ["four-bolt"],
  solution: [],
};
const HIDDEN_ITEMS: Record<"product" | "solution", string[]> = {
  product: [],
  solution: ["weather-station"],
};

/* ---- the catalog ---------------------------------------------------------- */

type CatalogKind = "product" | "solution";
type ItemRow = { id: string; slug: string; name: string; featured: boolean | null; group_id: string; position: number | null };
type GroupRow = { id: string; kind: string; slug: string };

const itemHref = (kind: CatalogKind, slug: string) => (kind === "product" ? `/products/${slug}` : `/solutions/${slug}`);

type ItemInfo = { name: string; href: string; featured: boolean; hidden: boolean };

type MonthGroup = { month: string; names: string[]; href: string };

/** Every catalog item, the schedule's months per item (this month on), and
 *  the solution-of-the-month groups by month (from a year back). One set of
 *  reads for all three. */
async function catalog() {
  const now = currentMonth();
  const [y, m] = now.split("-").map(Number);
  const yearAgo = new Date(Date.UTC(y - 1, m - 1, 1)).toISOString().slice(0, 10);
  const [{ data: items }, { data: groups }, { data: schedule }, { data: sections }] = await Promise.all([
    supabaseAdmin.from("site_catalog_item").select("id,slug,name,featured,group_id,position"),
    supabaseAdmin.from("site_catalog_group").select("id,kind,slug"),
    supabaseAdmin.from("site_featured_schedule").select("month,item_id").gte("month", yearAgo).order("month"),
    supabaseAdmin.from("site_section").select("page_id,content").eq("type", "pickedItems").eq("enabled", true),
  ]);

  const groupOf = new Map(((groups ?? []) as GroupRow[]).map((g) => [String(g.id), g]));
  const itemRows = (items ?? []) as ItemRow[];
  const byId = new Map(itemRows.map((i) => [String(i.id), i]));

  const info = new Map<string, ItemInfo>();
  for (const i of itemRows) {
    const g = groupOf.get(String(i.group_id));
    const kind = g?.kind;
    if (kind !== "product" && kind !== "solution") continue;
    info.set(String(i.id), {
      name: String(i.name),
      href: itemHref(kind, String(i.slug)),
      featured: i.featured === true,
      hidden: HIDDEN_GROUPS[kind].includes(String(g!.slug)) || HIDDEN_ITEMS[kind].includes(String(i.slug)),
    });
  }

  /* Each item's months on the schedule, this month on. */
  const scheduleRows = ((schedule ?? []) as { month: string; item_id: string }[]).map((r) => ({
    month: String(r.month).slice(0, 10),
    itemId: String(r.item_id),
  }));
  const months = new Map<string, string[]>();
  for (const r of scheduleRows) {
    if (r.month < now) continue;
    months.set(r.itemId, [...(months.get(r.itemId) ?? []), r.month]);
  }

  /* THE GROUPS: each scheduled month is the set of items featured that month.
     The current month is always offered — from what is featured now when
     nothing was scheduled for it. */
  const byMonth = new Map<string, string[]>();
  for (const r of scheduleRows) byMonth.set(r.month, [...(byMonth.get(r.month) ?? []), r.itemId]);
  if (!byMonth.has(now)) {
    const featured = itemRows.filter((i) => i.featured).map((i) => String(i.id));
    if (featured.length) byMonth.set(now, featured);
  }

  /* Published pages that gather items, keyed by the sorted set of slugs. */
  const sectionRows = (sections ?? []) as { page_id: string; content: { items?: { item?: string }[] } | null }[];
  const pageIds = [...new Set(sectionRows.map((s) => String(s.page_id)))];
  const { data: pages } = pageIds.length
    ? await supabaseAdmin.from("site_page").select("id,path,status").in("id", pageIds).eq("status", "published")
    : { data: [] as { id: string; path: string }[] };
  const pageFor = new Map<string, string>();
  for (const pg of (pages ?? []) as { id: string; path: string }[]) {
    const slugs = sectionRows
      .filter((s) => String(s.page_id) === String(pg.id))
      .flatMap((s) => (s.content?.items ?? []).map((r) => String(r.item ?? "")))
      .filter(Boolean);
    pageFor.set([...new Set(slugs)].sort().join("|"), String(pg.path));
  }

  const monthGroups = new Map<string, MonthGroup>();
  for (const [month, ids] of byMonth) {
    const rows = ids
      .map((id) => byId.get(id))
      .filter((i): i is ItemRow => Boolean(i))
      .sort((a, b) => Number(a.position) - Number(b.position));
    const first = rows[0];
    const kind = first ? groupOf.get(String(first.group_id))?.kind : null;
    const own = first && (kind === "product" || kind === "solution") ? itemHref(kind, String(first.slug)) : "";
    const shared = pageFor.get(rows.map((i) => String(i.slug)).sort().join("|"));
    monthGroups.set(month, {
      month,
      // The link is the website's, hidden items and all; only the names drop them.
      names: rows.filter((i) => !info.get(String(i.id))?.hidden).map((i) => String(i.name)),
      href: rows.length > 1 && shared ? shared : own,
    });
  }

  return { info, months, monthGroups, now };
}

/* ---- the posts ------------------------------------------------------------ */

type MediaRow = {
  id: string;
  storage_path: string;
  kind: "image" | "video";
  filename: string;
  bytes: number | null;
  position: number;
  poster_path?: string | null;
};

type PostRow = {
  id: string;
  title: string;
  caption: string | null;
  hashtags: string | null;
  link_path: string | null;
  category: string;
  platforms: string[] | null;
  status: string;
  post_from: string | null;
  post_until: string | null;
  item_id?: string | null;
  featured_item_id?: string | null;
  som_month?: string | null;
  publish_on?: string | null;
  created_at: string;
  social_library_media?: MediaRow[];
};

const POST_BASE = "id,title,caption,hashtags,link_path,category,platforms,status,post_from,post_until,created_at";
const MEDIA_BASE = "id,storage_path,kind,filename,bytes,position";

/* Columns the website added in later SQL scripts. Until each is run in
   Supabase the library still loads, just without it — as on the website.
   (On 12/15/2026 publish_on and poster_path were not there yet.) */
const OPTIONAL_COLUMNS = ["featured_item_id", "item_id", "som_month", "publish_on", "poster_path"] as const;
type OptionalColumn = (typeof OPTIONAL_COLUMNS)[number];

const missingColumn = (msg: string): OptionalColumn | null =>
  /publish_on/i.test(msg)
    ? "publish_on"
    : /poster_path/i.test(msg)
      ? "poster_path"
      : /featured_item_id/i.test(msg)
        ? "featured_item_id"
        : /som_month/i.test(msg)
          ? "som_month"
          : /(^|[^_])item_id/i.test(msg)
            ? "item_id"
            : null;

/** Thrown when the tables are not there at all. */
export class NotSetUpError extends Error {}
const notSetUp = (msg: string) => /relation .* does not exist|could not find the table|schema cache/i.test(msg);

/**
 * The posts reps see, newest first: status 'published', plus any post whose
 * publish-on day has come (Texas time). The website flips those to published
 * itself; this app only reads, so it shows them as the website is about to.
 */
export async function listPosts(): Promise<SocialPost[]> {
  const today = todayInTexas();
  let present: OptionalColumn[] = [...OPTIONAL_COLUMNS];
  const query = () => {
    const cols = [
      ...present.filter((c) => c !== "poster_path"),
      POST_BASE,
      `social_library_media(${MEDIA_BASE}${present.includes("poster_path") ? ",poster_path" : ""})`,
    ].join(",");
    let q = supabaseAdmin.from("social_library_post").select(cols).order("created_at", { ascending: false });
    q = present.includes("publish_on")
      ? q.or(`status.eq.published,publish_on.lte.${today}`)
      : q.eq("status", "published");
    return q;
  };

  const [first, cat] = await Promise.all([query(), catalog()]);
  let { data, error } = first;
  for (let missing = error && missingColumn(error.message); missing; missing = error && missingColumn(error.message)) {
    if (!present.includes(missing)) break;
    present = present.filter((c) => c !== missing);
    ({ data, error } = await query());
  }
  if (error) {
    if (notSetUp(error.message)) throw new NotSetUpError(error.message);
    throw new Error(error.message);
  }
  const rows = (data ?? []) as unknown as PostRow[];
  const { info, months, monthGroups, now } = cat;

  /* Signed links: every view link in one call; a download link must name its
     file, so those are one call each, in parallel. */
  const media = rows.flatMap((r) => r.social_library_media ?? []);
  const view = new Map<string, string>();
  const download = new Map<string, string>();
  if (media.length) {
    const bucket = supabaseAdmin.storage.from(SOCIAL_BUCKET);
    const paths = [...media.map((m) => m.storage_path), ...media.flatMap((m) => (m.poster_path ? [m.poster_path] : []))];
    const { data: signed } = await bucket.createSignedUrls(paths, LINK_HOURS * 3600);
    for (const s of signed ?? []) if (s.path && s.signedUrl) view.set(s.path, s.signedUrl);
    await Promise.all(
      media.map(async (m) => {
        const { data: d } = await bucket.createSignedUrl(m.storage_path, LINK_HOURS * 3600, {
          download: m.filename || true,
        });
        if (d?.signedUrl) download.set(m.storage_path, d.signedUrl);
      })
    );
  }

  return rows.map((r) => {
    const itemId = r.item_id ?? null;
    const somMonth = itemId ? null : (r.som_month ?? null);
    const featuredItemId = r.featured_item_id ?? null;
    const item = itemId ? info.get(itemId) : undefined;
    const group = somMonth ? monthGroups.get(somMonth) : undefined;
    return {
      id: r.id,
      title: r.title,
      caption: r.caption ?? "",
      hashtags: r.hashtags ?? "",
      link: (r.link_path || (itemId ? item?.href : somMonth ? group?.href : "") || "").trim(),
      itemId,
      somMonth,
      featuredItemId,
      itemName: itemId
        ? item && !item.hidden
          ? item.name
          : null
        : group && group.names.length
          ? group.names.join(" + ")
          : null,
      category: r.category,
      platforms: (r.platforms ?? []).filter(isPlatform),
      postFrom: r.post_from,
      postUntil: r.post_until,
      featuredNow: featuredItemId ? Boolean(info.get(featuredItemId)?.featured) : Boolean(!itemId && r.som_month === now),
      scheduledMonths: featuredItemId
        ? (months.get(featuredItemId) ?? [])
        : !itemId && r.som_month && r.som_month >= now
          ? [r.som_month]
          : [],
      solutionOfMonth: Boolean(featuredItemId || (!itemId && r.som_month)),
      createdAt: r.created_at,
      media: [...(r.social_library_media ?? [])]
        .sort((a, b) => a.position - b.position)
        .map((m) => ({
          id: m.id,
          kind: m.kind,
          filename: m.filename,
          bytes: m.bytes,
          url: view.get(m.storage_path) ?? null,
          downloadUrl: download.get(m.storage_path) ?? null,
          posterUrl: m.poster_path ? (view.get(m.poster_path) ?? null) : null,
        })),
    };
  });
}

/* ---- what reps do with posts ---------------------------------------------- */

const yearStart = () => `${new Date().getUTCFullYear()}-01-01T00:00:00Z`;

/** One rep's record: every post they ever said they posted (a post is posted
 *  once per platform, so this is what locks it), how many of those were this
 *  year, and the visits their tagged links brought this year (bots left out). */
export async function myRecord(email: string): Promise<SocialRecord> {
  const since = yearStart();
  const [{ data: posted }, { count: visits }] = await Promise.all([
    supabaseAdmin
      .from("social_library_share")
      .select("post_id,platform,created_at")
      .eq("email", email.toLowerCase())
      .eq("action", "posted"),
    supabaseAdmin
      .from("web_pageview")
      .select("id", { count: "exact", head: true })
      .eq("utm_campaign", repTag(email))
      .is("bot", null)
      .gte("created_at", since),
  ]);
  const rows = (posted ?? []) as { post_id: string; platform: SocialPlatform | null; created_at: string }[];
  const sinceMs = Date.parse(since);
  return {
    postedThisYear: rows.filter((r) => Date.parse(r.created_at) >= sinceMs).length,
    posted: [...new Set(rows.map((r) => `${r.post_id}|${r.platform ?? ""}`))],
    visitsThisYear: visits ?? 0,
  };
}

export async function logShare(opts: {
  postId: string;
  userId: string;
  email: string;
  action: ShareAction;
  platform: SocialPlatform | null;
}): Promise<{ already: boolean }> {
  // A rep posts a post once per platform: one more 'posted' row would put the
  // same post on their page twice and count it twice.
  if (opts.action === "posted") {
    let q = supabaseAdmin
      .from("social_library_share")
      .select("id", { count: "exact", head: true })
      .eq("post_id", opts.postId)
      .eq("email", opts.email.toLowerCase())
      .eq("action", "posted");
    q = opts.platform ? q.eq("platform", opts.platform) : q.is("platform", null);
    const { count, error } = await q;
    if (error) throw new Error(error.message);
    if ((count ?? 0) > 0) return { already: true };
  }
  const { error } = await supabaseAdmin.from("social_library_share").insert({
    post_id: opts.postId,
    user_id: opts.userId,
    email: opts.email.toLowerCase(),
    action: opts.action,
    platform: opts.platform,
  });
  if (error) throw new Error(error.message);
  return { already: false };
}

/** Undo "I posted this": this rep's 'posted' rows for the post and platform. */
export async function unmarkPosted(opts: { postId: string; email: string; platform: SocialPlatform | null }) {
  let q = supabaseAdmin
    .from("social_library_share")
    .delete()
    .eq("post_id", opts.postId)
    .eq("email", opts.email.toLowerCase())
    .eq("action", "posted");
  q = opts.platform ? q.eq("platform", opts.platform) : q.is("platform", null);
  const { error } = await q;
  if (error) throw new Error(error.message);
}
