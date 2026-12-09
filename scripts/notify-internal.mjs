#!/usr/bin/env node
// Push an announcement to everyone on the internal app (admins + Anchor reps),
// on every device they've turned notifications on for. Used to tell the team
// when an update is live.
//
//   node --env-file=.env.local scripts/notify-internal.mjs \
//     --title "Resource Library update" \
//     --body "Share carts, short links and readable file names are live." \
//     --url /assets
//
//   --dry-run   count who would get it, send nothing
//   --to-me <email>   send only to that one person (a test before the real send)
//
// Needs NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and the VAPID keys —
// the same ones production uses, or the push services reject the send.

import webpush from "web-push";
import { createClient } from "@supabase/supabase-js";

function arg(name, fallback = "") {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith("--") ? process.argv[i + 1] : fallback;
}
const has = (name) => process.argv.includes(`--${name}`);

const title = arg("title");
const body = arg("body");
const url = arg("url", "/dashboard");
const dryRun = has("dry-run");
const onlyEmail = arg("to-me").trim().toLowerCase();

if (!title || !body) {
  console.error('Usage: --title "…" --body "…" [--url /path] [--dry-run] [--to-me you@anchorp.com]');
  process.exit(1);
}

const pub = process.env.VAPID_PUBLIC_KEY || process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
const priv = process.env.VAPID_PRIVATE_KEY;
if (!pub || !priv) {
  console.error("VAPID keys missing from the environment.");
  process.exit(1);
}
webpush.setVapidDetails(process.env.VAPID_SUBJECT || "mailto:notifications@anchorp.com", pub, priv);

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

let q = supabase.from("profiles").select("id,email,role").in("role", ["admin", "anchor_rep"]);
if (onlyEmail) q = q.eq("email", onlyEmail);
const { data: people, error: pErr } = await q;
if (pErr) throw pErr;

const ids = (people || []).map((p) => p.id);
const { data: subs, error: sErr } = ids.length
  ? await supabase.from("push_subscriptions").select("id,user_id,endpoint,p256dh,auth").in("user_id", ids)
  : { data: [], error: null };
if (sErr) throw sErr;

const reachable = new Set((subs || []).map((s) => s.user_id));
console.log(
  `Internal users: ${ids.length} · with notifications on: ${reachable.size} · devices: ${(subs || []).length}`,
);
if (dryRun) {
  console.log("Dry run — nothing sent.");
  process.exit(0);
}

const payload = JSON.stringify({ title, body, url, tag: `announce-${Date.now()}` });
const dead = [];
let sent = 0;
let failed = 0;
await Promise.all(
  (subs || []).map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload);
      sent++;
    } catch (err) {
      failed++;
      if (err?.statusCode === 404 || err?.statusCode === 410) dead.push(s.id);
    }
  }),
);
if (dead.length) await supabase.from("push_subscriptions").delete().in("id", dead);
console.log(`Sent to ${sent} device(s). Failed: ${failed} (expired and removed: ${dead.length}).`);
