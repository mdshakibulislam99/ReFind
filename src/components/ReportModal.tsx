import React, { useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  Clock,
  EyeOff,
  Loader2,
  LocateFixed,
  Lock,
  MapPin,
  Package,
  PackageCheck,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { DocumentBlurModal } from "@/components/DocumentBlurModal";
import { InteractiveMap } from "@/components/InteractiveMap";
import { ModalFrame } from "@/components/ModalFrame";
import { useToast } from "@/components/ToastProvider";
import { useRefind } from "@/context/RefindContext";
import { DEFAULT_CENTER } from "@/lib/geo";
import { compressImageFile, getPhotoSrc } from "@/lib/matching";
import {
  PRIVACY_BLUR_CATEGORIES,
  applyRedactionBlur,
  scanDocumentPrivacy,
  type DocumentPrivacyScan,
} from "@/lib/privacyBlur";
import { isSupabaseConfigured } from "@/lib/supabase";
import {
  ITEM_CATEGORIES,
  ITEM_COLORS,
  categoryLabel,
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

const TIME_PRESETS = [
  { label: "< 1h", fullLabel: "Within 1 hour", value: 1 },
  { label: "2h ago", fullLabel: "~2 hours ago", value: 2 },
  { label: "6h ago", fullLabel: "~6 hours ago", value: 6 },
  { label: "Yesterday", fullLabel: "Yesterday", value: 24 },
  { label: "3d ago", fullLabel: "3 days ago", value: 72 },
] as const;

const WIZARD_STEPS = [
  {
    id: 0,
    title: "Item & Photos",
    subtitle: "Details & images",
    icon: Package,
  },
  {
    id: 1,
    title: "Location & Time",
    subtitle: "Where & when",
    icon: MapPin,
  },
  {
    id: 2,
    title: "Verification",
    subtitle: "Ownership check",
    icon: ShieldCheck,
  },
] as const;

export function ReportModal() {
  const { reportModalOpen, reportModalInitialType, editingReport } =
    useRefind();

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
    userLocation,
    locationStatus,
    refreshUserLocation,
    rememberUserLocation,
    closeReportModal,
    createOrUpdateReport,
    setAuthModalOpen,
  } = useRefind();
  const { showToast } = useToast();
  const [enablingLocation, setEnablingLocation] = useState(false);

  const [step, setStep] = useState(0);
  const [type, setType] = useState<ReportType>(
    editingReport?.type ?? initialType,
  );
  const [title, setTitle] = useState(editingReport?.title ?? "");
  const [category, setCategory] = useState<ItemCategory>(
    editingReport?.category ?? "electronics",
  );
  const [colorName, setColorName] = useState(
    editingReport?.colorName ?? "Black",
  );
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
  const [rawPhotoUrls, setRawPhotoUrls] = useState<Map<number, string>>(
    new Map(),
  );
  const [privacyScans, setPrivacyScans] = useState<
    Map<number, DocumentPrivacyScan>
  >(new Map());
  const [scanningIndices, setScanningIndices] = useState<Set<number>>(
    new Set(),
  );
  const [editingBlurIdx, setEditingBlurIdx] = useState<number | null>(null);
  const [privacyWarning, setPrivacyWarning] = useState<string | null>(null);

  const [pickedPoint, setPickedPoint] = useState<{
    lat: number;
    lng: number;
  } | null>(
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
  const [uploadingCount, setUploadingCount] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isLost = type === "lost";
  const shouldAutoPrivacyBlur =
    !isLost && PRIVACY_BLUR_CATEGORIES.has(category);
  const isPrivacyScanning = scanningIndices.size > 0;
  const isUploadingPhotos = uploadingCount > 0;
  const accentBtnClass = isLost
    ? "bg-[#C2410C] hover:bg-[#9A3412] dark:bg-orange-600 dark:hover:bg-orange-500"
    : "bg-[#0F766E] hover:bg-[#0D5E57] dark:bg-teal-600 dark:hover:bg-teal-500";
  const accentStepBgClass = isLost
    ? "bg-[#C2410C] text-white dark:bg-orange-600"
    : "bg-[#0F766E] text-white dark:bg-teal-600";
  const accentStepDoneClass = isLost
    ? "bg-[#FFF1EB] text-[#C2410C] dark:bg-[#2E160B] dark:text-orange-300"
    : "bg-[#E6F4F1] text-[#0F766E] dark:bg-[#0B2E2B] dark:text-teal-300";
  const accentStepTextClass = isLost
    ? "text-[#C2410C] dark:text-orange-400"
    : "text-[#0F766E] dark:text-teal-400";
  const accentLineClass = isLost
    ? "bg-[#C2410C] dark:bg-orange-500"
    : "bg-[#0F766E] dark:bg-teal-500";

  async function runSmartPrivacyScan(
    idx: number,
    rawDataUrl: string,
  ): Promise<DocumentPrivacyScan | null> {
    setPrivacyWarning(null);
    setScanningIndices((prev) => {
      const next = new Set(prev);
      next.add(idx);
      return next;
    });

    try {
      const scan = await scanDocumentPrivacy(rawDataUrl);
      setPrivacyScans((prev) => {
        const next = new Map(prev);
        next.set(idx, scan);
        return next;
      });

      if (scan.regions.length > 0) {
        const blurred = await applyRedactionBlur(rawDataUrl, scan.regions);
        setPhotos((prev) =>
          prev.map((item, i) =>
            i === idx
              ? {
                  ...item,
                  label: `Privacy-protected ${scan.documentType}`,
                  previewDataUrl: blurred.dataUrl,
                }
              : item,
          ),
        );
        setPhotoBlobs((prev) => {
          const next = new Map(prev);
          next.set(idx, blurred.blob);
          return next;
        });
      }
      return scan;
    } catch (err) {
      setPrivacyWarning(
        err instanceof Error
          ? `${err.message} Tap "Adjust Blur" on any photo to blur sensitive areas manually.`
          : "AI privacy scan was unavailable. Tap \"Adjust Blur\" to redact sensitive details manually.",
      );
      return null;
    } finally {
      setScanningIndices((prev) => {
        const next = new Set(prev);
        next.delete(idx);
        return next;
      });
    }
  }

  function triggerScanForExistingPhotos(
    nextType: ReportType,
    nextCategory: ItemCategory,
  ) {
    if (nextType !== "found" || !PRIVACY_BLUR_CATEGORIES.has(nextCategory)) {
      return;
    }
    for (const [idx, rawUrl] of rawPhotoUrls.entries()) {
      if (!privacyScans.has(idx) && !scanningIndices.has(idx)) {
        void runSmartPrivacyScan(idx, rawUrl);
      }
    }
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length === 0) return;
    setError(null);

    const remaining = 4 - photos.length;
    const selected = files.slice(0, remaining);
    if (selected.length === 0) return;

    setUploadingCount(selected.length);
    try {
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve());
      });

      let currentIndex = photos.length;
      for (const file of selected) {
        const idx = currentIndex;
        currentIndex += 1;
        const { blob, dataUrl } = await compressImageFile(file);
        setPhotos((prev) => [
          ...prev,
          {
            label: `${type === "lost" ? "Lost" : "Found"} item photo`,
            previewDataUrl: dataUrl,
          },
        ]);
        setPhotoBlobs((prev) => {
          const next = new Map(prev);
          next.set(idx, blob);
          return next;
        });
        setRawPhotoUrls((prev) => {
          const next = new Map(prev);
          next.set(idx, dataUrl);
          return next;
        });
        setUploadingCount((prev) => Math.max(0, prev - 1));

        if (shouldAutoPrivacyBlur) {
          void runSmartPrivacyScan(idx, dataUrl);
        }
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not process selected photo.",
      );
    } finally {
      setUploadingCount(0);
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
    setRawPhotoUrls((prev) => {
      const next = new Map<number, string>();
      for (const [k, v] of prev.entries()) {
        if (k < index) next.set(k, v);
        else if (k > index) next.set(k - 1, v);
      }
      return next;
    });
    setPrivacyScans((prev) => {
      const next = new Map<number, DocumentPrivacyScan>();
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
      if (isUploadingPhotos) {
        setError("Please wait a moment while your photos finish uploading.");
        return false;
      }
      if (isPrivacyScanning) {
        setError(
          "Please wait a moment while AI finishes blurring sensitive document details.",
        );
        return false;
      }
      if (title.trim().length < 3) {
        setError(
          "Give the item a short descriptive title (at least 3 characters).",
        );
        return false;
      }
      return true;
    }
    if (current === 1) {
      if (!pickedPoint) {
        setError(
          "Click on the map, use your current location, or search a place to mark the area.",
        );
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

  function handleJumpToStep(targetStep: number) {
    if (targetStep === step) return;
    if (targetStep < step) {
      setError(null);
      setStep(targetStep);
      return;
    }
    for (let s = step; s < targetStep; s++) {
      if (!validateStep(s)) return;
    }
    setStep(targetStep);
  }

  async function handleSubmit() {
    if (!validateStep(2)) return;
    if (isUploadingPhotos) {
      setError("Please wait while your photos finish uploading.");
      return;
    }
    if (isPrivacyScanning) {
      setError(
        "Please wait while AI finishes protecting sensitive document fields.",
      );
      return;
    }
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
      showToast(
        editingReport ? "Report updated" : "Report published to ReFind",
        "success",
      );
      closeReportModal();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save report.");
    } finally {
      setSubmitting(false);
    }
  }

  const coverThumb = getPhotoSrc(photos[0]);

  return (
    <ModalFrame
      open
      onClose={closeReportModal}
      ariaLabel={
        editingReport
          ? `Edit ${editingReport.caseCode}`
          : "Report Lost or Found Item"
      }
      maxWidthClassName="max-w-2xl"
    >
      <div className="flex max-h-[90vh] flex-col bg-white dark:bg-[#151A1A]">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-5 pt-5 pb-4 sm:px-7">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-medium text-zinc-500 dark:text-zinc-400">
              <span className={accentStepTextClass}>
                {isLost ? "Lost item report" : "Found item report"}
              </span>
              {editingReport && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {editingReport.caseCode}
                  </span>
                </>
              )}
            </div>
            <h2 className="mt-0.5 text-lg font-bold tracking-tight text-zinc-900 sm:text-xl dark:text-white">
              {editingReport
                ? "Update report details"
                : isLost
                  ? "Report a lost belonging"
                  : "Report a found item"}
            </h2>
          </div>

          <button
            type="button"
            aria-label="Close report modal"
            onClick={closeReportModal}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-[#1D2424] dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Interactive Icon + Text Stepper */}
        <nav
          aria-label="Report progress"
          className="border-y border-zinc-200/80 bg-zinc-50/70 px-5 py-3 sm:px-7 dark:border-[#272F2F] dark:bg-[#101414]"
        >
          <ol className="flex items-center justify-between gap-2">
            {WIZARD_STEPS.map((item, idx) => {
              const Icon = item.icon;
              const isCurrent = step === idx;
              const isComplete = step > idx;
              return (
                <React.Fragment key={item.id}>
                  <li className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => handleJumpToStep(idx)}
                      aria-current={isCurrent ? "step" : undefined}
                      className={`group flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left transition ${
                        isCurrent
                          ? "bg-white shadow-2xs ring-1 ring-zinc-200/80 dark:bg-[#1A2020] dark:ring-[#2C3535]"
                          : "hover:bg-white/60 dark:hover:bg-[#181E1E]"
                      }`}
                    >
                      <span
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition ${
                          isCurrent
                            ? accentStepBgClass
                            : isComplete
                              ? accentStepDoneClass
                              : "bg-zinc-200/70 text-zinc-500 group-hover:text-zinc-700 dark:bg-[#222A2A] dark:text-zinc-400"
                        }`}
                      >
                        {isComplete ? (
                          <Check className="h-4 w-4 stroke-[2.5]" />
                        ) : (
                          <Icon className="h-4 w-4" />
                        )}
                      </span>
                      <span className="min-w-0">
                        <span
                          className={`block truncate text-xs font-semibold leading-tight ${
                            isCurrent
                              ? "text-zinc-900 dark:text-white"
                              : isComplete
                                ? accentStepTextClass
                                : "text-zinc-500 dark:text-zinc-400"
                          }`}
                        >
                          {item.title}
                        </span>
                        <span className="hidden truncate text-[11px] text-zinc-400 sm:block dark:text-zinc-500">
                          {item.subtitle}
                        </span>
                      </span>
                    </button>
                  </li>
                  {idx < WIZARD_STEPS.length - 1 && (
                    <li
                      aria-hidden="true"
                      className="hidden w-6 shrink-0 sm:block"
                    >
                      <div
                        className={`h-px w-full transition-colors ${
                          step > idx
                            ? accentLineClass
                            : "bg-zinc-200 dark:bg-[#272F2F]"
                        }`}
                      />
                    </li>
                  )}
                </React.Fragment>
              );
            })}
          </ol>
        </nav>

        {/* Scrollable Step Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5 sm:px-7">
          {user.isGuest && isSupabaseConfigured && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-[#0F766E]/20 bg-[#E6F4F1]/70 px-4 py-3 text-xs text-[#0F766E] dark:border-teal-900/50 dark:bg-[#0B2E2B] dark:text-teal-200">
              <span>
                Sign in to save your report and enable AI photo matching.
              </span>
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="shrink-0 whitespace-nowrap rounded-lg bg-[#0F766E] px-3 py-1.5 font-semibold text-white hover:bg-[#0D5E57]"
              >
                Sign in
              </button>
            </div>
          )}

          {/* STEP 1: ITEM & PHOTOS */}
          {step === 0 && (
            <div className="space-y-5">
              {/* Clean Segmented Intent Switch */}
              <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-zinc-100 p-1 dark:bg-[#0E1111]">
                <button
                  type="button"
                  onClick={() => setType("lost")}
                  className={`flex min-h-[42px] items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition sm:text-sm ${
                    isLost
                      ? "bg-white text-[#C2410C] shadow-2xs dark:bg-[#1D2424] dark:text-orange-400"
                      : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white"
                  }`}
                >
                  <Search className="h-4 w-4 shrink-0" />
                  <span className="whitespace-nowrap">I Lost an Item</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setType("found");
                    triggerScanForExistingPhotos("found", category);
                  }}
                  className={`flex min-h-[42px] items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition sm:text-sm ${
                    !isLost
                      ? "bg-white text-[#0F766E] shadow-2xs dark:bg-[#1D2424] dark:text-teal-400"
                      : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white"
                  }`}
                >
                  <PackageCheck className="h-4 w-4 shrink-0" />
                  <span className="whitespace-nowrap">I Found an Item</span>
                </button>
              </div>

              {/* Photo Dropzone / Gallery */}
              <div>
                <div className="mb-2 flex items-baseline justify-between gap-2">
                  <label className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    Item photos
                  </label>
                  <span className="tabular-nums text-xs text-zinc-500 dark:text-zinc-400">
                    {photos.length} / 4 · Boosts visual match accuracy
                  </span>
                </div>

                {photos.length === 0 && isUploadingPhotos ? (
                  <div
                    role="status"
                    aria-live="polite"
                    className="flex items-center gap-4 rounded-xl border border-[#0F766E]/35 bg-[#E6F4F1]/65 px-4 py-4 dark:border-teal-800/60 dark:bg-[#0B2E2B]/60"
                  >
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white text-[#0F766E] shadow-2xs dark:bg-[#1D2424] dark:text-teal-400">
                      <Loader2 className="h-5 w-5 animate-spin" />
                    </span>
                    <div className="min-w-0 flex-1 text-left">
                      <p className="text-sm font-semibold text-[#0F766E] dark:text-teal-200">
                        Uploading &amp; optimizing {uploadingCount}{" "}
                        {uploadingCount === 1 ? "photo" : "photos"}...
                      </p>
                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#0F766E]/15 dark:bg-teal-950">
                        <div className="h-full w-2/3 animate-pulse rounded-full bg-[#0F766E] dark:bg-teal-400" />
                      </div>
                    </div>
                  </div>
                ) : photos.length === 0 ? (
                  <label className="flex cursor-pointer items-center gap-4 rounded-xl border-2 border-dashed border-zinc-300 bg-zinc-50/70 px-4 py-4 transition hover:border-[#0F766E] hover:bg-zinc-50 dark:border-[#323D3D] dark:bg-[#101414] dark:hover:border-teal-500">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white text-[#0F766E] shadow-2xs ring-1 ring-zinc-200/80 dark:bg-[#1D2424] dark:text-teal-400 dark:ring-[#272F2F]">
                      <Camera className="h-5 w-5" />
                    </span>
                    <div className="min-w-0 flex-1 text-left">
                      <p className="text-sm font-semibold text-zinc-900 dark:text-white">
                        Upload clear photos of the item
                      </p>
                      <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                        JPEG, PNG, or WebP · Up to 4 angles · Auto-compressed
                      </p>
                    </div>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      onChange={handleFileSelect}
                      className="hidden"
                    />
                  </label>
                ) : (
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    {photos.map((p, idx) => {
                      const src = getPhotoSrc(p);
                      const isScanning = scanningIndices.has(idx);
                      const scan = privacyScans.get(idx);
                      const activeBlurCount =
                        scan?.regions.filter((r) => r.enabled).length ?? 0;
                      const canEditBlur = rawPhotoUrls.has(idx);

                      return (
                        <div
                          key={idx}
                          className="group relative aspect-[4/3] overflow-hidden rounded-xl border border-zinc-200 bg-zinc-100 dark:border-[#272F2F] dark:bg-[#1D2424]"
                        >
                          {src && (
                            <img
                              src={src}
                              alt={`Upload preview ${idx + 1}`}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                          )}

                          {isScanning && (
                            <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-zinc-950/65 px-2 text-center text-white backdrop-blur-[2px]">
                              <Loader2 className="h-5 w-5 animate-spin text-teal-300" />
                              <span className="text-[10px] font-semibold leading-tight">
                                AI blurring sensitive ID info...
                              </span>
                            </div>
                          )}

                          {!isScanning && activeBlurCount > 0 && (
                            <span className="pointer-events-none absolute top-1.5 left-1.5 inline-flex items-center gap-1 rounded-md bg-[#0F766E]/90 px-1.5 py-0.5 text-[10px] font-semibold text-white shadow-2xs">
                              <Lock className="h-2.5 w-2.5" />
                              <span>Blurred ({activeBlurCount})</span>
                            </span>
                          )}

                          {idx === 0 && !isScanning && (
                            <span className="pointer-events-none absolute bottom-1.5 left-1.5 rounded-md bg-zinc-950/75 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                              Cover
                            </span>
                          )}

                          {canEditBlur && !isScanning && (
                            <button
                              type="button"
                              onClick={() => setEditingBlurIdx(idx)}
                              title="Inspect or adjust privacy blur"
                              className="absolute right-1.5 bottom-1.5 inline-flex items-center gap-1 rounded-md bg-zinc-950/80 px-1.5 py-0.5 text-[10px] font-semibold text-white transition hover:bg-[#0F766E]"
                            >
                              <EyeOff className="h-2.5 w-2.5" />
                              <span>Blur</span>
                            </button>
                          )}

                          <button
                            type="button"
                            aria-label="Remove photo"
                            onClick={() => removePhoto(idx)}
                            className="absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-lg bg-zinc-950/75 text-white transition hover:bg-[#C2410C]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      );
                    })}
                    {Array.from({
                      length: Math.min(uploadingCount, Math.max(0, 4 - photos.length)),
                    }).map((_, uIdx) => (
                      <div
                        key={`uploading-${uIdx}`}
                        className="flex aspect-[4/3] flex-col items-center justify-center gap-1.5 rounded-xl border border-[#0F766E]/35 bg-[#E6F4F1]/60 px-2 text-center text-[#0F766E] dark:border-teal-800/60 dark:bg-[#0B2E2B]/55 dark:text-teal-300"
                      >
                        <Loader2 className="h-5 w-5 animate-spin" />
                        <span className="text-[11px] font-semibold">
                          Uploading...
                        </span>
                      </div>
                    ))}
                    {photos.length + uploadingCount < 4 && (
                      <label className="flex aspect-[4/3] cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-zinc-300 bg-zinc-50/70 text-zinc-500 transition hover:border-[#0F766E] hover:text-[#0F766E] dark:border-[#323D3D] dark:bg-[#101414] dark:text-zinc-400 dark:hover:border-teal-500 dark:hover:text-teal-400">
                        <Plus className="h-4 w-4" />
                        <span className="text-[11px] font-semibold">
                          Add photo
                        </span>
                        <input
                          type="file"
                          accept="image/*"
                          multiple
                          disabled={isUploadingPhotos}
                          onChange={handleFileSelect}
                          className="hidden"
                        />
                      </label>
                    )}
                  </div>
                )}

                {(shouldAutoPrivacyBlur || privacyScans.size > 0) && (
                  <div className="mt-3 space-y-2 rounded-xl border border-[#0F766E]/25 bg-[#E6F4F1]/60 p-3 text-xs dark:border-teal-900/50 dark:bg-[#0B2E2B]/50">
                    <div className="flex items-start gap-2.5">
                      <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#0F766E] dark:text-teal-300" />
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="font-semibold text-[#0F766E] dark:text-teal-200">
                          Smart ID &amp; Document Privacy Blur Active
                        </p>
                        <p className="text-[11px] leading-relaxed text-[#18181B]/80 dark:text-zinc-300">
                          AI automatically detects and blurs sensitive fields
                          (ID/passport numbers, dates of birth, barcodes, MRZ
                          lines, addresses) while keeping the holder&apos;s
                          photo &amp; name visible so the owner can recognize
                          it.
                        </p>
                        {Array.from(privacyScans.entries()).map(
                          ([idx, scan]) => {
                            const hiddenLabels = scan.regions
                              .filter((r) => r.enabled)
                              .map((r) => r.label);
                            return (
                              <div
                                key={idx}
                                className="mt-1.5 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/85 px-2.5 py-1.5 text-[11px] dark:bg-[#141A1A]/90"
                              >
                                <div className="min-w-0">
                                  <span className="font-semibold text-[#18181B] dark:text-white">
                                    Photo {idx + 1} ({scan.documentType}):
                                  </span>{" "}
                                  <span className="text-[#52525B] dark:text-zinc-400">
                                    {hiddenLabels.length > 0
                                      ? `Hidden ${hiddenLabels.join(", ")}`
                                      : scan.summary}
                                  </span>
                                  {scan.keptVisible.length > 0 && (
                                    <span className="ml-1 inline-flex items-center gap-0.5 text-[#0F766E] dark:text-teal-400">
                                      <Sparkles className="h-2.5 w-2.5" />
                                      Kept: {scan.keptVisible.join(", ")}
                                    </span>
                                  )}
                                </div>
                                {rawPhotoUrls.has(idx) && (
                                  <button
                                    type="button"
                                    onClick={() => setEditingBlurIdx(idx)}
                                    className="shrink-0 font-semibold text-[#0F766E] hover:underline dark:text-teal-300"
                                  >
                                    Adjust Blur
                                  </button>
                                )}
                              </div>
                            );
                          },
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {privacyWarning && (
                  <div className="mt-2 rounded-xl border border-[#C2410C]/30 bg-[#FFF1EB] px-3 py-2 text-[11px] text-[#9A3412] dark:border-orange-900/50 dark:bg-[#2E160B] dark:text-orange-200">
                    {privacyWarning}
                  </div>
                )}
              </div>

              {/* Core Item Fields */}
              <div className="space-y-4 border-t border-zinc-100 pt-4 dark:border-[#222A2A]">
                <div>
                  <label
                    htmlFor="report-title"
                    className="mb-1.5 block text-xs font-semibold text-zinc-900 dark:text-zinc-100"
                  >
                    Item title <span className="text-[#C2410C]">*</span>
                  </label>
                  <input
                    id="report-title"
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g., Matte black Sony wireless headphones"
                    className="w-full rounded-xl border border-zinc-200 bg-white px-3.5 py-2.5 text-sm text-zinc-900 outline-none transition placeholder:text-zinc-400 focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 dark:border-[#272F2F] dark:bg-[#0E1111] dark:text-white dark:focus:border-teal-500"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="report-category"
                      className="mb-1.5 block text-xs font-semibold text-zinc-900 dark:text-zinc-100"
                    >
                      Category
                    </label>
                    <select
                      id="report-category"
                      value={category}
                      onChange={(e) => {
                        const nextCat = e.target.value as ItemCategory;
                        setCategory(nextCat);
                        triggerScanForExistingPhotos(type, nextCat);
                      }}
                      className="w-full rounded-xl border border-zinc-200 bg-white px-3.5 py-2.5 text-sm text-zinc-900 outline-none transition focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 dark:border-[#272F2F] dark:bg-[#0E1111] dark:text-white dark:focus:border-teal-500"
                    >
                      {ITEM_CATEGORIES.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="report-brand"
                      className="mb-1.5 block text-xs font-semibold text-zinc-900 dark:text-zinc-100"
                    >
                      Brand{" "}
                      <span className="font-normal text-zinc-400">
                        (optional)
                      </span>
                    </label>
                    <input
                      id="report-brand"
                      type="text"
                      value={brand}
                      onChange={(e) => setBrand(e.target.value)}
                      placeholder="e.g., Apple, Hydro Flask, Coach"
                      className="w-full rounded-xl border border-zinc-200 bg-white px-3.5 py-2.5 text-sm text-zinc-900 outline-none transition placeholder:text-zinc-400 focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 dark:border-[#272F2F] dark:bg-[#0E1111] dark:text-white dark:focus:border-teal-500"
                    />
                  </div>
                </div>

                {/* Tactile Color Swatch Selector */}
                <div>
                  <div className="mb-2 flex items-center justify-between text-xs">
                    <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                      Primary color
                    </span>
                    <span className="font-medium text-zinc-500 dark:text-zinc-400">
                      {colorName}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {ITEM_COLORS.map((c) => {
                      const active = colorName === c.name;
                      return (
                        <button
                          key={c.name}
                          type="button"
                          onClick={() => setColorName(c.name)}
                          title={c.name}
                          aria-label={`Select color ${c.name}`}
                          aria-pressed={active}
                          className={`group flex h-8 w-8 items-center justify-center rounded-full border transition ${
                            active
                              ? "border-zinc-900 ring-2 ring-[#0F766E]/35 dark:border-white dark:ring-teal-400/40"
                              : "border-transparent hover:border-zinc-300 dark:hover:border-zinc-600"
                          }`}
                        >
                          <span
                            className="flex h-6 w-6 items-center justify-center rounded-full border border-black/15"
                            style={{ backgroundColor: c.hex }}
                          >
                            {active && (
                              <Check
                                className={`h-3.5 w-3.5 stroke-[2.75] ${
                                  c.name === "White" ||
                                  c.name === "Silver" ||
                                  c.name === "Tan"
                                    ? "text-zinc-900"
                                    : "text-white"
                                }`}
                              />
                            )}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="report-description"
                    className="mb-1.5 block text-xs font-semibold text-zinc-900 dark:text-zinc-100"
                  >
                    Public description
                  </label>
                  <textarea
                    id="report-description"
                    rows={3}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Describe size, material, or general condition — keep one unique mark private for Step 3."
                    className="w-full rounded-xl border border-zinc-200 bg-white px-3.5 py-2.5 text-sm text-zinc-900 outline-none transition placeholder:text-zinc-400 focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 dark:border-[#272F2F] dark:bg-[#0E1111] dark:text-white dark:focus:border-teal-500"
                  />
                </div>
              </div>
            </div>
          )}

          {/* STEP 2: LOCATION & TIME */}
          {step === 1 && (
            <div className="space-y-5">
              <div className="space-y-2.5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    Pin approximate area <span className="text-[#C2410C]">*</span>
                  </span>
                  <div className="flex items-center gap-2">
                    {userLocation && !pickedPoint && (
                      <button
                        type="button"
                        onClick={() => {
                          setPickedPoint({
                            lat: userLocation.lat,
                            lng: userLocation.lng,
                          });
                          if (!locationNote.trim() && userLocation.label) {
                            setLocationNote(userLocation.label);
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded-md bg-[#E6F4F1] px-2 py-0.5 text-[11px] font-semibold text-[#0F766E] transition hover:bg-[#D2ECE6] dark:bg-[#0B2E2B] dark:text-teal-300"
                      >
                        <LocateFixed className="h-3 w-3" />
                        <span>Use my location</span>
                      </button>
                    )}
                    <span className="tabular-nums text-xs text-zinc-500 dark:text-zinc-400">
                      {pickedPoint
                        ? `${pickedPoint.lat.toFixed(4)}, ${pickedPoint.lng.toFixed(4)}`
                        : "Click map or tap GPS icon"}
                    </span>
                  </div>
                </div>

                {!userLocation &&
                  !pickedPoint &&
                  (locationStatus === "denied" ||
                    locationStatus === "unavailable") && (
                    <div className="flex items-center justify-between gap-2.5 rounded-xl border border-[#0F766E]/25 bg-[#F2FAF8] px-3 py-2 text-xs text-[#0F766E] dark:border-teal-800/60 dark:bg-[#0B2E2B] dark:text-teal-300">
                      <span className="min-w-0 leading-snug">
                        Location access is off — tap Enable or click the map to
                        pin the location.
                      </span>
                      <button
                        type="button"
                        disabled={enablingLocation}
                        onClick={async () => {
                          setEnablingLocation(true);
                          const loc = await refreshUserLocation({
                            interactive: true,
                          });
                          setEnablingLocation(false);
                          if (loc) {
                            setPickedPoint({ lat: loc.lat, lng: loc.lng });
                            if (!locationNote.trim() && loc.label) {
                              setLocationNote(loc.label);
                            }
                            showToast(`Pinned: ${loc.label}`, "success");
                          } else {
                            showToast(
                              "Location permission blocked — search or tap the map to pin",
                              "info",
                            );
                          }
                        }}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#0F766E] px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-[#0D5E57] disabled:opacity-60 dark:bg-teal-600 dark:hover:bg-teal-500"
                      >
                        {enablingLocation ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <LocateFixed className="h-3 w-3" />
                        )}
                        <span>Enable</span>
                      </button>
                    </div>
                  )}

                <InteractiveMap
                  center={pickedPoint ?? userLocation ?? DEFAULT_CENTER}
                  zoom={pickedPoint ? 15 : userLocation ? 14 : 12}
                  selectedPoint={pickedPoint}
                  heightClassName="h-60 sm:h-64"
                  onMapClick={(pt) => {
                    setPickedPoint({ lat: pt.lat, lng: pt.lng });
                    if (!locationNote.trim()) {
                      setLocationNote(pt.label);
                    }
                    if (!userLocation) {
                      rememberUserLocation(pt, "picked");
                    }
                  }}
                />
              </div>

              <div className="space-y-4 border-t border-zinc-100 pt-4 dark:border-[#222A2A]">
                <div>
                  <label
                    htmlFor="report-location-note"
                    className="mb-1.5 block text-xs font-semibold text-zinc-900 dark:text-zinc-100"
                  >
                    Landmark or area note
                  </label>
                  <input
                    id="report-location-note"
                    type="text"
                    value={locationNote}
                    onChange={(e) => setLocationNote(e.target.value)}
                    placeholder="e.g., Central Metro North Gate, Elm Street Café patio"
                    className="w-full rounded-xl border border-zinc-200 bg-white px-3.5 py-2.5 text-sm text-zinc-900 outline-none transition placeholder:text-zinc-400 focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 dark:border-[#272F2F] dark:bg-[#0E1111] dark:text-white dark:focus:border-teal-500"
                  />
                </div>

                <div>
                  <div className="mb-2 flex items-center justify-between text-xs">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-zinc-900 dark:text-zinc-100">
                      <Clock className="h-3.5 w-3.5 text-zinc-400" />
                      <span>
                        When was it {isLost ? "last seen" : "found"}?
                      </span>
                    </span>
                    <span className="text-zinc-500 dark:text-zinc-400">
                      {
                        TIME_PRESETS.find((t) => t.value === hoursAgo)
                          ?.fullLabel
                      }
                    </span>
                  </div>
                  <div className="grid grid-cols-5 gap-1 rounded-xl bg-zinc-100 p-1 dark:bg-[#0E1111]">
                    {TIME_PRESETS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setHoursAgo(opt.value)}
                        className={`min-h-[34px] whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-semibold transition ${
                          hoursAgo === opt.value
                            ? "bg-white text-zinc-900 shadow-2xs dark:bg-[#1D2424] dark:text-white"
                            : "text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: OWNERSHIP VERIFICATION & REVIEW */}
          {step === 2 && (
            <div className="space-y-5">
              <div className="rounded-xl border border-zinc-200/80 bg-zinc-50/80 p-4 dark:border-[#272F2F] dark:bg-[#101414]">
                <div className="flex items-start gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#E6F4F1] text-[#0F766E] dark:bg-[#0B2E2B] dark:text-teal-400">
                    <ShieldCheck className="h-4.5 w-4.5" />
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-zinc-900 dark:text-white">
                      Private ownership check
                    </h3>
                    <p className="mt-0.5 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
                      {type === "found"
                        ? "Ask one detail only the true owner would know. Claimants must answer this before you approve a handover."
                        : "Add a verification question so anyone who contacts you can prove they actually have your item."}
                    </p>
                  </div>
                </div>
              </div>

              <div>
                <label
                  htmlFor="report-verification"
                  className="mb-1.5 block text-xs font-semibold text-zinc-900 dark:text-zinc-100"
                >
                  Verification question <span className="text-[#C2410C]">*</span>
                </label>
                <textarea
                  id="report-verification"
                  rows={3}
                  value={verificationQuestion}
                  onChange={(e) => setVerificationQuestion(e.target.value)}
                  placeholder="e.g., What engraving, sticker, or serial digits are inside the case?"
                  className="w-full rounded-xl border border-zinc-200 bg-white px-3.5 py-2.5 text-sm text-zinc-900 outline-none transition placeholder:text-zinc-400 focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 dark:border-[#272F2F] dark:bg-[#0E1111] dark:text-white dark:focus:border-teal-500"
                />
              </div>

              <div>
                <p className="mb-2 text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  Use a quick template
                </p>
                <div className="divide-y divide-zinc-100 overflow-hidden rounded-xl border border-zinc-200/80 bg-white dark:divide-[#222A2A] dark:border-[#272F2F] dark:bg-[#101414]">
                  {QUESTION_TEMPLATES.map((tpl) => {
                    const selected = verificationQuestion.trim() === tpl;
                    return (
                      <button
                        key={tpl}
                        type="button"
                        onClick={() => setVerificationQuestion(tpl)}
                        className={`flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left text-xs transition ${
                          selected
                            ? "bg-[#E6F4F1]/60 font-semibold text-[#0F766E] dark:bg-[#0B2E2B]/60 dark:text-teal-300"
                            : "text-zinc-700 hover:bg-zinc-50 dark:text-zinc-300 dark:hover:bg-[#181E1E]"
                        }`}
                      >
                        <span className="leading-snug">{tpl}</span>
                        {selected ? (
                          <Check className="h-3.5 w-3.5 shrink-0 text-[#0F766E] dark:text-teal-400" />
                        ) : (
                          <Plus className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Compact Pre-Publish Summary */}
              <div className="border-t border-zinc-100 pt-4 dark:border-[#222A2A]">
                <p className="mb-2 text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  Report preview
                </p>
                <div className="flex items-center gap-3.5 rounded-xl bg-zinc-50 p-3 dark:bg-[#101414]">
                  <div className="h-14 w-16 shrink-0 overflow-hidden rounded-lg bg-zinc-200/70 dark:bg-[#1D2424]">
                    {coverThumb ? (
                      <img
                        src={coverThumb}
                        alt="Report cover"
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <Package className="m-auto h-full w-5 text-zinc-400" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold">
                      <span className={accentStepTextClass}>
                        {isLost ? "Lost" : "Found"}
                      </span>
                      <span className="text-zinc-300 dark:text-zinc-600">·</span>
                      <span className="text-zinc-500 dark:text-zinc-400">
                        {categoryLabel(category)}
                      </span>
                      <span className="text-zinc-300 dark:text-zinc-600">·</span>
                      <span className="text-zinc-500 dark:text-zinc-400">
                        {colorName}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-sm font-bold text-zinc-900 dark:text-white">
                      {title.trim() || "Untitled item"}
                    </p>
                    <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">
                      {locationNote.trim() || "Marked location"} ·{" "}
                      {photos.length} photo{photos.length === 1 ? "" : "s"}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-[#C2410C]/25 bg-[#FFF1EB] px-3.5 py-2.5 text-xs font-medium text-[#9A3412] dark:border-orange-900/50 dark:bg-[#2E160B] dark:text-orange-200"
            >
              {error}
            </div>
          )}
        </div>

        {/* Sticky Footer Actions */}
        <div className="flex items-center justify-between gap-3 border-t border-zinc-200/80 bg-white px-5 py-3.5 sm:px-7 dark:border-[#272F2F] dark:bg-[#151A1A]">
          {step > 0 ? (
            <button
              type="button"
              onClick={() => {
                setError(null);
                setStep((s) => s - 1);
              }}
              className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-xl border border-zinc-200 px-4 py-2 text-sm font-semibold text-zinc-700 transition hover:bg-zinc-50 dark:border-[#272F2F] dark:text-zinc-200 dark:hover:bg-[#1D2424]"
            >
              <ArrowLeft className="h-4 w-4 shrink-0" />
              <span>Back</span>
            </button>
          ) : (
            <span className="text-xs text-zinc-400 dark:text-zinc-500">
              Step 1 of 3
            </span>
          )}

          {step < 2 ? (
            <button
              type="button"
              disabled={isPrivacyScanning || isUploadingPhotos}
              onClick={() => {
                if (validateStep(step)) setStep((s) => s + 1);
              }}
              className={`inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-xl px-5 py-2 text-sm font-semibold text-white transition disabled:opacity-60 ${accentBtnClass}`}
            >
              {(isUploadingPhotos || isPrivacyScanning) && (
                <Loader2 className="h-4 w-4 animate-spin shrink-0" />
              )}
              <span>
                {isUploadingPhotos
                  ? "Uploading Photos..."
                  : isPrivacyScanning
                    ? "Protecting Document..."
                    : step === 0
                      ? "Continue to Location"
                      : "Continue to Verification"}
              </span>
              {!isUploadingPhotos && !isPrivacyScanning && (
                <ArrowRight className="h-4 w-4 shrink-0" />
              )}
            </button>
          ) : (
            <button
              type="button"
              disabled={submitting || isPrivacyScanning || isUploadingPhotos}
              onClick={handleSubmit}
              className={`inline-flex min-h-[40px] items-center gap-2 whitespace-nowrap rounded-xl px-5 py-2 text-sm font-semibold text-white transition disabled:opacity-60 ${accentBtnClass}`}
            >
              {submitting || isUploadingPhotos || isPrivacyScanning ? (
                <Loader2 className="h-4 w-4 animate-spin shrink-0" />
              ) : (
                <Check className="h-4 w-4 shrink-0" />
              )}
              <span>
                {isUploadingPhotos
                  ? "Uploading Photos..."
                  : editingReport
                    ? "Save Changes"
                    : "Publish Report"}
              </span>
            </button>
          )}
        </div>
      </div>

      {editingBlurIdx !== null && rawPhotoUrls.has(editingBlurIdx) && (
        <DocumentBlurModal
          open
          onClose={() => setEditingBlurIdx(null)}
          originalDataUrl={rawPhotoUrls.get(editingBlurIdx)!}
          scan={privacyScans.get(editingBlurIdx) ?? null}
          onRescan={async () => {
            const rawUrl = rawPhotoUrls.get(editingBlurIdx);
            if (!rawUrl) return null;
            return runSmartPrivacyScan(editingBlurIdx, rawUrl);
          }}
          onApply={(nextRegions, blurredResult) => {
            const targetIdx = editingBlurIdx;
            setPrivacyScans((prev) => {
              const next = new Map(prev);
              const existing = next.get(targetIdx);
              next.set(targetIdx, {
                isIdentityDocument:
                  existing?.isIdentityDocument ?? nextRegions.length > 0,
                documentType: existing?.documentType ?? "Protected Document",
                keptVisible: existing?.keptVisible ?? [],
                summary:
                  nextRegions.filter((r) => r.enabled).length > 0
                    ? `Blurred ${nextRegions.filter((r) => r.enabled).length} sensitive areas.`
                    : "No blur regions applied.",
                regions: nextRegions,
                model: existing?.model,
              });
              return next;
            });
            setPhotos((prev) =>
              prev.map((item, i) =>
                i === targetIdx
                  ? { ...item, previewDataUrl: blurredResult.dataUrl }
                  : item,
              ),
            );
            setPhotoBlobs((prev) => {
              const next = new Map(prev);
              next.set(targetIdx, blurredResult.blob);
              return next;
            });
            showToast("Privacy blur updated", "success");
          }}
        />
      )}
    </ModalFrame>
  );
}
