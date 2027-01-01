import { isAndroidApp } from "@/lib/runtime";
import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Camera,
  Check,
  ChevronDown,
  Clock,
  EyeOff,
  Gift,
  Handshake,
  Loader2,
  LocateFixed,
  Lock,
  MapPin,
  MessageSquare,
  Package,
  PackageCheck,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  X,
} from "lucide-react";
import {
  CategoryPickerModal,
  getCategoryIcon,
} from "@/components/CategoryPickerModal";
import { DocumentBlurModal } from "@/components/DocumentBlurModal";
import { FitImage } from "@/components/FitImage";
import { InteractiveMap } from "@/components/InteractiveMap";
import { PrivacyProtectionOverlay } from "@/components/PrivacyProtectionOverlay";
import { useToast } from "@/components/ToastProvider";
import { useRefind } from "@/context/RefindContext";
import { DEFAULT_CENTER, isCoordinateLabel } from "@/lib/geo";
import { compressImageFile, getPhotoSrc } from "@/lib/matching";
import {
  PRIVACY_BLUR_CATEGORIES,
  bindPrivateMatchDoc,
  redactDocumentImageViaBackend,
  stagePrivateMatchDoc,
  type DocumentPrivacyScan,
} from "@/lib/privacyBlur";
import {
  ITEM_COLORS,
  categoryLabel,
  findItemColor,
  type ContactPreference,
  type CustodyStatus,
  type ItemCategory,
  type ItemPhoto,
  type ItemReport,
  type ReportType,
} from "@/types/refind";

const DEFAULT_QUESTION_TEMPLATES = [
  "What sticker, engraving, or scuff mark is on the item?",
  "What unique detail isn't visible in the photo?",
  "Any specific wear, tag, or accessory attached to it?",
];

const CATEGORY_QUESTION_TEMPLATES: Partial<Record<ItemCategory, string[]>> = {
  documents: [
    "What are the last 3 digits or letters on the document?",
    "Which organization, school, or year issued it?",
    "What is printed on the back side not shown in the photo?",
  ],
  electronics: [
    "What is the lockscreen wallpaper or profile name?",
    "What sticker, engraving, or mark is on the back or case?",
    "What are the last 4 characters of the serial number?",
  ],
  wallets: [
    "Which cards or IDs are tucked inside?",
    "What is inside the zipper or coin pocket?",
    "Any small note, photo, or ticket kept inside?",
  ],
  bags: [
    "What items are inside the main compartment or front pocket?",
    "What color is the inner lining or zipper tag?",
    "Any keychain, pin, or stain on the strap or bottom?",
  ],
  keysAndIds: [
    "How many keys are on the ring and what charm is attached?",
    "What color cap, label, or lanyard is attached?",
    "What is the last 3 digits or issuer on the card/tag?",
  ],
  eyewear: [
    "What brand or color is the case or cloth?",
    "Is it prescription, blue-light, or tinted?",
    "Any mark or loose hinge on the arms?",
  ],
  jewelry: [
    "Is there an engraving or maker's mark inside?",
    "What type of clasp or stone detail does it have?",
    "Roughly what size or length is it?",
  ],
  clothing: [
    "What size is printed on the inside tag?",
    "Any name, label, or small mark inside the pocket?",
    "What material detail or button is unique to it?",
  ],
  drinkware: [
    "What sticker, dent, or writing is on the bottle?",
    "What color is the lid or inside straw/ring?",
    "Any mark or initials on the bottom?",
  ],
  umbrellas: [
    "What color or material is the handle/strap?",
    "Any print or tag inside the canopy?",
    "What type of sleeve or button does it have?",
  ],
  books: [
    "Is there a name, bookmark, or note inside the cover?",
    "Which page has writing, highlights, or tabs?",
    "Any sticker or crease on the back cover?",
  ],
  sports: [
    "What size, grip color, or marking is on it?",
    "Any initials or tape wrapped around it?",
    "What brand detail or scuff identifies yours?",
  ],
  pets: [
    "What text or number is engraved on the collar tag?",
    "Any distinct marking, paw color, or harness detail?",
    "What name does the pet respond to?",
  ],
  medical: [
    "What name, pharmacy, or pouch color is on the case?",
    "What items are stored inside the pouch?",
    "Any unique label or note attached?",
  ],
  accessories: [
    "Any engraving, scratch, or extra charm attached?",
    "What unique detail is on the clasp or strap?",
    "What else was kept with or inside it?",
  ],
};

function getQuestionTemplates(category: ItemCategory | null): string[] {
  if (category && CATEGORY_QUESTION_TEMPLATES[category]) {
    return CATEGORY_QUESTION_TEMPLATES[category]!;
  }
  return DEFAULT_QUESTION_TEMPLATES;
}

const CONTACT_OPTIONS: ReadonlyArray<{
  value: ContactPreference;
  label: string;
  desc: string;
}> = [
  {
    value: "in_app_chat",
    label: "In-app chat",
    desc: "Safest — coordinate privately inside ReFind",
  },
  {
    value: "public_meetup",
    label: "Public meetup",
    desc: "Meet at a busy nearby landmark or café",
  },
  {
    value: "desk_dropoff",
    label: "Desk drop-off",
    desc: "Finder can leave it at a security or front desk",
  },
];

const TIME_PRESETS = [
  { label: "< 1h", fullLabel: "Within 1 hour", value: 1 },
  { label: "2h ago", fullLabel: "~2 hours ago", value: 2 },
  { label: "6h ago", fullLabel: "~6 hours ago", value: 6 },
  { label: "Yesterday", fullLabel: "Yesterday", value: 24 },
  { label: "3d ago", fullLabel: "3 days ago", value: 72 },
] as const;

export function ReportPage() {
  const {
    reportModalOpen,
    reportModalInitialType,
    editingReport,
    openReportModal,
  } = useRefind();

  useEffect(() => {
    if (!reportModalOpen) openReportModal();
  }, [openReportModal, reportModalOpen]);

  if (!reportModalOpen) return null;

  const formKey = editingReport
    ? `edit-${editingReport.id}`
    : `new-${reportModalInitialType}`;

  return (
    <ReportPageInner
      key={formKey}
      initialType={reportModalInitialType}
      editingReport={editingReport}
    />
  );
}

