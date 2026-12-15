import { NextResponse } from "next/server";
import { NotSetUpError, listPosts, myRecord, requireInternalStaff } from "@/lib/social/server";
import { todayInTexas, type SocialLibraryResponse } from "@/lib/social/shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/social/posts — the Social Library as a rep sees it, plus the rep's
// own year. Internal Anchor staff only. Read-only: posts are edited on
// anchorp.com (Admin -> Social library).
export async function GET() {
  const auth = await requireInternalStaff();
  if ("status" in auth) {
    return NextResponse.json({ error: auth.status === 401 ? "Unauthorized" : "Forbidden" }, { status: auth.status });
  }
  const { email } = auth.user;
  try {
    const [posts, record] = await Promise.all([listPosts(), myRecord(email)]);
    const body: SocialLibraryResponse = { email, today: todayInTexas(), posts, record };
    // Signed links inside; never cache this anywhere shared.
    return NextResponse.json(body, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    if (err instanceof NotSetUpError) {
      return NextResponse.json({ error: "not_set_up" }, { status: 503 });
    }
    console.error("[social-posts]", err);
    return NextResponse.json({ error: "Could not load the library." }, { status: 500 });
  }
}
