"use client";

import React, { useState } from "react";
import {
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Loader2,
  MapPin,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { InteractiveMap } from "@/components/InteractiveMap";
import { useRefind } from "@/context/RefindContext";
import { DEFAULT_CENTER } from "@/lib/geo";
import { compressImageFile, getPhotoSrc } from "@/lib/matching";
import { isSupabaseConfigured } from "@/lib/supabase";
import {
  ITEM_CATEGORIES,
  ITEM_COLORS,
  findItemColor,
  type ItemCategory,
  type ItemPhoto,
  type ItemReport,
  type ReportType,
} from "@/types/refind";

const QUESTION_TEMPLATES = [
  "What sticker, engraving, or scuff mark is on the item?",
  "What items or cards are inside?",
  "What lockscreen wallpaper or case design does it have?",
];

export function ReportModal() {
  const {
    reportModalOpen,
    reportModalInitialType,
    editingReport,
  } = useRefind();

  if (!reportModalOpen) return null;

  const modalKey = editingReport
    ? `edit-${editingReport.id}`
    : `new-${reportModalInitialType}`;

  return (
    <ReportModalInner
      key={modalKey}
      initialType={reportModalInitialType}
      editingReport={editingReport}
    />
  );
}

function ReportModalInner({
  initialType,
  editingReport,
}: {
  initialType: ReportType;
  editingReport: ItemReport | null;
}) {
  const {
    user,
    closeReportModal,
    createOrUpdateReport,
    setAuthModalOpen,
  } = useRefind();

  const [step, setStep] = useState(0);
  const [type, setType] = useState<ReportType>(editingReport?.type ?? initialType);
  const [title, setTitle] = useState(editingReport?.title ?? "");
  const [category, setCategory] = useState<ItemCategory>(
    editingReport?.category ?? "electronics",
  );
  const [colorName, setColorName] = useState(editingReport?.colorName ?? "Black");
  const [brand, setBrand] = useState(
    editingReport && editingReport.brand !== "Unbranded"
      ? editingReport.brand
      : "",
  );
  const [description, setDescription] = useState(
    editingReport?.description ?? "",
  );
  const [photos, setPhotos] = useState<ItemPhoto[]>(editingReport?.photos ?? []);
  const [photoBlobs, setPhotoBlobs] = useState<Map<number, Blob>>(new Map());

  const [pickedPoint, setPickedPoint] = useState<{ lat: number; lng: number } | null>(
    editingReport
      ? { lat: editingReport.lat, lng: editingReport.lng }
      : null,
  );
  const [locationNote, setLocationNote] = useState(
    editingReport?.locationNote ?? "",
  );
  const [hoursAgo, setHoursAgo] = useState(2);

  const [verificationQuestion, setVerificationQuestion] = useState(
    editingReport?.verificationQuestion ?? "",
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    setError(null);

    const remaining = 4 - photos.length;
    const selected = files.slice(0, remaining);

    try {
      const nextPhotos = [...photos];
      const nextBlobs = new Map(photoBlobs);

      for (const file of selected) {
        const idx = nextPhotos.length;
        const { blob, dataUrl } = await compressImageFile(file);
        nextPhotos.push({
          label: `${type === "lost" ? "Lost" : "Found"} item photo`,
          previewDataUrl: dataUrl,
        });
        nextBlobs.set(idx, blob);
      }
      setPhotos(nextPhotos);
      setPhotoBlobs(nextBlobs);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not process selected photo.",
      );
    } finally {
      e.target.value = "";
    }
  }

  function removePhoto(index: number) {
    setPhotos((prev) => prev.filter((_, i) => i !== index));
    setPhotoBlobs((prev) => {
      const next = new Map<number, Blob>();
      for (const [k, v] of prev.entries()) {
        if (k < index) next.set(k, v);
        else if (k > index) next.set(k - 1, v);
      }
      return next;
    });
  }

  function validateStep(current: number): boolean {
    setError(null);
    if (current === 0) {
      if (title.trim().length < 3) {
        setError("Give the item a short descriptive title (at least 3 characters).");
        return false;
      }
      return true;
    }
    if (current === 1) {
      if (!pickedPoint) {
        setError("Click on the map or search for a place to mark the approximate area.");
        return false;
      }
      return true;
    }
    if (current === 2) {
      if (verificationQuestion.trim().length < 6) {
        setError(
          "Add a verification question (at least 6 characters) to prevent false claims.",
        );
        return false;
      }
    }
    return true;
  }

  async function handleSubmit() {
    if (!validateStep(2)) return;
    if (user.isGuest && isSupabaseConfigured) {
      setAuthModalOpen(true);
      setError("Sign in or create an account to publish reports.");
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const colorMeta = findItemColor(colorName);
      const nowIso = new Date().toISOString();
      const occurredIso =
        editingReport?.occurredAt ??
        new Date(Date.now() - hoursAgo * 3600_000).toISOString();
      const id =
        editingReport?.id ??
        `rep-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const caseCode =
        editingReport?.caseCode ??
        `RF-${String(Math.floor(1000 + Math.random() * 9000))}`;

      const report: ItemReport = {
        id,
        caseCode,
        type,
        status: editingReport?.status ?? "open",
        title: title.trim(),
        category,
        colorName: colorMeta.name,
        colorValue: colorMeta.argb,
        brand: brand.trim() || "Unbranded",
        description: description.trim(),
        photos,
        visualTags: [
          category,
          colorMeta.name.toLowerCase(),
          ...(brand.trim() ? [brand.trim().toLowerCase()] : []),
        ],
        buildingId: "custom-location",
        locationNote: locationNote.trim() || "Marked location",
        x: 175,
        y: 120,
        lat: pickedPoint!.lat,
        lng: pickedPoint!.lng,
        occurredAt: occurredIso,
        createdAt: editingReport?.createdAt ?? nowIso,
        updatedAt: nowIso,
        routeZoneIds: editingReport?.routeZoneIds ?? [],
        reporterName: user.isGuest ? "You" : user.name,
        reporterId: user.id,
        isMine: true,
        verificationQuestion: verificationQuestion.trim(),
        verifiedByCurrentUser: editingReport?.verifiedByCurrentUser ?? false,
        claimStatus: editingReport?.claimStatus ?? "none",
        handoverCode: editingReport?.handoverCode ?? null,
        flagged: false,
        messages: editingReport?.messages ?? [],
      };

      await createOrUpdateReport(report, photoBlobs);
      closeReportModal();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not save report.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={editingReport ? `Edit ${editingReport.caseCode}` : "Report Lost or Found Item"}
        className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              {editingReport ? `Edit ${editingReport.caseCode}` : "Report Lost or Found Item"}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Step {step + 1} of 3 —{" "}
              {step === 0
                ? "Item details & photos"
                : step === 1
                  ? "Location & time"
                  : "Ownership verification"}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close report modal"
            onClick={closeReportModal}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Progress */}
        <div className="grid grid-cols-3 gap-1 bg-slate-100 px-6 py-2 dark:bg-slate-950">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className={`h-1.5 rounded-full transition ${
                i <= step ? "bg-blue-600" : "bg-slate-300 dark:bg-slate-800"
              }`}
            />
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-6">
          {user.isGuest && isSupabaseConfigured && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-xs text-blue-800 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-200">
              <span>Sign in to save your report and enable AI photo matching.</span>
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="shrink-0 rounded-lg bg-blue-600 px-3 py-1.5 font-semibold text-white hover:bg-blue-700"
              >
                Sign in
              </button>
            </div>
          )}

          {step === 0 && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                {(["lost", "found"] as const).map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => setType(opt)}
                    className={`rounded-xl border px-4 py-3 text-left transition ${
                      type === opt
                        ? opt === "lost"
                          ? "border-red-500 bg-red-50 text-red-900 dark:bg-red-950/40 dark:text-red-200"
                          : "border-emerald-500 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200"
                        : "border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                    }`}
                  >
                    <div className="text-sm font-bold">
                      {opt === "lost" ? "I Lost Something" : "I Found Something"}
                    </div>
                    <div className="text-xs opacity-75">
                      {opt === "lost"
                        ? "Alert others & scan found items"
                        : "Help reunite with the owner"}
                    </div>
                  </button>
                ))}
              </div>

              {/* Photos */}
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Photos (up to 4 — boosts AI matching)
                  </label>
                  <span className="text-xs text-slate-400">
                    {photos.length}/4
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-3">
                  {photos.map((p, idx) => {
                    const src = getPhotoSrc(p);
                    return (
                      <div
                        key={idx}
                        className="relative aspect-square overflow-hidden rounded-xl border border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-slate-800"
                      >
                        {src && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={src}
                            alt="Upload preview"
                            className="h-full w-full object-cover"
                          />
                        )}
                        <button
                          type="button"
                          onClick={() => removePhoto(idx)}
                          className="absolute right-1.5 top-1.5 rounded-full bg-slate-900/75 p-1 text-white hover:bg-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })}
                  {photos.length < 4 && (
                    <label className="flex aspect-square cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-slate-300 text-slate-500 hover:border-blue-500 hover:text-blue-600 dark:border-slate-700 dark:text-slate-400">
                      <Camera className="h-5 w-5" />
                      <span className="text-[11px] font-medium">Add photo</span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        multiple
                        onChange={handleFileSelect}
                        className="hidden"
                      />
                    </label>
                  )}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Item title *
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Black Sony WF-1000XM5 earbuds case"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Category
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as ItemCategory)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  >
                    {ITEM_CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Brand (optional)
                  </label>
                  <input
                    type="text"
                    value={brand}
                    onChange={(e) => setBrand(e.target.value)}
                    placeholder="e.g., Apple, Hydro Flask, Coach"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Primary color
                </label>
                <div className="flex flex-wrap gap-2">
                  {ITEM_COLORS.map((c) => (
                    <button
                      key={c.name}
                      type="button"
                      onClick={() => setColorName(c.name)}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${
                        colorName === c.name
                          ? "border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-200"
                          : "border-slate-200 text-slate-700 dark:border-slate-700 dark:text-slate-300"
                      }`}
                    >
                      <span
                        className="h-3 w-3 rounded-full border border-slate-300"
                        style={{ backgroundColor: c.hex }}
                      />
                      {c.name}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Description (helpful public clues)
                </label>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Describe size, material, or general condition (keep one unique detail secret for the verification step)."
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-4">
              <InteractiveMap
                center={pickedPoint ?? DEFAULT_CENTER}
                zoom={pickedPoint ? 15 : 12}
                selectedPoint={pickedPoint}
                heightClassName="h-64"
                onMapClick={(pt) => {
                  setPickedPoint({ lat: pt.lat, lng: pt.lng });
                  if (!locationNote.trim()) {
                    setLocationNote(pt.label);
                  }
                }}
              />

              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <MapPin className="h-4 w-4 text-blue-600" />
                {pickedPoint
                  ? `Selected coordinates: ${pickedPoint.lat.toFixed(4)}, ${pickedPoint.lng.toFixed(4)}`
                  : "Search for a landmark or click directly on the map."}
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Place / area note
                </label>
                <input
                  type="text"
                  value={locationNote}
                  onChange={(e) => setLocationNote(e.target.value)}
                  placeholder="e.g., Central Station Platform 2 or Oakwood Coffee patio"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  When did this happen?
                </label>
                <div className="flex flex-wrap gap-2">
                  {[
                    { label: "Within 1h", value: 1 },
                    { label: "~2 hours ago", value: 2 },
                    { label: "~6 hours ago", value: 6 },
                    { label: "Yesterday", value: 24 },
                    { label: "3 days ago", value: 72 },
                  ].map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setHoursAgo(opt.value)}
                      className={`rounded-xl border px-3 py-1.5 text-xs font-medium ${
                        hoursAgo === opt.value
                          ? "border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-200"
                          : "border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 p-4 text-xs text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200">
                <div className="flex items-center gap-2 font-semibold">
                  <ShieldCheck className="h-4 w-4 text-emerald-600" />
                  Private Ownership Check
                </div>
                <p className="mt-1 opacity-90">
                  {type === "found"
                    ? "Ask something only the true owner would know. Claimants must answer this before you approve a handover."
                    : "Ask a detail so if someone contacts you, you can confirm they actually have your item."}
                </p>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Verification question *
                </label>
                <textarea
                  rows={3}
                  value={verificationQuestion}
                  onChange={(e) => setVerificationQuestion(e.target.value)}
                  placeholder="e.g., What engraving or sticker is on the back?"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>

              <div className="space-y-1.5">
                <span className="text-[11px] font-medium text-slate-500">
                  Quick suggestions:
                </span>
                <div className="flex flex-wrap gap-2">
                  {QUESTION_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl}
                      type="button"
                      onClick={() => setVerificationQuestion(tpl)}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-left text-xs text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                    >
                      {tpl}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
              {error}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-200 px-6 py-4 dark:border-slate-800">
          {step > 0 ? (
            <button
              type="button"
              onClick={() => setStep((s) => s - 1)}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <ChevronLeft className="h-4 w-4" />
              Back
            </button>
          ) : (
            <div />
          )}

          {step < 2 ? (
            <button
              type="button"
              onClick={() => {
                if (validateStep(step)) setStep((s) => s + 1);
              }}
              className="inline-flex items-center gap-1 rounded-xl bg-blue-600 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-700"
            >
              Next
              <ChevronRight className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              disabled={submitting}
              onClick={handleSubmit}
              className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Check className="h-4 w-4" />
              )}
              {editingReport ? "Save Changes" : "Publish Report"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
