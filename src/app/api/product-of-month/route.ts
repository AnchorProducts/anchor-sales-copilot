import { NextResponse } from "next/server";
import { supabaseRoute } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/product-of-month — what anchorp.com features as Solution of the
// Month right now, so the Resource Library's pill can follow it.
//
// The website owns the schedule (Portal → Marketing → Catalog). On each
// month's 1st its cron makes that month's scheduled items the featured set
// (site_catalog_item.featured); a hand tick there changes it too. Reading the
// flag, not the schedule, keeps both in step whichever way it was set.
// site_catalog_item is service-role only, hence this route.

export type SiteFeatured = { slug: string; name: string };

export async function GET() {
  const supabase = await supabaseRoute();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { data, error } = await supabaseAdmin
    .from("site_catalog_item")
    .select("slug,name,position")
    .eq("featured", true)
    .order("position");

  // No table or no column: the website isn't set up here. Say so plainly and
  // let the library fall back to its own setting.
  if (error) return NextResponse.json({ featured: null });

  const featured: SiteFeatured[] = (data ?? []).map((r) => ({ slug: String(r.slug), name: String(r.name) }));
  return NextResponse.json({ featured });
}
