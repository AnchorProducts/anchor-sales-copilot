import { NextResponse } from "next/server";
import { logShare, requireInternalStaff, unmarkPosted } from "@/lib/social/server";
import { SHARE_ACTIONS, isPlatform, type ShareAction } from "@/lib/social/shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/social/share — what a rep just did with a library post.
//
//   { postId, action, platform?, undo? }
//
// Same body and same rows as the website's /api/social/share, so marketing's
// leaderboard on anchorp.com counts App activity too. "posted" is the rep
// saying they shared it (what counts toward their goal); `undo: true` takes
// that back. A post is posted once per platform: a second "posted" is a no-op
// (`already: true`). The person is always the signed-in one, never the body's.

const UUID = /^[0-9a-f-]{36}$/i;

export async function POST(req: Request) {
  const auth = await requireInternalStaff();
  if ("status" in auth) {
    return NextResponse.json({ error: auth.status === 401 ? "Unauthorized" : "Forbidden" }, { status: auth.status });
  }
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const postId = String(body?.postId ?? "");
  const action = body?.action as ShareAction;
  const platform = isPlatform(body?.platform) ? body.platform : null;
  if (!UUID.test(postId) || !SHARE_ACTIONS.includes(action)) {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }
  try {
    if (action === "posted" && body?.undo === true) {
      await unmarkPosted({ postId, email: auth.user.email, platform });
    } else {
      const { already } = await logShare({ postId, userId: auth.user.userId, email: auth.user.email, action, platform });
      if (already) return NextResponse.json({ ok: true, already: true });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[social-share]", err);
    return NextResponse.json({ error: "Could not record that." }, { status: 500 });
  }
}
