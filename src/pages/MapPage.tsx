import React, { useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  Calendar,
  Compass,
  MapPin,
  Package,
  Plus,
  Route as RouteIcon,
  Trash2,
  X,
} from "lucide-react";
import {
  InteractiveMap,
  type MapPin as CanvasPin,
} from "@/components/InteractiveMap";
import { useToast } from "@/components/ToastProvider";
import { formatDayKey, useRefind } from "@/context/RefindContext";
import {
  DEFAULT_CENTER,
  formatDistance,
  formatRelativeTime,
  formatReportLocation,
  geoDistanceMeters,
} from "@/lib/geo";
import { getPhotoSrc } from "@/lib/matching";

type MapFilter = "all" | "found" | "lost" | "near_route";
type SidebarTab = "cases" | "route";

export function MapPage() {
  const { showToast } = useToast();
  const {
    reports,
    stopsForDay,
    addVisitedStop,
    removeVisitedStop,
    clearVisitedStops,
    openReportModal,
  } = useRefind();

  const mapSectionRef = useRef<HTMLDivElement | null>(null);

  const [pinFilter, setPinFilter] = useState<MapFilter>("all");
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>("cases");
  const [selectedDay, setSelectedDay] = useState(() =>
    formatDayKey(new Date()),
  );
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);
  const [focusCoords, setFocusCoords] = useState<{
    lat: number;
    lng: number;
  } | null>(null);
  const [addingRouteStop, setAddingRouteStop] = useState(false);

  const todayKey = formatDayKey(new Date());

  const dayStops = useMemo(
    () => stopsForDay(selectedDay),
    [selectedDay, stopsForDay],
  );

  const openReports = useMemo(
    () =>
      reports.filter(
        (r) =>
          (!r.flagged || r.isMine) &&
          r.status !== "reunited" &&
          Number.isFinite(r.lat) &&
          Number.isFinite(r.lng),
      ),
    [reports],
  );

  const counts = useMemo(() => {
    let found = 0;
    let lost = 0;
    let nearRoute = 0;
    for (const r of openReports) {
      if (r.type === "found") found += 1;
      else lost += 1;
      if (
        dayStops.length > 0 &&
        dayStops.some(
          (stop) => geoDistanceMeters(stop.lat, stop.lng, r.lat, r.lng) <= 800,
        )
      ) {
        nearRoute += 1;
      }
    }
    return { all: openReports.length, found, lost, nearRoute };
  }, [dayStops, openReports]);

  const filteredReports = useMemo(() => {
    return openReports.filter((r) => {
      if (pinFilter === "lost") return r.type === "lost";
      if (pinFilter === "found") return r.type === "found";
      if (pinFilter === "near_route") {
        if (dayStops.length === 0) return false;
        return dayStops.some(
          (stop) => geoDistanceMeters(stop.lat, stop.lng, r.lat, r.lng) <= 800,
        );
      }
      return true;
    });
  }, [dayStops, openReports, pinFilter]);

  const selectedReport = useMemo(
    () => openReports.find((r) => r.id === selectedReportId) ?? null,
    [openReports, selectedReportId],
  );

  const mapPins = useMemo<CanvasPin[]>(() => {
    const reportPins: CanvasPin[] = filteredReports.map((r) => ({
      id: r.id,
      lat: r.lat,
      lng: r.lng,
      label: `${r.type === "found" ? "Found" : "Lost"}: ${r.title}`,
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
    if (focusCoords) return focusCoords;
    if (selectedReport) {
      return { lat: selectedReport.lat, lng: selectedReport.lng };
    }
    if (dayStops.length > 0) {
      const last = dayStops[dayStops.length - 1];
      return { lat: last.lat, lng: last.lng };
    }
    if (filteredReports.length > 0) {
      return { lat: filteredReports[0].lat, lng: filteredReports[0].lng };
    }
    return DEFAULT_CENTER;
  }, [dayStops, filteredReports, focusCoords, selectedReport]);

  const routeSuggestions = useMemo(() => {
    if (dayStops.length === 0) return [];
    return openReports
      .filter((r) => r.type === "found")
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
  }, [dayStops, openReports]);

  function startAddingStop() {
    setAddingRouteStop(true);
    setSidebarTab("route");
    mapSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function handleSelectCase(reportId: string, lat: number, lng: number) {
    setSelectedReportId(reportId);
    setFocusCoords({ lat, lng });
  }

  return (
    <div className="min-h-full bg-[#FBFBF9] dark:bg-[#0E1111]">
      {/* Clean workspace top strip */}
      <section className="border-b border-[#E4E1D8] bg-white dark:border-[#272F2F] dark:bg-[#131818]">
        <div className="mx-auto max-w-7xl px-4 py-4 sm:px-6 sm:py-5">
          <div className="flex flex-col gap-3.5 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0">
              <h1 className="text-lg font-bold tracking-tight text-[#18181B] sm:text-2xl dark:text-white">
                Map &amp; Route Explorer
              </h1>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#52525B] sm:text-sm dark:text-zinc-400">
                <span className="tabular-nums">
                  {openReports.length} open listings
                </span>
                <span aria-hidden="true">&middot;</span>
                <span className="tabular-nums">
                  {dayStops.length}{" "}
                  {dayStops.length === 1 ? "route stop" : "route stops"} on{" "}
                  {selectedDay === todayKey ? "today" : selectedDay}
                </span>
              </div>
            </div>

            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
              <div
                role="tablist"
                aria-label="Filter map pins"
                className="grid w-full grid-cols-4 rounded-xl border border-[#E4E1D8] bg-[#F5F4F0] p-1 sm:inline-flex sm:w-auto dark:border-[#272F2F] dark:bg-[#0E1111]"
              >
                {(
                  [
                    { id: "all", label: "All", count: counts.all },
                    { id: "found", label: "Found", count: counts.found },
                    { id: "lost", label: "Lost", count: counts.lost },
                    { id: "near_route", label: "Route", count: counts.nearRoute },
                  ] as const
                ).map((f) => {
                  const active = pinFilter === f.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => {
                        setPinFilter(f.id);
                        if (f.id === "near_route" && dayStops.length === 0) {
                          setSidebarTab("route");
                        }
                      }}
                      className={`inline-flex h-8 items-center justify-center gap-1 whitespace-nowrap rounded-lg px-2 text-xs font-semibold transition sm:px-3 ${
                        active
                          ? "bg-white text-[#18181B] shadow-2xs dark:bg-[#1E2626] dark:text-white"
                          : "text-[#52525B] hover:text-[#18181B] dark:text-zinc-400 dark:hover:text-white"
                      }`}
                    >
                      <span>{f.label}</span>
                      <span
                        className={`tabular-nums text-[11px] ${
                          active
                            ? "text-[#0F766E] dark:text-teal-400"
                            : "text-[#71717A] dark:text-zinc-500"
                        }`}
                      >
                        {f.count}
                      </span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => {
                  if (addingRouteStop) {
                    setAddingRouteStop(false);
                  } else {
                    startAddingStop();
                  }
                }}
                className={`inline-flex h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-4 text-xs font-semibold transition sm:shrink-0 ${
                  addingRouteStop
                    ? "bg-[#D97706] text-white hover:bg-[#B45309]"
                    : "bg-[#0F766E] text-white hover:bg-[#0D5E57] dark:bg-teal-600 dark:hover:bg-teal-500"
                }`}
              >
                {addingRouteStop ? (
                  <>
                    <X className="h-3.5 w-3.5 shrink-0" />
                    <span>Cancel Stop Mode</span>
                  </>
                ) : (
                  <>
                    <Plus className="h-3.5 w-3.5 shrink-0" />
                    <span>Log Route Stop</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Main Spatial Workspace */}
      <div className="mx-auto max-w-7xl px-4 py-5 sm:px-6 lg:py-6">
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
          {/* Primary Map Canvas Column */}
          <div ref={mapSectionRef} className="space-y-4 lg:col-span-8">
            {addingRouteStop && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#D97706]/35 bg-[#FFFBEB] px-3.5 py-2.5 text-xs text-[#92400E] dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-200">
                <div className="flex items-center gap-2">
                  <RouteIcon className="h-4 w-4 shrink-0 text-[#D97706]" />
                  <span>
                    <strong>Route mode active:</strong> Tap the map, search a
                    place, or tap GPS to add Stop #{dayStops.length + 1}.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setAddingRouteStop(false)}
                  className="font-semibold underline-offset-2 hover:underline"
                >
                  Done
                </button>
              </div>
            )}

            <div className="overflow-hidden rounded-2xl border border-[#E4E1D8] bg-white p-3 sm:p-4 dark:border-[#272F2F] dark:bg-[#151A1A]">
              <InteractiveMap
                center={mapCenter}
                zoom={14}
                pins={mapPins}
                routePoints={dayStops}
                heightClassName="h-[340px] sm:h-[460px] lg:h-[520px]"
                searchPlaceholder={
                  addingRouteStop
                    ? "Search a stop you visited (station, cafe, building)..."
                    : "Search a landmark, neighborhood, or street..."
                }
                onPinClick={(id) => {
                  if (id.startsWith("stop:")) {
                    const stopId = id.slice(5);
                    const stop = dayStops.find((s) => s.id === stopId);
                    if (stop) {
                      setFocusCoords({ lat: stop.lat, lng: stop.lng });
                      setSidebarTab("route");
                    }
                    return;
                  }
                  const rep = openReports.find((r) => r.id === id);
                  if (rep) {
                    handleSelectCase(rep.id, rep.lat, rep.lng);
                    setSidebarTab("cases");
                  }
                }}
                onMapClick={(pt) => {
                  if (!addingRouteStop) return;
                  const cleanLabel =
                    pt.label.split("(")[0].trim() || "Visited spot";
                  addVisitedStop({
                    label: cleanLabel,
                    area: pt.label,
                    lat: pt.lat,
                    lng: pt.lng,
                    visitedAt: `${selectedDay}T12:00:00.000Z`,
                    source: "map",
                  });
                  setFocusCoords({ lat: pt.lat, lng: pt.lng });
                  setAddingRouteStop(false);
                  setSidebarTab("route");
                  showToast(`Added "${cleanLabel}" to your route`, "success");
                }}
              />

              {/* Compact Map Legend & Action Footer */}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#ECE9E1] pt-3 text-xs text-[#52525B] dark:border-[#232B2B] dark:text-zinc-400">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#0F766E]" />
                    Found
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#C2410C]" />
                    Lost
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#D97706]" />
                    Visited stop
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => openReportModal("lost")}
                  className="inline-flex items-center gap-1 font-semibold text-[#0F766E] hover:underline dark:text-teal-400"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Report missing item</span>
                </button>
              </div>
            </div>

            {/* Selected Case Spotlight Card */}
            {selectedReport && (
              <div className="flex flex-col justify-between gap-3.5 rounded-2xl border border-[#0F766E]/30 bg-white p-4 sm:flex-row sm:items-center dark:border-teal-800/70 dark:bg-[#151A1A]">
                <div className="flex min-w-0 items-center gap-3.5">
                  <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-[#EFEDE8] dark:bg-[#1D2424]">
                    {getPhotoSrc(selectedReport.photos[0]) ? (
                      <img
                        src={getPhotoSrc(selectedReport.photos[0])!}
                        alt={selectedReport.title}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-[#71717A]">
                        <Package className="h-6 w-6" />
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-xs">
                      <span
                        className={`font-semibold ${
                          selectedReport.type === "lost"
                            ? "text-[#C2410C] dark:text-orange-400"
                            : "text-[#0F766E] dark:text-teal-400"
                        }`}
                      >
                        {selectedReport.type === "lost" ? "Lost" : "Found"}
                      </span>
                      <span aria-hidden="true" className="text-[#A1A1AA]">
                        &middot;
                      </span>
                      <span className="tabular-nums font-medium text-[#71717A] dark:text-zinc-400">
                        {selectedReport.caseCode}
                      </span>
                    </div>
                    <h2 className="mt-0.5 truncate text-sm font-bold text-[#18181B] sm:text-base dark:text-white">
                      {selectedReport.title}
                    </h2>
                    <p className="mt-0.5 truncate text-xs text-[#52525B] dark:text-zinc-400">
                      {formatReportLocation(selectedReport)} &middot;{" "}
                      {formatRelativeTime(selectedReport.occurredAt)}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 sm:shrink-0">
                  <Link
                    to={`/cases/${encodeURIComponent(selectedReport.id)}`}
                    className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-[#0F766E] px-4 text-xs font-semibold text-white transition hover:bg-[#0D5E57] sm:flex-initial dark:bg-teal-600 dark:hover:bg-teal-500"
                  >
                    <span>View Case</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                  <button
                    type="button"
                    aria-label="Dismiss selected case"
                    onClick={() => setSelectedReportId(null)}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#E4E1D8] text-[#71717A] transition hover:bg-[#F8F7F4] hover:text-[#18181B] dark:border-[#272F2F] dark:text-zinc-400 dark:hover:bg-[#1D2424]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Companion Tabbed Sidebar: Nearby Cases & Visited Route */}
          <aside className="flex flex-col overflow-hidden rounded-2xl border border-[#E4E1D8] bg-white lg:col-span-4 lg:h-[626px] dark:border-[#272F2F] dark:bg-[#151A1A]">
            <div className="border-b border-[#ECE9E1] p-3 dark:border-[#232B2B]">
              <div
                role="tablist"
                aria-label="Map panel view"
                className="grid grid-cols-2 rounded-xl bg-[#F5F4F0] p-1 dark:bg-[#0E1111]"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={sidebarTab === "cases"}
                  onClick={() => setSidebarTab("cases")}
                  className={`inline-flex h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg text-xs font-semibold transition ${
                    sidebarTab === "cases"
                      ? "bg-white text-[#18181B] shadow-2xs dark:bg-[#1E2626] dark:text-white"
                      : "text-[#52525B] hover:text-[#18181B] dark:text-zinc-400 dark:hover:text-white"
                  }`}
                >
                  <Compass className="h-3.5 w-3.5 shrink-0 text-[#0F766E] dark:text-teal-400" />
                  <span>Cases</span>
                  <span className="tabular-nums text-[11px] text-[#71717A] dark:text-zinc-400">
                    {filteredReports.length}
                  </span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={sidebarTab === "route"}
                  onClick={() => setSidebarTab("route")}
                  className={`inline-flex h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg text-xs font-semibold transition ${
                    sidebarTab === "route"
                      ? "bg-white text-[#18181B] shadow-2xs dark:bg-[#1E2626] dark:text-white"
                      : "text-[#52525B] hover:text-[#18181B] dark:text-zinc-400 dark:hover:text-white"
                  }`}
                >
                  <RouteIcon className="h-3.5 w-3.5 shrink-0 text-[#D97706]" />
                  <span>My Route</span>
                  <span className="tabular-nums text-[11px] text-[#71717A] dark:text-zinc-400">
                    {dayStops.length}
                  </span>
                </button>
              </div>
            </div>

            {sidebarTab === "cases" ? (
              <div className="flex-1 overflow-y-auto">
                {filteredReports.length === 0 ? (
                  <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
                    <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-[#F5F4F0] text-[#71717A] dark:bg-[#1D2424] dark:text-zinc-400">
                      <MapPin className="h-5 w-5" />
                    </div>
                    <p className="text-sm font-semibold text-[#18181B] dark:text-white">
                      {pinFilter === "near_route" && dayStops.length === 0
                        ? "No route stops logged yet"
                        : "No matching pins on map"}
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-[#71717A] dark:text-zinc-400">
                      {pinFilter === "near_route" && dayStops.length === 0
                        ? "Log stops along your commute to filter items found within 800 m of your path."
                        : "Try switching the pin filter back to All open listings."}
                    </p>
                    <div className="mt-4 flex flex-wrap justify-center gap-2">
                      {pinFilter === "near_route" && dayStops.length === 0 ? (
                        <button
                          type="button"
                          onClick={startAddingStop}
                          className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#0F766E] px-3.5 text-xs font-semibold text-white hover:bg-[#0D5E57]"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>Log First Stop</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setPinFilter("all")}
                          className="inline-flex h-9 items-center rounded-xl border border-[#E4E1D8] px-3.5 text-xs font-semibold text-[#18181B] hover:bg-[#F8F7F4] dark:border-[#272F2F] dark:text-zinc-200"
                        >
                          Show all pins
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="divide-y divide-[#F0EEE8] dark:divide-[#1F2727]">
                    {filteredReports.map((item) => {
                      const active = item.id === selectedReportId;
                      const thumb = getPhotoSrc(item.photos[0]);
                      return (
                        <div
                          key={item.id}
                          onClick={() =>
                            handleSelectCase(item.id, item.lat, item.lng)
                          }
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              handleSelectCase(item.id, item.lat, item.lng);
                            }
                          }}
                          className={`flex cursor-pointer items-center gap-3 px-3.5 py-3 transition ${
                            active
                              ? "bg-[#E6F4F1]/75 dark:bg-[#0B2E2B]/65"
                              : "hover:bg-[#F8F7F4] dark:hover:bg-[#1A2121]"
                          }`}
                        >
                          <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-[#EFEDE8] dark:bg-[#1D2424]">
                            {thumb ? (
                              <img
                                src={thumb}
                                alt={item.title}
                                referrerPolicy="no-referrer"
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center text-[#71717A]">
                                <Package className="h-5 w-5" />
                              </div>
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 text-[11px]">
                              <span
                                className={`font-semibold ${
                                  item.type === "lost"
                                    ? "text-[#C2410C] dark:text-orange-400"
                                    : "text-[#0F766E] dark:text-teal-400"
                                }`}
                              >
                                {item.type === "lost" ? "Lost" : "Found"}
                              </span>
                              <span aria-hidden="true" className="text-[#A1A1AA]">
                                &middot;
                              </span>
                              <span className="truncate text-[#71717A] dark:text-zinc-400">
                                {formatRelativeTime(item.occurredAt)}
                              </span>
                            </div>
                            <p className="truncate text-xs font-bold text-[#18181B] dark:text-white">
                              {item.title}
                            </p>
                            <p className="truncate text-[11px] text-[#52525B] dark:text-zinc-400">
                              {formatReportLocation(item)}
                            </p>
                          </div>

                          <Link
                            to={`/cases/${encodeURIComponent(item.id)}`}
                            onClick={(e) => e.stopPropagation()}
                            aria-label={`Open ${item.title}`}
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#71717A] transition hover:bg-white hover:text-[#0F766E] dark:hover:bg-[#1D2424] dark:hover:text-teal-400"
                          >
                            <ArrowRight className="h-4 w-4" />
                          </Link>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto p-4">
                {/* Date selector & quick add */}
                <div className="flex items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#18181B] dark:text-white">
                    <Calendar className="h-3.5 w-3.5 text-[#71717A]" />
                    <span>Travel Day</span>
                  </label>
                  <div className="flex items-center gap-1.5">
                    {selectedDay !== todayKey && (
                      <button
                        type="button"
                        onClick={() => setSelectedDay(todayKey)}
                        className="text-[11px] font-semibold text-[#0F766E] hover:underline dark:text-teal-400"
                      >
                        Today
                      </button>
                    )}
                    <input
                      type="date"
                      value={selectedDay}
                      onChange={(e) => setSelectedDay(e.target.value)}
                      className="tabular-nums h-8 rounded-lg border border-[#E4E1D8] bg-[#F8F7F4] px-2.5 text-xs font-medium text-[#18181B] outline-none focus:border-[#0F766E] dark:border-[#272F2F] dark:bg-[#0E1111] dark:text-zinc-200"
                    />
                  </div>
                </div>

                <p className="mt-2 text-xs leading-relaxed text-[#52525B] dark:text-zinc-400">
                  Trace where you traveled to surface found items within 800 m
                  and improve AI Match ranking.
                </p>

                {dayStops.length === 0 ? (
                  <div className="mt-4 rounded-xl border border-[#ECE9E1] bg-[#FBFBF9] px-4 py-7 text-center dark:border-[#232B2B] dark:bg-[#111616]">
                    <div className="mx-auto mb-2.5 flex h-9 w-9 items-center justify-center rounded-xl bg-[#FEF3C7] text-[#D97706] dark:bg-amber-950/60 dark:text-amber-400">
                      <RouteIcon className="h-4 w-4" />
                    </div>
                    <p className="text-xs font-semibold text-[#18181B] dark:text-white">
                      No stops logged for{" "}
                      <span className="tabular-nums">{selectedDay}</span>
                    </p>
                    <p className="mt-1 text-[11px] text-[#71717A] dark:text-zinc-400">
                      Drop pins along your commute to trace where you might have
                      left an item.
                    </p>
                    <button
                      type="button"
                      onClick={startAddingStop}
                      className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#0F766E] px-3.5 text-xs font-semibold text-white transition hover:bg-[#0D5E57]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Add First Stop</span>
                    </button>
                  </div>
                ) : (
                  <div className="mt-4 space-y-3">
                    <ol className="relative space-y-2 before:absolute before:bottom-4 before:left-[15px] before:top-4 before:w-px before:bg-[#E4E1D8] dark:before:bg-[#272F2F]">
                      {dayStops.map((stop, idx) => (
                        <li
                          key={stop.id}
                          className="relative flex items-center gap-2.5 pl-1"
                        >
                          <span className="tabular-nums z-10 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#D97706] text-[11px] font-bold text-white">
                            {idx + 1}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setFocusCoords({ lat: stop.lat, lng: stop.lng })
                            }
                            className="flex min-w-0 flex-1 flex-col rounded-xl border border-[#ECE9E1] bg-[#FBFBF9] px-3 py-2 text-left transition hover:border-[#D97706]/50 hover:bg-white dark:border-[#232B2B] dark:bg-[#111616] dark:hover:bg-[#1A2121]"
                          >
                            <span className="truncate text-xs font-semibold text-[#18181B] dark:text-white">
                              {stop.label}
                            </span>
                            <span className="tabular-nums truncate text-[11px] text-[#71717A] dark:text-zinc-400">
                              {stop.lat.toFixed(4)}, {stop.lng.toFixed(4)}
                            </span>
                          </button>
                          <button
                            type="button"
                            aria-label={`Remove ${stop.label}`}
                            onClick={() => removeVisitedStop(stop.id)}
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#71717A] transition hover:bg-[#FFF1EB] hover:text-[#C2410C] dark:hover:bg-[#2E160B] dark:hover:text-orange-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </li>
                      ))}
                    </ol>

                    <div className="flex items-center justify-between pt-1">
                      <button
                        type="button"
                        onClick={startAddingStop}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F766E] hover:underline dark:text-teal-400"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Add another stop</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => clearVisitedStops(selectedDay)}
                        className="text-xs font-medium text-[#71717A] hover:text-[#C2410C] dark:text-zinc-400 dark:hover:text-orange-400"
                      >
                        Clear day
                      </button>
                    </div>
                  </div>
                )}

                {/* Nearby Found Matches Along Route */}
                {routeSuggestions.length > 0 && (
                  <div className="mt-5 border-t border-[#ECE9E1] pt-4 dark:border-[#232B2B]">
                    <div className="mb-2.5 flex items-center justify-between">
                      <h3 className="text-xs font-bold text-[#18181B] dark:text-white">
                        Found along your route
                      </h3>
                      <span className="tabular-nums text-xs font-semibold text-[#0F766E] dark:text-teal-400">
                        {routeSuggestions.length}
                      </span>
                    </div>
                    <div className="space-y-2">
                      {routeSuggestions.map((s) => (
                        <Link
                          key={s.report.id}
                          to={`/cases/${encodeURIComponent(s.report.id)}`}
                          className="flex items-center justify-between gap-2.5 rounded-xl border border-[#0F766E]/25 bg-[#F2FAF8] p-2.5 text-xs transition hover:bg-[#E6F4F1] dark:border-teal-900/60 dark:bg-[#0B2220] dark:hover:bg-[#0B2E2B]"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-[#18181B] dark:text-white">
                              {s.report.title}
                            </p>
                            <p className="tabular-nums truncate text-[11px] text-[#0F766E] dark:text-teal-300">
                              {formatDistance(s.distanceMeters)} from{" "}
                              {s.stopLabel}
                            </p>
                          </div>
                          <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#0F766E] dark:text-teal-400" />
                        </Link>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}
