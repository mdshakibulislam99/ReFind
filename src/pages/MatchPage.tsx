import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  Camera,
  CheckCircle2,
  ChevronRight,
  Loader2,
  LocateFixed,
  MapPin,
  Package,
  RefreshCw,
  ScanSearch,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import {
  InteractiveMap,
  type MapPin as CanvasMapPin,
} from "@/components/InteractiveMap";
import { useToast } from "@/components/ToastProvider";
import { formatDayKey, useRefind } from "@/context/RefindContext";
import {
  DEFAULT_CENTER,
  formatDistance,
  geoDistanceMeters,
} from "@/lib/geo";
import {
  compressImageFile,
  getFullPhotoSrc,
  getPhotoSrc,
  imageSrcToBase64,
  parsePendingMatchPhoto,
  type PendingMatchPhotoPayload,
} from "@/lib/matching";
import {
  isSupabaseConfigured,
  matchProductsWithAi,
  searchPhotoInCloud,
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
  tone: "exact" | "strong" | "possible";
} {
  if (verdict.confidence >= 95) {
    return {
      label: `Exact product match · ${verdict.confidence}%`,
      tone: "exact",
    };
  }
  if (verdict.confidence >= 85) {
    return {
      label: `Strong visual match · ${verdict.confidence}%`,
      tone: "strong",
    };
  }
  return {
    label: `Possible match · ${verdict.confidence}%`,
    tone: "possible",
  };
}

