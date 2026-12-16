"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Loader2,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import { InteractiveMap } from "@/components/InteractiveMap";
import { ItemCard } from "@/components/ItemCard";
import { useRefind } from "@/context/RefindContext";
import { DEFAULT_CENTER, geoDistanceMeters } from "@/lib/geo";
import { rankCandidates } from "@/lib/matching";
import { ITEM_CATEGORIES, type ItemCategory } from "@/types/refind";

type StatusFilter = "all" | "lost" | "found" | "reunited";
type SortOrder = "recent" | "newest" | "oldest" | "title";

export default function DiscoverPage() {
  const {
    reports,
    loading,
    usingDemoFallback,
    cloudError,
    visitedStops,
    openReportModal,
    refreshData,
  } = useRefind();

  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [categoryFilter, setCategoryFilter] = useState<ItemCategory | "all">(
    "all",
  );
  const [sortOrder, setSortOrder] = useState<SortOrder>("recent");

  const [areaModalOpen, setAreaModalOpen] = useState(false);
  const [areaCenter, setAreaCenter] = useState<{
    lat: number;
    lng: number;
    label: string;
  } | null>(null);
  const [areaRadiusKm, setAreaRadiusKm] = useState(5);
  const [draftPoint, setDraftPoint] = useState<{
    lat: number;
    lng: number;
    label: string;
  } | null>(null);

  const filteredReports = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = reports.filter((r) => {
      if (r.flagged && !r.isMine) return false;
      if (
        statusFilter === "lost" &&
        (r.type !== "lost" || r.status !== "open")
      ) {
        return false;
      }
      if (
        statusFilter === "found" &&
        (r.type !== "found" || r.status !== "open")
      ) {
        return false;
      }
      if (statusFilter === "reunited" && r.status !== "reunited") {
        return false;
      }
      if (categoryFilter !== "all" && r.category !== categoryFilter) {
        return false;
      }
      if (areaCenter) {
        const dist = geoDistanceMeters(
          r.lat,
          r.lng,
          areaCenter.lat,
          areaCenter.lng,
        );
        if (dist > areaRadiusKm * 1000) return false;
      }
      if (q) {
        const hay =
          `${r.caseCode} ${r.title} ${r.brand} ${r.colorName} ${r.description} ${r.locationNote}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (sortOrder === "newest") {
      return [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }
    if (sortOrder === "oldest") {
      return [...list].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    }
    if (sortOrder === "title") {
      return [...list].sort((a, b) => a.title.localeCompare(b.title));
    }
    return list;
  }, [areaCenter, areaRadiusKm, categoryFilter, query, reports, sortOrder, statusFilter]);

  const topSuggestion = useMemo(() => {
    const myOpenLost = reports.filter(
      (r) => r.isMine && r.type === "lost" && r.status === "open" && !r.flagged,
    );
    let best: { source: (typeof myOpenLost)[number]; match: ReturnType<typeof rankCandidates>[number] } | null = null;
    for (const lost of myOpenLost) {
      const ranked = rankCandidates(
        {
          reportId: lost.id,
          targetType: "found",
          category: lost.category,
          colorName: lost.colorName,
          brand: lost.brand,
          keywords: `${lost.title} ${lost.description}`,
          lat: lost.lat,
          lng: lost.lng,
          occurredAt: lost.occurredAt,
          visitedStops,
        },
        reports,
      );
      if (ranked[0] && ranked[0].breakdown.combinedScore >= 55) {
        best = { source: lost, match: ranked[0] };
        break;
      }
    }
    return best;
  }, [reports, visitedStops]);

  const stats = useMemo(() => {
    const openLost = reports.filter(
      (r) => r.type === "lost" && r.status === "open",
    ).length;
    const openFound = reports.filter(
      (r) => r.type === "found" && r.status === "open",
    ).length;
    const reunited = reports.filter((r) => r.status === "reunited").length;
    return { openLost, openFound, reunited };
  }, [reports]);

  return (
    <div className="space-y-6">
      {/* Compact Hero + Quick Actions */}
      <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
          <div className="max-w-2xl space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700 dark:border-blue-900/60 dark:bg-blue-950/50 dark:text-blue-300">
              <span>{stats.openLost} open lost</span>
              <span>•</span>
              <span>{stats.openFound} open found</span>
              <span>•</span>
              <span>{stats.reunited} reunited</span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl dark:text-white">
              Find what you lost, return what you found
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Browse community reports, filter by neighborhood radius, or upload a
              photo to run AI visual verification.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => openReportModal("lost")}
              className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-red-700"
            >
              <Plus className="h-4 w-4" />
              I Lost Something
            </button>
            <button
              type="button"
              onClick={() => openReportModal("found")}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-emerald-700"
            >
              <Plus className="h-4 w-4" />
              I Found Something
            </button>
            <Link
              href="/match"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
            >
              <Sparkles className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              Search by Photo
            </Link>
          </div>
        </div>
      </section>

      {/* Notice banners */}
      {usingDemoFallback && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
          <span>
            Showing offline sample listings
            {cloudError ? ` (${cloudError})` : ""}.
          </span>
          <button
            type="button"
            onClick={() => void refreshData()}
            className="inline-flex items-center gap-1 font-semibold underline"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Retry cloud sync
          </button>
        </div>
      )}

      {topSuggestion && (
        <div className="flex flex-col justify-between gap-3 rounded-2xl border border-blue-200 bg-blue-50/80 p-4 sm:flex-row sm:items-center dark:border-blue-900/60 dark:bg-blue-950/30">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                Potential match ({topSuggestion.match.breakdown.combinedScore}%) for{" "}
                <span className="text-blue-700 dark:text-blue-300">
                  {topSuggestion.source.title}
                </span>
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                {topSuggestion.match.report.title} —{" "}
                {topSuggestion.match.breakdown.summary}
              </p>
            </div>
          </div>
          <Link
            href={`/match?reportId=${encodeURIComponent(topSuggestion.source.id)}`}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700"
          >
            Compare now
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      )}

      {/* Search & Filter Toolbar */}
      <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search items, brands, colors, locations, or case codes..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-10 pr-9 text-sm outline-none focus:border-blue-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setDraftPoint(
                  areaCenter ?? {
                    ...DEFAULT_CENTER,
                    label: "Selected area",
                  },
                );
                setAreaModalOpen(true);
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2.5 text-sm font-medium transition ${
                areaCenter
                  ? "border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-200"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
              }`}
            >
              <MapPin className="h-4 w-4" />
              {areaCenter
                ? `Within ${areaRadiusKm} km`
                : "Filter by area"}
            </button>

            {areaCenter && (
              <button
                type="button"
                onClick={() => setAreaCenter(null)}
                className="rounded-xl border border-slate-200 px-2.5 py-2.5 text-xs text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                title="Clear area filter"
              >
                <X className="h-4 w-4" />
              </button>
            )}

            <div className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950">
              <SlidersHorizontal className="h-4 w-4 text-slate-400" />
              <select
                value={sortOrder}
                onChange={(e) => setSortOrder(e.target.value as SortOrder)}
                className="bg-transparent text-sm font-medium text-slate-700 outline-none dark:text-slate-200"
              >
                <option value="recent">Default order</option>
                <option value="newest">Newest first</option>
                <option value="oldest">Oldest first</option>
                <option value="title">Title A–Z</option>
              </select>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          {/* Status tabs */}
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: "all", label: "All Cases" },
                { id: "lost", label: "Lost" },
                { id: "found", label: "Found" },
                { id: "reunited", label: "Reunited" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                  statusFilter === tab.id
                    ? "bg-slate-900 text-white dark:bg-blue-600"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Category chips */}
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setCategoryFilter("all")}
              className={`rounded-full border px-3 py-1 text-xs font-medium ${
                categoryFilter === "all"
                  ? "border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-200"
                  : "border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
              }`}
            >
              All categories
            </button>
            {ITEM_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategoryFilter(cat.id)}
                className={`rounded-full border px-3 py-1 text-xs font-medium ${
                  categoryFilter === cat.id
                    ? "border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-200"
                    : "border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Listings Grid */}
      {loading ? (
        <div className="flex flex-col items-center justify-center gap-3 py-20 text-slate-500">
          <Loader2 className="h-7 w-7 animate-spin text-blue-600" />
          <p className="text-sm">Loading community reports...</p>
        </div>
      ) : filteredReports.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center dark:border-slate-700 dark:bg-slate-900">
          <p className="text-base font-semibold text-slate-900 dark:text-white">
            No matching items found
          </p>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Try clearing some filters or report a missing/found item so others can
            spot it.
          </p>
          <div className="mt-5 flex justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setStatusFilter("all");
                setCategoryFilter("all");
                setAreaCenter(null);
              }}
              className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Reset filters
            </button>
            <button
              type="button"
              onClick={() => openReportModal("lost")}
              className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
            >
              Report an item
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {filteredReports.map((report) => (
            <ItemCard key={report.id} report={report} />
          ))}
        </div>
      )}

      {/* Area Filter Modal */}
      {areaModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Filter by area &amp; radius
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Search for a place, tap GPS, or click on the map.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAreaModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <InteractiveMap
              center={draftPoint ?? DEFAULT_CENTER}
              zoom={13}
              selectedPoint={draftPoint}
              radiusMeters={areaRadiusKm * 1000}
              heightClassName="h-72"
              onMapClick={(pt) => setDraftPoint(pt)}
            />

            <div className="mt-4 space-y-2">
              <div className="flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
                <span>Search radius</span>
                <span>{areaRadiusKm} km</span>
              </div>
              <input
                type="range"
                min={1}
                max={50}
                value={areaRadiusKm}
                onChange={(e) => setAreaRadiusKm(Number(e.target.value))}
                className="w-full accent-blue-600"
              />
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setAreaCenter(null);
                  setAreaModalOpen(false);
                }}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Clear filter
              </button>
              <button
                type="button"
                onClick={() => {
                  if (draftPoint) setAreaCenter(draftPoint);
                  setAreaModalOpen(false);
                }}
                className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
              >
                Apply area
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
