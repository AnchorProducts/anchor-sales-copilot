"use client";

/* Build a zip in the browser and save it under a readable name. Files are
 * fetched one at a time from same-origin URLs (the app's streaming routes), so
 * nothing large ever has to fit in one serverless response. */

import { safeFileStem } from "@/lib/library/docNames";

export type ZipEntry = { url: string; fileName: string };

export function saveBlob(blob: Blob, fileName: string) {
  const href = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = href;
  a.download = fileName;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(href), 60_000);
}

function uniqueName(name: string, used: Set<string>): string {
  if (!used.has(name.toLowerCase())) {
    used.add(name.toLowerCase());
    return name;
  }
  const m = name.match(/^(.*?)(\.[^.]+)?$/);
  const stem = m?.[1] || name;
  const ext = m?.[2] || "";
  for (let i = 2; ; i++) {
    const next = `${stem} (${i})${ext}`;
    if (!used.has(next.toLowerCase())) {
      used.add(next.toLowerCase());
      return next;
    }
  }
}

export async function downloadZip(
  zipTitle: string,
  entries: ZipEntry[],
  onProgress?: (done: number, total: number) => void,
): Promise<void> {
  const JSZip = (await import("jszip")).default;
  const zip = new JSZip();
  const used = new Set<string>();
  for (let i = 0; i < entries.length; i++) {
    onProgress?.(i, entries.length);
    const e = entries[i];
    const res = await fetch(e.url, { credentials: "include" });
    if (!res.ok) throw new Error(`Couldn't fetch ${e.fileName} (${res.status})`);
    zip.file(uniqueName(e.fileName, used), await res.blob());
  }
  onProgress?.(entries.length, entries.length);
  // Office files and PDFs are already compressed; STORE keeps it fast on phones.
  const blob = await zip.generateAsync({ type: "blob", compression: "STORE" });
  saveBlob(blob, `${safeFileStem(zipTitle)}.zip`);
}
