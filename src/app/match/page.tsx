"use client";

import React, { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  MapPin,
  Package,
  Route,
  Sparkles,
  XCircle,
} from "lucide-react";
import { InteractiveMap } from "@/components/InteractiveMap";
import { formatDayKey, useRefind } from "@/context/RefindContext";
import { DEFAULT_CENTER, formatDistance, formatRelativeTime } from "@/lib/geo";
import {
  compressImageFile,
  getFullPhotoSrc,
  getPhotoSrc,
  rankCandidates,
  stitchComparisonPairBase64,
} from "@/lib/matching";
import {
  isSupabaseConfigured,
  searchPhotoInCloud,
  verifyCompositeWithAi,
} from "@/lib/supabase";
import {
  categoryLabel,
  type AiMatchVerdict,
  type ItemReport,
} from "@/types/refind";

function MatchContent() {
  const searchParams = useSearchParams();
  const initialReportId = searchParams.get("reportId");

  const { user, reports, stopsForDay, setAuthModalOpen } = useRefind();

  const [mode, setMode] = useState<"photo" | "compare">(
    initialReportId ? "compare" : "photo",
  );

  // Photo search state
  const [queryPreview, setQueryPreview] = useState<string | null>(null);
  const [queryBlob, setQueryBlob] = useState<Blob | null>(null);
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
  } | null>(null);
  const [radiusMeters, setRadiusMeters] = useState(1500);
  const [includeRoute, setIncludeRoute] = useState(true);
  const [routeDayKey, setRouteDayKey] = useState(() => formatDayKey(new Date()));

  const [searching, setSearching] = useState(false);
  const [searchProgress, setSearchProgress] = useState("");
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchCompleted, setSearchCompleted] = useState(false);
  const [checkedCount, setCheckedCount] = useState(0);
  const [aiVerdicts, setAiVerdicts] = useState<Record<string, AiMatchVerdict>>(
    {},
  );
  const [shortlistReports, setShortlistReports] = useState<
    Array<{
      report: ItemReport;
      group: "nearby" | "outside_area";
      distanceMeters: number;
    }>
  >([]);

  // Compare existing case state
  const openReports = useMemo(
    () => reports.filter((r) => r.status === "open" && !r.flagged),
    [reports],
  );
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

  const dayStops = useMemo(
    () => stopsForDay(routeDayKey),
    [routeDayKey, stopsForDay],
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

  async function handleQueryPhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setSearchError(null);
    setSearchCompleted(false);
    try {
      const { blob, dataUrl } = await compressImageFile(file);
      setQueryBlob(blob);
      setQueryPreview(dataUrl);
      setQueryProfile(undefined);
    } catch (err) {
      setSearchError(
        err instanceof Error ? err.message : "Could not load image.",
      );
    } finally {
      e.target.value = "";
    }
  }

  async function handleRunPhotoSearch() {
    if (!queryPreview || !queryBlob) {
      setSearchError("Upload an item photo first.");
      return;
    }
    if (!searchCenter) {
      setSearchError("Click on the map or search for a place to set the search area.");
      return;
    }
    if (user.isGuest && isSupabaseConfigured) {
      setAuthModalOpen(true);
      setSearchError("Sign in to run cloud AI photo search.");
      return;
    }

    setSearching(true);
    setSearchError(null);
    setSearchCompleted(false);
    setAiVerdicts({});
    setShortlistReports([]);

    try {
      let candidates: Array<{
        report: ItemReport;
        group: "nearby" | "outside_area";
        distanceMeters: number;
      }> = [];

      if (!user.isGuest && isSupabaseConfigured) {
        setSearchProgress("Analyzing photo & retrieving top candidates...");
        const res = await searchPhotoInCloud({
          userId: user.id,
          photoBlob: queryBlob,
          queryProfile,
          lat: searchCenter.lat,
          lng: searchCenter.lng,
          areaRadiusMeters: radiusMeters,
          routeStops: includeRoute ? dayStops : [],
          reportType: searchScope,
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
        ];
      } else {
        // Local fallback shortlist when Supabase is not active
        const local = rankCandidates(
          {
            targetType: searchScope,
            lat: searchCenter.lat,
            lng: searchCenter.lng,
            visitedStops: includeRoute ? dayStops : [],
          },
          reports.filter((r) => r.photos.length > 0),
        ).slice(0, 6);
        candidates = local.map((c) => ({
          report: c.report,
          group:
            c.breakdown.distanceMeters <= radiusMeters
              ? "nearby"
              : "outside_area",
          distanceMeters: c.breakdown.distanceMeters,
        }));
      }

      setShortlistReports(candidates);
      setCheckedCount(candidates.length);

      const verdicts: Record<string, AiMatchVerdict> = {};
      for (let i = 0; i < candidates.length; i++) {
        const cand = candidates[i];
        const candSrc = getFullPhotoSrc(cand.report.photos[0]);
        if (!candSrc) continue;
        setSearchProgress(
          `Comparing photo ${i + 1} of ${candidates.length} with BigModel Vision...`,
        );
        try {
          const compositeBase64 = await stitchComparisonPairBase64(
            queryPreview,
            candSrc,
          );
          const verdict = await verifyCompositeWithAi({
            compositeBase64,
            queryTitle: "Uploaded query item",
            candidateTitle: cand.report.title,
          });
          verdicts[cand.report.id] = verdict;
          setAiVerdicts({ ...verdicts });
        } catch {
          // Skip individual image fetch/verify failure and continue checking remaining shortlist
        }
      }

      setSearchCompleted(true);
    } catch (err) {
      setSearchError(
        err instanceof Error ? err.message : "Photo search failed.",
      );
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
      setPairError("Both items need at least one photo for AI visual comparison.");
      return;
    }
    setVerifyingPair(true);
    setPairError(null);
    try {
      const compositeBase64 = await stitchComparisonPairBase64(left, right);
      const verdict = await verifyCompositeWithAi({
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

  const confirmedMatches = useMemo(
    () =>
      shortlistReports.filter(
        (c) => aiVerdicts[c.report.id]?.isSameItem === true,
      ),
    [aiVerdicts, shortlistReports],
  );

  const pairVerdict =
    selectedReport && activeCandidate
      ? aiVerdicts[`${selectedReport.id}::${activeCandidate.report.id}`]
      : undefined;

  return (
    <div className="space-y-6">
      {/* Header & Mode Switch */}
      <div className="flex flex-col justify-between gap-4 rounded-3xl border border-slate-200 bg-white p-6 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-blue-600 dark:text-blue-400">
            <Sparkles className="h-4 w-4" />
            AI Visual Match Studio
          </div>
          <h1 className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">
            Match items by photo &amp; location context
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            Search open reports using BigModel vision profiles, or compare any
            two cases side-by-side.
          </p>
        </div>

        <div className="inline-flex rounded-2xl border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-slate-950">
          <button
            type="button"
            onClick={() => setMode("photo")}
            className={`rounded-xl px-4 py-2 text-xs font-semibold transition ${
              mode === "photo"
                ? "bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white"
                : "text-slate-600 dark:text-slate-400"
            }`}
          >
            Search by Photo
          </button>
          <button
            type="button"
            onClick={() => setMode("compare")}
            className={`rounded-xl px-4 py-2 text-xs font-semibold transition ${
              mode === "compare"
                ? "bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white"
                : "text-slate-600 dark:text-slate-400"
            }`}
          >
            Compare Case ({openReports.length})
          </button>
        </div>
      </div>

      {mode === "photo" ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left: Photo + Area Controls */}
          <div className="space-y-5 rounded-3xl border border-slate-200 bg-white p-5 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                1. Upload item photo
              </h2>
              <label className="mt-2 flex aspect-[4/3] cursor-pointer flex-col items-center justify-center overflow-hidden rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 transition hover:border-blue-500 dark:border-slate-700 dark:bg-slate-950">
                {queryPreview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={queryPreview}
                    alt="Query preview"
                    className="h-full w-full object-contain"
                  />
                ) : (
                  <div className="flex flex-col items-center gap-2 p-6 text-center text-slate-500">
                    <Camera className="h-8 w-8 text-blue-600" />
                    <span className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                      Click to upload a photo
                    </span>
                    <span className="text-xs">
                      JPEG, PNG, or WebP — auto-compressed
                    </span>
                  </div>
                )}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleQueryPhotoUpload}
                  className="hidden"
                />
              </label>
            </div>

            <div>
              <h2 className="mb-2 text-sm font-bold text-slate-900 dark:text-white">
                2. Search area &amp; radius
              </h2>
              <InteractiveMap
                center={searchCenter ?? DEFAULT_CENTER}
                zoom={searchCenter ? 14 : 12}
                selectedPoint={searchCenter}
                radiusMeters={radiusMeters}
                routePoints={includeRoute ? dayStops : []}
                heightClassName="h-56"
                onMapClick={(pt) => setSearchCenter(pt)}
              />
              <div className="mt-3 space-y-1.5">
                <div className="flex justify-between text-xs font-medium text-slate-600 dark:text-slate-300">
                  <span>Radius</span>
                  <span>{(radiusMeters / 1000).toFixed(1)} km</span>
                </div>
                <input
                  type="range"
                  min={200}
                  max={10000}
                  step={200}
                  value={radiusMeters}
                  onChange={(e) => setRadiusMeters(Number(e.target.value))}
                  className="w-full accent-blue-600"
                />
              </div>
            </div>

            <div className="space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    { id: "all", label: "All open" },
                    { id: "found", label: "Found only" },
                    { id: "lost", label: "Lost only" },
                  ] as const
                ).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSearchScope(s.id)}
                    className={`rounded-xl px-3 py-1.5 text-xs font-semibold ${
                      searchScope === s.id
                        ? "bg-slate-900 text-white dark:bg-blue-600"
                        : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2.5 text-xs dark:bg-slate-950">
                <label className="flex items-center gap-2 font-medium text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={includeRoute}
                    onChange={(e) => setIncludeRoute(e.target.checked)}
                    className="rounded accent-blue-600"
                  />
                  Include visited route ({dayStops.length} stops)
                </label>
                <input
                  type="date"
                  value={routeDayKey}
                  onChange={(e) => setRouteDayKey(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-900"
                />
              </div>

              {searchError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
                  {searchError}
                </div>
              )}

              <button
                type="button"
                disabled={searching}
                onClick={handleRunPhotoSearch}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 py-3 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
              >
                {searching ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>{searchProgress || "Scanning..."}</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    <span>Run AI Visual Search</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Right: Results */}
          <div className="space-y-4 lg:col-span-7">
            <div className="rounded-3xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  AI Verification Results
                </h2>
                {searchCompleted && (
                  <span className="text-xs text-slate-500">
                    Checked {checkedCount} shortlist candidates
                  </span>
                )}
              </div>

              {!searching && !searchCompleted && (
                <div className="py-16 text-center text-sm text-slate-500 dark:text-slate-400">
                  Upload a photo and select a map area to check matching reports
                  with BigModel Vision.
                </div>
              )}

              {searchCompleted && confirmedMatches.length === 0 && (
                <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 p-6 text-center dark:border-slate-800 dark:bg-slate-950">
                  <AlertTriangle className="mx-auto h-8 w-8 text-amber-500" />
                  <p className="mt-2 text-sm font-bold text-slate-900 dark:text-white">
                    No confirmed match found in the searched shortlist
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {checkedCount === 0
                      ? "No indexed reports matched your area and visual profile."
                      : `BigModel checked ${checkedCount} candidate(s) and found no same-item match. Review candidates below or post a Lost report for automatic alerts.`}
                  </p>
                </div>
              )}

              {confirmedMatches.length > 0 && (
                <div className="mt-4 space-y-3">
                  {confirmedMatches.map((item) => {
                    const verdict = aiVerdicts[item.report.id];
                    const thumb = getPhotoSrc(item.report.photos[0]);
                    return (
                      <Link
                        key={item.report.id}
                        href={`/cases/${encodeURIComponent(item.report.id)}`}
                        className="flex flex-col gap-4 rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 transition hover:shadow-md sm:flex-row dark:border-emerald-900/50 dark:bg-emerald-950/20"
                      >
                        <div className="h-28 w-28 shrink-0 overflow-hidden rounded-xl bg-slate-200">
                          {thumb ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={thumb}
                              alt={item.report.title}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <Package className="m-auto h-full w-8 text-slate-400" />
                          )}
                        </div>
                        <div className="flex-1 space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-0.5 text-[11px] font-bold text-white">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              {verdict.verdict} ({verdict.confidence}%)
                            </span>
                            <span className="text-xs text-slate-500">
                              {formatDistance(item.distanceMeters)}
                            </span>
                          </div>
                          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                            {item.report.title}
                          </h3>
                          <p className="text-xs text-slate-600 dark:text-slate-300">
                            {verdict.reasoning}
                          </p>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              )}

              {shortlistReports.length > 0 && (
                <div className="mt-6 border-t border-slate-100 pt-4 dark:border-slate-800">
                  <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Inspected Shortlist ({shortlistReports.length})
                  </h3>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {shortlistReports.map((item) => {
                      const v = aiVerdicts[item.report.id];
                      const thumb = getPhotoSrc(item.report.photos[0]);
                      return (
                        <Link
                          key={item.report.id}
                          href={`/cases/${encodeURIComponent(item.report.id)}`}
                          className="flex items-center gap-3 rounded-xl border border-slate-200 p-2.5 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/60"
                        >
                          <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-slate-100 dark:bg-slate-800">
                            {thumb ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={thumb}
                                alt={item.report.title}
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <Package className="m-auto h-full w-5 text-slate-400" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-semibold text-slate-900 dark:text-white">
                              {item.report.title}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {item.group === "nearby" ? "In area" : "Wider area"} •{" "}
                              {formatDistance(item.distanceMeters)}
                            </p>
                            {v && (
                              <p
                                className={`text-[11px] font-medium ${
                                  v.isSameItem
                                    ? "text-emerald-600"
                                    : "text-slate-500"
                                }`}
                              >
                                AI: {v.verdict} ({v.confidence}%)
                              </p>
                            )}
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* Compare Existing Case Mode */
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left selector */}
          <div className="space-y-4 rounded-3xl border border-slate-200 bg-white p-5 lg:col-span-4 dark:border-slate-800 dark:bg-slate-900">
            <div>
              <label className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-500">
                1. Source Report
              </label>
              <select
                value={selectedReport?.id ?? ""}
                onChange={(e) => {
                  setSelectedReportId(e.target.value);
                  setFocusedCandidateId("");
                }}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-medium outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                {openReports.map((r) => (
                  <option key={r.id} value={r.id}>
                    [{r.type.toUpperCase()}] {r.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between text-xs font-bold uppercase tracking-wide text-slate-500">
                <span>2. Ranked Candidates ({rankedCandidates.length})</span>
                <span className="inline-flex items-center gap-1 font-normal text-amber-600">
                  <Route className="h-3.5 w-3.5" />
                  {dayStops.length} route stops
                </span>
              </div>
              <div className="max-h-[420px] space-y-2 overflow-y-auto pr-1">
                {rankedCandidates.length === 0 ? (
                  <p className="py-8 text-center text-xs text-slate-500">
                    No opposite-type open reports available to compare yet.
                  </p>
                ) : (
                  rankedCandidates.map((cand) => {
                    const active = cand.report.id === activeCandidate?.report.id;
                    const thumb = getPhotoSrc(cand.report.photos[0]);
                    return (
                      <button
                        key={cand.report.id}
                        type="button"
                        onClick={() => setFocusedCandidateId(cand.report.id)}
                        className={`flex w-full items-center gap-3 rounded-2xl border p-2.5 text-left transition ${
                          active
                            ? "border-blue-600 bg-blue-50/70 dark:bg-blue-950/30"
                            : "border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/60"
                        }`}
                      >
                        <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-slate-100 dark:bg-slate-800">
                          {thumb ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={thumb}
                              alt={cand.report.title}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <Package className="m-auto h-full w-5 text-slate-400" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-xs font-bold text-slate-900 dark:text-white">
                              {cand.report.title}
                            </span>
                            <span className="shrink-0 rounded-md bg-blue-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                              {cand.breakdown.combinedScore}%
                            </span>
                          </div>
                          <p className="mt-0.5 truncate text-[11px] text-slate-500">
                            {formatDistance(cand.breakdown.distanceMeters)} •{" "}
                            {categoryLabel(cand.report.category)}
                          </p>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          {/* Right side-by-side comparison */}
          <div className="space-y-4 lg:col-span-8">
            {!selectedReport || !activeCandidate ? (
              <div className="rounded-3xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
                Select an open case on the left to compare candidates.
              </div>
            ) : (
              <div className="space-y-5 rounded-3xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">
                      Side-by-Side Comparison
                    </h2>
                    <p className="text-xs text-slate-500">
                      {activeCandidate.breakdown.summary}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={verifyingPair}
                      onClick={handleVerifyComparePair}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                    >
                      {verifyingPair ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5" />
                      )}
                      Verify with BigModel AI
                    </button>
                    <Link
                      href={`/cases/${encodeURIComponent(activeCandidate.report.id)}`}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                    >
                      Open Case
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </div>

                {/* Two cards */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {[
                    { role: "Source", r: selectedReport },
                    { role: "Candidate", r: activeCandidate.report },
                  ].map(({ role, r }) => {
                    const src = getFullPhotoSrc(r.photos[0]);
                    return (
                      <div
                        key={r.id}
                        className="overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800"
                      >
                        <div className="aspect-[4/3] bg-slate-100 dark:bg-slate-800">
                          {src ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={src}
                              alt={r.title}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full items-center justify-center text-xs text-slate-400">
                              No photo
                            </div>
                          )}
                        </div>
                        <div className="space-y-1 p-3.5">
                          <span className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                            {role} • {r.type}
                          </span>
                          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                            {r.title}
                          </h3>
                          <p className="flex items-center gap-1 text-xs text-slate-500">
                            <MapPin className="h-3.5 w-3.5" />
                            {r.locationNote || "Approximate area"} •{" "}
                            {formatRelativeTime(r.occurredAt)}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {pairError && (
                  <p className="text-xs text-red-600">{pairError}</p>
                )}

                {pairVerdict && (
                  <div
                    className={`rounded-2xl border p-4 ${
                      pairVerdict.isSameItem
                        ? "border-emerald-200 bg-emerald-50/70 dark:border-emerald-900/50 dark:bg-emerald-950/20"
                        : "border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 text-sm font-bold">
                        {pairVerdict.isSameItem ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                        ) : (
                          <XCircle className="h-4 w-4 text-slate-500" />
                        )}
                        {pairVerdict.verdict} ({pairVerdict.confidence}%)
                      </span>
                      <span className="text-[11px] text-slate-400">
                        {pairVerdict.model}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs text-slate-700 dark:text-slate-300">
                      {pairVerdict.reasoning}
                    </p>
                  </div>
                )}

                {/* Collapsible Signal Breakdown & Baseline Comparison */}
                <div className="border-t border-slate-100 pt-3 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setShowSignalDetails((v) => !v)}
                    className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                  >
                    <BarChart3 className="h-4 w-4 text-blue-600" />
                    Signal Breakdown &amp; Context Benchmark
                    {showSignalDetails ? (
                      <ChevronUp className="h-4 w-4" />
                    ) : (
                      <ChevronDown className="h-4 w-4" />
                    )}
                  </button>

                  {showSignalDetails && (
                    <div className="mt-3 grid grid-cols-2 gap-3 rounded-2xl bg-slate-50 p-4 text-xs sm:grid-cols-3 dark:bg-slate-950">
                      <div>
                        <span className="text-slate-400">Category Match</span>
                        <p className="font-bold">
                          +{activeCandidate.breakdown.categoryPoints} pts
                        </p>
                      </div>
                      <div>
                        <span className="text-slate-400">Color Match</span>
                        <p className="font-bold">
                          +{activeCandidate.breakdown.colorPoints} pts
                        </p>
                      </div>
                      <div>
                        <span className="text-slate-400">Brand / Keywords</span>
                        <p className="font-bold">
                          +{activeCandidate.breakdown.brandKeywordPoints} pts
                        </p>
                      </div>
                      <div>
                        <span className="text-slate-400">Area / Route Proximity</span>
                        <p className="font-bold">
                          +{activeCandidate.breakdown.proximityPoints} pts (
                          {formatDistance(
                            activeCandidate.breakdown.routeDistanceMeters ??
                              activeCandidate.breakdown.distanceMeters,
                          )}
                          )
                        </p>
                      </div>
                      <div>
                        <span className="text-slate-400">Time Alignment</span>
                        <p className="font-bold">
                          +{activeCandidate.breakdown.timePoints} pts (
                          {activeCandidate.breakdown.timeDeltaHours.toFixed(1)}h)
                        </p>
                      </div>
                      <div>
                        <span className="text-slate-400">Rank Lift</span>
                        <p className="font-bold">
                          Text #{activeCandidate.breakdown.baselineRank} →
                          Context #{activeCandidate.breakdown.combinedRank}
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function MatchPage() {
  return (
    <Suspense
      fallback={
        <div className="flex justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
        </div>
      }
    >
      <MatchContent />
    </Suspense>
  );
}