function ReportPageInner({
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
  const navigate = useNavigate();
  const [enablingLocation, setEnablingLocation] = useState(false);

  const [step, setStep] = useState(0);
  const [type, setType] = useState<ReportType>(
    editingReport?.type ?? initialType,
  );
  const [title, setTitle] = useState(editingReport?.title ?? "");
  const [category, setCategory] = useState<ItemCategory | null>(
    editingReport?.category ?? null,
  );
  const [colorName, setColorName] = useState(editingReport?.colorName ?? "");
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
  const [blurMode, setBlurMode] = useState<"ai" | "manual">(isAndroidApp ? "manual" : "ai");
  const scanPromisesRef = useRef<
    Map<number, Promise<DocumentPrivacyScan | null>>
  >(new Map());
  const scanAttemptedKeysRef = useRef<Set<string>>(new Set());
  const photosRef = useRef<ItemPhoto[]>(photos);
  const photoBlobsRef = useRef<Map<number, Blob>>(photoBlobs);
  const rawPhotoUrlsRef = useRef<Map<number, string>>(rawPhotoUrls);
  const privacyScansRef = useRef<Map<number, DocumentPrivacyScan>>(privacyScans);
  const blurModeRef = useRef<"ai" | "manual">(blurMode);
  const privateMatchRefsRef = useRef<Map<number, string>>(new Map());
  const originalMatchUrlsRef = useRef<Map<number, string>>(new Map());

  useEffect(() => {
    photosRef.current = photos;
  }, [photos]);
  useEffect(() => {
    photoBlobsRef.current = photoBlobs;
  }, [photoBlobs]);
  useEffect(() => {
    rawPhotoUrlsRef.current = rawPhotoUrls;
  }, [rawPhotoUrls]);
  useEffect(() => {
    privacyScansRef.current = privacyScans;
  }, [privacyScans]);
  useEffect(() => {
    blurModeRef.current = blurMode;
  }, [blurMode]);

  const [pickedPoint, setPickedPoint] = useState<{
    lat: number;
    lng: number;
  } | null>(
    editingReport
      ? { lat: editingReport.lat, lng: editingReport.lng }
      : null,
  );
  const [locationNote, setLocationNote] = useState(
    editingReport?.locationNote && !isCoordinateLabel(editingReport.locationNote)
      ? editingReport.locationNote
      : "",
  );
  const lastAutoLocationRef = useRef<string>("");
  const [hoursAgo, setHoursAgo] = useState(2);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [step]);

  const [verificationQuestion, setVerificationQuestion] = useState(
    editingReport?.type === "lost" ? "" : editingReport?.verificationQuestion ?? "",
  );
  const [custodyStatus, setCustodyStatus] = useState<CustodyStatus>(
    editingReport?.custodyStatus ?? "with_finder",
  );
  const [custodyLocation, setCustodyLocation] = useState(
    editingReport?.custodyLocation ?? "",
  );
  const [contactPreference, setContactPreference] = useState<ContactPreference>(
    editingReport?.contactPreference ?? "in_app_chat",
  );
  const [rewardOffered, setRewardOffered] = useState(
    editingReport?.rewardOffered ?? false,
  );
  const [rewardLabel, setRewardLabel] = useState(
    editingReport?.rewardLabel ?? "",
  );
  const [privateProofNote, setPrivateProofNote] = useState(
    editingReport?.privateProofNote ??
      (editingReport?.type === "lost" ? editingReport.verificationQuestion : ""),
  );
  const [uploadingCount, setUploadingCount] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [publishStage, setPublishStage] = useState<
    "idle" | "blurring" | "posting" | "done"
  >("idle");
  const [publishProgress, setPublishProgress] = useState(0);
  const [blurProgress, setBlurProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);
  const [hasBlurStep, setHasBlurStep] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [topNotice, setTopNotice] = useState<string | null>(null);
  const topNoticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [categoryPickerOpen, setCategoryPickerOpen] = useState(false);

  useEffect(() => {
    return () => {
      if (topNoticeTimerRef.current) {
        clearTimeout(topNoticeTimerRef.current);
      }
    };
  }, []);

  // Smoothly creep progress toward 95%, hold there if the server needs more time,
  // and snap instantly to 100% when publishing finishes.
  useEffect(() => {
    if (publishStage === "idle") {
      setPublishProgress(0);
      return;
    }
    if (publishStage === "done") {
      setPublishProgress(100);
      return;
    }

    const interval = setInterval(() => {
      setPublishProgress((prev) => {
        if (prev >= 95) return 95;
        const targetCap = publishStage === "blurring" ? 64 : 95;
        if (prev >= targetCap) return prev;
        const remaining = targetCap - prev;
        const rate = publishStage === "blurring" ? 0.045 : 0.058;
        const step = Math.max(0.22, remaining * rate);
        return Math.min(targetCap, Math.round((prev + step) * 10) / 10);
      });
    }, 180);

    return () => clearInterval(interval);
  }, [publishStage]);

  function dismissTopNotice() {
    if (topNoticeTimerRef.current) {
      clearTimeout(topNoticeTimerRef.current);
      topNoticeTimerRef.current = null;
    }
    setTopNotice(null);
  }

  function showValidationError(message: string) {
    setError(message);
    setTopNotice(message);
    if (topNoticeTimerRef.current) {
      clearTimeout(topNoticeTimerRef.current);
    }
    topNoticeTimerRef.current = setTimeout(() => {
      setTopNotice(null);
      topNoticeTimerRef.current = null;
    }, 3600);
  }

  const isLost = type === "lost";
  const shouldAutoPrivacyBlur =
    category !== null && PRIVACY_BLUR_CATEGORIES.has(category);
  const isPrivacyScanning = scanningIndices.size > 0;
  const isUploadingPhotos = uploadingCount > 0;
  const pendingBlurCount = shouldAutoPrivacyBlur
    ? photos.filter(
        (_, idx) =>
          rawPhotoUrls.has(idx) && !privacyScans.has(idx),
      ).length
    : 0;
  const accentBtnClass = isLost
    ? "bg-[#D44800] hover:bg-[#B83E00] dark:bg-orange-600 dark:hover:bg-orange-500"
    : "bg-[#0F766E] hover:bg-[#0D5E57] dark:bg-teal-600 dark:hover:bg-teal-500";
  const accentStepBgClass = isLost
    ? "bg-[#D44800] text-white dark:bg-orange-600"
    : "bg-[#0F766E] text-white dark:bg-teal-600";
  const accentStepDoneClass = isLost
    ? "bg-[#FFF1EB] text-[#D44800] dark:bg-[#2E160B] dark:text-orange-300"
    : "bg-[#E6F4F1] text-[#0F766E] dark:bg-[#0B2E2B] dark:text-teal-300";
  const accentStepTextClass = isLost
    ? "text-[#D44800] dark:text-orange-400"
    : "text-[#0F766E] dark:text-teal-400";
  const accentLineClass = isLost
    ? "bg-[#D44800] dark:bg-orange-500"
    : "bg-[#0F766E] dark:bg-teal-500";
  const accentSoftIconBgClass = isLost
    ? "bg-[#FFF2EC] text-[#D44800] dark:bg-[#2E160B] dark:text-orange-400"
    : "bg-[#E6F4F1] text-[#0F766E] dark:bg-[#0B2E2B] dark:text-teal-400";
  const accentFocusClass = isLost
    ? "focus:border-[#D44800] focus:ring-2 focus:ring-[#D44800]/15 dark:focus:border-orange-500"
    : "focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 dark:focus:border-teal-500";
  const accentDashedHoverClass = isLost
    ? "hover:border-[#D44800]/65 dark:hover:border-orange-500"
    : "hover:border-[#0F766E]/65 dark:hover:border-teal-500";

  function photoKeyForScan(url: string): string {
    return `${url.length}:${url.slice(-36)}`;
  }

  function runSmartPrivacyScan(
    idx: number,
    originalDataUrl: string,
    force = false,
  ): Promise<DocumentPrivacyScan | null> {
    const existingPromise = scanPromisesRef.current.get(idx);
    if (existingPromise && !force) return existingPromise;

    const fingerprint = photoKeyForScan(originalDataUrl);
    scanAttemptedKeysRef.current.add(fingerprint);
    setPrivacyWarning(null);
    setScanningIndices((prev) => {
      const next = new Set(prev);
      next.add(idx);
      return next;
    });

    const task = (async (): Promise<DocumentPrivacyScan | null> => {
      try {
        // Backend saves original privately -> AI blurs sensitive info -> frontend auto-downloads blurred photo
        const result = await redactDocumentImageViaBackend(originalDataUrl);
        const {
          scan,
          dataUrl: blurredDataUrl,
          blob: blurredBlob,
          privateMatchRef,
        } = result;
        if (privateMatchRef) {
          privateMatchRefsRef.current.set(idx, privateMatchRef);
        }

        // If user switched to manual blur and already saved this photo while AI was running, keep manual version
        if (privacyScansRef.current.has(idx) && !force) {
          return privacyScansRef.current.get(idx) ?? scan;
        }

        // Verify this slot still holds the photo we started scanning
        if (rawPhotoUrlsRef.current.get(idx) !== originalDataUrl && !force) {
          return null;
        }

        setPrivacyScans((prev) => {
          const next = new Map(prev);
          next.set(idx, scan);
          privacyScansRef.current = next;
          return next;
        });
        setPhotos((prev) => {
          const next = prev.map((item, i) =>
            i === idx
              ? {
                  ...item,
                  label: `Privacy-protected ${scan.documentType}`,
                  previewDataUrl: blurredDataUrl,
                }
              : item,
          );
          photosRef.current = next;
          return next;
        });
        setPhotoBlobs((prev) => {
          const next = new Map(prev);
          next.set(idx, blurredBlob);
          photoBlobsRef.current = next;
          return next;
        });
        setRawPhotoUrls((prev) => {
          const next = new Map(prev);
          // Replace with blurred output so "Adjust Blur" never exposes the original after AI protection
          next.set(idx, blurredDataUrl);
          rawPhotoUrlsRef.current = next;
          return next;
        });
        scanAttemptedKeysRef.current.add(photoKeyForScan(blurredDataUrl));

        return scan;
      } catch (err) {
        setPrivacyWarning(
          err instanceof Error
            ? err.message
            : "AI privacy blur failed. Please retry or use Blur manually.",
        );
        return null;
      } finally {
        scanPromisesRef.current.delete(idx);
        setScanningIndices((prev) => {
          const next = new Set(prev);
          next.delete(idx);
          return next;
        });
      }
    })();

    scanPromisesRef.current.set(idx, task);
    return task;
  }

  // Kick off background AI privacy blur automatically when ID/document photos are present in AI mode
  useEffect(() => {
    if (!shouldAutoPrivacyBlur || blurMode !== "ai" || submitting) return;
    for (const [idx, url] of rawPhotoUrls.entries()) {
      if (privacyScans.has(idx)) continue;
      if (scanPromisesRef.current.has(idx)) continue;
      if (scanAttemptedKeysRef.current.has(photoKeyForScan(url))) continue;
      void runSmartPrivacyScan(idx, url);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blurMode, privacyScans, rawPhotoUrls, shouldAutoPrivacyBlur, submitting]);

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length === 0) return;
    setError(null);
    setPrivacyWarning(null);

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
        // Keep uploads instant; for ID/document categories, AI privacy blur runs automatically on publish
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
          rawPhotoUrlsRef.current = next;
          return next;
        });
        originalMatchUrlsRef.current.set(idx, dataUrl);
        setUploadingCount((prev) => Math.max(0, prev - 1));
        if (shouldAutoPrivacyBlur && blurModeRef.current === "ai") {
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
      privacyScansRef.current = next;
      return next;
    });
    const nextPromises = new Map<number, Promise<DocumentPrivacyScan | null>>();
    for (const [k, v] of scanPromisesRef.current.entries()) {
      if (k < index) nextPromises.set(k, v);
      else if (k > index) nextPromises.set(k - 1, v);
    }
    scanPromisesRef.current = nextPromises;
    const nextMatchRefs = new Map<number, string>();
    for (const [k, v] of privateMatchRefsRef.current.entries()) {
      if (k < index) nextMatchRefs.set(k, v);
      else if (k > index) nextMatchRefs.set(k - 1, v);
    }
    privateMatchRefsRef.current = nextMatchRefs;
    const nextOrigUrls = new Map<number, string>();
    for (const [k, v] of originalMatchUrlsRef.current.entries()) {
      if (k < index) nextOrigUrls.set(k, v);
      else if (k > index) nextOrigUrls.set(k - 1, v);
    }
    originalMatchUrlsRef.current = nextOrigUrls;
  }

  function validateStep(current: number): boolean {
    setError(null);
    if (current === 0) {
      if (isUploadingPhotos) {
        showValidationError(
          "Please wait a moment while your photos finish uploading.",
        );
        return false;
      }
      if (title.trim().length < 3) {
        showValidationError(
          "Give the item a short descriptive title (at least 3 characters).",
        );
        return false;
      }
      if (!category) {
        showValidationError("Select a category for this item.");
        return false;
      }
      return true;
    }
    if (current === 1) {
      if (!pickedPoint) {
        showValidationError(
          "Click on the map, use your current location, or search a place to mark the area.",
        );
        return false;
      }
      return true;
    }
    if (current === 2) {
      if (type === "found" && verificationQuestion.trim().length < 6) {
        showValidationError(
          "Add an ownership question (at least 6 characters) to prevent false claims.",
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
      dismissTopNotice();
      setStep(targetStep);
      return;
    }
    for (let s = step; s < targetStep; s++) {
      if (!validateStep(s)) return;
    }
    setStep(targetStep);
  }

  async function handleSubmit() {
    if (!category) {
      setStep(0);
      showValidationError("Select a category for this item.");
      return;
    }
    if (!validateStep(2)) return;
    if (isUploadingPhotos) {
      showValidationError("Please wait while your photos finish uploading.");
      return;
    }
    if (shouldAutoPrivacyBlur && blurMode === "manual") {
      const firstUnreviewed = photos.findIndex(
        (_, idx) => rawPhotoUrls.has(idx) && !privacyScans.has(idx),
      );
      if (firstUnreviewed !== -1) {
        setStep(0);
        setEditingBlurIdx(firstUnreviewed);
        showValidationError(
          "Review and save your manual blur on this ID photo before publishing.",
        );
        return;
      }
    }
    if (user.isGuest) {
      setAuthModalOpen(true);
      showValidationError("Sign in or create an account to publish reports.");
      return;
    }

    setSubmitting(true);
    setError(null);
    setPrivacyWarning(null);

    try {
      let finalPhotos = photosRef.current;
      let finalPhotoBlobs = new Map(photoBlobsRef.current);
      let didBlur = false;

      // Await any background AI blur scans still in flight, then blur any remaining unblurred ID photos
      if (shouldAutoPrivacyBlur && blurMode === "ai") {
        const inFlight = Array.from(scanPromisesRef.current.values());
        const remainingCount = photosRef.current.filter(
          (_, idx) =>
            rawPhotoUrlsRef.current.has(idx) && !privacyScansRef.current.has(idx),
        ).length;

        if (inFlight.length > 0 || remainingCount > 0) {
          didBlur = true;
          setHasBlurStep(true);
          setPublishStage("blurring");
          setPublishProgress((prev) => Math.max(prev, inFlight.length > 0 ? 28 : 6));
          setBlurProgress({
            current: 0,
            total: Math.max(inFlight.length, remainingCount),
          });
        }

        if (inFlight.length > 0) {
          await Promise.allSettled(inFlight);
        }

        const latestRawUrls = new Map(rawPhotoUrlsRef.current);
        const latestScans = new Map(privacyScansRef.current);
        const latestPhotos = [...photosRef.current];
        const latestBlobs = new Map(photoBlobsRef.current);

        const indicesToBlur = latestPhotos
          .map((_, idx) => idx)
          .filter((idx) => latestRawUrls.has(idx) && !latestScans.has(idx));

        for (let stepIdx = 0; stepIdx < indicesToBlur.length; stepIdx++) {
          const photoIdx = indicesToBlur[stepIdx];
          const originalDataUrl = latestRawUrls.get(photoIdx);
          if (!originalDataUrl) continue;

          setBlurProgress({
            current: stepIdx + 1,
            total: indicesToBlur.length,
          });

          try {
            const {
              scan,
              dataUrl: blurredDataUrl,
              blob: blurredBlob,
              privateMatchRef,
            } = await redactDocumentImageViaBackend(originalDataUrl);
            if (privateMatchRef) {
              privateMatchRefsRef.current.set(photoIdx, privateMatchRef);
            }

            latestScans.set(photoIdx, scan);
            latestPhotos[photoIdx] = {
              ...latestPhotos[photoIdx],
              label: `Privacy-protected ${scan.documentType}`,
              previewDataUrl: blurredDataUrl,
            };
            latestBlobs.set(photoIdx, blurredBlob);
            latestRawUrls.set(photoIdx, blurredDataUrl);

            setPrivacyScans(new Map(latestScans));
            setPhotos([...latestPhotos]);
            setPhotoBlobs(new Map(latestBlobs));
            setRawPhotoUrls(new Map(latestRawUrls));
            privacyScansRef.current = new Map(latestScans);
            photosRef.current = [...latestPhotos];
            photoBlobsRef.current = new Map(latestBlobs);
            rawPhotoUrlsRef.current = new Map(latestRawUrls);

            const floorPct = Math.round(
              ((stepIdx + 1) / indicesToBlur.length) * 60,
            );
            setPublishProgress((prev) => Math.max(prev, floorPct));
          } catch (blurErr) {
            const msg =
              blurErr instanceof Error
                ? blurErr.message
                : "AI privacy blur could not process this ID photo.";
            throw new Error(
              `${msg} For your privacy, the unblurred photo was not published. Try again or switch to "Blur manually".`,
            );
          }
        }

        finalPhotos = latestPhotos;
        finalPhotoBlobs = latestBlobs;
      }

      setPublishStage("posting");
      setPublishProgress((prev) => Math.max(prev, didBlur ? 64 : 8));
      setBlurProgress(null);

      const colorMeta = colorName ? findItemColor(colorName) : null;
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
        colorName,
        colorValue: colorMeta?.argb ?? 0,
        brand: brand.trim() || "Unbranded",
        description: description.trim(),
        photos: finalPhotos,
        visualTags: [
          category,
          ...(colorName ? [colorName.toLowerCase()] : []),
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
        reporterName: user.name,
        reporterId: user.id,
        isMine: true,
        verificationQuestion:
          type === "found" ? verificationQuestion.trim() : "",
        custodyStatus: type === "found" ? custodyStatus : undefined,
        custodyLocation:
          type === "found" &&
          custodyStatus === "handed_to_desk" &&
          custodyLocation.trim()
            ? custodyLocation.trim()
            : undefined,
        contactPreference: type === "lost" ? contactPreference : undefined,
        rewardOffered: type === "lost" ? rewardOffered : undefined,
        rewardLabel:
          type === "lost" && rewardOffered
            ? rewardLabel.trim() || "Small thanks offered"
            : undefined,
        privateProofNote:
          type === "lost" && privateProofNote.trim()
            ? privateProofNote.trim()
            : undefined,
        verifiedByCurrentUser: editingReport?.verifiedByCurrentUser ?? false,
        claimStatus: editingReport?.claimStatus ?? "none",
        handoverCode: editingReport?.handoverCode ?? null,
        flagged: false,
        messages: editingReport?.messages ?? [],
      };

      await createOrUpdateReport(report, finalPhotoBlobs);
      if (shouldAutoPrivacyBlur && !isAndroidApp) {
        const ref = privateMatchRefsRef.current.get(0) ?? null;
        const origUrl = originalMatchUrlsRef.current.get(0) ?? null;
        if (ref || origUrl) {
          await bindPrivateMatchDoc({
            reportId: report.id,
            privateMatchRef: ref,
            originalDataUrl: origUrl,
          }).catch(() => {});
        }
      }
      setPublishStage("done");
      setPublishProgress(100);
      await new Promise<void>((resolve) => setTimeout(resolve, 360));
      showToast(
        editingReport ? "Report updated" : "Report published to ReFind",
        "success",
      );
      closeReportModal();
      if (!editingReport && finalPhotos.length > 0) {
        navigate(`/match?reportId=${encodeURIComponent(report.id)}`);
      }
    } catch (err) {
      showValidationError(
        err instanceof Error ? err.message : "Could not save report.",
      );
    } finally {
      setSubmitting(false);
      setPublishStage("idle");
      setPublishProgress(0);
      setBlurProgress(null);
      setHasBlurStep(false);
    }
  }

  const coverThumb = getPhotoSrc(photos[0]);
  const SelectedCategoryIcon = getCategoryIcon(category ?? "all");
  const questionTemplates = getQuestionTemplates(category);
  const wizardSteps = [
    { id: 0, title: "Item details", icon: Package },
    { id: 1, title: "Location", icon: MapPin },
    {
      id: 2,
      title: isLost ? "Recovery" : "Ownership",
      icon: isLost ? Handshake : ShieldCheck,
    },
  ] as const;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || submitting) return;
      if (categoryPickerOpen) {
        setCategoryPickerOpen(false);
        return;
      }
      if (editingBlurIdx !== null) {
        setEditingBlurIdx(null);
        return;
      }
      closeReportModal();
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [categoryPickerOpen, closeReportModal, editingBlurIdx, submitting]);

  return (
    <>
      {topNotice && (
        <div
          role="alert"
          aria-live="assertive"
          className="fixed top-4 left-1/2 z-[80] flex w-[calc(100%-24px)] max-w-md -translate-x-1/2 items-start gap-2.5 rounded-2xl border border-[#C2410C]/35 bg-[#FFF1EB]/95 px-4 py-3 text-[13px] font-semibold text-[#9A3412] shadow-xl backdrop-blur-md transition dark:border-orange-800/75 dark:bg-[#2E160B]/95 dark:text-orange-100"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#D44800] dark:text-orange-400" />
          <span className="min-w-0 flex-1 leading-snug">{topNotice}</span>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={dismissTopNotice}
            className="shrink-0 rounded-md p-0.5 text-[#9A3412]/70 transition hover:bg-[#D44800]/10 hover:text-[#9A3412] dark:text-orange-200/70 dark:hover:bg-orange-400/10 dark:hover:text-orange-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      <div className="min-h-[100dvh] bg-[#F5F6F4] dark:bg-[#0E1111]">
        <div className="mx-auto flex min-h-[100dvh] w-full max-w-3xl flex-col border-x border-[#E8E8E2] bg-white shadow-sm dark:border-[#272F2F] dark:bg-[#151A1A] sm:my-8 sm:min-h-[calc(100dvh-4rem)] sm:rounded-[28px] sm:border sm:shadow-xl">
        {/* Clean Header */}
        <div className="flex items-start justify-between gap-4 px-5 pt-5 pb-3.5 sm:px-7 sm:pt-6">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[13px] font-bold">
              <span className={accentStepTextClass}>ReFind</span>
              {editingReport && (
                <>
                  <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-600">
                    ·
                  </span>
                  <span className="font-mono text-xs font-medium tabular-nums text-zinc-500 dark:text-zinc-400">
                    {editingReport.caseCode}
                  </span>
                </>
              )}
            </div>
            <h1 className="mt-0.5 text-[24px] font-extrabold leading-tight tracking-[-0.03em] text-[#0F172A] sm:text-[26px] dark:text-white">
              {editingReport ? "Update report" : "Report an item"}
            </h1>
          </div>

          <button
            type="button"
            aria-label="Leave report form"
            onClick={closeReportModal}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-[#1D2424] dark:hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Bold Pill Lost / Found Switcher */}
        <div className="px-5 sm:px-7">
          <div className="grid grid-cols-2 rounded-2xl bg-[#F2F3F4] p-1 dark:bg-[#0E1111]">
            <button
              type="button"
              onClick={() => setType("lost")}
              className={`flex h-11 items-center justify-center gap-2 rounded-xl px-3 text-[14px] font-bold transition ${
                isLost
                  ? "bg-[#D44800] text-white shadow-[0_6px_16px_-6px_rgba(212,72,0,0.55)] dark:bg-orange-600"
                  : "text-[#52525B] hover:text-[#0F172A] dark:text-zinc-400 dark:hover:text-white"
              }`}
            >
              <Search className="h-4 w-4 shrink-0 stroke-[2.25]" />
              <span className="whitespace-nowrap">Lost item</span>
            </button>
            <button
              type="button"
              onClick={() => setType("found")}
              className={`flex h-11 items-center justify-center gap-2 rounded-xl px-3 text-[14px] font-bold transition ${
                !isLost
                  ? "bg-[#0F766E] text-white shadow-[0_6px_16px_-6px_rgba(15,118,110,0.55)] dark:bg-teal-600"
                  : "text-[#52525B] hover:text-[#0F172A] dark:text-zinc-400 dark:hover:text-white"
              }`}
            >
              <PackageCheck className="h-4 w-4 shrink-0 stroke-[2.25]" />
              <span className="whitespace-nowrap">Found item</span>
            </button>
          </div>
        </div>

        {/* Clean Centered Horizontal Icon Stepper */}
        <nav
          aria-label="Report progress"
          className="px-5 pt-4 pb-2 sm:px-7"
        >
          <ol className="flex items-start justify-between">
            {wizardSteps.map((item, idx) => {
              const Icon = item.icon;
              const isCurrent = step === idx;
              const isComplete = step > idx;
              return (
                <React.Fragment key={item.id}>
                  <li className="flex shrink-0 flex-col items-center">
                    <button
                      type="button"
                      onClick={() => handleJumpToStep(idx)}
                      aria-current={isCurrent ? "step" : undefined}
                      className="group flex flex-col items-center gap-1.5 focus-visible:outline-none"
                    >
                      <span
                        className={`flex h-9 w-9 items-center justify-center rounded-full transition ${
                          isCurrent
                            ? accentStepBgClass
                            : isComplete
                              ? accentStepDoneClass
                              : "bg-[#EFEFF1] text-[#52525B] group-hover:bg-zinc-200 dark:bg-[#222A2A] dark:text-zinc-400"
                        }`}
                      >
                        {isComplete ? (
                          <Check className="h-4 w-4 stroke-[2.5]" />
                        ) : (
                          <Icon className="h-4 w-4" />
                        )}
                      </span>
                      <span
                        className={`whitespace-nowrap text-[12px] leading-tight transition ${
                          isCurrent
                            ? `font-bold ${accentStepTextClass}`
                            : isComplete
                              ? `font-semibold ${accentStepTextClass}`
                              : "font-semibold text-[#52525B] dark:text-zinc-400"
                        }`}
                      >
                        {item.title}
                      </span>
                    </button>
                  </li>
                  {idx < wizardSteps.length - 1 && (
                    <li
                      aria-hidden="true"
                      className="flex flex-1 items-center px-2 pt-[17px]"
                    >
                      <div
                        className={`h-[1.5px] w-full rounded-full transition-colors ${
                          step > idx
                            ? accentLineClass
                            : "bg-[#E2E4E8] dark:bg-[#272F2F]"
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
        <div
          className="flex-1 space-y-4 px-5 py-4 sm:px-7"
        >
          {user.isGuest && (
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
            <div className="space-y-4">
              {/* Photo Dropzone / Gallery */}
              <div>
                <div className="mb-2 flex items-baseline justify-between gap-2">
                  <label className="text-[14.5px] font-bold text-[#0F172A] dark:text-zinc-100">
                    Item photos
                  </label>
                  <span className="tabular-nums text-[13px] font-medium text-zinc-500 dark:text-zinc-400">
                    {photos.length} / 4
                  </span>
                </div>

                {photos.length === 0 && isUploadingPhotos ? (
                  <div
                    role="status"
                    aria-live="polite"
                    className="flex items-center gap-4 rounded-2xl border border-[#0F766E]/35 bg-[#E6F4F1]/65 px-4 py-4 dark:border-teal-800/60 dark:bg-[#0B2E2B]/60"
                  >
                    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white text-[#0F766E] shadow-2xs dark:bg-[#1D2424] dark:text-teal-400">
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
                  <label
                    className={`flex cursor-pointer items-center gap-4 rounded-2xl border-[1.5px] border-dashed border-[#D1D5DB] bg-white px-4 py-4 transition dark:border-[#323D3D] dark:bg-[#101414] ${accentDashedHoverClass}`}
                  >
                    <span
                      className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${accentSoftIconBgClass}`}
                    >
                      <Camera className="h-5 w-5" />
                    </span>
                    <span
                      aria-hidden="true"
                      className="h-11 w-px shrink-0 bg-zinc-200/80 dark:bg-[#272F2F]"
                    />
                    <div className="min-w-0 flex-1 text-left">
                      <p className="text-[14.5px] font-bold leading-snug text-[#0F172A] dark:text-white">
                        Upload clear photos of the item
                      </p>
                      <p className="mt-0.5 text-[12px] leading-snug text-[#64748B] dark:text-zinc-400">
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
                      const isAiProtected = Boolean(
                        scan?.isIdentityDocument && !isScanning && src,
                      );
                      const canEditBlur = rawPhotoUrls.has(idx) && Boolean(src);

                      return (
                        <div
                          key={idx}
                          className="group relative aspect-[4/3] overflow-hidden rounded-xl border border-zinc-200 bg-zinc-100 dark:border-[#272F2F] dark:bg-[#1D2424]"
                        >
                          {src && !isScanning && (
                            <FitImage
                              src={src}
                              alt={`Upload preview ${idx + 1}`}
                              backdrop="blur"
                            />
                          )}

                          {isScanning && (
                            <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-[#0B2E2B] px-2 text-center text-white">
                              <Loader2 className="h-5 w-5 animate-spin text-teal-300" />
                              <span className="text-[10px] font-semibold leading-tight">
                                AI blurring ID privately...
                              </span>
                            </div>
                          )}

                          {!isScanning && shouldAutoPrivacyBlur && !scan && src && (
                            <span className="pointer-events-none absolute top-1.5 left-1.5 inline-flex items-center gap-1 rounded-md bg-zinc-950/75 px-1.5 py-0.5 text-[10px] font-semibold text-white shadow-2xs">
                              {blurMode === "manual" ? (
                                <>
                                  <EyeOff className="h-2.5 w-2.5 text-amber-300" />
                                  <span>Needs blur</span>
                                </>
                              ) : (
                                <>
                                  <ShieldCheck className="h-2.5 w-2.5 text-teal-300" />
                                  <span>Auto-blur</span>
                                </>
                              )}
                            </span>
                          )}

                          {!isScanning && isAiProtected && (
                            <span className="pointer-events-none absolute top-1.5 left-1.5 inline-flex items-center gap-1 rounded-md bg-[#0F766E]/90 px-1.5 py-0.5 text-[10px] font-semibold text-white shadow-2xs">
                              <Lock className="h-2.5 w-2.5" />
                              <span>
                                {activeBlurCount > 0
                                  ? `Protected (${activeBlurCount})`
                                  : "AI Protected"}
                              </span>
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
                  <div className="mt-2.5 rounded-xl border border-[#0F766E]/25 bg-[#E6F4F1]/60 px-3 py-2.5 text-xs dark:border-teal-900/50 dark:bg-[#0B2E2B]/50">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <ShieldCheck className="h-4 w-4 shrink-0 text-[#0F766E] dark:text-teal-300" />
                        <p className="font-semibold text-[#0F766E] dark:text-teal-200">
                          ID Privacy Blur
                        </p>
                      </div>
                      <div
                        role="group"
                        aria-label="Privacy blur method"
                        className="inline-flex rounded-lg border border-[#0F766E]/20 bg-white/85 p-0.5 dark:border-teal-800/60 dark:bg-[#141A1A]"
                      >
                        {!isAndroidApp && <button
                          type="button"
                          aria-pressed={blurMode === "ai"}
                          onClick={() => setBlurMode("ai")}
                          className={`whitespace-nowrap rounded-md px-2 py-1 text-[11px] font-semibold transition ${
                            blurMode === "ai"
                              ? "bg-[#0F766E] text-white dark:bg-teal-600"
                              : "text-[#52525B] hover:text-[#18181B] dark:text-zinc-400 dark:hover:text-white"
                          }`}
                        >
                          AI auto-blur
                        </button>}
                        <button
                          type="button"
                          aria-pressed={blurMode === "manual"}
                          onClick={() => setBlurMode("manual")}
                          className={`whitespace-nowrap rounded-md px-2 py-1 text-[11px] font-semibold transition ${
                            blurMode === "manual"
                              ? "bg-[#0F766E] text-white dark:bg-teal-600"
                              : "text-[#52525B] hover:text-[#18181B] dark:text-zinc-400 dark:hover:text-white"
                          }`}
                        >
                          Blur manually
                        </button>
                      </div>
                    </div>
                    <p className="mt-1.5 text-[11px] leading-snug text-[#18181B]/75 dark:text-zinc-300">
                      {blurMode === "ai"
                        ? isPrivacyScanning
                          ? "Blurring ID details in the background..."
                          : "Auto-blurs sensitive details. Tap “Blur” to adjust."
                        : "Tap “Blur” on each ID photo to hide private details."}
                    </p>
                  </div>
                )}

                {privacyWarning && (
                  <div className="mt-2 rounded-xl border border-[#C2410C]/30 bg-[#FFF1EB] px-3 py-2 text-[11px] text-[#9A3412] dark:border-orange-900/50 dark:bg-[#2E160B] dark:text-orange-200">
                    {privacyWarning}
                  </div>
                )}
              </div>

              {/* Core Item Fields */}
              <div className="space-y-4 pt-1">
                <div>
                  <label
                    htmlFor="report-title"
                    className="mb-1.5 block text-[14.5px] font-bold text-[#0F172A] dark:text-zinc-100"
                  >
                    Item title <span className="text-[#EF4444]">*</span>
                  </label>
                  <input
                    id="report-title"
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g., Matte black Sony wireless headphones"
                    className={`w-full rounded-2xl border border-[#DCE0E5] bg-white px-4 py-3 text-[15px] text-[#0F172A] outline-none transition placeholder:text-[#71717A] dark:border-[#2C3535] dark:bg-[#0E1111] dark:text-white dark:placeholder:text-zinc-500 ${accentFocusClass}`}
                  />
                </div>

                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="report-category"
                      className="mb-1.5 block text-[14.5px] font-bold text-[#0F172A] dark:text-zinc-100"
                    >
                      Category <span className="text-[#EF4444]">*</span>
                    </label>
                    <button
                      id="report-category"
                      type="button"
                      aria-haspopup="dialog"
                      aria-expanded={categoryPickerOpen}
                      onClick={() => setCategoryPickerOpen(true)}
                      className={`flex w-full items-center justify-between gap-2 rounded-2xl border border-[#DCE0E5] bg-white px-4 py-3 text-left text-[15px] font-medium outline-none transition hover:border-zinc-300 dark:border-[#2C3535] dark:bg-[#0E1111] dark:hover:border-zinc-600 ${accentFocusClass} ${
                        category
                          ? "text-[#0F172A] dark:text-white"
                          : "text-[#71717A] dark:text-zinc-500"
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <SelectedCategoryIcon
                          className={`h-4.5 w-4.5 shrink-0 ${
                            category
                              ? accentStepTextClass
                              : "text-zinc-400 dark:text-zinc-500"
                          }`}
                        />
                        <span className="truncate">
                          {category ? categoryLabel(category) : "Select category"}
                        </span>
                      </span>
                      <ChevronDown className="h-4.5 w-4.5 shrink-0 text-zinc-500 dark:text-zinc-400" />
                    </button>
                  </div>

                  <div>
                    <label
                      htmlFor="report-brand"
                      className="mb-1.5 block text-[14.5px] font-bold text-[#0F172A] dark:text-zinc-100"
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
                      className={`w-full rounded-2xl border border-[#DCE0E5] bg-white px-4 py-3 text-[15px] text-[#0F172A] outline-none transition placeholder:text-[#71717A] dark:border-[#2C3535] dark:bg-[#0E1111] dark:text-white dark:placeholder:text-zinc-500 ${accentFocusClass}`}
                    />
                  </div>
                </div>

                {/* Tactile Color Swatch Selector */}
                <div>
                  <div className="mb-2 flex items-center justify-between text-xs">
                    <span className="text-[13.5px] font-bold text-[#0F172A] dark:text-zinc-100">
                      Primary color{" "}
                      <span className="font-normal text-zinc-500">
                        (optional)
                      </span>
                    </span>
                    <span className="flex items-center gap-2">
                      <span className="font-medium text-zinc-500 dark:text-zinc-400">
                        {colorName || "Not specified"}
                      </span>
                      {colorName && (
                        <button
                          type="button"
                          onClick={() => setColorName("")}
                          className="font-semibold text-[#0F766E] hover:underline dark:text-teal-400"
                        >
                          Clear
                        </button>
                      )}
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
                          className={`group flex h-8 w-8 items-center justify-center rounded-xl border transition ${
                            active
                              ? isLost
                                ? "border-zinc-900 ring-2 ring-[#D44800]/35 dark:border-white dark:ring-orange-400/40"
                                : "border-zinc-900 ring-2 ring-[#0F766E]/35 dark:border-white dark:ring-teal-400/40"
                              : "border-transparent hover:border-zinc-300 dark:hover:border-zinc-600"
                          }`}
                        >
                          <span
                            className="flex h-6 w-6 items-center justify-center rounded-lg border border-black/15"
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
                    className="mb-1.5 block text-[14.5px] font-bold text-[#0F172A] dark:text-zinc-100"
                  >
                    Public description
                  </label>
                  <textarea
                    id="report-description"
                    rows={3}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Describe size, material, or general condition — keep one unique mark private for Step 3."
                    className={`w-full rounded-2xl border border-[#DCE0E5] bg-white px-4 py-3 text-[15px] text-[#0F172A] outline-none transition placeholder:text-[#71717A] dark:border-[#2C3535] dark:bg-[#0E1111] dark:text-white dark:placeholder:text-zinc-500 ${accentFocusClass}`}
                  />
                </div>
              </div>
            </div>
          )}

          {/* STEP 2: LOCATION & TIME */}
          {step === 1 && (
            <div className="space-y-5">
              <div className="space-y-2.5">
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-3">
                    <span className="shrink-0 whitespace-nowrap text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      Pin approximate area <span className="text-[#C2410C]">*</span>
                    </span>
                    {userLocation && !pickedPoint ? (
                      <button
                        type="button"
                        onClick={() => {
                          setPickedPoint({
                            lat: userLocation.lat,
                            lng: userLocation.lng,
                          });
                          const clean =
                            userLocation.label &&
                            !isCoordinateLabel(userLocation.label)
                              ? userLocation.label.trim()
                              : "";
                          if (clean && !locationNote.trim()) {
                            setLocationNote(clean);
                            lastAutoLocationRef.current = clean;
                          }
                        }}
                        className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#E6F4F1] px-2.5 py-1 text-[11px] font-semibold text-[#0F766E] transition hover:bg-[#D2ECE6] dark:bg-[#0B2E2B] dark:text-teal-300"
                      >
                        <LocateFixed className="h-3 w-3 shrink-0" />
                        <span>Use my location</span>
                      </button>
                    ) : (
                      <span className="min-w-0 truncate text-right text-xs text-zinc-500 dark:text-zinc-400">
                        {pickedPoint
                          ? locationNote.trim() &&
                            !isCoordinateLabel(locationNote.trim())
                            ? locationNote.trim()
                            : "Location pinned"
                          : "Click map or tap GPS icon"}
                      </span>
                    )}
                  </div>
                  {userLocation && !pickedPoint && (
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      Click the map to pin a spot, or use your current location.
                    </p>
                  )}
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
                            const clean =
                              loc.label && !isCoordinateLabel(loc.label)
                                ? loc.label.trim()
                                : "";
                            if (clean && !locationNote.trim()) {
                              setLocationNote(clean);
                              lastAutoLocationRef.current = clean;
                            }
                            showToast(
                              clean ? `Pinned: ${clean}` : "Location pinned",
                              "success",
                            );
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
                    const cleanLabel = pt.label.trim();
                    const isRealName =
                      cleanLabel.length > 0 && !isCoordinateLabel(cleanLabel);

                    if (isRealName) {
                      setLocationNote((prev) => {
                        const trimmed = prev.trim();
                        const canReplace =
                          !trimmed ||
                          isCoordinateLabel(trimmed) ||
                          trimmed === "My current location" ||
                          trimmed === "Marked location" ||
                          trimmed === "Selected location" ||
                          trimmed === lastAutoLocationRef.current;
                        if (canReplace) {
                          lastAutoLocationRef.current = cleanLabel;
                          return cleanLabel;
                        }
                        return prev;
                      });
                    }
                    if (!userLocation && isRealName) {
                      rememberUserLocation(
                        { lat: pt.lat, lng: pt.lng, label: cleanLabel },
                        "picked",
                      );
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
                    onChange={(e) => {
                      lastAutoLocationRef.current = "";
                      setLocationNote(e.target.value);
                    }}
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

          {/* STEP 3: ROLE-TAILORED OWNERSHIP CHECK (FOUND) OR RECOVERY & CONTACT (LOST) */}
          {step === 2 && (
            <div className="space-y-5">
              {type === "found" ? (
                <>
                  {/* Custody Status */}
                  <div>
                    <p className="mb-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      Where is the item right now?
                    </p>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <button
                        type="button"
                        aria-pressed={custodyStatus === "with_finder"}
                        onClick={() => setCustodyStatus("with_finder")}
                        className={`flex min-h-[60px] items-start gap-3 rounded-xl border p-3 text-left transition ${
                          custodyStatus === "with_finder"
                            ? "border-[#0F766E]/55 bg-[#E6F4F1]/70 text-[#0F766E] dark:border-teal-600 dark:bg-[#0B2E2B] dark:text-teal-200"
                            : "border-zinc-200 bg-white text-zinc-700 hover:border-zinc-300 dark:border-[#272F2F] dark:bg-[#101414] dark:text-zinc-300"
                        }`}
                      >
                        <UserCheck className="mt-0.5 h-4 w-4 shrink-0" />
                        <div className="min-w-0">
                          <p className="text-[13px] font-bold leading-tight text-zinc-900 dark:text-white">
                            With me
                          </p>
                          <p className="mt-0.5 text-[11px] leading-snug text-zinc-500 dark:text-zinc-400">
                            I&apos;ll hand it over after verifying
                          </p>
                        </div>
                      </button>
                      <button
                        type="button"
                        aria-pressed={custodyStatus === "handed_to_desk"}
                        onClick={() => setCustodyStatus("handed_to_desk")}
                        className={`flex min-h-[60px] items-start gap-3 rounded-xl border p-3 text-left transition ${
                          custodyStatus === "handed_to_desk"
                            ? "border-[#0F766E]/55 bg-[#E6F4F1]/70 text-[#0F766E] dark:border-teal-600 dark:bg-[#0B2E2B] dark:text-teal-200"
                            : "border-zinc-200 bg-white text-zinc-700 hover:border-zinc-300 dark:border-[#272F2F] dark:bg-[#101414] dark:text-zinc-300"
                        }`}
                      >
                        <Building2 className="mt-0.5 h-4 w-4 shrink-0" />
                        <div className="min-w-0">
                          <p className="text-[13px] font-bold leading-tight text-zinc-900 dark:text-white">
                            Turned in to desk
                          </p>
                          <p className="mt-0.5 text-[11px] leading-snug text-zinc-500 dark:text-zinc-400">
                            Left at reception, security, or office
                          </p>
                        </div>
                      </button>
                    </div>

                    {custodyStatus === "handed_to_desk" && (
                      <div className="mt-2.5">
                        <label
                          htmlFor="report-custody-location"
                          className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400"
                        >
                          Which desk or office?{" "}
                          <span className="font-normal text-zinc-400">
                            (optional)
                          </span>
                        </label>
                        <input
                          id="report-custody-location"
                          type="text"
                          maxLength={120}
                          value={custodyLocation}
                          onChange={(e) => setCustodyLocation(e.target.value)}
                          placeholder="e.g., Library Front Desk, Building A Security"
                          className="w-full rounded-xl border border-zinc-200 bg-white px-3.5 py-2.5 text-sm text-zinc-900 outline-none transition placeholder:text-zinc-400 focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 dark:border-[#272F2F] dark:bg-[#0E1111] dark:text-white dark:focus:border-teal-500"
                        />
                      </div>
                    )}
                  </div>

                  {/* Required Ownership Question */}
                  <div>
                    <label
                      htmlFor="report-verification"
                      className="mb-1.5 block text-xs font-semibold text-zinc-900 dark:text-zinc-100"
                    >
                      Ownership check question{" "}
                      <span className="text-[#C2410C]">*</span>
                    </label>
                    <p className="mb-2 text-[11.5px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                      Ask one detail only the true owner would know. Claimants
                      must answer this before you approve handover.
                    </p>
                    <textarea
                      id="report-verification"
                      rows={3}
                      value={verificationQuestion}
                      onChange={(e) => setVerificationQuestion(e.target.value)}
                      placeholder={
                        questionTemplates[0] ??
                        "e.g., What engraving, sticker, or serial digits are inside?"
                      }
                      className="w-full rounded-xl border border-zinc-200 bg-white px-3.5 py-2.5 text-sm text-zinc-900 outline-none transition placeholder:text-zinc-400 focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 dark:border-[#272F2F] dark:bg-[#0E1111] dark:text-white dark:focus:border-teal-500"
                    />
                  </div>

                  <div>
                    <p className="mb-2 text-xs font-medium text-zinc-500 dark:text-zinc-400">
                      {category
                        ? `Suggested for ${categoryLabel(category)}`
                        : "Quick templates"}
                    </p>
                    <div className="divide-y divide-zinc-100 overflow-hidden rounded-xl border border-zinc-200/80 bg-white dark:divide-[#222A2A] dark:border-[#272F2F] dark:bg-[#101414]">
                      {questionTemplates.map((tpl) => {
                        const selected = verificationQuestion.trim() === tpl;
                        return (
                          <button
                            key={tpl}
                            type="button"
                            onClick={() => setVerificationQuestion(tpl)}
                            className={`flex min-h-[44px] w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left text-xs transition ${
                              selected
                                ? "bg-[#E6F4F1]/65 font-semibold text-[#0F766E] dark:bg-[#0B2E2B]/65 dark:text-teal-300"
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
                </>
              ) : (
                <>
                  {/* Lost: Safe Handover Preference */}
                  <div>
                    <p className="mb-1 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      How should a finder return it?
                    </p>
                    <p className="mb-2.5 text-[11.5px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                      No quiz needed — make it easy for anyone who finds your
                      item to reach out safely.
                    </p>
                    <div className="divide-y divide-zinc-100 overflow-hidden rounded-xl border border-zinc-200/80 bg-white dark:divide-[#222A2A] dark:border-[#272F2F] dark:bg-[#101414]">
                      {CONTACT_OPTIONS.map((opt) => {
                        const selected = contactPreference === opt.value;
                        const Icon =
                          opt.value === "in_app_chat"
                            ? MessageSquare
                            : opt.value === "public_meetup"
                              ? Handshake
                              : Building2;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => setContactPreference(opt.value)}
                            className={`flex min-h-[54px] w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition ${
                              selected
                                ? "bg-[#FFF1EB]/75 dark:bg-[#2E160B]/70"
                                : "hover:bg-zinc-50 dark:hover:bg-[#181E1E]"
                            }`}
                          >
                            <div className="flex min-w-0 items-center gap-3">
                              <Icon
                                className={`h-4 w-4 shrink-0 ${
                                  selected
                                    ? "text-[#D44800] dark:text-orange-400"
                                    : "text-zinc-400 dark:text-zinc-500"
                                }`}
                              />
                              <div className="min-w-0">
                                <p
                                  className={`text-[13px] font-semibold leading-tight ${
                                    selected
                                      ? "text-[#D44800] dark:text-orange-300"
                                      : "text-zinc-900 dark:text-zinc-100"
                                  }`}
                                >
                                  {opt.label}
                                </p>
                                <p className="mt-0.5 truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                                  {opt.desc}
                                </p>
                              </div>
                            </div>
                            <span
                              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition ${
                                selected
                                  ? "border-[#D44800] bg-[#D44800] text-white dark:border-orange-500 dark:bg-orange-500"
                                  : "border-zinc-300 dark:border-zinc-600"
                              }`}
                            >
                              {selected && (
                                <Check className="h-3 w-3 stroke-[3]" />
                              )}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Optional Reward Toggle */}
                  <div className="rounded-xl border border-zinc-200/80 bg-zinc-50/60 p-3.5 dark:border-[#272F2F] dark:bg-[#101414]">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#FFF1EB] text-[#D44800] dark:bg-[#2E160B] dark:text-orange-400">
                          <Gift className="h-4 w-4" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-[13px] font-semibold leading-tight text-zinc-900 dark:text-white">
                            Offer a thank-you reward
                          </p>
                          <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                            Optional — shown on your listing
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={rewardOffered}
                        aria-label="Offer a thank-you reward"
                        onClick={() => setRewardOffered((prev) => !prev)}
                        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                          rewardOffered
                            ? "bg-[#D44800] dark:bg-orange-600"
                            : "bg-zinc-300 dark:bg-zinc-600"
                        }`}
                      >
                        <span
                          className={`inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow-xs transition-transform ${
                            rewardOffered ? "translate-x-5.5" : "translate-x-1"
                          }`}
                        />
                      </button>
                    </div>

                    {rewardOffered && (
                      <div className="mt-3 space-y-2 border-t border-zinc-200/70 pt-3 dark:border-[#222A2A]">
                        <input
                          type="text"
                          maxLength={60}
                          value={rewardLabel}
                          onChange={(e) => setRewardLabel(e.target.value)}
                          placeholder="e.g., $20, ¥50, or Coffee & snacks"
                          className="w-full rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-sm text-zinc-900 outline-none transition placeholder:text-zinc-400 focus:border-[#D44800] focus:ring-2 focus:ring-[#D44800]/15 dark:border-[#272F2F] dark:bg-[#0E1111] dark:text-white dark:focus:border-orange-500"
                        />
                        <div className="flex flex-wrap gap-1.5">
                          {["Coffee / small thanks", "$20 reward", "¥50 reward"].map(
                            (preset) => (
                              <button
                                key={preset}
                                type="button"
                                onClick={() => setRewardLabel(preset)}
                                className={`min-h-[32px] whitespace-nowrap rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                                  rewardLabel.trim() === preset
                                    ? "border-[#D44800]/50 bg-[#FFF1EB] text-[#D44800] dark:border-orange-700 dark:bg-[#2E160B] dark:text-orange-300"
                                    : "border-zinc-200 bg-white text-zinc-600 hover:text-zinc-900 dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-zinc-400 dark:hover:text-white"
                                }`}
                              >
                                {preset}
                              </button>
                            ),
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Optional Private Identifier Note */}
                  <div>
                    <label
                      htmlFor="report-private-clue"
                      className="mb-1 block text-xs font-semibold text-zinc-900 dark:text-zinc-100"
                    >
                      Private detail to confirm it&apos;s yours{" "}
                      <span className="font-normal text-zinc-400">
                        (optional)
                      </span>
                    </label>
                    <p className="mb-2 text-[11.5px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                      Kept private — helps you verify a finder really has your
                      item without blocking them from messaging you.
                    </p>
                    <textarea
                      id="report-private-clue"
                      rows={2}
                      maxLength={500}
                      value={privateProofNote}
                      onChange={(e) => setPrivateProofNote(e.target.value)}
                      placeholder={
                        category === "electronics"
                          ? "e.g., Last 4 serial digits or tiny scratch near port"
                          : category === "documents" || category === "keysAndIds"
                            ? "e.g., Last 3 digits or keychain charm detail"
                            : "e.g., Hidden sticker, card inside, or serial suffix"
                      }
                      className="w-full rounded-xl border border-zinc-200 bg-white px-3.5 py-2.5 text-sm text-zinc-900 outline-none transition placeholder:text-zinc-400 focus:border-[#D44800] focus:ring-2 focus:ring-[#D44800]/15 dark:border-[#272F2F] dark:bg-[#0E1111] dark:text-white dark:focus:border-orange-500"
                    />
                  </div>
                </>
              )}

              {/* Compact Pre-Publish Summary */}
              <div className="border-t border-zinc-100 pt-4 dark:border-[#222A2A]">
                <p className="mb-2 text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  Report preview
                </p>
                <div className="flex items-center gap-3.5 rounded-xl bg-zinc-50 p-3 dark:bg-[#101414]">
                  <div className="h-14 w-16 shrink-0 overflow-hidden rounded-lg bg-zinc-200/70 dark:bg-[#1D2424]">
                    {coverThumb ? (
                      <FitImage
                        src={coverThumb}
                        alt="Report cover"
                        backdrop="neutral"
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
                        {category ? categoryLabel(category) : "No category"}
                      </span>
                      <span className="text-zinc-300 dark:text-zinc-600">·</span>
                      <span className="text-zinc-500 dark:text-zinc-400">
                        {colorName || "Color not specified"}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-sm font-bold text-zinc-900 dark:text-white">
                      {title.trim() || "Untitled item"}
                    </p>
                    <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">
                      {locationNote.trim() || "Marked location"} ·{" "}
                      {photos.length} photo{photos.length === 1 ? "" : "s"}
                    </p>
                    <p className="mt-0.5 truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                      {isLost ? (
                        <>
                          {contactPreference === "in_app_chat"
                            ? "In-app chat"
                            : contactPreference === "public_meetup"
                              ? "Public meetup"
                              : "Desk drop-off"}
                          {rewardOffered && (
                            <>
                              {" · "}
                              <span className="font-semibold text-[#D44800] dark:text-orange-400">
                                {rewardLabel.trim() || "Small thanks offered"}
                              </span>
                            </>
                          )}
                        </>
                      ) : custodyStatus === "handed_to_desk" ? (
                        `Turned in to desk${
                          custodyLocation.trim()
                            ? ` · ${custodyLocation.trim()}`
                            : ""
                        }`
                      ) : (
                        "Kept safely with finder"
                      )}
                    </p>
                    {pendingBlurCount > 0 && (
                      <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-[#0F766E] dark:text-teal-400">
                        <ShieldCheck className="h-3 w-3 shrink-0" />
                        <span>
                          {pendingBlurCount} ID{" "}
                          {pendingBlurCount === 1 ? "photo" : "photos"} will be
                          AI-blurred when posting
                        </span>
                      </p>
                    )}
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
        <div className="sticky bottom-0 z-10 flex items-center gap-2.5 border-t border-[#E8E8E2] bg-white/95 px-5 pt-3 pb-5 backdrop-blur sm:px-7 sm:pb-6 dark:border-[#272F2F] dark:bg-[#151A1A]/95">
          {step > 0 && (
            <button
              type="button"
              onClick={() => {
                setError(null);
                setStep((s) => s - 1);
              }}
              className="inline-flex h-12 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-2xl border border-[#DCE0E5] px-4 text-sm font-bold text-[#0F172A] transition hover:bg-zinc-50 dark:border-[#2C3535] dark:text-zinc-200 dark:hover:bg-[#1D2424]"
            >
              <ArrowLeft className="h-4 w-4 shrink-0" />
              <span>Back</span>
            </button>
          )}

          {step < 2 ? (
            <button
              type="button"
              disabled={isUploadingPhotos}
              onClick={() => {
                if (validateStep(step)) setStep((s) => s + 1);
              }}
              className={`inline-flex h-12 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-2xl px-5 text-[15px] font-bold text-white transition active:scale-[0.99] disabled:opacity-60 ${accentBtnClass}`}
            >
              {isUploadingPhotos && (
                <Loader2 className="h-4 w-4 animate-spin shrink-0" />
              )}
              <span>
                {isUploadingPhotos
                  ? "Uploading Photos..."
                  : step === 0
                    ? "Continue to location"
                    : isLost
                      ? "Continue to recovery"
                      : "Continue to ownership"}
              </span>
              {!isUploadingPhotos && (
                <ArrowRight className="h-4.5 w-4.5 shrink-0" />
              )}
            </button>
          ) : (
            <button
              type="button"
              disabled={submitting || isUploadingPhotos}
              onClick={handleSubmit}
              className={`inline-flex h-12 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-2xl px-5 text-[15px] font-bold text-white transition active:scale-[0.99] disabled:opacity-60 ${accentBtnClass}`}
            >
              {submitting || isUploadingPhotos ? (
                publishStage === "done" ? (
                  <Check className="h-4.5 w-4.5 shrink-0 stroke-[2.5]" />
                ) : (
                  <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                )
              ) : (
                <Check className="h-4.5 w-4.5 shrink-0" />
              )}
              <span>
                {isUploadingPhotos
                  ? "Uploading Photos..."
                  : submitting
                    ? publishStage === "done"
                      ? editingReport
                        ? "Saved!"
                        : "Published!"
                      : publishStage === "blurring"
                        ? "Blurring ID photo..."
                        : editingReport
                          ? "Saving changes..."
                          : "Publishing..."
                    : editingReport
                      ? "Save changes"
                      : "Publish report"}
              </span>
            </button>
          )}
        </div>

        {/* Posting / Privacy-Blur Loading Overlay */}
        {submitting && publishStage !== "idle" && (
          <PrivacyProtectionOverlay
            publishStage={publishStage}
            publishProgress={publishProgress}
            blurProgress={blurProgress}
            hasBlurStep={hasBlurStep}
            editingReport={Boolean(editingReport)}
            isLost={isLost}
          />
        )}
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
            return runSmartPrivacyScan(editingBlurIdx, rawUrl, true);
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
                protectedRegions: existing?.protectedRegions ?? [],
                keptVisible: existing?.keptVisible ?? [],
                summary:
                  nextRegions.filter((r) => r.enabled).length > 0
                    ? `Blurred ${nextRegions.filter((r) => r.enabled).length} sensitive areas.`
                    : "No blur regions applied.",
                regions: nextRegions,
                model: existing?.model,
              });
              privacyScansRef.current = next;
              return next;
            });
            setPhotos((prev) => {
              const next = prev.map((item, i) =>
                i === targetIdx
                  ? { ...item, previewDataUrl: blurredResult.dataUrl }
                  : item,
              );
              photosRef.current = next;
              return next;
            });
            setPhotoBlobs((prev) => {
              const next = new Map(prev);
              next.set(targetIdx, blurredResult.blob);
              photoBlobsRef.current = next;
              return next;
            });
            const origForMatch =
              originalMatchUrlsRef.current.get(targetIdx) ??
              rawPhotoUrlsRef.current.get(targetIdx);
            if (!isAndroidApp && origForMatch && !privateMatchRefsRef.current.has(targetIdx)) {
              void stagePrivateMatchDoc(origForMatch).then((ref) => {
                if (ref) privateMatchRefsRef.current.set(targetIdx, ref);
              });
            }
            showToast("Privacy blur updated", "success");
          }}
        />
      )}
      <CategoryPickerModal
        open={categoryPickerOpen}
        value={category}
        accentTone={type}
        onClose={() => setCategoryPickerOpen(false)}
        onSelect={(nextCat) => {
          setCategory(nextCat);
        }}
      />
      </div>
    </>
  );
}
