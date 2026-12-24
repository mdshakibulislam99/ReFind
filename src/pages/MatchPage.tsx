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
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { FitImage } from "@/components/FitImage";
import {
  InteractiveMap,
  type MapPin as CanvasMapPin,
} from "@/components/InteractiveMap";
import {
  MatchResultShowcase,
  NoMatchShowcase,
  type VerifiedMatchItem,
} from "@/components/MatchResultShowcase";
import { MatchScanningState } from "@/components/MatchScanningState";
import { useToast } from "@/components/ToastProvider";
import { isAndroidApp } from "@/lib/runtime";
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
  rankCandidates,
  type PendingMatchPhotoPayload,
} from "@/lib/matching";
import {
  classifyItemCategoryWithAi,
  searchPhotoInCloud,
  verifyCompositeWithAi,
} from "@/lib/supabase";
import {
  ITEM_CATEGORIES,
  PENDING_MATCH_PHOTO_STORAGE_KEY,
  categoryLabel,
  type AiMatchVerdict,
  type ItemCategory,
  type ItemReport,
} from "@/types/refind";

const MIN_MATCH_CONFIDENCE = 90;

const VALID_ITEM_CATEGORIES = new Set<string>(ITEM_CATEGORIES.map((c) => c.id));

const PRODUCT_STOPWORDS = new Set([
  "a", "an", "the", "of", "in", "on", "with", "and", "or", "for", "to", "my",
  "item", "product", "object", "photo", "image", "unknown", "generic", "small",
  "large", "big", "mini", "new", "old", "used", "black", "white", "red", "blue",
  "green", "yellow", "pink", "purple", "orange", "brown", "tan", "grey", "gray",
  "silver", "gold", "navy", "beige", "burgundy", "charcoal", "dark", "light",
  "matte", "glossy", "metal", "metallic", "plastic", "leather", "fabric",
  "canvas", "wooden", "wood", "ceramic", "glass", "soft", "hard", "lost", "found",
]);

const CATEGORY_KEYWORDS: Array<{ category: ItemCategory; words: string[] }> = [
  { category: "drinkware", words: ["mug", "cup", "bottle", "tumbler", "flask", "thermo", "thermos", "canteen", "jug", "stanley", "hydroflask", "drinkware", "waterbottle"] },
  { category: "umbrellas", words: ["umbrella", "parasol", "brolly"] },
  { category: "wallets", words: ["wallet", "purse", "cardholder", "billfold", "clutch", "coinpurse"] },
  { category: "bags", words: ["backpack", "bag", "tote", "luggage", "suitcase", "duffel", "duffle", "satchel", "handbag", "briefcase", "pouch", "knapsack", "rucksack"] },
  { category: "electronics", words: ["headphone", "earbud", "earphone", "airpod", "phone", "iphone", "smartphone", "android", "laptop", "macbook", "ipad", "tablet", "kindle", "charger", "powerbank", "camera", "speaker", "mouse", "keyboard", "usb", "flashdrive", "cable", "adapter", "smartwatch", "electronics", "headset", "controller", "calculator"] },
  { category: "keysAndIds", words: ["key", "keychain", "keyring", "fob", "keyfob", "lanyard", "badge", "keycard", "accesscard"] },
  { category: "documents", words: ["passport", "license", "licence", "certificate", "document", "diploma", "transcript", "visa", "paperwork", "dossier", "envelope"] },
  { category: "eyewear", words: ["eyeglass", "sunglass", "spectacle", "goggle", "eyewear", "glasses", "sunglasses"] },
  { category: "clothing", words: ["jacket", "coat", "shirt", "tshirt", "hoodie", "sweater", "sweatshirt", "cardigan", "jean", "pant", "trouser", "short", "dress", "skirt", "shoe", "sneaker", "boot", "sandal", "hat", "cap", "beanie", "scarf", "glove", "sock", "belt", "clothing", "apparel", "vest", "blazer"] },
  { category: "jewelry", words: ["ring", "necklace", "bracelet", "earring", "pendant", "chain", "bangle", "brooch", "jewelry", "jewellery", "watch", "wristwatch", "timepiece"] },
  { category: "books", words: ["book", "textbook", "novel", "journal", "diary", "notebook", "binder", "folder", "workbook", "manga", "dictionary", "planner", "pen", "pencil", "stationery"] },
  { category: "sports", words: ["ball", "basketball", "football", "soccer", "tennis", "badminton", "racket", "racquet", "helmet", "skateboard", "bicycle", "bike", "bat", "dumbbell", "yoga", "frisbee", "skate", "rollerblade", "jersey", "sport"] },
  { category: "pets", words: ["dog", "cat", "puppy", "kitten", "pet", "collar", "leash", "harness", "carrier"] },
  { category: "medical", words: ["inhaler", "medicine", "medication", "pill", "prescription", "crutch", "brace", "bandage", "medical", "epipen", "insulin", "thermometer", "retainer", "orthotic"] },
];

