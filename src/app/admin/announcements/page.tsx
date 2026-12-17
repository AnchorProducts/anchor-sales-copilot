"use client";

// Admin: send an announcement to app users by push and/or email, and see what
// was sent before. Server side: /api/admin/announcements.

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { AppNavbar } from "@/app/components/ui/AppNavbar";
import { Card } from "@/app/components/ui/Card";
import { Segmented } from "@/app/components/ui/kit";
import { useTranslation } from "@/lib/i18n/useTranslation";

export const dynamic = "force-dynamic";

type Audience = "everyone" | "internal" | "external";
const AUDIENCE_LABELS: Record<Audience, string> = {
  everyone: "Everyone",
  internal: "Anchor team",
  external: "External reps",
};

type Reach = { people: number; withPush: number; withEmail: number };
type HistoryRow = {
  id: string;
  title: string;
  body: string;
  link_path: string | null;
  audience: Audience;
  via_push: boolean;
  via_email: boolean;
  people: number;
  push_devices: number;
  emails_sent: number;
  created_at: string;
};

// Common in-app destinations, so admins don't need to know paths.
const LINKS: { value: string; label: string }[] = [
  { value: "", label: "No link (opens the dashboard)" },
  { value: "/assets", label: "Resource Library" },
  { value: "/dashboard", label: "Dashboard" },
  { value: "/social", label: "Social Library" },
  { value: "/oem-contacts", label: "OEM Partner Contacts" },
  { value: "/marketing-orders", label: "Marketing Store" },
];

const field =
  "w-full rounded-[10px] border border-black/10 bg-white px-3 py-2 text-[14px] text-black outline-none focus:border-[#047835]";

function Toggle({ on, onChange, label, hint }: { on: boolean; onChange: (v: boolean) => void; label: string; hint: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className="flex w-full items-center justify-between gap-3 rounded-[12px] border border-black/10 bg-white px-3.5 py-2.5 text-left"
    >
      <span className="min-w-0">
        <span className="block text-[14px] font-semibold text-black">{label}</span>
        <span className="block text-[12px] text-black/50">{hint}</span>
      </span>
      <span className={`relative h-[26px] w-[44px] shrink-0 rounded-full transition ${on ? "bg-[#047835]" : "bg-black/15"}`}>
        <span
          className={`absolute top-[3px] h-5 w-5 rounded-full bg-white shadow transition-all ${on ? "left-[21px]" : "left-[3px]"}`}
        />
      </span>
    </button>
  );
}

