import { redirect } from "next/navigation";

/* The calendar is part of the Mobile Showcase page now. This address stays so
 * links and notifications already sent (…/showcase-calendar?tab=requests) land
 * in the right place. */
export default async function ShowcaseCalendarRedirect({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) if (typeof v === "string") q.set(k, v);
  redirect(`/dashboard/showcase${q.size ? `?${q}` : ""}`);
}
