"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AppNavbar } from "@/app/components/ui/AppNavbar";
import { ToolLoader } from "@/app/components/visuals/FeatureGraphic";
import ShowcaseCalendar from "@/app/components/showcase/calendar/ShowcaseCalendar";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { useEffectiveRole } from "@/lib/role/viewAs";
import { useTranslation } from "@/lib/i18n/useTranslation";

export const dynamic = "force-dynamic";

/* The mobile showcase calendar. Every internal user (admin or anchor_rep) can
 * open it; external reps are sent back to the dashboard. Whether the viewer can
 * EDIT is the API's call: Showcase Stop assignees and admins. */
export default function ShowcaseCalendarPage() {
  const router = useRouter();
  const supabase = useMemo(() => supabaseBrowser(), []);
  const { t } = useTranslation();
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

  return (
    <main className="ds-page">
      <AppNavbar
        title="Showcase Calendar"
        subtitle="Where the mobile showcase truck is booked"
        menuItems={[{ label: t("dashboard"), href: "/dashboard" }]}
      />
      <div className="mx-auto max-w-4xl px-4 py-6 sm:px-5">
        {!loaded || !allowed ? (
          <ToolLoader feature="notable" label={t("loading")} />
        ) : (
          <Suspense fallback={<ToolLoader feature="notable" label={t("loading")} />}>
            <ShowcaseCalendar />
          </Suspense>
        )}
      </div>
    </main>
  );
}
