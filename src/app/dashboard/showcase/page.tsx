"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import ShowcasePhotos from "@/app/components/showcase/ShowcasePhotos";
import ShowcaseCalendar from "@/app/components/showcase/calendar/ShowcaseCalendar";
import { ToolLoader } from "@/app/components/visuals/FeatureGraphic";
import { AppNavbar } from "@/app/components/ui/AppNavbar";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { useEffectiveRole } from "@/lib/role/viewAs";
import { useToolAccess } from "@/lib/role/useToolAccess";
import { useTranslation } from "@/lib/i18n/useTranslation";

export const dynamic = "force-dynamic";

/* ============================================================================
 * The mobile showcase: one page, two halves.
 *
 *   Calendar — where the truck is booked. Every internal user can open it
 *              (view-only, plus "Request the showcase"); Showcase Stop
 *              assignees and admins edit it. The API decides who edits.
 *   Stops    — filing stops and photos from the road for anchorp.com. Only for
 *              the people on the Showcase Stop list; the API routes enforce it.
 *
 * Internal users who aren't on the list mostly see the calendar on their
 * dashboard; this page is where that card leads.
 * ==========================================================================*/

export default function ShowcasePage() {
  return (
    <Suspense fallback={null}>
      <ShowcaseInner />
    </Suspense>
  );
}

function ShowcaseInner() {
  const router = useRouter();
  const supabase = useMemo(() => supabaseBrowser(), []);
  const { t } = useTranslation();
  const { grants, ready: grantsReady } = useToolAccess();

  const [actualRole, setActualRole] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      const { data } = await supabase.auth.getUser();
      if (!alive) return;
      if (!data.user) {
        router.replace("/");
        return;
      }
      const { data: prof } = await supabase.from("profiles").select("role").eq("id", data.user.id).maybeSingle();
      if (!alive) return;
      setActualRole(String((prof as { role?: string } | null)?.role || ""));
      setLoaded(true);
    })();
    return () => {
      alive = false;
    };
  }, [router, supabase]);

  const effectiveRole = useEffectiveRole(actualRole);
  const allowed = effectiveRole === "admin" || effectiveRole === "anchor_rep";

  useEffect(() => {
    if (loaded && !allowed) router.replace("/dashboard");
  }, [loaded, allowed, router]);

  const onList = grants.has("showcase");

  return (
    <main className="ds-page">
      <AppNavbar
        title="Mobile Showcase"
        subtitle={onList ? "Calendar, requests and photos from the road" : "Where the showcase truck is booked"}
        menuItems={[{ label: t("dashboard"), href: "/dashboard" }]}
      />

      <div className="mx-auto max-w-4xl px-4 py-6 sm:px-5">
        {!loaded || !allowed || !grantsReady ? (
          <ToolLoader feature="notable" label={t("loading")} />
        ) : (
          <ShowcaseCalendar photos={onList ? <ShowcasePhotos /> : undefined} />
        )}
      </div>
    </main>
  );
}