export function MatchPage() {
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const initialReportId = searchParams.get("reportId");
  const { showToast } = useToast();

  const {
    user,
    reports,
    loading,
    stopsForDay,
    userLocation,
    locationStatus,
    refreshUserLocation,
    rememberUserLocation,
    setAuthModalOpen,
    openReportModal,
  } = useRefind();

  const [mobileStep, setMobileStep] = useState<"setup" | "results">("setup");
  const [sourceCaseReport, setSourceCaseReport] = useState<ItemReport | null>(
    null,
  );
  const autoTriggeredReportIdRef = useRef<string | null>(null);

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
    "all",
  );
  const [searchCenter, setSearchCenter] = useState<{
    lat: number;
    lng: number;
    label: string;
  }>(() =>
    userLocation
      ? {
          lat: userLocation.lat,
          lng: userLocation.lng,
          label: userLocation.label,
        }
      : {
          lat: DEFAULT_CENTER.lat,
          lng: DEFAULT_CENTER.lng,
          label: "Pick search area",
        },
  );
  const userPickedCenterRef = useRef(false);
  const [enablingLocation, setEnablingLocation] = useState(false);

  useEffect(() => {
    if (initialReportId || userPickedCenterRef.current || !userLocation) return;
    setSearchCenter({
      lat: userLocation.lat,
      lng: userLocation.lng,
      label: userLocation.label,
    });
  }, [initialReportId, userLocation]);
  const [radiusMeters, setRadiusMeters] = useState(500);
  const [includeRoute, setIncludeRoute] = useState(true);
  const routeDayKey = formatDayKey(new Date());

  const [uploadingQueryPhoto, setUploadingQueryPhoto] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchProgress, setSearchProgress] = useState("");
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchCompleted, setSearchCompleted] = useState(false);
  const [lastSearchedScope, setLastSearchedScope] = useState<
    "all" | "found" | "lost"
  >("all");
  const [checkedCount, setCheckedCount] = useState(0);
  const [detectedQueryItem, setDetectedQueryItem] = useState<string | null>(
    null,
  );
  const [, setAiVerdicts] = useState<Record<string, AiMatchVerdict>>({});
  const [matchedReports, setMatchedReports] = useState<
    Array<{
      report: ItemReport;
      group: "nearby" | "outside_area";
      distanceMeters: number;
      verdict: AiMatchVerdict;
    }>
  >([]);
  const [expandedMatchId, setExpandedMatchId] = useState<string | null>(null);
  const hydratedHomePhotoRef = useRef(false);
  const searchRunIdRef = useRef(0);

  // Hydrate photo passed from homepage hero upload (StrictMode-safe via router state + deferred storage cleanup)
  useEffect(() => {
    if (initialReportId || typeof window === "undefined") return;
    const statePayload = (
      location.state as { pendingPhoto?: PendingMatchPhotoPayload } | null
    )?.pendingPhoto;
    const storagePayload = parsePendingMatchPhoto(
      window.sessionStorage.getItem(PENDING_MATCH_PHOTO_STORAGE_KEY),
    );
    const payload = statePayload ?? storagePayload;
    if (!payload) return;

    const blob = dataUrlToBlob(payload.dataUrl);
    if (!blob) return;

    setQueryPreview(payload.dataUrl);
    setQueryBlob(blob);
    setQueryMeta({
      name: payload.name || "uploaded-item.jpg",
      format: payload.format || "JPG",
      sizeBytes: payload.sizeBytes ?? blob.size,
    });
    setQueryProfile(undefined);
    setSourceCaseReport(null);
    setSearchError(null);

    if (!hydratedHomePhotoRef.current) {
      hydratedHomePhotoRef.current = true;
      showToast("Photo loaded — pick an area or tap Find matches", "info");
    }

    const cleanupTimer = window.setTimeout(() => {
      try {
        window.sessionStorage.removeItem(PENDING_MATCH_PHOTO_STORAGE_KEY);
      } catch {
        // ignore storage errors
      }
    }, 80);

    return () => {
      window.clearTimeout(cleanupTimer);
    };
  }, [initialReportId, location.state, showToast]);

  const openReports = useMemo(
    () => reports.filter((r) => r.status === "open" && !r.flagged),
    [reports],
  );

  const dayStops = useMemo(
    () => stopsForDay(routeDayKey),
    [routeDayKey, stopsForDay],
  );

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
        variant: m.report.id === expandedMatchId ? "selected" : m.report.type,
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

  async function handleQueryPhotoUpload(
    e: React.ChangeEvent<HTMLInputElement>,
  ) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    searchRunIdRef.current += 1;
    setSearching(false);
    setSearchProgress("");
    setSearchError(null);
    setSearchCompleted(false);
    setMatchedReports([]);
    setDetectedQueryItem(null);
    setExpandedMatchId(null);
    setUploadingQueryPhoto(true);
    try {
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve());
      });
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
      setUploadingQueryPhoto(false);
    }
  }

  function handleClearQueryPhoto() {
    searchRunIdRef.current += 1;
    setSearching(false);
    setSearchProgress("");
    setQueryPreview(null);
    setQueryBlob(null);
    setQueryMeta(null);
    setQueryProfile(undefined);
    setSourceCaseReport(null);
    setSearchCompleted(false);
    setMatchedReports([]);
    setDetectedQueryItem(null);
    setAiVerdicts({});
    setExpandedMatchId(null);
    setSearchError(null);
    setMobileStep("setup");
  }

  function handleSelectScope(
    nextScope: "all" | "found" | "lost",
    options?: { forceRun?: boolean },
  ) {
    const changed = nextScope !== searchScope;
    setSearchScope(nextScope);

    if (!changed && !options?.forceRun) return;

    const canRerun = Boolean(queryPreview && queryBlob);
    if (options?.forceRun || (canRerun && (searchCompleted || searching))) {
      void handleRunPhotoSearch({
        overrideRadius: radiusMeters,
        overrideScope: nextScope,
      });
    } else if (changed) {
      setMatchedReports([]);
      setExpandedMatchId(null);
      setSearchCompleted(false);
      setCheckedCount(0);
    }
  }

  async function handleRunPhotoSearch(options?: {
    overrideRadius?: number;
    overrideScope?: "all" | "found" | "lost";
    overridePreview?: string;
    overrideBlob?: Blob;
    overrideCenter?: { lat: number; lng: number; label: string };
    overrideQueryProfile?: Record<string, unknown>;
    excludeReportId?: string;
  }) {
    const activeRadius = options?.overrideRadius ?? radiusMeters;
    const activeScope = options?.overrideScope ?? searchScope;
    const activePreview = options?.overridePreview ?? queryPreview;
    const activeBlob = options?.overrideBlob ?? queryBlob;
    const activeCenter = options?.overrideCenter ?? searchCenter;
    const activeProfile = options?.overrideQueryProfile ?? queryProfile;
    const activeExcludeId = options?.excludeReportId ?? sourceCaseReport?.id;

    if (!activePreview || !activeBlob) {
      setSearchError("Upload an item photo first.");
      return;
    }
    if (user.isGuest && isSupabaseConfigured) {
      setAuthModalOpen(true);
      setSearchError("Sign in to run cloud AI visual matching.");
      return;
    }

    const runId = ++searchRunIdRef.current;
    setSearching(true);
    setSearchError(null);
    setSearchCompleted(false);
    setLastSearchedScope(activeScope);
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
          photoBlob: activeBlob,
          queryProfile: activeProfile,
          lat: activeCenter.lat,
          lng: activeCenter.lng,
          areaRadiusMeters: activeRadius,
          routeStops: includeRoute ? dayStops : [],
          reportType: activeScope,
        });
        if (runId !== searchRunIdRef.current) return;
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
        ]
          .filter(
            (c) =>
              (!activeExcludeId || c.report.id !== activeExcludeId) &&
              (activeScope === "all" || c.report.type === activeScope),
          )
          .slice(0, 16);
      } else {
        setSearchProgress("Preparing product photos for AI inspection...");
        const eligible = openReports
          .filter(
            (r) =>
              (!activeExcludeId || r.id !== activeExcludeId) &&
              (activeScope === "all" || r.type === activeScope) &&
              Boolean(getFullPhotoSrc(r.photos[0])),
          )
          .map((report) => {
            const directDist = geoDistanceMeters(
              activeCenter.lat,
              activeCenter.lng,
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
      const encodedQuery = await imageSrcToBase64(activePreview, 768, 0.84);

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

      if (runId !== searchRunIdRef.current) return;

      if (encodedCandidates.length === 0) {
        throw new Error("Could not load candidate report images for AI matching.");
      }

      setCheckedCount(encodedCandidates.length);
      setSearchProgress(
        `AI analyzing foreground product across ${encodedCandidates.length} ${activeScope === "all" ? "open" : activeScope} report${encodedCandidates.length === 1 ? "" : "s"}...`,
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

      if (runId !== searchRunIdRef.current) return;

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
      if (runId !== searchRunIdRef.current) return;
      setSearchError(
        err instanceof Error ? err.message : "AI product search failed.",
      );
      setMobileStep("setup");
    } finally {
      if (runId === searchRunIdRef.current) {
        setSearching(false);
        setSearchProgress("");
      }
    }
  }

  // Auto-load & auto-analyze when opened from a user's posted case (?reportId=...)
  useEffect(() => {
    if (loading || !initialReportId) return;
    if (autoTriggeredReportIdRef.current === initialReportId) return;
    const target = reports.find((r) => r.id === initialReportId);
    if (!target) return;

    autoTriggeredReportIdRef.current = initialReportId;
    const defaultScope: "all" = "all";
    const nextCenter = {
      lat: target.lat,
      lng: target.lng,
      label: target.locationNote || target.title || "Post location",
    };

    setSourceCaseReport(target);
    setSearchScope(defaultScope);
    setSearchCenter(nextCenter);
    setSearchError(null);
    setSearchCompleted(false);
    setMatchedReports([]);
    setDetectedQueryItem(null);
    setExpandedMatchId(null);

    const photoSrc = getFullPhotoSrc(target.photos[0]);
    if (!photoSrc) {
      setSearchError(
        "This post has no photo yet. Upload a photo of the item to run AI visual matching.",
      );
      return;
    }

    let cancelled = false;
    setUploadingQueryPhoto(true);
    (async () => {
      try {
        const resp = await fetch(photoSrc);
        if (!resp.ok) throw new Error("Failed to load post image.");
        const rawBlob = await resp.blob();
        const fileName = `${target.title
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "")}.jpg`;
        const file = new File([rawBlob], fileName || "case-item.jpg", {
          type: rawBlob.type || "image/jpeg",
        });
        const { blob, dataUrl } = await compressImageFile(file);
        if (cancelled) return;

        setQueryPreview(dataUrl);
        setQueryBlob(blob);
        setQueryMeta({
          name: target.title,
          format: "JPG",
          sizeBytes: rawBlob.size || blob.size,
        });
        setQueryProfile(undefined);

        if (!user.isGuest || !isSupabaseConfigured) {
          void handleRunPhotoSearch({
            overridePreview: dataUrl,
            overrideBlob: blob,
            overrideCenter: nextCenter,
            overrideRadius: radiusMeters,
            overrideScope: defaultScope,
            excludeReportId: target.id,
          });
        }
      } catch {
        if (!cancelled) {
          setSearchError(
            "Could not load the photo from this post automatically. Upload a photo manually to search.",
          );
        }
      } finally {
        if (!cancelled) {
          setUploadingQueryPhoto(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialReportId, loading, reports]);

  const showMobileResultsHeader = mobileStep === "results";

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
              {sourceCaseReport
                ? "AI matches for your post"
                : "Search by photo"}
            </h1>
            <p className="mt-0.5 text-xs text-zinc-500 sm:text-sm dark:text-zinc-400">
              {sourceCaseReport
                ? `Checking ${searchScope === "all" ? "all open" : searchScope === "found" ? "Found" : "Lost"} posts matching "${sourceCaseReport.title}".`
                : "Upload a photo and pick an area to find matching reports."}
            </p>
          </div>

          {sourceCaseReport && (
            <Link
              to={`/cases/${encodeURIComponent(sourceCaseReport.id)}`}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 self-start rounded-xl border border-zinc-200 bg-white px-3 text-xs font-semibold text-zinc-700 transition hover:bg-zinc-50 sm:self-auto dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-zinc-200 dark:hover:bg-[#1D2424]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back to post</span>
            </Link>
          )}
        </header>

        {/* Mobile Step 2 Header + Clean Borderless Summary Strip */}
        {showMobileResultsHeader && (
          <div className="shrink-0 space-y-2.5 lg:hidden">
            <div className="flex items-center justify-between gap-2">
              <h1 className="text-xl font-bold tracking-tight text-zinc-900 dark:text-white">
                {sourceCaseReport ? "AI Match Results" : "Matched product"}
              </h1>
              {sourceCaseReport ? (
                <Link
                  to={`/cases/${encodeURIComponent(sourceCaseReport.id)}`}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F766E] dark:text-teal-400"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Back to post</span>
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={() => setMobileStep("setup")}
                  className="text-xs font-semibold text-[#0F766E] dark:text-teal-400"
                >
                  Change photo
                </button>
              )}
            </div>

            <div className="flex items-center justify-between gap-3 rounded-xl bg-zinc-50 p-2.5 dark:bg-[#151A1A]">
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="h-11 w-11 shrink-0 overflow-hidden rounded-lg bg-zinc-200 dark:bg-[#1D2424]">
                  {queryPreview ? (
                    <img
                      src={queryPreview}
                      alt="Your item"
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

            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                Look in
              </span>
              <div className="grid flex-1 max-w-[230px] grid-cols-3 rounded-lg bg-zinc-100 p-0.5 dark:bg-[#151A1A]">
                {(
                  [
                    { id: "all", label: "All" },
                    { id: "found", label: "Found" },
                    { id: "lost", label: "Lost" },
                  ] as const
                ).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    disabled={uploadingQueryPhoto}
                    onClick={() => handleSelectScope(s.id)}
                    className={`min-h-[28px] whitespace-nowrap rounded-md px-2 text-xs font-semibold transition disabled:opacity-50 ${
                      searchScope === s.id
                        ? "bg-white text-[#0F766E] shadow-2xs dark:bg-[#1D2424] dark:text-teal-400"
                        : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white"
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        <div className="grid min-h-0 flex-1 grid-cols-1 gap-6 lg:grid-cols-12 lg:gap-8">
          {/* Left Column: Direct on White Canvas, Scrollable Controls + Pinned CTA */}
          <section
            className={`min-h-0 flex-col lg:col-span-5 lg:h-full lg:border-r lg:border-zinc-200 lg:pr-8 dark:lg:border-[#272F2F] ${
              mobileStep === "results" ? "hidden lg:flex" : "flex"
            }`}
          >
              <div className="min-h-0 flex-1 space-y-4 lg:overflow-y-auto lg:pr-1">
                {/* 1. Item Photo */}
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-zinc-900 dark:text-white">
                      1. Item photo
                    </h2>
                  </div>

                  {queryPreview ? (
                    <div className="mt-2.5 flex items-center gap-3.5 rounded-xl border border-[#E4E1D8] bg-[#FAF9F6] p-2.5 dark:border-[#272F2F] dark:bg-[#151A1A]">
                      <div className="relative h-18 w-22 shrink-0 overflow-hidden rounded-lg bg-zinc-100 dark:bg-[#1D2424]">
                        <img
                          src={queryPreview}
                          alt="Uploaded query item"
                          referrerPolicy="no-referrer"
                          className={`h-full w-full object-cover transition ${
                            uploadingQueryPhoto ? "opacity-50 blur-[1px]" : ""
                          }`}
                        />
                        {uploadingQueryPhoto && (
                          <div className="absolute inset-0 flex items-center justify-center bg-zinc-950/35">
                            <Loader2 className="h-5 w-5 animate-spin text-white" />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-zinc-900 dark:text-white">
                              {uploadingQueryPhoto
                                ? "Uploading photo..."
                                : queryMeta?.name ?? "item-photo.jpg"}
                            </p>
                            <p className="tabular-nums text-xs text-zinc-500 dark:text-zinc-400">
                              {uploadingQueryPhoto
                                ? "Optimizing image for AI match"
                                : `${queryMeta?.format ?? "JPG"} · ${formatFileSize(queryMeta?.sizeBytes ?? 0)}`}
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={uploadingQueryPhoto}
                            onClick={handleClearQueryPhoto}
                            aria-label="Clear selected image"
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 disabled:opacity-40 dark:hover:bg-[#1D2424] dark:hover:text-white"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </div>

                        <div className="mt-2 flex items-center gap-2">
                          <label
                            className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-lg bg-zinc-100 px-3 py-1 text-xs font-semibold text-zinc-800 transition dark:bg-[#1D2424] dark:text-zinc-200 ${
                              uploadingQueryPhoto
                                ? "cursor-wait opacity-60"
                                : "cursor-pointer hover:bg-zinc-200/80 dark:hover:bg-[#272F2F]"
                            }`}
                          >
                            {uploadingQueryPhoto ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0F766E] dark:text-teal-400" />
                            ) : (
                              <RefreshCw className="h-3.5 w-3.5" />
                            )}
                            <span>
                              {uploadingQueryPhoto ? "Uploading..." : "Replace"}
                            </span>
                            <input
                              type="file"
                              accept="image/*"
                              disabled={uploadingQueryPhoto}
                              onChange={handleQueryPhotoUpload}
                              className="hidden"
                            />
                          </label>
                          <button
                            type="button"
                            disabled={uploadingQueryPhoto}
                            onClick={handleClearQueryPhoto}
                            className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold text-zinc-500 transition hover:bg-[#FFF1EB] hover:text-[#C2410C] disabled:opacity-40 dark:text-zinc-400 dark:hover:bg-[#2E160B] dark:hover:text-orange-300"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Remove</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : uploadingQueryPhoto ? (
                    <div
                      role="status"
                      aria-live="polite"
                      className="mt-2.5 flex h-20 items-center gap-3.5 rounded-xl border border-[#0F766E]/35 bg-[#E6F4F1]/65 px-4 dark:border-teal-800/60 dark:bg-[#0B2E2B]/65"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white text-[#0F766E] shadow-2xs dark:bg-[#151A1A] dark:text-teal-400">
                        <Loader2 className="h-4 w-4 animate-spin" />
                      </span>
                      <div className="min-w-0 flex-1 text-left">
                        <p className="text-sm font-semibold text-[#0F766E] dark:text-teal-200">
                          Uploading &amp; optimizing photo...
                        </p>
                        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#0F766E]/15 dark:bg-teal-950">
                          <div className="h-full w-2/3 animate-pulse rounded-full bg-[#0F766E] dark:bg-teal-400" />
                        </div>
                      </div>
                    </div>
                  ) : (
                    <label className="mt-2.5 flex h-20 cursor-pointer items-center gap-3.5 rounded-xl border-2 border-dashed border-zinc-300 bg-zinc-50 px-4 transition hover:border-[#0F766E] hover:bg-zinc-100/80 dark:border-[#323D3D] dark:bg-[#151A1A] dark:hover:border-teal-500 dark:hover:bg-[#1D2424]">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#E6F4F1] text-[#0F766E] dark:bg-[#0B2E2B] dark:text-teal-400">
                        <Camera className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 text-left">
                        <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                          Tap to upload a photo
                        </p>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400">
                          JPG, PNG, or WebP
                        </p>
                      </div>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleQueryPhotoUpload}
                        className="hidden"
                      />
                    </label>
                  )}
                </div>

                {/* 2. Search Area */}
                <div className="space-y-3 border-t border-zinc-100 pt-3.5 dark:border-[#272F2F]">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-zinc-900 dark:text-white">
                      2. Search area
                    </h2>
                    <span className="max-w-[160px] truncate text-xs text-zinc-500">
                      {searchCenter.label}
                    </span>
                  </div>

                  {!userLocation &&
                    !userPickedCenterRef.current &&
                    !initialReportId &&
                    (locationStatus === "denied" ||
                      locationStatus === "unavailable") && (
                      <div className="flex items-center justify-between gap-2.5 rounded-xl border border-[#0F766E]/25 bg-[#F2FAF8] px-3 py-2 text-xs text-[#0F766E] dark:border-teal-800/60 dark:bg-[#0B2220] dark:text-teal-300">
                        <span className="min-w-0 leading-snug">
                          Enable location for your exact area, or pick/search a
                          spot on the map.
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
                              userPickedCenterRef.current = false;
                              setSearchCenter({
                                lat: loc.lat,
                                lng: loc.lng,
                                label: loc.label,
                              });
                              showToast(
                                `Location updated: ${loc.label}`,
                                "success",
                              );
                            } else {
                              showToast(
                                "Location permission blocked — search or click on the map to pick an area",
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
                    center={searchCenter}
                    zoom={mapZoom}
                    pins={photoMapPins}
                    selectedPoint={searchCenter}
                    radiusMeters={radiusMeters}
                    routePoints={includeRoute ? dayStops : []}
                    heightClassName="h-44 sm:h-48 lg:h-[clamp(175px,24vh,245px)]"
                    searchPlaceholder="Search area or stop..."
                    onMapClick={(pt) => {
                      userPickedCenterRef.current = true;
                      setSearchCenter(pt);
                      if (!userLocation) {
                        rememberUserLocation(pt, "picked");
                      }
                    }}
                    onPinClick={(id) => {
                      if (
                        searchCompleted &&
                        matchedReports.some((m) => m.report.id === id)
                      ) {
                        setExpandedMatchId(id);
                        return;
                      }
                      const hit = openReports.find((r) => r.id === id);
                      if (hit) {
                        userPickedCenterRef.current = true;
                        setSearchCenter({
                          lat: hit.lat,
                          lng: hit.lng,
                          label: hit.locationNote || hit.title,
                        });
                      }
                    }}
                  />

                  {/* Radius Slider */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-zinc-700 dark:text-zinc-300">
                        Radius:{" "}
                        <span className="tabular-nums font-semibold text-[#0F766E] dark:text-teal-400">
                          {formatDistance(radiusMeters)}
                        </span>
                      </span>
                      <span className="tabular-nums text-[11px] text-zinc-500">
                        {nearbyScopeCount} nearby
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

                  {/* Clean Look-in Scope Tabs */}
                  <div className="flex items-center justify-between gap-3 pt-0.5">
                    <span className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                      Look in
                    </span>
                    <div className="grid flex-1 max-w-[230px] grid-cols-3 rounded-lg bg-zinc-100 p-0.5 dark:bg-[#151A1A]">
                      {(
                        [
                          { id: "all", label: "All" },
                          { id: "found", label: "Found" },
                          { id: "lost", label: "Lost" },
                        ] as const
                      ).map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          disabled={uploadingQueryPhoto}
                          onClick={() => handleSelectScope(s.id)}
                          className={`min-h-[28px] whitespace-nowrap rounded-md px-2 text-xs font-semibold transition disabled:opacity-50 ${
                            searchScope === s.id
                              ? "bg-white text-[#0F766E] shadow-2xs dark:bg-[#1D2424] dark:text-teal-400"
                              : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white"
                          }`}
                        >
                          {s.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {dayStops.length > 0 && (
                    <label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-600 dark:text-zinc-300">
                      <input
                        type="checkbox"
                        checked={includeRoute}
                        onChange={(e) => setIncludeRoute(e.target.checked)}
                        className="h-3.5 w-3.5 rounded accent-[#0F766E]"
                      />
                      <span className="tabular-nums">
                        Include today&apos;s route ({dayStops.length} stops)
                      </span>
                    </label>
                  )}
                </div>
              </div>

              <div className="mt-3 shrink-0 space-y-2 border-t border-zinc-100 bg-white pt-3 dark:border-[#272F2F] dark:bg-[#0E1111]">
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
                  disabled={searching || uploadingQueryPhoto}
                  onClick={() => void handleRunPhotoSearch()}
                  className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#0F766E] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#0D5E57] disabled:opacity-60 dark:bg-teal-600 dark:hover:bg-teal-500"
                >
                  {searching ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                      <span className="truncate">
                        {searchProgress || "Searching..."}
                      </span>
                    </>
                  ) : uploadingQueryPhoto ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                      <span>Uploading photo...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4 shrink-0" />
                      <span>
                        {searchScope === "all"
                          ? "Find matches"
                          : searchScope === "found"
                            ? "Find Found matches"
                            : "Find Lost matches"}
                      </span>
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
                      ? "Matched item"
                      : "Matches"}
                  </h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    {(searchCompleted ? lastSearchedScope : searchScope) === "all"
                      ? "Showing AI-verified matches from all open reports."
                      : (searchCompleted ? lastSearchedScope : searchScope) ===
                          "found"
                        ? "Showing AI-verified matches from open Found reports."
                        : "Showing AI-verified matches from open Lost reports."}
                  </p>
                </div>
                {searchCompleted && (
                  <span className="tabular-nums text-xs font-medium text-zinc-400">
                    {matchedReports.length} match
                    {matchedReports.length === 1 ? "" : "es"} · {checkedCount}{" "}
                    checked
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
                        ? "Ready to scan"
                        : "Upload a photo to find matches"}
                    </p>
                    <p className="mt-1 max-w-xs text-xs text-zinc-500 dark:text-zinc-400">
                      {queryPreview
                        ? searchScope === "all"
                          ? "Click Find matches to compare against all open Lost and Found reports."
                          : searchScope === "found"
                            ? "Click Find Found matches to compare against open Found reports."
                            : "Click Find Lost matches to compare against open Lost reports."
                        : "Select an item photo, area, and Look in option to start scanning."}
                    </p>
                  </div>
                )}

                {/* Scanning State — Never show unverified guesses while scanning */}
                {searching && (
                  <div className="flex h-full min-h-[240px] flex-col items-center justify-center rounded-2xl bg-zinc-50 px-6 py-10 text-center dark:bg-[#151A1A]">
                    <Loader2 className="h-8 w-8 animate-spin text-[#0F766E] dark:text-teal-400" />
                    <p className="mt-3 text-sm font-semibold text-zinc-900 dark:text-white">
                      {searchProgress || "Scanning reported items..."}
                    </p>
                    <p className="mt-1 max-w-xs text-xs text-zinc-500 dark:text-zinc-400">
                      Matching product details across nearby reports.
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
                                    tier.tone === "exact"
                                      ? "text-[#0F766E] dark:text-teal-400"
                                      : tier.tone === "strong"
                                        ? "text-[#115E59] dark:text-teal-300"
                                        : "text-zinc-600 dark:text-zinc-400"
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
                            <div className="mt-2.5 space-y-3 rounded-xl border border-[#E4E1D8] bg-[#FAF9F6] p-4 dark:border-[#272F2F] dark:bg-[#141A1A]">
                              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                <span className="font-semibold text-zinc-900 dark:text-white">
                                  {verdict.verdict} · {verdict.confidence}%
                                  visual confidence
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

                              {queryPreview && thumb && (
                                <div className="grid grid-cols-2 gap-2.5">
                                  <div className="overflow-hidden rounded-lg border border-[#E4E1D8] bg-white dark:border-[#272F2F] dark:bg-[#0E1111]">
                                    <div className="h-24 w-full overflow-hidden bg-zinc-100 dark:bg-[#1D2424]">
                                      <img
                                        src={queryPreview}
                                        alt="Your uploaded item"
                                        referrerPolicy="no-referrer"
                                        className="h-full w-full object-cover"
                                      />
                                    </div>
                                    <p className="px-2.5 py-1 text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                                      Your photo
                                    </p>
                                  </div>
                                  <div className="overflow-hidden rounded-lg border border-[#E4E1D8] bg-white dark:border-[#272F2F] dark:bg-[#0E1111]">
                                    <div className="h-24 w-full overflow-hidden bg-zinc-100 dark:bg-[#1D2424]">
                                      <img
                                        src={thumb}
                                        alt={item.report.title}
                                        referrerPolicy="no-referrer"
                                        className="h-full w-full object-cover"
                                      />
                                    </div>
                                    <p className="px-2.5 py-1 text-[11px] font-medium text-[#0F766E] dark:text-teal-400">
                                      {item.report.type === "found"
                                        ? "Found report"
                                        : "Lost report"}
                                    </p>
                                  </div>
                                </div>
                              )}

                              {verdict.reasoning && (
                                <p className="max-w-prose text-xs leading-relaxed text-zinc-700 dark:text-zinc-300">
                                  {verdict.reasoning}
                                </p>
                              )}

                              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                                <span className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                                  {item.report.caseCode}
                                </span>
                                <Link
                                  to={`/cases/${encodeURIComponent(item.report.id)}`}
                                  className="inline-flex min-h-[38px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#0D5E57] dark:bg-teal-600 dark:hover:bg-teal-500"
                                >
                                  <span>
                                    {item.report.type === "found"
                                      ? "Verify ownership"
                                      : "Open case details"}
                                  </span>
                                  <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                                </Link>
                              </div>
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
                        ? `AI detected "${detectedQueryItem}" and inspected ${checkedCount} ${lastSearchedScope === "all" ? "open" : lastSearchedScope} report${checkedCount === 1 ? "" : "s"}, but none matched this exact product.`
                        : `AI inspected ${checkedCount} ${lastSearchedScope === "all" ? "open" : lastSearchedScope} report${checkedCount === 1 ? "" : "s"} by product appearance and found no match.`}
                    </p>
                    <div className="mt-4 flex flex-wrap justify-center gap-2">
                      {lastSearchedScope !== "all" && (
                        <button
                          type="button"
                          onClick={() =>
                            handleSelectScope("all", { forceRun: true })
                          }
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
      </div>
    </div>
  );
}

export default MatchPage;