export default function AdminAnnouncementsPage() {
  const router = useRouter();
  const supabase = useMemo(() => supabaseBrowser(), []);
  const { t } = useTranslation();

  const [ready, setReady] = useState(false);
  const [accessError, setAccessError] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [path, setPath] = useState("/assets");
  const [audience, setAudience] = useState<Audience>("everyone");
  const [push, setPush] = useState(true);
  const [email, setEmail] = useState(false);

  const [reach, setReach] = useState<Reach | null>(null);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [historyReady, setHistoryReady] = useState(true);
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      const { data } = await supabase.auth.getUser();
      if (!alive) return;
      if (!data.user) { router.replace("/"); return; }
      const { data: prof } = await supabase.from("profiles").select("role").eq("id", data.user.id).maybeSingle();
      if (!alive) return;
      if (String((prof as { role?: string } | null)?.role || "") !== "admin") setAccessError("Admin access only.");
      setReady(true);
    })();
    return () => { alive = false; };
  }, [router, supabase]);

  const loadReach = useCallback(async (a: Audience) => {
    const res = await fetch(`/api/admin/announcements?audience=${a}`, { credentials: "include", cache: "no-store" });
    const json = await res.json().catch(() => ({}));
    if (res.ok) {
      setReach(json.reach);
      setHistory(json.history || []);
      setHistoryReady(json.historyReady !== false);
    }
  }, []);

  useEffect(() => {
    if (ready && !accessError) loadReach(audience);
  }, [ready, accessError, audience, loadReach]);

  const canSend = title.trim() && body.trim() && (push || email) && !sending;

  async function send() {
    setSending(true);
    setMsg(null);
    try {
      const res = await fetch("/api/admin/announcements", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, body, path, audience, push, email }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || `HTTP ${res.status}`);
      const r = json.result as { people: number; pushDevices: number; emails: number; emailError?: string };
      const parts = [
        push ? `${r.pushDevices} device${r.pushDevices === 1 ? "" : "s"} by push` : null,
        email ? `${r.emails} email${r.emails === 1 ? "" : "s"}` : null,
      ].filter(Boolean);
      setMsg({
        ok: !r.emailError,
        text: `Sent to ${AUDIENCE_LABELS[audience].toLowerCase()}: ${parts.join(", ")}.${r.emailError ? ` Email problem: ${r.emailError}` : ""}`,
      });
      setTitle("");
      setBody("");
      setConfirming(false);
      loadReach(audience);
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Send failed." });
    } finally {
      setSending(false);
    }
  }

  const reachLine = reach
    ? [
        `${reach.people} ${reach.people === 1 ? "person" : "people"}`,
        push ? `${reach.withPush} with push on` : null,
        email ? `${reach.withEmail} by email` : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : "…";

  return (
    <main className="ds-page">
      <AppNavbar
        title="Announcements"
        subtitle="Send a message to app users"
        menuItems={[
          { label: t("dashboard"), href: "/dashboard" },
          { label: "Admin Console", href: "/admin" },
        ]}
      />

      <div className="ds-container py-6 pb-[calc(3rem+env(safe-area-inset-bottom))] sm:py-10">
        {!ready ? (
          <Card className="p-5 text-sm text-black/60">{t("loading")}</Card>
        ) : accessError ? (
          <Card className="border-[var(--anchor-deep)]/25 bg-[var(--anchor-mint)] p-5 text-sm text-[var(--anchor-deep)]">
            {accessError}
          </Card>
        ) : (
          <div className="mx-auto grid max-w-3xl gap-6">
            <header>
              <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Announcements</h1>
              <p className="mt-1 text-sm text-[var(--anchor-gray)]">
                Tell reps about new sheets, products or changes. Push reaches people who turned notifications
                on (Settings → Notifications); email reaches everyone in the audience.
              </p>
            </header>

            <Card className="grid gap-4 p-5">
              <label className="grid gap-1.5">
                <span className="text-[13px] font-semibold text-black/70">Title</span>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={120}
                  placeholder="New U-Anchor sales sheets"
                  className={field}
                />
              </label>

              <label className="grid gap-1.5">
                <span className="text-[13px] font-semibold text-black/70">Message</span>
                <textarea
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  maxLength={2000}
                  rows={4}
                  placeholder="What changed, and where to find it."
                  className={`${field} resize-y`}
                />
                <span className="text-[11px] text-black/40">
                  Push shows the first line or two; email shows all of it.
                </span>
              </label>

              <label className="grid gap-1.5">
                <span className="text-[13px] font-semibold text-black/70">Opens</span>
                <select value={path} onChange={(e) => setPath(e.target.value)} className={field}>
                  {LINKS.map((l) => (
                    <option key={l.value} value={l.value}>{l.label}</option>
                  ))}
                </select>
              </label>

              <div className="grid gap-1.5">
                <span className="text-[13px] font-semibold text-black/70">Send to</span>
                <div>
                  <Segmented
                    ariaLabel="Audience"
                    value={audience}
                    onChange={(v) => setAudience(v)}
                    options={(Object.keys(AUDIENCE_LABELS) as Audience[]).map((a) => ({ value: a, label: AUDIENCE_LABELS[a] }))}
                  />
                </div>
              </div>

              <div className="grid gap-2 sm:grid-cols-2">
                <Toggle on={push} onChange={setPush} label="Push notification" hint="Phones and computers with notifications on" />
                <Toggle on={email} onChange={setEmail} label="Email" hint="One email to each person" />
              </div>

              {/* Preview */}
              {(title || body) && (
                <div className="rounded-[14px] bg-[var(--mo-fill,#f2f2f7)] p-3">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-black/40">Preview</div>
                  <div className="mt-2 rounded-[12px] bg-white p-3 shadow-sm">
                    <div className="text-[12px] text-black/45">Anchor Co-Pilot</div>
                    <div className="text-[14px] font-semibold text-black">{title || "Title"}</div>
                    <div className="line-clamp-2 text-[13px] text-black/70">{body || "Message"}</div>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-black/5 pt-4">
                <span className="text-[12px] text-black/55">{reachLine}</span>
                {confirming ? (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirming(false)}
                      disabled={sending}
                      className="h-9 rounded-full border border-black/10 bg-white px-4 text-[13px] font-semibold text-black"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={send}
                      disabled={!canSend}
                      className="h-9 rounded-full bg-[#047835] px-4 text-[13px] font-semibold text-white disabled:opacity-50"
                    >
                      {sending ? "Sending…" : `Send to ${reach?.people ?? ""} ${AUDIENCE_LABELS[audience].toLowerCase()}`}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirming(true)}
                    disabled={!canSend}
                    className="h-9 rounded-full bg-[#047835] px-5 text-[13px] font-semibold text-white disabled:opacity-50"
                  >
                    Send…
                  </button>
                )}
              </div>

              {msg && (
                <div
                  className={`rounded-[12px] px-3 py-2 text-[13px] ${
                    msg.ok ? "bg-[#047835]/10 text-[#047835]" : "bg-red-50 text-red-700"
                  }`}
                >
                  {msg.text}
                </div>
              )}
            </Card>

            <section className="grid gap-2">
              <h2 className="text-[13px] font-semibold uppercase tracking-wide text-[var(--anchor-deep)]">Sent</h2>
              {!historyReady ? (
                <Card className="p-4 text-[13px] text-black/55">
                  History appears once the announcements migration (20261216_000001) has been run. Sending works without it.
                </Card>
              ) : history.length === 0 ? (
                <Card className="p-4 text-[13px] text-black/55">Nothing sent yet.</Card>
              ) : (
                history.map((h) => (
                  <Card key={h.id} className="p-4">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div className="text-[14px] font-semibold text-black">{h.title}</div>
                      <div className="text-[12px] text-black/45">
                        {new Date(h.created_at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
                      </div>
                    </div>
                    <div className="mt-1 line-clamp-2 text-[13px] text-black/65">{h.body}</div>
                    <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] font-semibold">
                      <span className="rounded-full bg-black/5 px-2 py-0.5 text-black/60">{AUDIENCE_LABELS[h.audience] || h.audience}</span>
                      {h.via_push && (
                        <span className="rounded-full bg-[#047835]/10 px-2 py-0.5 text-[#047835]">Push · {h.push_devices} devices</span>
                      )}
                      {h.via_email && (
                        <span className="rounded-full bg-[#047835]/10 px-2 py-0.5 text-[#047835]">Email · {h.emails_sent}</span>
                      )}
                    </div>
                  </Card>
                ))
              )}
            </section>
          </div>
        )}
      </div>
    </main>
  );
}
