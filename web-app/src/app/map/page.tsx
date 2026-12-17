"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, MapPin, Plus, Route, Trash2 } from "lucide-react";
import {
  InteractiveMap,
  type MapPin as CanvasPin,
} from "@/components/InteractiveMap";
import { formatDayKey, useRefind } from "@/context/RefindContext";
import {
  DEFAULT_CENTER,
  formatDistance,
  formatRelativeTime,
  formatReportLocation,
  geoDistanceMeters,
} from "@/lib/geo";
import { getPhotoSrc } from "@/lib/matching";

type MapFilter = "all" | "lost" | "found" | "near_route";

export default function MapPage() {
  const {
    reports,
    stopsForDay,
    addVisitedStop,
    removeVisitedStop,
    clearVisitedStops,
  } = useRefind();

  const [pinFilter, setPinFilter] = useState<MapFilter>("all");
  const [selectedDay, setSelectedDay] = useState(() =>
    formatDayKey(new Date()),
  );
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);
  const [addingRouteStop, setAddingRouteStop] = useState(false);

  const dayStops = useMemo(
    () => stopsForDay(selectedDay),
    [selectedDay, stopsForDay],
  );

  const filteredReports = useMemo(() => {
    return reports.filter((r) => {
      if (r.flagged && !r.isMine) return false;
      if (r.status === "reunited") return false;
      if (pinFilter === "lost") return r.type === "lost";
      if (pinFilter === "found") return r.type === "found";
      if (pinFilter === "near_route") {
        if (dayStops.length === 0) return false;
        return dayStops.some(
          (stop) => geoDistanceMeters(stop.lat, stop.lng, r.lat, r.lng) <= 500,
        );
      }
      return true;
    });
  }, [dayStops, pinFilter, reports]);

  const mapPins = useMemo<CanvasPin[]>(() => {
    const reportPins: CanvasPin[] = filteredReports.map((r) => ({
      id: r.id,
      lat: r.lat,
      lng: r.lng,
      label: `${r.type.toUpperCase()}: ${r.title}`,
      variant: r.id === selectedReportId ? "selected" : r.type,
    }));
    const stopPins: CanvasPin[] = dayStops.map((s, idx) => ({
      id: `stop:${s.id}`,
      lat: s.lat,
      lng: s.lng,
      label: `Stop ${idx + 1}: ${s.label}`,
      variant: "route",
    }));
    return [...reportPins, ...stopPins];
  }, [dayStops, filteredReports, selectedReportId]);

  const mapCenter = useMemo(() => {
    if (dayStops.length > 0) {
      const last = dayStops[dayStops.length - 1];
      return { lat: last.lat, lng: last.lng };
    }
    if (filteredReports.length > 0) {
      return { lat: filteredReports[0].lat, lng: filteredReports[0].lng };
    }
    return DEFAULT_CENTER;
  }, [dayStops, filteredReports]);

  const selectedReport = useMemo(
    () => reports.find((r) => r.id === selectedReportId) ?? null,
    [reports, selectedReportId],
  );

  const routeSuggestions = useMemo(() => {
    if (dayStops.length === 0) return [];
    return reports
      .filter((r) => r.status === "open" && r.type === "found" && !r.flagged)
      .map((r) => {
        let bestDist = Infinity;
        let bestStop = "";
        for (const s of dayStops) {
          const d = geoDistanceMeters(s.lat, s.lng, r.lat, r.lng);
          if (d < bestDist) {
            bestDist = d;
            bestStop = s.label;
          }
        }
        return { report: r, distanceMeters: bestDist, stopLabel: bestStop };
      })
      .filter((s) => s.distanceMeters <= 800)
      .sort((a, b) => a.distanceMeters - b.distanceMeters);
  }, [dayStops, reports]);

  return (
    <div className="min-h-full bg-white dark:bg-[#0E1111]">
      <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:py-8">
        {/* Header Bar */}
        <div className="flex flex-col justify-between gap-4 rounded-2xl border border-[#E4E1D8] bg-white p-5 sm:flex-row sm:items-center dark:border-[#272F2F] dark:bg-[#151A1A]">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-[#18181B] sm:text-2xl dark:text-white">
              Live Map &amp; Route Retracer
            </h1>
            <p className="mt-1 text-xs text-[#52525B] sm:text-sm dark:text-zinc-400">
              Explore open lost/found pins or log stops you visited to highlight
              nearby found items.
            </p>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: "all", label: "All open" },
                { id: "lost", label: "Lost" },
                { id: "found", label: "Found" },
                { id: "near_route", label: "Near route" },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setPinFilter(f.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  pinFilter === f.id
                    ? "bg-[#0F766E] text-white dark:bg-teal-600"
                    : "border border-[#E4E1D8] bg-[#F8F7F4] text-[#52525B] hover:text-[#18181B] dark:border-[#272F2F] dark:bg-[#0E1111] dark:text-zinc-300"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Map Canvas */}
          <div className="space-y-4 lg:col-span-8">
            <div className="rounded-2xl border border-[#E4E1D8] bg-white p-4 dark:border-[#272F2F] dark:bg-[#151A1A]">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-4 text-xs text-[#52525B] dark:text-zinc-400">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#C2410C]" />
                    Lost
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#0F766E]" />
                    Found
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#D97706]" />
                    Visited stop
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => setAddingRouteStop((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    addingRouteStop
                      ? "bg-[#D97706] text-white"
                      : "border border-[#E4E1D8] bg-[#F8F7F4] text-[#18181B] hover:bg-[#EFEDE8] dark:border-[#272F2F] dark:bg-[#0E1111] dark:text-zinc-200"
                  }`}
                >
                  <Plus className="h-3.5 w-3.5" />
                  {addingRouteStop
                    ? "Click map or search to add stop..."
                    : "Add route stop"}
                </button>
              </div>

              <InteractiveMap
                center={mapCenter}
                zoom={13}
                pins={mapPins}
                routePoints={dayStops}
                heightClassName="h-[340px] sm:h-[460px]"
                onPinClick={(id) => {
                  if (!id.startsWith("stop:")) setSelectedReportId(id);
                }}
                onMapClick={(pt) => {
                  if (!addingRouteStop) return;
                  addVisitedStop({
                    label: pt.label.split("(")[0].trim() || "Visited spot",
                    area: pt.label,
                    lat: pt.lat,
                    lng: pt.lng,
                    visitedAt: `${selectedDay}T12:00:00.000Z`,
                    source: "map",
                  });
                  setAddingRouteStop(false);
                }}
              />
            </div>

            {selectedReport && (
              <div className="flex flex-col justify-between gap-4 rounded-2xl border border-[#E4E1D8] bg-white p-4 sm:flex-row sm:items-center dark:border-[#272F2F] dark:bg-[#151A1A]">
                <div className="flex items-center gap-3">
                  <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-[#EFEDE8] dark:bg-[#1D2424]">
                    {getPhotoSrc(selectedReport.photos[0]) ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={getPhotoSrc(selectedReport.photos[0])!}
                        alt={selectedReport.title}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <MapPin className="m-auto h-full w-6 text-[#71717A]" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <span
                      className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                        selectedReport.type === "lost"
                          ? "bg-[#FFF1EB] text-[#C2410C] dark:bg-[#2E160B] dark:text-orange-300"
                          : "bg-[#E6F4F1] text-[#0F766E] dark:bg-[#0B2E2B] dark:text-teal-300"
                      }`}
                    >
                      {selectedReport.type} · {selectedReport.caseCode}
                    </span>
                    <h3 className="mt-1 truncate text-sm font-bold text-[#18181B] dark:text-white">
                      {selectedReport.title}
                    </h3>
                    <p className="text-xs text-[#71717A] dark:text-zinc-400">
                      {formatReportLocation(selectedReport)} ·{" "}
                      {formatRelativeTime(selectedReport.occurredAt)}
                    </p>
                  </div>
                </div>
                <Link
                  href={`/cases/${encodeURIComponent(selectedReport.id)}`}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0D5E57]"
                >
                  View details
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            )}
          </div>

          {/* Route Retracer Panel */}
          <div className="space-y-4 lg:col-span-4">
            <div className="rounded-2xl border border-[#E4E1D8] bg-white p-5 dark:border-[#272F2F] dark:bg-[#151A1A]">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-bold text-[#18181B] dark:text-white">
                  <Route className="h-4 w-4 text-[#D97706]" />
                  Visited Route
                </div>
                <input
                  type="date"
                  value={selectedDay}
                  onChange={(e) => setSelectedDay(e.target.value)}
                  className="tabular-nums rounded-lg border border-[#E4E1D8] bg-[#F8F7F4] px-2.5 py-1 text-xs text-[#18181B] dark:border-[#272F2F] dark:bg-[#0E1111] dark:text-zinc-200"
                />
              </div>

              <p className="mt-1.5 text-xs text-[#71717A] dark:text-zinc-400">
                Log stops you visited on this day to highlight found items
                nearby and boost AI Match scoring.
              </p>

              {dayStops.length === 0 ? (
                <div className="mt-4 rounded-xl border border-dashed border-[#E4E1D8] bg-[#F8F7F4] p-5 text-center text-xs text-[#71717A] dark:border-[#272F2F] dark:bg-[#0E1111] dark:text-zinc-400">
                  No stops recorded for{" "}
                  <span className="tabular-nums font-medium">{selectedDay}</span>.
                  Click <strong>Add route stop</strong> above, then search or
                  click the map.
                </div>
              ) : (
                <div className="mt-4 space-y-2">
                  {dayStops.map((stop, idx) => (
                    <div
                      key={stop.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-[#E4E1D8] px-3 py-2 text-xs dark:border-[#272F2F]"
                    >
                      <div className="min-w-0">
                        <span className="font-semibold text-[#18181B] dark:text-white">
                          {idx + 1}. {stop.label}
                        </span>
                        <p className="tabular-nums truncate text-[11px] text-[#71717A]">
                          {stop.lat.toFixed(4)}, {stop.lng.toFixed(4)}
                        </p>
                      </div>
                      <button
                        type="button"
                        aria-label="Remove stop"
                        onClick={() => removeVisitedStop(stop.id)}
                        className="text-[#71717A] hover:text-[#C2410C]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => clearVisitedStops(selectedDay)}
                    className="text-xs font-semibold text-[#C2410C] hover:underline dark:text-orange-400"
                  >
                    Clear stops for this day
                  </button>
                </div>
              )}

              {routeSuggestions.length > 0 && (
                <div className="mt-5 border-t border-[#E4E1D8] pt-4 dark:border-[#272F2F]">
                  <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-[#0F766E] dark:text-teal-400">
                    Found Items Along Route ({routeSuggestions.length})
                  </h3>
                  <div className="space-y-2">
                    {routeSuggestions.map((s) => (
                      <Link
                        key={s.report.id}
                        href={`/cases/${encodeURIComponent(s.report.id)}`}
                        className="block rounded-xl border border-[#0F766E]/25 bg-[#E6F4F1] p-2.5 text-xs hover:bg-[#D5ECE7] dark:border-teal-900/50 dark:bg-[#0B2E2B]"
                      >
                        <p className="font-semibold text-[#18181B] dark:text-white">
                          {s.report.title}
                        </p>
                        <p className="tabular-nums text-[11px] text-[#52525B] dark:text-zinc-300">
                          {formatDistance(s.distanceMeters)} from {s.stopLabel}
                        </p>
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
