// src/app/assets/page.tsx
"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/browser";
import AssetsBrowser from "../components/assets/AssetsBrowser";
import { ShareCartButton } from "@/app/components/assets/ShareCart";
import { Card } from "@/app/components/ui/Card";
import { AppNavbar } from "@/app/components/ui/AppNavbar";
import { useTranslation } from "@/lib/i18n/useTranslation";
import { useSiteLive } from "@/lib/flags/useSiteLive";

export const dynamic = "force-dynamic";

export default function AssetsPage() {
  const router = useRouter();
  const supabase = useMemo(() => supabaseBrowser(), []);

  const [ready, setReady] = useState(false);

  useEffect(() => {
    let alive = true;

    (async () => {
      const { data } = await supabase.auth.getUser();
      if (!alive) return;

      if (!data.user) {
        router.replace("/");
        return;
      }

      setReady(true);
    })();

    return () => {
      alive = false;
    };
  }, [router, supabase]);

  const { t } = useTranslation();
  const { live: siteLive } = useSiteLive();
  return (
    <main className="ds-page">
      <AppNavbar
        title={t("assetManagement")}
        subtitle={t("tackleBoxSubtitle")}
        menuItems={[{ label: t("dashboard"), href: "/dashboard" }]}
      />

      <div className="mx-auto max-w-5xl px-5 py-6">
        <Card data-tutorial="assets-intro" className="mb-4 p-6">
          <div className="ds-caption">{t("assetLibrary")}</div>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight">{t("assetLibrary")}</h1>
          <p className="mt-1 text-sm text-[var(--anchor-gray)]">{t("browseSolutionsAnchors")}</p>
          {/* Flat, searchable index over the same shared library the Anchor
              Internal Portal's Documents view lists. Hidden until "Site live". */}
          {siteLive && (
            <Link
              href="/assets/documents"
              className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--anchor-green)] transition-opacity hover:opacity-80"
            >
              Search all documents
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <polyline points="9 6 15 12 9 18" />
              </svg>
            </Link>
          )}
        </Card>

        {!ready ? (
          <Card className="p-5 text-sm text-black/60">{t("loading")}</Card>
        ) : (
          <AssetsBrowser />
        )}
      </div>
      {/* The share cart follows reps from tackle box to tackle box. */}
      <ShareCartButton />
    </main>
  );
}