function stemProductToken(token: string): string {
  if (token.length > 4 && token.endsWith("es") && !token.endsWith("sses")) {
    return token.slice(0, -2);
  }
  if (token.length > 3 && token.endsWith("s") && !token.endsWith("ss")) {
    return token.slice(0, -1);
  }
  return token;
}

function extractProductTokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, " ")
    .split(/\s+/)
    .map(stemProductToken)
    .filter((tok) => tok.length >= 3 && !PRODUCT_STOPWORDS.has(tok));
}

function inferCategoryFromLabel(label: string | null | undefined): ItemCategory | null {
  if (!label) return null;
  const normalized = label.toLowerCase().replace(/[^a-z0-9\s]+/g, " ");
  const rawWords = normalized.split(/\s+/).filter(Boolean);
  const wordSet = new Set<string>([...rawWords, ...rawWords.map(stemProductToken)]);
  for (const entry of CATEGORY_KEYWORDS) {
    if (entry.words.some((w) => wordSet.has(w))) {
      return entry.category;
    }
  }
  for (const entry of CATEGORY_KEYWORDS) {
    if (entry.words.some((w) => w.length >= 5 && normalized.includes(w))) {
      return entry.category;
    }
  }
  return null;
}

function isSimilarCategoryMatch(params: {
  report: ItemReport;
  queryCategory: ItemCategory | null;
  detectedQueryItem: string | null;
  verdict: AiMatchVerdict;
}): boolean {
  const { report, queryCategory, detectedQueryItem, verdict } = params;

  const diffText = (verdict.differences ?? []).join(" ").toLowerCase();
  const reasoningLower = (verdict.reasoning ?? "").toLowerCase();
  const mismatchRegex =
    /\b(different (item|product|object|category|type)|completely different|not the same (type|kind|category))\b/;
  if (mismatchRegex.test(diffText) || mismatchRegex.test(reasoningLower)) {
    return false;
  }

  if (queryCategory && queryCategory !== "accessories") {
    if (report.category === queryCategory) return true;
    const candidateInferred = inferCategoryFromLabel(
      `${report.title} ${(report.visualTags ?? []).join(" ")}`,
    );
    if (candidateInferred === queryCategory) return true;

    const queryTokens = extractProductTokens(detectedQueryItem ?? "");
    if (queryTokens.length > 0) {
      const candidateTokens = new Set(
        extractProductTokens(
          `${report.title} ${(report.visualTags ?? []).join(" ")}`,
        ),
      );
      if (queryTokens.some((t) => candidateTokens.has(t))) return true;
    }
    return false;
  }

  // When query item has no built-in category (e.g. mask, toy, plush),
  // require direct product-noun overlap so unrelated posts never slip in.
  const queryTokens = extractProductTokens(detectedQueryItem ?? "");
  if (queryTokens.length > 0) {
    const candidateTokens = new Set(
      extractProductTokens(
        `${report.title} ${report.brand ?? ""} ${(report.visualTags ?? []).join(" ")} ${report.description ?? ""}`,
      ),
    );
    return queryTokens.some((t) => candidateTokens.has(t));
  }

  return false;
}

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
  const [searchParams] = useSearchParams();
  const reportId = searchParams.get("reportId");
  return <MatchSearch key={reportId ?? ""} initialReportId={reportId} />;
}

