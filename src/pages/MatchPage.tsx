import React, { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Calendar,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Loader2,
  MapPin,
  Package,
  RefreshCw,
  Route,
  ScanSearch,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import {
  InteractiveMap,
  type MapPin as CanvasMapPin,
} from "@/components/InteractiveMap";
import { formatDayKey, useRefind } from "@/context/RefindContext";
import {
  DEFAULT_CENTER,
  formatDistance,
  formatRelativeTime,
  geoDistanceMeters,
} from "@/lib/geo";
import {
  compressImageFile,
  getFullPhotoSrc,
  getPhotoSrc,
  imageSrcToBase64,
  rankCandidates,
  stitchComparisonPairBase64,
} from "@/lib/matching";
import {
  isSupabaseConfigured,
  matchProductsWithAi,
  searchPhotoInCloud,
  verifyCompositeWithAi,
} from "@/lib/supabase";
import {
  PENDING_MATCH_PHOTO_STORAGE_KEY,
  categoryLabel,
  type AiMatchVerdict,
  type ItemReport,
} from "@/types/refind";

const MIN_MATCH_CONFIDENCE = 65;

function dataUrlToBlob(dataUrl: string): Blob | null {
  try {
    const [header, base64] = dataUrl.split(",");
    if (!header || !base64) return null;
    const mimeMatch = header.match(/data:([^;]+)/);
    const mime = mimeMatch ? mimeMatch[1] : "image/jpeg";
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mime });
  } catch {
    return null;
  }
}

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "Ready";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatShortDate(isoDate: string): string {
  const time = Date.parse(isoDate);
  if (Number.isNaN(time)) return "Recently";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(time));
}

function getVerifiedMatchTier(verdict: AiMatchVerdict): {
  label: string;
  tone: "strong" | "high";
} {
  if (verdict.verdict === "Exact Match" || verdict.confidence >= 85) {
    return {
      label: `Exact product match · ${verdict.confidence}%`,
      tone: "strong",
    };
  }
  return {
    label: `Verified product match · ${verdict.confidence}%`,
    tone: "high",
  };
}

