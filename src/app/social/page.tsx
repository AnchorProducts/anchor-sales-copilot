"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AppNavbar } from "@/app/components/ui/AppNavbar";
import { Surface } from "@/app/components/ui/kit";
import SocialLibrary from "@/app/components/social/SocialLibrary";
import type { SocialLibraryResponse } from "@/lib/social/shared";

export const dynamic = "force-dynamic";

// /social — Anchor's ready-made social posts, for internal sales to post on
// their own LinkedIn or Facebook. Marketing manages the posts on anchorp.com
// (Admin -> Social library); this page only reads them. Who may see it is
// decided by /api/social/posts (internal Anchor staff only).

type State =
  | { kind: "loading" }
  | { kind: "ready"; data: SocialLibraryResponse }
  | { kind: "forbidden" }
  | { kind: "notSetUp" }
  | { kind: "error" };

export default function SocialPage() {
  const router = useRouter();
  const [state, setState] = useState<State>({ kind: "loading" });

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch("/api/social/posts", { cache: "no-store" });
        if (!alive) return;
        if (res.status === 401) {
          router.replace("/?next=/social");
          return;
        }
        if (res.status === 403) return setState({ kind: "forbidden" });
        if (res.status === 503) return setState({ kind: "notSetUp" });
        if (!res.ok) return setState({ kind: "error" });
        const data = (await res.json()) as SocialLibraryResponse;
        if (alive) setState({ kind: "ready", data });
      } catch {
        if (alive) setState({ kind: "error" });
      }
    })();
    return () => {
      alive = false;
    };
  }, [router]);

  return (
    <main className="ds-page">
      <AppNavbar title="Social Library" subtitle="Ready-made posts for LinkedIn & Facebook" menuItems={[{ label: "Dashboard", href: "/dashboard" }]} />

      <div className="mx-auto max-w-6xl px-5 py-6">
        <header className="mb-5">
          <h1 className="text-[34px] font-bold leading-tight tracking-[-0.035em] text-black">Social Library</h1>
          <p className="mt-1 max-w-[680px] text-[15px] leading-snug text-[var(--anchor-gray)]">
            Ready-made posts from marketing for your own LinkedIn and Facebook.
          </p>
        </header>

        {state.kind === "loading" && (
          <div className="flex items-center justify-center py-20" aria-live="polite">
            <span className="h-6 w-6 animate-spin rounded-full border-2 border-[var(--mo-fill-strong)] border-t-[var(--anchor-green)]" />
            <span className="sr-only">Loading</span>
          </div>
        )}
        {state.kind === "forbidden" && (
          <Surface className="px-6 py-12 text-center text-[14px] text-[var(--anchor-gray)]">
            The Social Library is for Anchor&rsquo;s internal team.
          </Surface>
        )}
        {state.kind === "notSetUp" && (
          <Surface className="px-6 py-12 text-center text-[14px] text-[var(--anchor-gray)]">
            The library isn&rsquo;t set up yet. Check back soon.
          </Surface>
        )}
        {state.kind === "error" && (
          <Surface className="px-6 py-12 text-center text-[14px] text-[var(--anchor-gray)]">
            Couldn&rsquo;t load the library. Pull to refresh or try again in a moment.
          </Surface>
        )}
        {state.kind === "ready" && <SocialLibrary data={state.data} />}
      </div>
    </main>
  );
}
