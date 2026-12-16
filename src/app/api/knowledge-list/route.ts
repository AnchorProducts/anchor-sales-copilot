// src/app/api/knowledge-list/route.ts
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type StorageItem = {
  name: string;
  id?: string | null;
  metadata?: any | null;
  updated_at?: string | null;
  created_at?: string | null;
};

const PAGE_SIZE = 1000;

function cleanPrefix(p: string) {
  return String(p || "").trim().replace(/^\/+|\/+$/g, "");
}

function isInternalPath(path: string) {
  const p = String(path || "").toLowerCase();
  return (
    p.includes("/internal/") ||
    p.startsWith("internal/") ||
    p.startsWith("accessories-fastners/") ||
    p.includes("/pricebook/") ||
    p.includes("/test/") ||
    p.includes("/test-reports/")
  );
}

async function listRecursive(bucket: string, prefix: string) {
  const root = cleanPrefix(prefix);
  const dates: Record<string, string> = {};
  // Content hash per file, so callers can spot the same sheet saved in
  // several folders (the U-anchor membrane variants share most documents).
  const etags: Record<string, string> = {};
  if (!root) return { paths: [] as string[], dates, etags };

  const out: string[] = [];
  const queue: string[] = [root];
  const seen = new Set<string>();

  while (queue.length) {
    const dir = queue.shift()!;
    if (seen.has(dir)) continue;
    seen.add(dir);

    let offset = 0;

    for (;;) {
      const { data, error } = await supabaseAdmin.storage.from(bucket).list(dir, {
        limit: PAGE_SIZE,
        offset,
        sortBy: { column: "name", order: "asc" },
      });

      // Folder doesn't exist / not listable → stop this branch
      if (error) break;

      const items = (data || []) as StorageItem[];
      if (items.length === 0) break;

      for (const item of items) {
        const name = String(item?.name || "").trim();
        if (!name) continue;

        const hasExt = name.includes(".");
        const isFolder = item.id === null || (!hasExt && item.metadata == null);
        const fullPath = dir ? `${dir}/${name}` : name;

        if (isFolder) queue.push(fullPath);
        else {
          out.push(fullPath);
          // Last time the file was written (a Replace bumps it).
          const when = item.updated_at || item.created_at;
          if (when) dates[fullPath] = when;
          const etag = String(item.metadata?.eTag || "").replace(/"/g, "");
          if (etag) etags[fullPath] = etag;
        }
      }

      if (items.length < PAGE_SIZE) break;
      offset += PAGE_SIZE;
    }
  }

  return { paths: Array.from(new Set(out)).sort(), dates, etags };
}

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const prefixRaw = (url.searchParams.get("prefix") || "").trim();
    const prefix = cleanPrefix(prefixRaw);

    if (!prefix) return NextResponse.json({ paths: [] }, { status: 200 });

    // ✅ Always list using admin (works on mobile even without cookies)
    const { paths, dates, etags } = await listRecursive("knowledge", prefix);

    // ✅ IMPORTANT: if you want this endpoint to be public, filter internal here
    const publicOnly = paths.filter((p) => !isInternalPath(p));
    const publicDates: Record<string, string> = {};
    const publicEtags: Record<string, string> = {};
    for (const p of publicOnly) {
      if (dates[p]) publicDates[p] = dates[p];
      if (etags[p]) publicEtags[p] = etags[p];
    }

    return NextResponse.json({ paths: publicOnly, dates: publicDates, etags: publicEtags }, { status: 200 });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || String(e) }, { status: 500 });
  }
}
