// src/lib/announcements/send.ts
//
// Admin announcements: one message to a whole audience of app users, by push
// (devices that turned notifications on) and optionally by email. Used by the
// /admin/announcements page through /api/admin/announcements.
import { Resend } from "resend";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { sendPushToUserIds } from "@/lib/push/send";
import { repAppUrl } from "@/lib/appUrl";

export type Audience = "everyone" | "internal" | "external";

export const AUDIENCE_LABELS: Record<Audience, string> = {
  everyone: "Everyone",
  internal: "Anchor team",
  external: "External reps",
};

const ROLES: Record<Audience, string[]> = {
  everyone: ["admin", "anchor_rep", "external_rep"],
  internal: ["admin", "anchor_rep"],
  external: ["external_rep"],
};

export function isAudience(v: unknown): v is Audience {
  return v === "everyone" || v === "internal" || v === "external";
}

type Person = { id: string; email: string | null; full_name: string | null; role: string | null };

export async function audienceMembers(audience: Audience): Promise<Person[]> {
  const { data } = await supabaseAdmin
    .from("profiles")
    .select("id,email,full_name,role")
    .in("role", ROLES[audience]);
  return (data || []) as Person[];
}

// How many people / push devices an audience reaches — shown before sending.
export async function audienceReach(audience: Audience): Promise<{ people: number; withPush: number; withEmail: number }> {
  const people = await audienceMembers(audience);
  const ids = people.map((p) => p.id);
  const pushUsers = new Set<string>();
  for (let i = 0; i < ids.length; i += 100) {
    const { data } = await supabaseAdmin.from("push_subscriptions").select("user_id").in("user_id", ids.slice(i, i + 100));
    for (const r of (data || []) as { user_id: string }[]) pushUsers.add(r.user_id);
  }
  return {
    people: people.length,
    withPush: pushUsers.size,
    withEmail: people.filter((p) => (p.email || "").includes("@")).length,
  };
}

function esc(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

function emailHtml(title: string, body: string, link: string | null) {
  const paras = body
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.5;color:#1d1d1f">${esc(p).replace(/\n/g, "<br>")}</p>`)
    .join("");
  const button = link
    ? `<a href="${esc(link)}" style="display:inline-block;margin-top:6px;padding:10px 18px;border-radius:10px;background:#047835;color:#fff;text-decoration:none;font-weight:600;font-size:14px">Open in Anchor Co-Pilot</a>`
    : "";
  return `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px">
<div style="font-size:12px;font-weight:600;color:#047835;letter-spacing:.02em;margin-bottom:6px">Anchor Products</div>
<h1 style="margin:0 0 16px;font-size:20px;line-height:1.3;color:#000">${esc(title)}</h1>
${paras}${button}
</div>`;
}

export type SendResult = { people: number; pushDevices: number; emails: number; emailError?: string };

export async function sendAnnouncement(opts: {
  title: string;
  body: string;
  path: string | null; // in-app path, e.g. "/assets"
  audience: Audience;
  push: boolean;
  email: boolean;
  sentBy: string;
}): Promise<SendResult> {
  const people = await audienceMembers(opts.audience);
  const result: SendResult = { people: people.length, pushDevices: 0, emails: 0 };

  if (opts.push) {
    result.pushDevices = await sendPushToUserIds(
      people.map((p) => p.id),
      { title: opts.title, body: opts.body, url: opts.path || "/dashboard", tag: `announcement-${Date.now()}` }
    );
  }

  if (opts.email) {
    const key = (process.env.RESEND_API_KEY || "").trim();
    if (!key) {
      result.emailError = "Email is not configured (RESEND_API_KEY missing).";
    } else {
      const from = (process.env.LEAD_NOTIFICATIONS_FROM || "").trim() || "Anchor Co-Pilot <reports@anchorp.com>";
      const resend = new Resend(key);
      // One email per person (no shared To/CC list), 100 per batch call. Links
      // go to the app that person logs into.
      const msgs = people
        .filter((p) => (p.email || "").includes("@"))
        .map((p) => {
          const link = opts.path ? repAppUrl(opts.path, p.role) : null;
          return {
            from,
            to: [p.email as string],
            subject: opts.title,
            text: `${opts.body}${link ? `\n\nOpen in Anchor Co-Pilot: ${link}` : ""}`,
            html: emailHtml(opts.title, opts.body, link),
          };
        });
      for (let i = 0; i < msgs.length; i += 100) {
        const chunk = msgs.slice(i, i + 100);
        const { error } = await resend.batch.send(chunk);
        if (error) {
          result.emailError = error.message;
          break;
        }
        result.emails += chunk.length;
      }
    }
  }

  // History. Best-effort: if the table isn't migrated yet the send still counts.
  await supabaseAdmin
    .from("announcements")
    .insert({
      title: opts.title,
      body: opts.body,
      link_path: opts.path,
      audience: opts.audience,
      via_push: opts.push,
      via_email: opts.email,
      sent_by: opts.sentBy,
      people: result.people,
      push_devices: result.pushDevices,
      emails_sent: result.emails,
    })
    .then(({ error }) => {
      if (error) console.warn("[announcements] history insert failed:", error.message);
    });

  return result;
}