function MatchSearch({ initialReportId }: { initialReportId: string | null }) {
  const location = useLocation();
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
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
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
  const [includeRoute, setIncludeRoute] = useState(false);
  const routeDayKey = formatDayKey(new Date());

  const [uploadingQueryPhoto, setUploadingQueryPhoto] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchProgress, setSearchProgress] = useState("");
  const [searchPhase, setSearchPhase] = useState<"analyzing" | "comparing">(
    "analyzing",
  );
  const [compareIndex, setCompareIndex] = useState(0);
  const [compareTotal, setCompareTotal] = useState(0);
  const [detectedCategoryName, setDetectedCategoryName] = useState<
    string | null
  >(null);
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
  const [matchedReports, setMatchedReports] = useState<VerifiedMatchItem[]>([]);
  const [similarReports, setSimilarReports] = useState<VerifiedMatchItem[]>([]);
  const [nearbyFallback, setNearbyFallback] = useState<ItemReport[] | null>(null);
  const [expandedMatchId, setExpandedMatchId] = useState<string | null>(null);
  const hydratedHomePhotoRef = useRef(false);
  const searchRunIdRef = useRef(0);
  useEffect(() => () => {
    searchRunIdRef.current++;
  }, []);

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
    setSimilarReports([]);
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
    setSimilarReports([]);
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
      setSimilarReports([]);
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
    sourceReport?: ItemReport;
  }) {
    const activeRadius = options?.overrideRadius ?? radiusMeters;
    const activeScope = options?.overrideScope ?? searchScope;
    const activePreview = options?.overridePreview ?? queryPreview;
    const activeBlob = options?.overrideBlob ?? queryBlob;
    const activeCenter = options?.overrideCenter ?? searchCenter;
    const activeProfile = options?.overrideQueryProfile ?? queryProfile;
    const sourceReport = options?.sourceReport ?? sourceCaseReport;
    const activeExcludeId = sourceReport?.id;

    if (!activePreview || !activeBlob) {
      setSearchError("Upload an item photo first.");
      return;
    }
    if (user.isGuest) {
      setAuthModalOpen(true);
      setSearchError("Sign in to run cloud AI visual matching.");
      return;
    }

    const runId = ++searchRunIdRef.current;
    setSearching(true);
    setSearchPhase("analyzing");
    setCompareIndex(0);
    setCompareTotal(0);
    setDetectedCategoryName(null);
    setSearchError(null);
    setSearchCompleted(false);
    setNearbyFallback(null);
    setLastSearchedScope(activeScope);
    setDetectedQueryItem(null);
    setMatchedReports([]);
    setSimilarReports([]);
    setExpandedMatchId(null);
    setMobileStep("results");

    try {
      // Step 1: Encode the uploaded photo & analyze its category first
      setSearchProgress("Analyzing your uploaded photo...");
      const encodedQuery = await imageSrcToBase64(activePreview, 768, 0.84);
      if (runId !== searchRunIdRef.current) return;

      const fetchCloudMatches = () => searchPhotoInCloud({
        userId: user.id,
        photoBlob: activeBlob,
        queryProfile: activeProfile,
        lat: activeCenter.lat,
        lng: activeCenter.lng,
        areaRadiusMeters: activeRadius,
        routeStops: includeRoute ? dayStops : [],
        reportType: activeScope,
      });
      let cloudMatches: Awaited<ReturnType<typeof fetchCloudMatches>> | undefined;
      let cloudLookupFailed = false;
      let detectedCategory: ItemCategory | null =
        sourceReport?.category ?? null;
      let detectedLabel: string | null = sourceReport?.title ?? null;

      if (!detectedCategory && isAndroidApp) {
        try {
          cloudMatches = await fetchCloudMatches();
        } catch {
          cloudLookupFailed = true;
        }
        if (runId !== searchRunIdRef.current) return;
        const profile = cloudMatches?.queryProfile;
        const itemType = typeof profile?.product_type === "string" ? profile.product_type : null;
        const category = typeof profile?.category === "string" ? profile.category : null;
        detectedLabel = itemType ?? category;
        detectedCategory = inferCategoryFromLabel(itemType) ?? inferCategoryFromLabel(category);
      }
      if (!detectedCategory && !isAndroidApp) {
        const classified = await classifyItemCategoryWithAi({
          imageBase64: encodedQuery.base64,
          mimeType: encodedQuery.mimeType,
          areaCoords: { lat: activeCenter.lat, lng: activeCenter.lng },
        });
        if (runId !== searchRunIdRef.current) return;
        detectedCategory = VALID_ITEM_CATEGORIES.has(classified.category)
          ? classified.category
          : "accessories";
        detectedLabel = classified.itemLabel || null;
      }

      if (detectedLabel) {
        setDetectedQueryItem(detectedLabel);
      }

      const detectedCategoryLabel = detectedCategory ? categoryLabel(detectedCategory) : "item";
      setDetectedCategoryName(detectedCategoryLabel);
      setSearchPhase("comparing");
      setSearchProgress(
        `Finding ${detectedCategoryLabel} reports nearby...`,
      );

      let latestQueryProfile: Record<string, unknown> | undefined =
        activeProfile;
      const candidatePool = new Map<string, ItemReport>();
      const cloudNearbyIds = new Set<string>();

      // Include all loaded open reports matching the detected category
      for (const r of openReports) {
        if (
          (!detectedCategory || r.category === detectedCategory) &&
          (!activeExcludeId || r.id !== activeExcludeId) &&
          (activeScope === "all" || r.type === activeScope) &&
          Boolean(getFullPhotoSrc(r.photos[0]))
        ) {
          candidatePool.set(r.id, r);
        }
      }

      // Also pull cloud matches so older pages aren't missed
      if (!cloudLookupFailed) {
        try {
          const res = cloudMatches ?? await fetchCloudMatches();
          if (runId !== searchRunIdRef.current) return;
          latestQueryProfile = res.queryProfile;
          setQueryProfile(res.queryProfile);
          for (const c of res.nearby) {
            if (
              (!detectedCategory || c.report.category === detectedCategory) &&
              (!activeExcludeId || c.report.id !== activeExcludeId) &&
              (activeScope === "all" || c.report.type === activeScope) &&
              Boolean(getFullPhotoSrc(c.report.photos[0]))
            ) {
              // The cloud can check the true pin even when the client receives a redacted location.
              if (!includeRoute || dayStops.length === 0) cloudNearbyIds.add(c.report.id);
              if (!candidatePool.has(c.report.id)) {
                candidatePool.set(c.report.id, c.report);
              }
            }
          }
        } catch {
          cloudLookupFailed = true;
        }
      }

      const candidates = Array.from(candidatePool.values())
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
            group: "nearby" as "nearby" | "outside_area",
            distanceMeters: directDist,
            sortDist: bestDist,
          };
        })
        .filter((c) => c.sortDist <= activeRadius || cloudNearbyIds.has(c.report.id))
        .sort((a, b) => a.sortDist - b.sortDist)
        .map(({ report, group, distanceMeters }) => ({
          report,
          group,
          distanceMeters,
        }));

      if (candidates.length === 0) {
        if (isAndroidApp && cloudLookupFailed) setNearbyFallback([]);
        setCheckedCount(0);
        setMatchedReports([]);
        setSimilarReports([]);
        setSearchCompleted(true);
        return;
      }

      // Prepare photos for every candidate in the detected category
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
        if (isAndroidApp) {
          setNearbyFallback(candidates.slice(0, 8).map((candidate) => candidate.report));
          setSearchCompleted(true);
          return;
        }
        throw new Error(
          `Could not load ${detectedCategoryLabel} photos for AI matching.`,
        );
      }

      // Step 2: Match one by one against every product in the detected category
      setCheckedCount(encodedCandidates.length);
      setCompareTotal(encodedCandidates.length);
      const verdicts: Record<string, AiMatchVerdict> = {};
      let failedCount = 0;
      let lastItemError = "";

      for (let i = 0; i < encodedCandidates.length; i++) {
        if (runId !== searchRunIdRef.current) return;
        const item = encodedCandidates[i];
        setCompareIndex(i + 1);
        setSearchProgress(
          `Checking ${i + 1} of ${encodedCandidates.length} ${detectedCategoryLabel} report${encodedCandidates.length === 1 ? "" : "s"}...`,
        );
        try {
          const verdict = await verifyCompositeWithAi({
            queryImageBase64: encodedQuery.base64,
            queryMimeType: encodedQuery.mimeType,
            candidateImageBase64: item.imageBase64,
            candidateMimeType: item.mimeType,
            queryTitle: detectedLabel || detectedCategoryLabel,
            candidateTitle: item.cand.report.title,
            candidateReportId: item.cand.report.id,
            areaCoords: { lat: activeCenter.lat, lng: activeCenter.lng },
          });
          verdicts[item.cand.report.id] = verdict;
        } catch (err) {
          failedCount++;
          lastItemError =
            err instanceof Error ? err.message : "Item comparison failed.";
        }
      }

      if (runId !== searchRunIdRef.current) return;

      if (!isAndroidApp && Object.keys(verdicts).length === 0 && failedCount > 0) {
        throw new Error(
          lastItemError || "AI product matching failed for all items in this category.",
        );
      }

      setAiVerdicts((prev) => ({ ...prev, ...verdicts }));

      // Extract detected product label from classification or first verdict
      const firstDetected =
        detectedLabel ||
        Object.values(verdicts).find((v) => v.detectedQueryItem)
          ?.detectedQueryItem ||
        null;
      setDetectedQueryItem(firstDetected);

      const rank = new Map(
        rankCandidates(
          {
            reportId: activeExcludeId,
            targetType: activeScope,
            category: detectedCategory ?? undefined,
            colorName: sourceReport?.colorName,
            brand: sourceReport?.brand,
            keywords: sourceReport
              ? `${sourceReport.title} ${sourceReport.description}`
              : detectedLabel ?? undefined,
            lat: activeCenter.lat,
            lng: activeCenter.lng,
            occurredAt: sourceReport?.occurredAt,
            visitedStops: includeRoute ? dayStops : [],
          },
          encodedCandidates.map(({ cand }) => cand.report),
          new Map(Object.entries(verdicts).map(([id, v]) => [id, v.confidence])),
        ).map(({ report, breakdown }) => [report.id, breakdown.combinedRank]),
      );
      const compareMatches = (a: VerifiedMatchItem, b: VerifiedMatchItem) =>
        (rank.get(a.report.id) ?? Infinity) - (rank.get(b.report.id) ?? Infinity) ||
        a.distanceMeters - b.distanceMeters;

      // Preserve the existing vision requirement for the exact-match group.
      const verified = encodedCandidates
        .map((item) => {
          const verdict = verdicts[item.cand.report.id];
          if (
            !verdict ||
            !verdict.isSameItem ||
            verdict.confidence < MIN_MATCH_CONFIDENCE ||
            verdict.verdict !== "Exact Match"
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
        .sort(compareMatches);

      const matchedIds = new Set(verified.map((m) => m.report.id));
      const profileCategoryRaw =
        typeof latestQueryProfile?.category === "string"
          ? latestQueryProfile.category
          : null;
      const profileCategory =
        profileCategoryRaw && VALID_ITEM_CATEGORIES.has(profileCategoryRaw)
          ? (profileCategoryRaw as ItemCategory)
          : null;
      const queryCategory: ItemCategory | null =
        detectedCategory ??
        sourceReport?.category ??
        verified[0]?.report.category ??
        inferCategoryFromLabel(firstDetected) ??
        profileCategory ??
        null;

      // Strictly collect ONLY genuinely similar products in the SAME category/type
      // (never unrelated items like umbrellas when the uploaded photo is a mug)
      const similar = encodedCandidates
        .map((item) => {
          if (matchedIds.has(item.cand.report.id)) return null;
          const verdict = verdicts[item.cand.report.id];
          if (!verdict) return null;
          if (verdict.verdict === "Different Item") return null;
          if (verdict.confidence < 35) return null;
          if (
            !isSimilarCategoryMatch({
              report: item.cand.report,
              queryCategory,
              detectedQueryItem: firstDetected ?? null,
              verdict,
            })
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
        .filter((x): x is VerifiedMatchItem => x !== null)
        .sort(compareMatches)
        .slice(0, 8);

      if (isAndroidApp && failedCount > 0 && verified.length === 0) {
        const candidatesToReview = candidates
          .filter((candidate) => !verdicts[candidate.report.id])
          .sort((a, b) => (rank.get(a.report.id) ?? Infinity) - (rank.get(b.report.id) ?? Infinity));
        setNearbyFallback(candidatesToReview.slice(0, 8).map((candidate) => candidate.report));
      }
      setMatchedReports(verified);
      setSimilarReports(similar);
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

    const defaultScope = target.type === "lost" ? "found" : "lost";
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
    setSimilarReports([]);
    setDetectedQueryItem(null);
    setExpandedMatchId(null);

    const photoSrc = getFullPhotoSrc(target.photos[0]);
    if (!photoSrc) {
      autoTriggeredReportIdRef.current = initialReportId;
      setQueryPreview(null);
      setQueryBlob(null);
      setQueryMeta(null);
      setUploadingQueryPhoto(false);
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

        autoTriggeredReportIdRef.current = initialReportId;
        setQueryPreview(dataUrl);
        setQueryBlob(blob);
        setQueryMeta({
          name: target.title,
          format: "JPG",
          sizeBytes: rawBlob.size || blob.size,
        });
        setQueryProfile(undefined);

        if (!user.isGuest) {
          void handleRunPhotoSearch({
            overridePreview: dataUrl,
            overrideBlob: blob,
            overrideCenter: nextCenter,
            overrideRadius: radiusMeters,
            overrideScope: defaultScope,
            sourceReport: target,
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
          className={`shrink-0 flex-col gap-1 lg:flex-row lg:items-center lg:justify-between lg:gap-2.5 ${
            showMobileResultsHeader ? "hidden lg:flex" : "flex"
          }`}
        >
          <div className="min-w-0">
            <div className="flex items-center justify-between gap-2.5">
              <h1 className="min-w-0 truncate text-lg font-bold tracking-tight text-zinc-900 sm:text-2xl dark:text-white">
                {sourceCaseReport
                  ? "AI matches for your post"
                  : "Search by photo"}
              </h1>

              {/* Mobile / Tablet compact toggle beside title */}
              <div
                role="group"
                aria-label="Filter report type"
                className="grid shrink-0 grid-cols-3 rounded-lg bg-zinc-100 p-0.5 lg:hidden dark:bg-[#151A1A]"
              >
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
                    className={`min-h-[28px] whitespace-nowrap rounded-md px-2.5 text-xs font-semibold transition disabled:opacity-50 sm:min-h-[30px] sm:px-3 ${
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

            <div className="mt-0.5 flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-zinc-500 sm:text-sm dark:text-zinc-400">
                {sourceCaseReport
                  ? `Checking ${searchScope === "all" ? "all open" : searchScope === "found" ? "Found" : "Lost"} posts matching "${sourceCaseReport.title}".`
                  : "Upload a photo and pick an area to find matching reports."}
              </p>

              {sourceCaseReport && (
                <Link
                  to={`/cases/${encodeURIComponent(sourceCaseReport.id)}`}
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-2.5 text-xs font-semibold text-zinc-700 transition hover:bg-zinc-50 lg:hidden dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-zinc-200 dark:hover:bg-[#1D2424]"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Back to post</span>
                </Link>
              )}
            </div>
          </div>

          {sourceCaseReport && (
            <Link
              to={`/cases/${encodeURIComponent(sourceCaseReport.id)}`}
              className="hidden h-9 shrink-0 items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 text-xs font-semibold text-zinc-700 transition hover:bg-zinc-50 lg:inline-flex dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-zinc-200 dark:hover:bg-[#1D2424]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back to post</span>
            </Link>
          )}
        </header>

        {/* Mobile Step 2 Header (only for scanning state; result showcases render their own full-screen headers) */}
        {showMobileResultsHeader && (searching || !searchCompleted) && (
          <div className="shrink-0 space-y-2.5 lg:hidden">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2.5">
                {sourceCaseReport ? (
                  <Link
                    to={`/cases/${encodeURIComponent(sourceCaseReport.id)}`}
                    aria-label="Back to post"
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[#0F172A] transition hover:bg-zinc-100 dark:text-white dark:hover:bg-[#1D2424]"
                  >
                    <ArrowLeft className="h-5 w-5" />
                  </Link>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setMobileFilterOpen(false);
                      setMobileStep("setup");
                    }}
                    aria-label="Back to search setup"
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[#0F172A] transition hover:bg-zinc-100 dark:text-white dark:hover:bg-[#1D2424]"
                  >
                    <ArrowLeft className="h-5 w-5" />
                  </button>
                )}
                <h1 className="truncate text-lg font-bold tracking-tight text-[#0F172A] dark:text-white">
                  AI Match Result
                </h1>
              </div>

              <button
                type="button"
                aria-label="Toggle match filters"
                aria-expanded={mobileFilterOpen}
                onClick={() => setMobileFilterOpen((v) => !v)}
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition ${
                  mobileFilterOpen
                    ? "border-[#0F766E]/40 bg-[#E6F4F1] text-[#0F766E] dark:border-teal-700 dark:bg-[#0B2E2B] dark:text-teal-300"
                    : "border-[#E4E1D8] bg-white text-[#18181B] shadow-2xs hover:bg-zinc-50 dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-zinc-200 dark:hover:bg-[#1D2424]"
                }`}
              >
                <SlidersHorizontal className="h-4 w-4" />
              </button>
            </div>

            {mobileFilterOpen && (
              <div className="space-y-2.5 rounded-2xl border border-[#E4E1D8] bg-[#FAF9F6] p-3 dark:border-[#272F2F] dark:bg-[#151A1A]">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                    Look in
                  </span>
                  <div className="grid flex-1 max-w-[230px] grid-cols-3 rounded-lg bg-zinc-200/70 p-0.5 dark:bg-[#0E1111]">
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
                        className={`min-h-[30px] whitespace-nowrap rounded-md px-2 text-xs font-semibold transition disabled:opacity-50 ${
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

                <div className="flex items-center justify-between gap-3 border-t border-[#E4E1D8]/70 pt-2 dark:border-[#272F2F]">
                  <p className="min-w-0 truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                    {searchCenter.label} · {formatDistance(radiusMeters)}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileFilterOpen(false);
                      setMobileStep("setup");
                    }}
                    className="shrink-0 whitespace-nowrap text-xs font-semibold text-[#0F766E] hover:underline dark:text-teal-400"
                  >
                    Edit photo &amp; area
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        <div className="grid min-h-0 flex-1 grid-cols-1 gap-6 lg:grid-cols-12 lg:gap-8">
          {/* Left Column: Direct on White Canvas, Scrollable Controls + Pinned CTA */}
          <section
            className={`min-h-0 flex-col lg:col-span-5 lg:h-full lg:border-r lg:border-zinc-200 lg:pr-8 dark:lg:border-[#272F2F] ${
              mobileStep === "results" ? "hidden lg:flex" : "flex"
            }`}
          >
              <div className="min-h-0 flex-1 space-y-3 pb-20 md:pb-24 lg:space-y-4 lg:overflow-y-auto lg:pb-0 lg:pr-1">
                {/* 1. Item Photo */}
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-zinc-900 dark:text-white">
                      1. Item photo
                    </h2>
                  </div>

                  {queryPreview ? (
                    <div className="mt-1.5 flex items-center gap-3 rounded-xl border border-[#E4E1D8] bg-[#FAF9F6] p-2 lg:mt-2.5 lg:gap-3.5 lg:p-2.5 dark:border-[#272F2F] dark:bg-[#151A1A]">
                      <div className="relative h-14 w-18 shrink-0 overflow-hidden rounded-lg bg-zinc-100 sm:h-16 sm:w-20 lg:h-18 lg:w-22 dark:bg-[#1D2424]">
                        <FitImage
                          src={queryPreview}
                          alt="Uploaded query item"
                          backdrop="blur"
                          imgClassName={`transition ${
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
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-zinc-900 dark:text-white">
                            {uploadingQueryPhoto
                              ? "Uploading photo..."
                              : queryMeta?.name ?? "item-photo.jpg"}
                          </p>
                          <p className="tabular-nums text-[11px] text-zinc-500 lg:text-xs dark:text-zinc-400">
                            {uploadingQueryPhoto
                              ? "Optimizing image for AI match"
                              : `${queryMeta?.format ?? "JPG"} · ${formatFileSize(queryMeta?.sizeBytes ?? 0)}`}
                          </p>
                        </div>

                        <div className="mt-1.5 flex items-center gap-2 lg:mt-2">
                          <label
                            className={`inline-flex min-h-[28px] items-center gap-1.5 rounded-lg bg-zinc-100 px-2.5 py-1 text-xs font-semibold text-zinc-800 transition lg:min-h-[32px] lg:px-3 dark:bg-[#1D2424] dark:text-zinc-200 ${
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
                            className="inline-flex min-h-[28px] items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold text-zinc-500 transition hover:bg-[#FFF1EB] hover:text-[#C2410C] disabled:opacity-40 lg:min-h-[32px] lg:px-2.5 dark:text-zinc-400 dark:hover:bg-[#2E160B] dark:hover:text-orange-300"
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
                      className="mt-1.5 flex h-18 items-center gap-3.5 rounded-xl border border-[#0F766E]/35 bg-[#E6F4F1]/65 px-4 lg:mt-2.5 lg:h-20 dark:border-teal-800/60 dark:bg-[#0B2E2B]/65"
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
                    <label className="mt-1.5 flex h-18 cursor-pointer items-center gap-3.5 rounded-xl border-2 border-dashed border-zinc-300 bg-zinc-50 px-4 transition hover:border-[#0F766E] hover:bg-zinc-100/80 lg:mt-2.5 lg:h-20 dark:border-[#323D3D] dark:bg-[#151A1A] dark:hover:border-teal-500 dark:hover:bg-[#1D2424]">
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
                <div className="space-y-2.5 border-t border-zinc-100 pt-2.5 lg:space-y-3 lg:pt-3.5 dark:border-[#272F2F]">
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
                    heightClassName="h-36 sm:h-44 lg:h-[clamp(175px,24vh,245px)]"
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

                  {/* Desktop Look-in Scope Tabs (kept under radius slider on PC) */}
                  <div className="hidden items-center justify-between gap-3 pt-0.5 lg:flex">
                    <span className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                      Look in
                    </span>
                    <div className="grid max-w-[230px] flex-1 grid-cols-3 rounded-lg bg-zinc-100 p-0.5 dark:bg-[#151A1A]">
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

              <div className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-30 shrink-0 space-y-2 border-t border-[#E4E1D8] bg-white/95 px-4 py-2.5 backdrop-blur-md md:bottom-0 md:px-6 md:pb-[calc(0.625rem+env(safe-area-inset-bottom))] lg:static lg:inset-auto lg:z-auto lg:mt-3 lg:border-zinc-100 lg:bg-white lg:px-0 lg:py-0 lg:pt-3 lg:backdrop-blur-none dark:border-[#272F2F] dark:bg-[#0E1111]/95 dark:lg:bg-[#0E1111]">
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
              <div
                className={`shrink-0 flex-wrap items-baseline justify-between gap-2 pb-3 ${
                  !searching && searchCompleted && matchedReports.length > 0
                    ? "hidden"
                    : "flex"
                }`}
              >
                <div>
                  <h2 className="text-base font-bold text-zinc-900 sm:text-lg dark:text-white">
                    {searching ||
                    (searchCompleted && matchedReports.length === 1)
                      ? "AI Match Result"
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

              <div
                className={`min-h-0 flex-1 ${
                  !searching && searchCompleted && matchedReports.length > 0
                    ? "overflow-hidden"
                    : "overflow-y-auto pr-1"
                }`}
              >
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
                  <MatchScanningState
                    phase={searchPhase}
                    currentIndex={compareIndex}
                    totalCount={compareTotal}
                    categoryLabel={detectedCategoryName}
                    statusText={searchProgress}
                  />
                )}

                {/* Verified Matched Product Showcase */}
                {!searching && searchCompleted && matchedReports.length > 0 && (
                  <MatchResultShowcase
                    matches={matchedReports}
                    similarItems={similarReports}
                    activeMatchId={expandedMatchId}
                    onSelectMatch={(id) => setExpandedMatchId(id)}
                    queryPreview={queryPreview}
                    searchScope={lastSearchedScope}
                    searchCenterLabel={searchCenter.label}
                    radiusMeters={radiusMeters}
                    onSelectScope={(nextScope) => handleSelectScope(nextScope)}
                    onBack={() => {
                      setMobileFilterOpen(false);
                      setMobileStep("setup");
                    }}
                    backHref={
                      sourceCaseReport
                        ? `/cases/${encodeURIComponent(sourceCaseReport.id)}`
                        : undefined
                    }
                  />
                )}

                {/* Honest No-Match Result Screen + 35%+ Visually Similar Products */}
                {!searching && searchCompleted && matchedReports.length === 0 && (
                  <NoMatchShowcase
                    similarItems={similarReports}
                    nearbyFallback={nearbyFallback}
                    checkedCount={checkedCount}
                    detectedQueryItem={detectedQueryItem}
                    searchScope={lastSearchedScope}
                    searchCenterLabel={searchCenter.label}
                    radiusMeters={radiusMeters}
                    onSelectScope={(nextScope) =>
                      handleSelectScope(nextScope, { forceRun: true })
                    }
                    onRefineSearch={() => {
                      setMobileFilterOpen(false);
                      setMobileStep("setup");
                    }}
                    onTryAnotherPhoto={() => {
                      setMobileFilterOpen(false);
                      handleClearQueryPhoto();
                    }}
                    onPostLostReport={() => openReportModal("lost")}
                    backHref={
                      sourceCaseReport
                        ? `/cases/${encodeURIComponent(sourceCaseReport.id)}`
                        : undefined
                    }
                  />
                )}
              </div>
            </section>
          </div>
      </div>
    </div>
  );
}

export default MatchPage;
