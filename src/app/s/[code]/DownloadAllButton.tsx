"use client";

import { useState } from "react";
import { downloadZip, type ZipEntry } from "@/lib/library/zipDownload";

export default function DownloadAllButton({ title, entries }: { title: string; entries: ZipEntry[] }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setMsg(null);
    try {
      await downloadZip(title, entries, (done, total) => setMsg(`Preparing ${Math.min(done + 1, total)} of ${total}…`));
      setMsg(null);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Download failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        onClick={run}
        disabled={busy}
        className="inline-flex items-center justify-center rounded-xl bg-[var(--anchor-deep)] px-4 py-2.5 text-[13px] font-semibold text-white disabled:opacity-60"
      >
        {busy ? "Preparing…" : "Download all (.zip)"}
      </button>
      {msg && <span className="text-[12px] text-[var(--anchor-gray)]">{msg}</span>}
    </div>
  );
}
