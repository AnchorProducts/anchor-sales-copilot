// GET /s/<code>/<n>/<Readable-Name.pdf>  — one file from a share link.
//
// n is 1-based. The last segment is only there so the address (and anything
// the browser saves) reads as the document's name; the stored name is what is
// served. ?download=1 makes it an attachment instead of opening inline.

import { NextResponse } from "next/server";
import { fileStillExists, getShareLink, recordShareOpen, streamStoredFile } from "@/lib/library/shareLinks";
import { isVideoPath } from "@/lib/library/docNames";
import { signStorageUrl } from "@/lib/storage/signedLinks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  ctx: { params: Promise<{ code: string; n: string }> },
) {
  const { code, n } = await ctx.params;
  const link = await getShareLink(code);
  const idx = Number(n) - 1;
  const item = link && Number.isInteger(idx) ? link.items[idx] : null;
  if (!link || !item) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const download = new URL(req.url).searchParams.get("download") === "1";
  // Opening the file straight from the link (one-document shares) counts as an open.
  if (link.items.length === 1 && !download) recordShareOpen(link.code);

  // A video plays straight from storage: phones fetch video in byte ranges,
  // which storage answers and a streamed pass-through would not. Downloads
  // still come through here so they save under the readable name.
  if (!download && isVideoPath(item.path) && (await fileStillExists(item.path))) {
    const signed = await signStorageUrl("knowledge", item.path);
    if (signed) return NextResponse.redirect(signed, { status: 302, headers: { "Cache-Control": "no-store" } });
  }

  const res = await streamStoredFile(item.path, item.name, download ? "attachment" : "inline", {
    // A replaced file keeps its path, so don't let anyone hold it long.
    "Cache-Control": "public, max-age=0, s-maxage=300",
  });
  if (res) return res;
  // The file was deleted after the link went out: send them to the link's page,
  // which says so and points them back to their rep.
  return NextResponse.redirect(new URL(`/s/${link.code}`, req.url), { status: 302, headers: { "Cache-Control": "no-store" } });
}