export function MatchPage() {
  const [searchParams] = useSearchParams();
  const initialReportId = searchParams.get("reportId");

  const { user, reports, stopsForDay, setAuthModalOpen, openReportModal } =
    useRefind();

  const [mode, setMode] = useState<"photo" | "compare">(
    initialReportId ? "compare" : "photo",
  );
  const [mobileStep, setMobileStep] = useState<"setup" | "results">("setup");

  // Photo search state
  const [queryPreview, setQueryPreview] = useState<string | null>(null);
  const [queryBlob, setQueryBlob] = useState<Blob | null>(null);
  const [queryMeta, setQueryMeta] = useState<{
    name: string;
    format: string;
    sizeBytes: number;
  } | null>(null);
  const [queryProfile, setQueryProfile] = useState<
    Record<string, unknown> | undefined
  >(undefined);
  const [searchScope, setSearchScope] = useState<"all" | "found" | "lost">(
    "found",
  );
  const [searchCenter, setSearchCenter] = useState<{
    lat: number;
    lng: number;
    label: string;
  }>({
    lat: DEFAULT_CENTER.lat,
    lng: DEFAULT_CENTER.lng,
    label: "Central Area",
  });
  const [radiusMeters, setRadiusMeters] = useState(500);
  const [includeRoute, setIncludeRoute] = useState(true);
  const [routeDayKey, setRouteDayKey] = useState(() =>
    formatDayKey(new Date()),
  );
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);

  const [searching, setSearching] = useState(false);
  const [searchProgress, setSearchProgress] = useState("");
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchCompleted, setSearchCompleted] = useState(false);
  const [checkedCount, setCheckedCount] = useState(0);
  const [detectedQueryItem, setDetectedQueryItem] = useState<string | null>(
    null,
  );
  const [aiVerdicts, setAiVerdicts] = useState<Record<string, AiMatchVerdict>>(
    {},
  );
  const [matchedReports, setMatchedReports] = useState<
    Array<{
      report: ItemReport;
      group: "nearby" | "outside_area";
      distanceMeters: number;
      verdict: AiMatchVerdict;
    }>
  >([]);
  const [expandedMatchId, setExpandedMatchId] = useState<string | null>(null);

  // Hydrate photo passed from homepage hero upload
  useEffect(() => {
    if (typeof window === "undefined") return;
    const saved = window.sessionStorage.getItem(PENDING_MATCH_PHOTO_STORAGE_KEY);
    if (!saved) return;
    window.sessionStorage.removeItem(PENDING_MATCH_PHOTO_STORAGE_KEY);
    const blob = dataUrlToBlob(saved);
    if (!blob) return;
    const timer = setTimeout(() => {
      setQueryPreview(saved);
      setQueryBlob(blob);
      setQueryMeta({
        name: "uploaded-item.jpg",
        format: "JPG",
        sizeBytes: blob.size,
      });
      setMode("photo");
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  const openReports = useMemo(
    () => reports.filter((r) => r.status === "open" && !r.flagged),
    [reports],
  );
  const samplePhotoReport = useMemo(() => {
    const scoped = openReports.find(
      (r) =>
        (searchScope === "all" || r.type === searchScope) &&
        Boolean(getFullPhotoSrc(r.photos[0])),
    );
    return (
      scoped ??
      openReports.find((r) => Boolean(getFullPhotoSrc(r.photos[0]))) ??
      null
    );
  }, [openReports, searchScope]);

  const dayStops = useMemo(
    () => stopsForDay(routeDayKey),
    [routeDayKey, stopsForDay],
  );

  const scopedPhotoReportCount = useMemo(() => {
    return openReports.filter(
      (r) =>
        (searchScope === "all" || r.type === searchScope) &&
        Boolean(getFullPhotoSrc(r.photos[0])),
    ).length;
  }, [openReports, searchScope]);

  const nearbyScopeCount = useMemo(() => {
    return openReports.filter((r) => {
      if (searchScope !== "all" && r.type !== searchScope) return false;
      return (
        geoDistanceMeters(r.lat, r.lng, searchCenter.lat, searchCenter.lng) <=
        radiusMeters
      );
    }).length;
  }, [
    openReports,
    radiusMeters,
    searchCenter.lat,
    searchCenter.lng,
    searchScope,
  ]);

  const photoMapPins = useMemo<CanvasMapPin[]>(() => {
    if (searchCompleted && matchedReports.length > 0) {
      return matchedReports.map((m) => ({
        id: m.report.id,
        lat: m.report.lat,
        lng: m.report.lng,
        label: `MATCH (${m.verdict.confidence}%): ${m.report.title}`,
        variant: "selected",
      }));
    }
    return openReports
      .filter((r) => (searchScope === "all" ? true : r.type === searchScope))
      .slice(0, 24)
      .map((r) => ({
        id: r.id,
        lat: r.lat,
        lng: r.lng,
        label: `${r.type.toUpperCase()}: ${r.title}`,
        variant: r.id === expandedMatchId ? "selected" : r.type,
      }));
  }, [expandedMatchId, matchedReports, openReports, searchCompleted, searchScope]);

  const mapZoom = useMemo(() => {
    if (radiusMeters <= 800) return 14;
    if (radiusMeters <= 2500) return 13;
    return 12;
  }, [radiusMeters]);

  // Compare existing case state
  const [selectedReportId, setSelectedReportId] = useState<string>(
    initialReportId ?? "",
  );
  const [focusedCandidateId, setFocusedCandidateId] = useState<string>("");
  const [verifyingPair, setVerifyingPair] = useState(false);
  const [pairError, setPairError] = useState<string | null>(null);
  const [showSignalDetails, setShowSignalDetails] = useState(false);

  const effectiveSelectedReportId = useMemo(() => {
    if (
      selectedReportId &&
      openReports.some((r) => r.id === selectedReportId)
    ) {
      return selectedReportId;
    }
    if (
      initialReportId &&
      openReports.some((r) => r.id === initialReportId)
    ) {
      return initialReportId;
    }
    const mineFirst = openReports.find((r) => r.isMine);
    return (mineFirst ?? openReports[0])?.id ?? "";
  }, [initialReportId, openReports, selectedReportId]);

  const selectedReport = useMemo(
    () => openReports.find((r) => r.id === effectiveSelectedReportId) ?? null,
    [effectiveSelectedReportId, openReports],
  );

  const rankedCandidates = useMemo(() => {
    if (!selectedReport) return [];
    const oppositeType = selectedReport.type === "lost" ? "found" : "lost";
    return rankCandidates(
      {
        reportId: selectedReport.id,
        targetType: oppositeType,
        category: selectedReport.category,
        colorName: selectedReport.colorName,
        brand: selectedReport.brand,
        keywords: `${selectedReport.title} ${selectedReport.description}`,
        lat: selectedReport.lat,
        lng: selectedReport.lng,
        occurredAt: selectedReport.occurredAt,
        visitedStops: dayStops,
      },
      reports,
    );
  }, [dayStops, reports, selectedReport]);

  const activeCandidate = useMemo(() => {
    if (rankedCandidates.length === 0) return null;
    return (
      rankedCandidates.find((c) => c.report.id === focusedCandidateId) ??
      rankedCandidates[0]
    );
  }, [focusedCandidateId, rankedCandidates]);

  async function handleQueryPhotoUpload(
    e: React.ChangeEvent<HTMLInputElement>,
  ) {
    const file = e.target.files?.[0];
    if (!file) return;
    setSearchError(null);
    setSearchCompleted(false);
    setMatchedReports([]);
    setDetectedQueryItem(null);
    setExpandedMatchId(null);
    try {
      const { blob, dataUrl } = await compressImageFile(file);
      const ext = file.name.split(".").pop()?.toUpperCase() || "JPG";
      setQueryBlob(blob);
      setQueryPreview(dataUrl);
      setQueryMeta({
        name: file.name,
        format: ext,
        sizeBytes: file.size,
      });
      setQueryProfile(undefined);
    } catch (err) {
      setSearchError(
        err instanceof Error ? err.message : "Could not load image.",
      );
    } finally {
      e.target.value = "";
    }
  }

  async function handleLoadSamplePhoto() {
    if (!samplePhotoReport) return;
    const src = getFullPhotoSrc(samplePhotoReport.photos[0]);
    if (!src) return;
    setSearchError(null);
    setSearchCompleted(false);
    setMatchedReports([]);
    setDetectedQueryItem(null);
    setExpandedMatchId(null);
    try {
      const resp = await fetch(src);
      const rawBlob = await resp.blob();
      const fileName = `${samplePhotoReport.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")}.jpg`;
      const file = new File([rawBlob], fileName || "sample-item.jpg", {
        type: rawBlob.type || "image/jpeg",
      });
      const { blob, dataUrl } = await compressImageFile(file);
      setQueryBlob(blob);
      setQueryPreview(dataUrl);
      setQueryMeta({
        name: file.name,
        format: "JPG",
        sizeBytes: rawBlob.size || blob.size,
      });
      setQueryProfile(undefined);
      setSearchCenter({
        lat: samplePhotoReport.lat,
        lng: samplePhotoReport.lng,
        label: samplePhotoReport.locationNote || "Central Area",
      });
    } catch (err) {
      setSearchError(
        err instanceof Error ? err.message : "Could not load sample photo.",
      );
    }
  }

  function handleClearQueryPhoto() {
    setQueryPreview(null);
    setQueryBlob(null);
    setQueryMeta(null);
    setQueryProfile(undefined);
    setSearchCompleted(false);
    setMatchedReports([]);
    setDetectedQueryItem(null);
    setAiVerdicts({});
    setExpandedMatchId(null);
    setSearchError(null);
    setMobileStep("setup");
  }

  async function handleRunPhotoSearch(
    overrideRadius?: number,
    overrideScope?: "all" | "found" | "lost",
  ) {
    const activeRadius = overrideRadius ?? radiusMeters;
    const activeScope = overrideScope ?? searchScope;
    if (!queryPreview || !queryBlob) {
      setSearchError("Upload an item photo first.");
      return;
    }
    if (user.isGuest && isSupabaseConfigured) {
      setAuthModalOpen(true);
      setSearchError("Sign in to run cloud AI visual matching.");
      return;
    }

    setSearching(true);
    setSearchError(null);
    setSearchCompleted(false);
    setDetectedQueryItem(null);
    setMatchedReports([]);
    setExpandedMatchId(null);
    setMobileStep("results");

    try {
      let candidates: Array<{
        report: ItemReport;
        group: "nearby" | "outside_area";
        distanceMeters: number;
      }> = [];

      if (!user.isGuest && isSupabaseConfigured) {
        setSearchProgress("Fetching candidate reports...");
        const res = await searchPhotoInCloud({
          userId: user.id,
          photoBlob: queryBlob,
          queryProfile,
          lat: searchCenter.lat,
          lng: searchCenter.lng,
          areaRadiusMeters: activeRadius,
          routeStops: includeRoute ? dayStops : [],
          reportType: activeScope,
        });
        setQueryProfile(res.queryProfile);
        candidates = [
          ...res.nearby.map((c) => ({
            report: c.report,
            group: "nearby" as const,
            distanceMeters: c.distanceMeters,
          })),
          ...res.outsideAreaSuggestions.map((c) => ({
            report: c.report,
            group: "outside_area" as const,
            distanceMeters: c.distanceMeters,
          })),
        ].slice(0, 16);
      } else {
        setSearchProgress("Preparing product photos for AI inspection...");
        const eligible = openReports
          .filter(
            (r) =>
              (activeScope === "all" || r.type === activeScope) &&
              Boolean(getFullPhotoSrc(r.photos[0])),
          )
          .map((report) => {
            const directDist = geoDistanceMeters(
              searchCenter.lat,
              searchCenter.lng,
              report.lat,
              report.lng,
            );
            let bestDist = directDist;
            if (includeRoute && dayStops.length > 0) {
              for (const stop of dayStops) {
                const d = geoDistanceMeters(
                  stop.lat,
                  stop.lng,
                  report.lat,
                  report.lng,
                );
                if (d < bestDist) bestDist = d;
              }
            }
            return {
              report,
              group:
                bestDist <= activeRadius
                  ? ("nearby" as const)
                  : ("outside_area" as const),
              distanceMeters: directDist,
              sortDist: bestDist,
            };
          })
          .sort((a, b) => a.sortDist - b.sortDist)
          .slice(0, 16);

        candidates = eligible.map(({ report, group, distanceMeters }) => ({
          report,
          group,
          distanceMeters,
        }));
      }

      if (candidates.length === 0) {
        setCheckedCount(0);
        setMatchedReports([]);
        setSearchCompleted(true);
        return;
      }

      setSearchProgress("Encoding uncropped product photos...");
      const encodedQuery = await imageSrcToBase64(queryPreview, 768, 0.84);

      const encodedCandidates: Array<{
        cand: (typeof candidates)[number];
        imageBase64: string;
        mimeType: "image/jpeg";
      }> = [];

      await Promise.all(
        candidates.map(async (cand) => {
          const src = getFullPhotoSrc(cand.report.photos[0]);
          if (!src) return;
          try {
            const img = await imageSrcToBase64(src, 640, 0.8);
            if (img.base64) {
              encodedCandidates.push({
                cand,
                imageBase64: img.base64,
                mimeType: img.mimeType,
              });
            }
          } catch {
            // Skip unreadable candidate image
          }
        }),
      );

      if (encodedCandidates.length === 0) {
        throw new Error("Could not load candidate report images for AI matching.");
      }

      setCheckedCount(encodedCandidates.length);
      setSearchProgress(
        `AI analyzing foreground product across ${encodedCandidates.length} report${encodedCandidates.length === 1 ? "" : "s"}...`,
      );

      const { verdicts } = await matchProductsWithAi({
        queryImageBase64: encodedQuery.base64,
        queryMimeType: encodedQuery.mimeType,
        candidates: encodedCandidates.map((item) => ({
          id: item.cand.report.id,
          title: item.cand.report.title,
          imageBase64: item.imageBase64,
          mimeType: item.mimeType,
        })),
      });

      setAiVerdicts((prev) => ({ ...prev, ...verdicts }));

      // Extract detected product label from the first AI verdict that returned one
      const firstDetected = Object.values(verdicts).find(
        (v) => v.detectedQueryItem,
      )?.detectedQueryItem;
      setDetectedQueryItem(firstDetected ?? null);

      // STRICT ACCURACY FILTER: Show ONLY AI-verified matching product(s), never unverified guesses
      let verified = encodedCandidates
        .map((item) => {
          const verdict = verdicts[item.cand.report.id];
          if (
            !verdict ||
            !verdict.isSameItem ||
            verdict.confidence < MIN_MATCH_CONFIDENCE
          ) {
            return null;
          }
          return {
            report: item.cand.report,
            group: item.cand.group,
            distanceMeters: item.cand.distanceMeters,
            verdict,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)
        .sort((a, b) => {
          if (b.verdict.confidence !== a.verdict.confidence) {
            return b.verdict.confidence - a.verdict.confidence;
          }
          return a.distanceMeters - b.distanceMeters;
        });

      // If an Exact Match (>=85%) exists, drop lower-confidence borderline matches so only exact/high matches display
      if (verified.some((m) => m.verdict.confidence >= 85)) {
        verified = verified.filter((m) => m.verdict.confidence >= 80);
      }

      setMatchedReports(verified);
      setExpandedMatchId(verified[0]?.report.id ?? null);
      setSearchCompleted(true);
    } catch (err) {
      setSearchError(
        err instanceof Error ? err.message : "AI product search failed.",
      );
      setMobileStep("setup");
    } finally {
      setSearching(false);
      setSearchProgress("");
    }
  }

  async function handleVerifyComparePair() {
    if (!selectedReport || !activeCandidate) return;
    const left = getFullPhotoSrc(selectedReport.photos[0]);
    const right = getFullPhotoSrc(activeCandidate.report.photos[0]);
    if (!left || !right) {
      setPairError(
        "Both items need at least one photo for AI visual comparison.",
      );
      return;
    }
    setVerifyingPair(true);
    setPairError(null);
    try {
      const [leftImg, rightImg, compositeBase64] = await Promise.all([
        imageSrcToBase64(left, 768, 0.84),
        imageSrcToBase64(right, 768, 0.84),
        isSupabaseConfigured
          ? stitchComparisonPairBase64(left, right)
          : Promise.resolve(undefined),
      ]);
      const verdict = await verifyCompositeWithAi({
        queryImageBase64: leftImg.base64,
        queryMimeType: leftImg.mimeType,
        candidateImageBase64: rightImg.base64,
        candidateMimeType: rightImg.mimeType,
        compositeBase64,
        queryTitle: selectedReport.title,
        candidateTitle: activeCandidate.report.title,
      });
      setAiVerdicts((prev) => ({
        ...prev,
        [`${selectedReport.id}::${activeCandidate.report.id}`]: verdict,
      }));
    } catch (err) {
      setPairError(
        err instanceof Error ? err.message : "AI verification failed.",
      );
    } finally {
      setVerifyingPair(false);
    }
  }

  const pairVerdict =
    selectedReport && activeCandidate
      ? aiVerdicts[`${selectedReport.id}::${activeCandidate.report.id}`]
      : undefined;

  const showMobileResultsHeader = mode === "photo" && mobileStep === "results";

  return (
    <div className="bg-white lg:h-[calc(100dvh-4rem)] lg:overflow-hidden dark:bg-[#0E1111]">
      <div className="mx-auto flex h-full max-w-7xl flex-col gap-4 px-4 py-3 sm:px-6 lg:py-4">
        {/* Clean Top Header Directly on White */}
        <header
          className={`shrink-0 flex-col justify-between gap-2.5 sm:flex-row sm:items-center ${
            showMobileResultsHeader ? "hidden lg:flex" : "flex"
          }`}
        >
          <div className="min-w-0">
            <h1 className="text-balance text-xl font-bold tracking-tight text-zinc-900 sm:text-2xl dark:text-white">
              {mode === "photo" ? "Find your lost item" : "Compare open cases"}
            </h1>
            <p className="mt-0.5 truncate text-xs text-zinc-500 sm:text-sm dark:text-zinc-400">
              {mode === "photo"
                ? "Upload a photo to match the exact product itself — backgrounds and lighting are ignored."
                : "Inspect ranked candidates against an open report with foreground-only AI verification."}
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Match mode"
            className="inline-flex shrink-0 self-start rounded-xl bg-zinc-100 p-1 sm:self-auto dark:bg-[#151A1A]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === "photo"}
              onClick={() => setMode("photo")}
              className={`min-h-[32px] whitespace-nowrap shrink-0 rounded-lg px-3 py-1 text-xs font-semibold transition ${
                mode === "photo"
                  ? "bg-white text-[#0F766E] shadow-2xs dark:bg-[#1D2424] dark:text-teal-400"
                  : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white"
              }`}
            >
              Search by photo
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "compare"}
              onClick={() => setMode("compare")}
              className={`tabular-nums min-h-[32px] whitespace-nowrap shrink-0 rounded-lg px-3 py-1 text-xs font-semibold transition ${
                mode === "compare"
                  ? "bg-white text-[#0F766E] shadow-2xs dark:bg-[#1D2424] dark:text-teal-400"
                  : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white"
              }`}
            >
              Compare cases ({openReports.length})
            </button>
          </div>
        </header>

        {/* Mobile Step 2 Header + Clean Borderless Summary Strip */}
        {showMobileResultsHeader && (
          <div className="shrink-0 space-y-2.5 lg:hidden">
            <div className="flex items-center justify-between gap-2">
              <h1 className="text-xl font-bold tracking-tight text-zinc-900 dark:text-white">
                Matched product
              </h1>
              <button
                type="button"
                onClick={() => setMode("compare")}
                className="text-xs font-semibold text-[#0F766E] dark:text-teal-400"
              >
                Compare cases
              </button>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-xl bg-zinc-50 p-2.5 dark:bg-[#151A1A]">
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="h-11 w-11 shrink-0 overflow-hidden rounded-lg bg-zinc-200 dark:bg-[#1D2424]">
                  {queryPreview ? (
                    <img
                      src={queryPreview}
                      alt="Your lost item"
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <Package className="m-auto h-full w-5 text-zinc-400" />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-zinc-900 dark:text-white">
                    {detectedQueryItem ?? queryMeta?.name ?? "Uploaded item"}
                  </p>
                  <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                    {searchCenter.label} · {formatDistance(radiusMeters)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileStep("setup")}
                className="min-h-[36px] shrink-0 rounded-lg px-2.5 py-1 text-xs font-semibold text-[#0F766E] hover:bg-[#E6F4F1] dark:text-teal-400 dark:hover:bg-[#0B2E2B]"
              >
                Edit
              </button>
            </div>
          </div>
        )}

        {mode === "photo" ? (
          <div className="grid min-h-0 flex-1 grid-cols-1 gap-6 lg:grid-cols-12 lg:gap-8">
            {/* Left Column: Direct on White Canvas, No Outer Box */}
            <section
              className={`flex-col justify-between lg:col-span-5 lg:h-full lg:overflow-y-auto lg:border-r lg:border-zinc-200 lg:pr-8 dark:lg:border-[#272F2F] ${
                mobileStep === "results" ? "hidden lg:flex" : "flex"
              }`}
            >
              <div className="space-y-4">
                {/* 1. Upload Photo */}
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-zinc-900 dark:text-white">
                      1. Upload an image of your item
                    </h2>
                    {!queryPreview && samplePhotoReport && (
                      <button
                        type="button"
                        onClick={handleLoadSamplePhoto}
                        className="text-xs font-semibold text-[#0F766E] hover:underline dark:text-teal-400"
                      >
                        Try sample
                      </button>
                    )}
                  </div>

                  {queryPreview ? (
                    <div className="mt-2.5 flex items-center gap-3.5 rounded-xl border-2 border-dashed border-[#0F766E]/40 bg-zinc-50/60 p-2.5 dark:border-teal-500/40 dark:bg-[#151A1A]">
                      <div className="h-18 w-22 shrink-0 overflow-hidden rounded-lg bg-zinc-100 dark:bg-[#1D2424]">
                        <img
                          src={queryPreview}
                          alt="Uploaded query item"
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-zinc-900 dark:text-white">
                              {queryMeta?.name ?? "item-photo.jpg"}
                            </p>
                            <p className="tabular-nums text-xs text-zinc-500 dark:text-zinc-400">
                              {queryMeta?.format ?? "JPG"} ·{" "}
                              {formatFileSize(queryMeta?.sizeBytes ?? 0)}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={handleClearQueryPhoto}
                            aria-label="Clear selected image"
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-[#1D2424] dark:hover:text-white"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </div>

                        <div className="mt-2 flex items-center gap-2">
                          <label className="inline-flex min-h-[32px] cursor-pointer items-center gap-1.5 rounded-lg bg-zinc-100 px-3 py-1 text-xs font-semibold text-zinc-800 transition hover:bg-zinc-200/80 dark:bg-[#1D2424] dark:text-zinc-200 dark:hover:bg-[#272F2F]">
                            <RefreshCw className="h-3.5 w-3.5" />
                            <span>Replace</span>
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp"
                              onChange={handleQueryPhotoUpload}
                              className="hidden"
                            />
                          </label>
                          <button
                            type="button"
                            onClick={handleClearQueryPhoto}
                            className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold text-zinc-500 transition hover:bg-[#FFF1EB] hover:text-[#C2410C] dark:text-zinc-400 dark:hover:bg-[#2E160B] dark:hover:text-orange-300"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Remove</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <label className="mt-2.5 flex h-20 cursor-pointer items-center gap-3.5 rounded-xl border-2 border-dashed border-zinc-300 bg-zinc-50 px-4 transition hover:border-[#0F766E] hover:bg-zinc-100/80 dark:border-[#323D3D] dark:bg-[#151A1A] dark:hover:border-teal-500 dark:hover:bg-[#1D2424]">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#E6F4F1] text-[#0F766E] dark:bg-[#0B2E2B] dark:text-teal-400">
                        <Camera className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 text-left">
                        <p className="text-xs font-semibold text-zinc-900 sm:text-sm dark:text-zinc-100">
                          Upload a photo of your item
                        </p>
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                          JPEG, PNG, or WebP · Matches product only, ignores background
                        </p>
                      </div>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={handleQueryPhotoUpload}
                        className="hidden"
                      />
                    </label>
                  )}
                </div>

                {/* 2. Approximate Location */}
                <div className="space-y-2.5 border-t border-zinc-100 pt-3.5 dark:border-[#272F2F]">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-zinc-900 dark:text-white">
                      2. Select the approximate location
                    </h2>
                    <span className="max-w-[140px] truncate text-xs text-zinc-500">
                      {searchCenter.label}
                    </span>
                  </div>

                  <InteractiveMap
                    center={searchCenter}
                    zoom={mapZoom}
                    pins={photoMapPins}
                    selectedPoint={searchCenter}
                    radiusMeters={radiusMeters}
                    routePoints={includeRoute ? dayStops : []}
                    heightClassName="h-32 sm:h-36 lg:h-[clamp(145px,23vh,225px)]"
                    searchPlaceholder="Search neighborhood, transit stop, or street..."
                    onMapClick={(pt) => setSearchCenter(pt)}
                    onPinClick={(id) => {
                      const hit = openReports.find((r) => r.id === id);
                      if (hit) {
                        setSearchCenter({
                          lat: hit.lat,
                          lng: hit.lng,
                          label: hit.locationNote || hit.title,
                        });
                      }
                    }}
                  />

                  {/* Radius Slider */}
                  <div className="space-y-1 pt-0.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                        Priority radius:{" "}
                        <span className="tabular-nums text-[#0F766E] dark:text-teal-400">
                          {formatDistance(radiusMeters)}
                        </span>
                      </span>
                      <span className="tabular-nums text-[11px] text-zinc-500">
                        {nearbyScopeCount} nearby · {scopedPhotoReportCount} total
                      </span>
                    </div>
                    <input
                      type="range"
                      aria-label="Search radius in meters"
                      min={100}
                      max={5000}
                      step={100}
                      value={radiusMeters}
                      onChange={(e) => setRadiusMeters(Number(e.target.value))}
                      className="w-full accent-[#0F766E]"
                    />
                  </div>

                  {/* Minimal Filter Trigger */}
                  <div>
                    <button
                      type="button"
                      onClick={() => setShowAdvancedFilters((v) => !v)}
                      className="flex w-full items-center justify-between py-1 text-xs text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <SlidersHorizontal className="h-3.5 w-3.5 text-[#0F766E] dark:text-teal-400" />
                        <span>
                          {searchScope === "found"
                            ? "Found items only"
                            : searchScope === "lost"
                              ? "Lost items only"
                              : "All open items"}{" "}
                          ·{" "}
                          {includeRoute
                            ? `${dayStops.length} route stops`
                            : "Route off"}
                        </span>
                      </span>
                      {showAdvancedFilters ? (
                        <ChevronUp className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                    </button>

                    {showAdvancedFilters && (
                      <div className="mt-2 space-y-2 rounded-xl bg-zinc-50 p-2.5 dark:bg-[#151A1A]">
                        <div className="grid grid-cols-3 gap-1 rounded-lg bg-zinc-200/60 p-0.5 dark:bg-[#0E1111]">
                          {(
                            [
                              { id: "found", label: "Found only" },
                              { id: "all", label: "All open" },
                              { id: "lost", label: "Lost only" },
                            ] as const
                          ).map((s) => (
                            <button
                              key={s.id}
                              type="button"
                              onClick={() => setSearchScope(s.id)}
                              className={`min-h-[30px] whitespace-nowrap rounded-md px-2 text-xs font-semibold transition ${
                                searchScope === s.id
                                  ? "bg-white text-[#0F766E] shadow-2xs dark:bg-[#1D2424] dark:text-teal-400"
                                  : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white"
                              }`}
                            >
                              {s.label}
                            </button>
                          ))}
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <label className="flex cursor-pointer items-center gap-2 font-medium text-zinc-800 dark:text-zinc-200">
                            <input
                              type="checkbox"
                              checked={includeRoute}
                              onChange={(e) =>
                                setIncludeRoute(e.target.checked)
                              }
                              className="h-4 w-4 rounded accent-[#0F766E]"
                            />
                            <span className="tabular-nums">
                              Route ({dayStops.length} stops)
                            </span>
                          </label>
                          <input
                            type="date"
                            aria-label="Route date"
                            value={routeDayKey}
                            onChange={(e) => setRouteDayKey(e.target.value)}
                            className="tabular-nums rounded-lg bg-white px-2 py-1 text-xs text-zinc-900 dark:bg-[#0E1111] dark:text-zinc-200"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="mt-3 space-y-2 pt-1">
                {searchError && (
                  <p
                    role="alert"
                    className="rounded-xl bg-[#FFF1EB] px-3 py-2 text-xs text-[#9A3412] dark:bg-[#2E160B] dark:text-orange-200"
                  >
                    {searchError}
                  </p>
                )}

                <button
                  type="button"
                  disabled={searching}
                  onClick={() => void handleRunPhotoSearch()}
                  className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#0F766E] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#0D5E57] disabled:opacity-60 dark:bg-teal-600 dark:hover:bg-teal-500"
                >
                  {searching ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                      <span className="truncate">
                        {searchProgress || "Matching product..."}
                      </span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4 shrink-0" />
                      <span>Find exact match</span>
                    </>
                  )}
                </button>
              </div>
            </section>

            {/* Right Column: Verified Matched Product(s) Only */}
            <section
              className={`flex-col lg:col-span-7 lg:h-full lg:overflow-hidden ${
                mobileStep === "results" ? "flex" : "hidden lg:flex"
              }`}
            >
              <div className="flex shrink-0 flex-wrap items-baseline justify-between gap-2 pb-3">
                <div>
                  <h2 className="text-base font-bold text-zinc-900 sm:text-lg dark:text-white">
                    {searchCompleted && matchedReports.length === 1
                      ? "Matched product"
                      : "Verified product matches"}
                  </h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Only AI-confirmed product matches are shown — backgrounds,
                    surfaces, and unrelated items are filtered out.
                  </p>
                </div>
                {searchCompleted && (
                  <span className="tabular-nums text-xs font-medium text-zinc-400">
                    {matchedReports.length} match
                    {matchedReports.length === 1 ? "" : "es"} · {checkedCount}{" "}
                    inspected
                  </span>
                )}
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto pr-1">
                {/* Pre-Search Ready State */}
                {!searching && !searchCompleted && (
                  <div className="flex h-full min-h-[240px] flex-col items-center justify-center rounded-2xl bg-zinc-50 px-6 py-10 text-center dark:bg-[#151A1A]">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#E6F4F1] text-[#0F766E] dark:bg-[#0B2E2B] dark:text-teal-400">
                      <ScanSearch className="h-5 w-5" />
                    </span>
                    <p className="mt-3 text-sm font-semibold text-zinc-900 dark:text-white">
                      {queryPreview
                        ? "Ready for foreground product verification"
                        : "Upload a photo to verify an exact product match"}
                    </p>
                    <p className="mt-1 max-w-sm text-xs text-zinc-500 dark:text-zinc-400">
                      {scopedPhotoReportCount > 0
                        ? `AI will isolate your product from its background and verify it against ${scopedPhotoReportCount} open ${searchScope === "all" ? "" : `${searchScope} `}report${scopedPhotoReportCount === 1 ? "" : "s"}. Only confirmed matches will be shown.`
                        : "Upload a photo and click Find exact match to scan reported items."}
                    </p>
                  </div>
                )}

                {/* Scanning State — Never show unverified guesses while scanning */}
                {searching && (
                  <div className="flex h-full min-h-[240px] flex-col items-center justify-center rounded-2xl bg-zinc-50 px-6 py-10 text-center dark:bg-[#151A1A]">
                    <Loader2 className="h-8 w-8 animate-spin text-[#0F766E] dark:text-teal-400" />
                    <p className="mt-3 text-sm font-semibold text-zinc-900 dark:text-white">
                      {searchProgress || "Verifying foreground product..."}
                    </p>
                    <p className="mt-1 max-w-sm text-xs text-zinc-500 dark:text-zinc-400">
                      Comparing product shape, color, material, and distinctive
                      markings while ignoring background and lighting.
                    </p>
                  </div>
                )}

                {/* Verified Matched Product(s) Only */}
                {!searching && searchCompleted && matchedReports.length > 0 && (
                  <div className="divide-y divide-zinc-100 dark:divide-[#272F2F]">
                    {matchedReports.map((item) => {
                      const { verdict } = item;
                      const thumb = getPhotoSrc(item.report.photos[0]);
                      const tier = getVerifiedMatchTier(verdict);
                      const isExpanded = expandedMatchId === item.report.id;

                      return (
                        <div key={item.report.id} className="py-2.5 first:pt-0">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedMatchId((prev) =>
                                prev === item.report.id ? null : item.report.id,
                              )
                            }
                            className="flex w-full items-center gap-3.5 rounded-xl p-2 -mx-2 text-left transition hover:bg-zinc-50 dark:hover:bg-[#151A1A]"
                          >
                            <div className="h-20 w-24 shrink-0 overflow-hidden rounded-xl bg-zinc-100 sm:h-22 sm:w-28 dark:bg-[#151A1A]">
                              {thumb ? (
                                <img
                                  src={thumb}
                                  alt={item.report.title}
                                  referrerPolicy="no-referrer"
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <Package className="m-auto h-full w-6 text-zinc-400" />
                              )}
                            </div>

                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <span
                                  className={`inline-flex items-center gap-1 font-semibold ${
                                    tier.tone === "strong"
                                      ? "text-[#0F766E] dark:text-teal-400"
                                      : "text-[#115E59] dark:text-teal-300"
                                  }`}
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                                  <span className="truncate">{tier.label}</span>
                                </span>

                                <span className="tabular-nums shrink-0 text-xs font-medium text-zinc-500 dark:text-zinc-400">
                                  ≈ {formatDistance(item.distanceMeters)}
                                </span>
                              </div>

                              <h3 className="mt-1 truncate text-sm font-bold text-zinc-900 sm:text-[15px] dark:text-white">
                                {item.report.title}
                              </h3>

                              <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                                <span className="inline-flex items-center gap-1 truncate">
                                  <MapPin className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                                  <span className="truncate">
                                    {item.report.locationNote ||
                                      "Approximate area"}
                                    {item.group === "outside_area"
                                      ? " · Wider area"
                                      : ""}
                                  </span>
                                </span>
                                <span className="inline-flex items-center gap-1 truncate">
                                  <Calendar className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                                  <span>
                                    {item.report.type === "found"
                                      ? "Found"
                                      : "Lost"}{" "}
                                    on {formatShortDate(item.report.occurredAt)}
                                  </span>
                                </span>
                              </div>
                            </div>

                            <ChevronRight
                              className={`h-4 w-4 shrink-0 text-zinc-400 transition-transform ${
                                isExpanded ? "rotate-90 text-[#0F766E]" : ""
                              }`}
                            />
                          </button>

                          {isExpanded && (
                            <div className="mt-2 space-y-2.5 rounded-xl bg-[#E6F4F1]/60 p-3.5 dark:bg-[#0B2E2B]/50">
                              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                <span className="font-semibold text-zinc-900 dark:text-white">
                                  {verdict.verdict} · {verdict.confidence}%
                                  product confidence
                                </span>
                                <span className="text-zinc-500 dark:text-zinc-400">
                                  {categoryLabel(item.report.category)} ·{" "}
                                  {item.report.colorName}
                                  {item.report.brand &&
                                  item.report.brand !== "Unbranded"
                                    ? ` · ${item.report.brand}`
                                    : ""}
                                </span>
                              </div>

                              {verdict.reasoning && (
                                <p className="text-xs leading-relaxed text-zinc-700 dark:text-zinc-200">
                                  {verdict.reasoning}
                                </p>
                              )}

                              {verdict.matchingFeatures.length > 0 && (
                                <div className="flex flex-wrap gap-1.5">
                                  {verdict.matchingFeatures
                                    .slice(0, 5)
                                    .map((feat, idx) => (
                                      <span
                                        key={idx}
                                        className="rounded-md bg-white/90 px-2 py-0.5 text-[11px] font-medium text-[#0F766E] dark:bg-[#151A1A] dark:text-teal-300"
                                      >
                                        {feat}
                                      </span>
                                    ))}
                                </div>
                              )}

                              <Link
                                to={`/cases/${encodeURIComponent(item.report.id)}`}
                                className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#0D5E57] dark:bg-teal-600 dark:hover:bg-teal-500"
                              >
                                <span>
                                  {item.report.type === "found"
                                    ? "Verify ownership"
                                    : "Open case details"}
                                </span>
                                <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                              </Link>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Honest Empty State — Zero Unrelated Guesses */}
                {!searching && searchCompleted && matchedReports.length === 0 && (
                  <div className="flex h-full min-h-[220px] flex-col items-center justify-center rounded-2xl bg-zinc-50 p-6 text-center dark:bg-[#151A1A]">
                    <AlertTriangle className="h-7 w-7 text-[#D97706]" />
                    <p className="mt-2 text-sm font-bold text-zinc-900 dark:text-white">
                      No matching product found
                    </p>
                    <p className="mt-1 max-w-sm text-xs text-zinc-500 dark:text-zinc-400">
                      {detectedQueryItem
                        ? `AI detected "${detectedQueryItem}" and inspected ${checkedCount} ${searchScope === "all" ? "open" : searchScope} report${checkedCount === 1 ? "" : "s"}, but none matched this exact product.`
                        : `AI inspected ${checkedCount} ${searchScope === "all" ? "open" : searchScope} report${checkedCount === 1 ? "" : "s"} by product appearance and found no match.`}
                    </p>
                    <div className="mt-4 flex flex-wrap justify-center gap-2">
                      {searchScope !== "all" && (
                        <button
                          type="button"
                          onClick={() => {
                            setSearchScope("all");
                            void handleRunPhotoSearch(radiusMeters, "all");
                          }}
                          className="min-h-[38px] rounded-xl bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0D5E57]"
                        >
                          Check all open reports
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openReportModal("lost")}
                        className="min-h-[38px] rounded-xl bg-white px-4 py-2 text-xs font-semibold text-zinc-900 hover:bg-zinc-100 dark:bg-[#1D2424] dark:text-zinc-200"
                      >
                        Post Lost report
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </section>
          </div>
        ) : (
          /* Mode 2: Compare Existing Cases — Same Clean Borderless Layout on White */
          <div className="grid min-h-0 flex-1 grid-cols-1 gap-6 lg:grid-cols-12 lg:gap-8">
            <aside className="flex flex-col lg:col-span-4 lg:h-full lg:overflow-hidden lg:border-r lg:border-zinc-200 lg:pr-6 dark:lg:border-[#272F2F]">
              <div className="shrink-0">
                <label
                  htmlFor="source-report-select"
                  className="mb-1.5 block text-xs font-bold text-zinc-900 dark:text-white"
                >
                  1. Source report
                </label>
                <select
                  id="source-report-select"
                  value={selectedReport?.id ?? ""}
                  onChange={(e) => {
                    setSelectedReportId(e.target.value);
                    setFocusedCandidateId("");
                  }}
                  className="min-h-[40px] w-full rounded-xl bg-zinc-50 px-3 py-2 text-sm font-medium text-zinc-900 outline-none focus:ring-2 focus:ring-[#0F766E]/30 dark:bg-[#151A1A] dark:text-white"
                >
                  {openReports.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.type === "lost" ? "Lost" : "Found"} · {r.title}
                    </option>
                  ))}
                </select>
              </div>

              <div className="mt-4 flex min-h-0 flex-1 flex-col border-t border-zinc-100 pt-3.5 dark:border-[#272F2F]">
                <div className="mb-2 flex shrink-0 items-center justify-between text-xs">
                  <span className="font-bold text-zinc-900 dark:text-white">
                    2. Ranked candidates ({rankedCandidates.length})
                  </span>
                  <Link
                    to="/map"
                    className="tabular-nums inline-flex items-center gap-1 font-medium text-[#0F766E] hover:underline dark:text-teal-400"
                  >
                    <Route className="h-3.5 w-3.5" />
                    {dayStops.length} stops
                  </Link>
                </div>

                <div className="min-h-0 flex-1 divide-y divide-zinc-100 overflow-y-auto pr-1 dark:divide-[#272F2F]">
                  {rankedCandidates.length === 0 ? (
                    <p className="py-8 text-center text-xs text-zinc-500">
                      No opposite-type open reports available to compare yet.
                    </p>
                  ) : (
                    rankedCandidates.map((cand) => {
                      const active =
                        cand.report.id === activeCandidate?.report.id;
                      const thumb = getPhotoSrc(cand.report.photos[0]);
                      return (
                        <button
                          key={cand.report.id}
                          type="button"
                          onClick={() => setFocusedCandidateId(cand.report.id)}
                          className={`flex min-h-[56px] w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition ${
                            active
                              ? "bg-[#E6F4F1] dark:bg-[#0B2E2B]"
                              : "hover:bg-zinc-50 dark:hover:bg-[#151A1A]"
                          }`}
                        >
                          <div className="h-11 w-11 shrink-0 overflow-hidden rounded-lg bg-zinc-100 dark:bg-[#1D2424]">
                            {thumb ? (
                              <img
                                src={thumb}
                                alt={cand.report.title}
                                referrerPolicy="no-referrer"
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <Package className="m-auto h-full w-5 text-zinc-400" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate text-xs font-bold text-zinc-900 dark:text-white">
                                {cand.report.title}
                              </span>
                              <span className="tabular-nums shrink-0 font-mono text-xs font-bold text-[#0F766E] dark:text-teal-400">
                                {cand.breakdown.combinedScore}%
                              </span>
                            </div>
                            <p className="tabular-nums mt-0.5 truncate text-[11px] text-zinc-500">
                              {formatDistance(cand.breakdown.distanceMeters)} ·{" "}
                              {categoryLabel(cand.report.category)} ·{" "}
                              {cand.report.colorName}
                            </p>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            </aside>

            <section className="lg:col-span-8 lg:h-full lg:overflow-y-auto">
              {!selectedReport || !activeCandidate ? (
                <div className="flex h-full items-center justify-center rounded-2xl bg-zinc-50 p-12 text-center text-sm text-zinc-500 dark:bg-[#151A1A]">
                  Select an open case on the left to compare opposite-type
                  candidates.
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-base font-bold text-zinc-900 dark:text-white">
                        Side-by-side comparison
                      </h2>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">
                        {activeCandidate.breakdown.summary}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={verifyingPair}
                        onClick={handleVerifyComparePair}
                        className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-xl bg-[#0F766E] px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-[#0D5E57] disabled:opacity-60 dark:bg-teal-600 dark:hover:bg-teal-500"
                      >
                        {verifyingPair ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                        ) : (
                          <Sparkles className="h-3.5 w-3.5 shrink-0" />
                        )}
                        <span>Verify with AI</span>
                      </button>
                      <Link
                        to={`/cases/${encodeURIComponent(activeCandidate.report.id)}`}
                        className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-xl bg-zinc-100 px-3.5 py-1.5 text-xs font-semibold text-zinc-900 transition hover:bg-zinc-200/80 dark:bg-[#151A1A] dark:text-zinc-200 dark:hover:bg-[#1D2424]"
                      >
                        <span>
                          {activeCandidate.report.type === "found"
                            ? "Verify ownership"
                            : "Open case"}
                        </span>
                        <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                      </Link>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4 rounded-2xl bg-zinc-50 p-3.5 sm:grid-cols-2 dark:bg-[#151A1A]">
                    {[
                      { role: "Source", r: selectedReport },
                      { role: "Candidate", r: activeCandidate.report },
                    ].map(({ role, r }) => {
                      const src = getFullPhotoSrc(r.photos[0]);
                      return (
                        <div key={r.id} className="space-y-1.5">
                          <div className="aspect-[16/10] overflow-hidden rounded-xl bg-white dark:bg-[#0E1111]">
                            {src ? (
                              <img
                                src={src}
                                alt={r.title}
                                referrerPolicy="no-referrer"
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <div className="flex h-full items-center justify-center text-xs text-zinc-400">
                                No photo uploaded
                              </div>
                            )}
                          </div>
                          <div className="px-0.5">
                            <p className="text-[11px] font-semibold text-zinc-500">
                              {role} ·{" "}
                              <span
                                className={
                                  r.type === "lost"
                                    ? "text-[#C2410C] dark:text-orange-400"
                                    : "text-[#0F766E] dark:text-teal-400"
                                }
                              >
                                {r.type === "lost" ? "Lost" : "Found"}
                              </span>{" "}
                              · #{r.caseCode}
                            </p>
                            <h3 className="truncate text-sm font-bold text-zinc-900 dark:text-white">
                              {r.title}
                            </h3>
                            <p className="truncate text-xs text-zinc-500">
                              {r.locationNote || "Approximate area"} ·{" "}
                              {formatRelativeTime(r.occurredAt)}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {pairError && (
                    <p
                      role="alert"
                      className="text-xs text-[#C2410C] dark:text-orange-400"
                    >
                      {pairError}
                    </p>
                  )}

                  {pairVerdict && (
                    <div
                      className={`space-y-2 rounded-xl p-3.5 ${
                        pairVerdict.isSameItem
                          ? "bg-[#E6F4F1] dark:bg-[#0B2E2B]"
                          : "bg-zinc-50 dark:bg-[#151A1A]"
                      }`}
                    >
                      <span className="inline-flex items-center gap-1.5 text-sm font-bold text-zinc-900 dark:text-white">
                        {pairVerdict.isSameItem ? (
                          <CheckCircle2 className="h-4 w-4 text-[#0F766E] dark:text-teal-400" />
                        ) : (
                          <XCircle className="h-4 w-4 text-zinc-400" />
                        )}
                        <span className="tabular-nums">
                          {pairVerdict.verdict} ({pairVerdict.confidence}%)
                        </span>
                      </span>
                      <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
                        {pairVerdict.reasoning}
                      </p>
                      {pairVerdict.matchingFeatures.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {pairVerdict.matchingFeatures.map((feat, idx) => (
                            <span
                              key={idx}
                              className="rounded-md bg-white/90 px-2 py-0.5 text-[11px] font-medium text-[#0F766E] dark:bg-[#151A1A] dark:text-teal-300"
                            >
                              {feat}
                            </span>
                          ))}
                        </div>
                      )}
                      {!pairVerdict.isSameItem &&
                        pairVerdict.differences.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {pairVerdict.differences.map((diff, idx) => (
                              <span
                                key={idx}
                                className="rounded-md bg-white/80 px-2 py-0.5 text-[11px] font-medium text-[#C2410C] dark:bg-[#1D2424] dark:text-orange-300"
                              >
                                {diff}
                              </span>
                            ))}
                          </div>
                        )}
                    </div>
                  )}

                  <div className="border-t border-zinc-100 pt-2.5 dark:border-[#272F2F]">
                    <button
                      type="button"
                      onClick={() => setShowSignalDetails((v) => !v)}
                      className="inline-flex min-h-[32px] items-center gap-2 text-xs font-semibold text-zinc-600 hover:text-zinc-900 dark:text-zinc-300 dark:hover:text-white"
                    >
                      <BarChart3 className="h-4 w-4 text-[#0F766E] dark:text-teal-400" />
                      <span>Signal breakdown</span>
                      {showSignalDetails ? (
                        <ChevronUp className="h-4 w-4" />
                      ) : (
                        <ChevronDown className="h-4 w-4" />
                      )}
                    </button>

                    {showSignalDetails && (
                      <div className="mt-2 grid grid-cols-2 gap-3 rounded-xl bg-zinc-50 p-3 text-xs sm:grid-cols-3 dark:bg-[#151A1A]">
                        <div>
                          <span className="text-zinc-500">Category</span>
                          <p className="tabular-nums font-bold text-zinc-900 dark:text-white">
                            +{activeCandidate.breakdown.categoryPoints} pts
                          </p>
                        </div>
                        <div>
                          <span className="text-zinc-500">Color</span>
                          <p className="tabular-nums font-bold text-zinc-900 dark:text-white">
                            +{activeCandidate.breakdown.colorPoints} pts
                          </p>
                        </div>
                        <div>
                          <span className="text-zinc-500">
                            Brand / Keywords
                          </span>
                          <p className="tabular-nums font-bold text-zinc-900 dark:text-white">
                            +{activeCandidate.breakdown.brandKeywordPoints} pts
                          </p>
                        </div>
                        <div>
                          <span className="text-zinc-500">Area / Route</span>
                          <p className="tabular-nums font-bold text-zinc-900 dark:text-white">
                            +{activeCandidate.breakdown.proximityPoints} pts (
                            {formatDistance(
                              activeCandidate.breakdown.routeDistanceMeters ??
                                activeCandidate.breakdown.distanceMeters,
                            )}
                            )
                          </p>
                        </div>
                        <div>
                          <span className="text-zinc-500">Timing</span>
                          <p className="tabular-nums font-bold text-zinc-900 dark:text-white">
                            +{activeCandidate.breakdown.timePoints} pts (
                            {activeCandidate.breakdown.timeDeltaHours.toFixed(
                              1,
                            )}
                            h)
                          </p>
                        </div>
                        <div>
                          <span className="text-zinc-500">Rank lift</span>
                          <p className="tabular-nums font-bold text-zinc-900 dark:text-white">
                            Text #{activeCandidate.breakdown.baselineRank} →
                            Context #{activeCandidate.breakdown.combinedRank}
                          </p>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}

export default MatchPage;
