"use client";

import { useEffect, useRef, useState } from "react";
import Button from "@/app/components/ui/Button";
import { Card } from "@/app/components/ui/Card";
import { Alert } from "@/app/components/ui/Alert";
import { Input, Textarea } from "@/app/components/ui/Field";
import { useTranslation } from "@/lib/i18n/useTranslation";
import { trackEvent } from "@/lib/analytics/track";

type Photo = { id: string; file: File; previewUrl: string };

let photoSeq = 0;

export default function NotableProjectForm() {
  const { t } = useTranslation();
  // Two inputs: `capture` sends a phone straight to the camera and hides the
  // camera roll, so photos taken earlier need an input without it.
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const libraryInputRef = useRef<HTMLInputElement | null>(null);

  const [name, setName] = useState("");
  const [location, setLocation] = useState("");
  const [description, setDescription] = useState("");
  const [contact, setContact] = useState("");
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Track the latest photos in a ref so the unmount cleanup revokes the actual
  // object URLs, not the empty array captured at mount.
  const photosRef = useRef<Photo[]>([]);
  useEffect(() => { photosRef.current = photos; }, [photos]);
  useEffect(() => {
    return () => {
      photosRef.current.forEach((p) => URL.revokeObjectURL(p.previewUrl));
    };
  }, []);

  function handleFiles(filesList: FileList | null) {
    if (!filesList || filesList.length === 0) return;
    const next: Photo[] = [];
    for (const file of Array.from(filesList)) {
      if (!file.type.startsWith("image/")) continue;
      next.push({
        id: `p${++photoSeq}`,
        file,
        previewUrl: URL.createObjectURL(file),
      });
    }
    if (next.length > 0) setPhotos((prev) => [...prev, ...next]);
  }

  function removePhoto(id: string) {
    setPhotos((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((p) => p.id !== id);
    });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (!name.trim()) return setError("Project name is required.");
    if (!location.trim()) return setError("Location is required.");
    if (!description.trim()) return setError("Description is required.");

    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append("name", name.trim());
      fd.append("location", location.trim());
      fd.append("description", description.trim());
      fd.append("contact", contact.trim());
      photos.forEach((p) => fd.append("photos", p.file, p.file.name));

      const res = await fetch("/api/notable-projects", { method: "POST", body: fd });
      const text = await res.text();
      const json = text ? JSON.parse(text) : {};

      if (!res.ok) {
        setError(json?.error || t("failedSubmitNotableProject"));
        setSubmitting(false);
        return;
      }

      trackEvent("notable_project_submitted", { projectId: json?.id ?? null });
      setSuccess(t("notableProjectSubmitted"));
      photos.forEach((p) => URL.revokeObjectURL(p.previewUrl));
      setPhotos([]);
      setName("");
      setLocation("");
      setDescription("");
      setContact("");
      setSubmitting(false);
    } catch (e: any) {
      setError(e?.message || t("failedSubmitNotableProject"));
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={submit}>
      <Card className="p-4 sm:p-5">
        <div className="text-sm font-semibold text-black">{t("notableProjectTitle")}</div>
        <div className="mt-1 text-sm text-[var(--anchor-gray)]">{t("notableProjectFormDesc")}</div>

        <div className="mt-5 grid gap-4">
          {/* ── Step 1: Photos ─────────────────────────────────────────── */}
          <div className="grid gap-2">
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              multiple
              className="hidden"
              onChange={(e) => {
                handleFiles(e.target.files);
                e.target.value = "";
              }}
            />
            <input
              ref={libraryInputRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => {
                handleFiles(e.target.files);
                e.target.value = "";
              }}
            />

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => cameraInputRef.current?.click()}
                className="flex h-40 w-full flex-col items-center justify-center gap-3 rounded-[16px] border-2 border-dashed border-[var(--anchor-green)] bg-[var(--surface-soft)] text-base font-semibold text-[var(--anchor-green)] transition hover:bg-white"
              >
                <svg viewBox="0 0 24 24" className="h-10 w-10" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                  <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                  <circle cx="12" cy="13" r="4" />
                </svg>
                <span>{photos.length === 0 ? t("takePhotos") : t("addMorePhotos")}</span>
              </button>

              <button
                type="button"
                onClick={() => libraryInputRef.current?.click()}
                className="flex h-40 w-full flex-col items-center justify-center gap-3 rounded-[16px] border-2 border-dashed border-[var(--anchor-green)] bg-[var(--surface-soft)] text-base font-semibold text-[var(--anchor-green)] transition hover:bg-white"
              >
                <svg viewBox="0 0 24 24" className="h-10 w-10" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="3" width="18" height="18" rx="2" />
                  <circle cx="8.5" cy="8.5" r="1.5" />
                  <path d="M21 15l-5-5L5 21" />
                </svg>
                <span>{t("uploadPhotos")}</span>
              </button>
            </div>

            {photos.length > 0 && (
              <div className="text-center text-xs text-[var(--anchor-gray)]">
                {photos.length} {t("photosCount")}
              </div>
            )}

            {photos.length > 0 && (
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {photos.map((p) => (
                  <div key={p.id} className="group relative aspect-square overflow-hidden rounded-[10px] border border-black/10">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={p.previewUrl} alt="" className="h-full w-full object-cover" />
                    <button
                      type="button"
                      onClick={() => removePhoto(p.id)}
                      aria-label={t("removePhoto")}
                      className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-black/65 text-xs font-bold text-white"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* ── Step 2: Project details ────────────────────────────────── */}
          {photos.length > 0 && (
            <>
              <div className="mt-2 border-t border-black/5 pt-4">
                <div className="text-xs font-semibold uppercase tracking-wider text-[var(--anchor-gray)]">Step 2</div>
                <div className="text-sm font-semibold text-black">Tell us about the project</div>
              </div>

              <label className="grid gap-1.5 text-sm">
                <span className="font-medium text-black">{t("projectName")}</span>
                <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Northgate Plaza Roof Retrofit" />
              </label>

              <label className="grid gap-1.5 text-sm">
                <span className="font-medium text-black">{t("projectLocation")}</span>
                <Input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="City, state" />
              </label>

              <label className="grid gap-1.5 text-sm">
                <span className="font-medium text-black">{t("projectDescriptionLabel")}</span>
                <Textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Scope, products used, anything notable about the install..."
                  rows={5}
                />
              </label>

              <label className="grid gap-1.5 text-sm">
                <span className="font-medium text-black">{t("projectContact")}</span>
                <Input
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                  placeholder={t("projectContactPlaceholder")}
                />
              </label>
            </>
          )}

          {error && <Alert tone="error">{error}</Alert>}
          {success && <Alert tone="success">{success}</Alert>}

          {photos.length > 0 && (
            <div className="mt-2 flex justify-end">
              <Button type="submit" disabled={submitting}>
                {submitting ? t("submitting") : t("submitNotableProject")}
              </Button>
            </div>
          )}
        </div>
      </Card>
    </form>
  );
}
