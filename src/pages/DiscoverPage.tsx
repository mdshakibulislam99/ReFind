import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Backpack,
  BookOpen,
  Camera,
  ChevronDown,
  Coffee,
  Droplets,
  Dumbbell,
  Gem,
  Glasses,
  HeartPulse,
  IdCard,
  KeyRound,
  LayoutGrid,
  Loader2,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  Package,
  PawPrint,
  Search,
  Shirt,
  SlidersHorizontal,
  Smartphone,
  Umbrella,
  Wallet,
  Watch,
  X,
} from "lucide-react";
import { FitImage } from "@/components/FitImage";
import {
  InteractiveMap,
  type MapPin as CanvasPin,
} from "@/components/InteractiveMap";
import { ItemCard } from "@/components/ItemCard";
import { ModalFrame } from "@/components/ModalFrame";
import { useToast } from "@/components/ToastProvider";
import { useRefind } from "@/context/RefindContext";
import {
  DEFAULT_CENTER,
  formatDistance,
  formatRelativeTime,
  formatReportLocation,
  geoDistanceMeters,
  reportOverlapsArea,
} from "@/lib/geo";
import {
  compressImageFile,
  getPhotoSrc,
  serializePendingMatchPhoto,
} from "@/lib/matching";
import {
  ITEM_CATEGORIES,
  PENDING_MATCH_PHOTO_STORAGE_KEY,
  type ItemCategory,
} from "@/types/refind";

type StatusFilter = "all" | "found" | "lost" | "reunited";
type SortOrder = "recent" | "nearest" | "newest" | "oldest" | "title";
type ViewMode = "grid" | "split";

const AREA_RADIUS_PRESETS = [300, 500, 1000, 2000, 5000, 15000] as const;

function formatRadiusLabel(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)} m`;
  const km = meters / 1000;
  return Number.isInteger(km) ? `${km} km` : `${km.toFixed(1)} km`;
}

function categoryIcon(id: ItemCategory | "all") {
  switch (id) {
    case "documents":
      return IdCard;
    case "electronics":
      return Smartphone;
    case "wallets":
      return Wallet;
    case "bags":
      return Backpack;
    case "keysAndIds":
      return KeyRound;
    case "eyewear":
      return Glasses;
    case "clothing":
      return Shirt;
    case "jewelry":
      return Gem;
    case "drinkware":
      return Coffee;
    case "umbrellas":
      return Umbrella;
    case "books":
      return BookOpen;
    case "sports":
      return Dumbbell;
    case "pets":
      return PawPrint;
    case "medical":
      return HeartPulse;
    case "accessories":
      return Watch;
    case "all":
    default:
      return LayoutGrid;
  }
}

export function DiscoverPage() {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const {
    reports,
    loading,
    loadingMore,
    hasMoreReports,
    cloudError,
    refreshData,
    loadMoreReports,
    userLocation,
    locationStatus,
    refreshUserLocation,
    rememberUserLocation,
    openReportModal,
  } = useRefind();

  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [categoryFilter, setCategoryFilter] = useState<ItemCategory | "all">(
    "all",
  );
  const [sortOrder, setSortOrder] = useState<SortOrder>("recent");
  const [viewMode, setViewMode] = useState<ViewMode>("grid");
  const [selectedPinReportId, setSelectedPinReportId] = useState<string | null>(
    null,
  );

  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  const [moreCategoriesOpen, setMoreCategoriesOpen] = useState(false);
  const [areaModalOpen, setAreaModalOpen] = useState(false);
  const [areaCenter, setAreaCenter] = useState<{
    lat: number;
    lng: number;
    label: string;
  } | null>(null);
  const [areaRadiusMeters, setAreaRadiusMeters] = useState(1000);
  const [draftPoint, setDraftPoint] = useState<{
    lat: number;
    lng: number;
    label: string;
  } | null>(null);
  const [draftRadiusMeters, setDraftRadiusMeters] = useState(1000);
  const [enablingLocation, setEnablingLocation] = useState(false);
  const draftPickedManuallyRef = useRef(false);

  useEffect(() => {
    if (!areaModalOpen || draftPickedManuallyRef.current || !userLocation) {
      return;
    }
    setDraftPoint({
      lat: userLocation.lat,
      lng: userLocation.lng,
      label: userLocation.label,
    });
  }, [areaModalOpen, userLocation]);

  const activeCategory = useMemo(
    () =>
      categoryFilter === "all"
        ? null
        : (ITEM_CATEGORIES.find((c) => c.id === categoryFilter) ?? null),
    [categoryFilter],
  );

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
      if (areaCenter && !reportOverlapsArea(r, areaCenter, areaRadiusMeters)) return false;
      if (q) {
        const hay =
          `${r.caseCode} ${r.title} ${r.brand} ${r.colorName} ${r.description} ${r.locationNote}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (sortOrder === "nearest" && areaCenter) {
      return [...list].sort(
        (a, b) =>
          geoDistanceMeters(a.lat, a.lng, areaCenter.lat, areaCenter.lng) -
          geoDistanceMeters(b.lat, b.lng, areaCenter.lat, areaCenter.lng),
      );
    }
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
  }, [
    areaCenter,
    areaRadiusMeters,
    categoryFilter,
    query,
    reports,
    sortOrder,
    statusFilter,
  ]);

  const areaPickerPins = useMemo<CanvasPin[]>(
    () =>
      reports
        .filter((r) => (!r.flagged || r.isMine) && Number.isFinite(r.lat) && Number.isFinite(r.lng))
        .map((r) => ({
          id: r.id,
          lat: r.lat,
          lng: r.lng,
          label: `${r.title} · ${formatReportLocation(r)}`,
          variant: r.status === "reunited" ? "reunited" : r.type,
        })),
    [reports],
  );

  const draftAreaMatchCount = useMemo(() => {
    const pt = draftPoint ?? areaCenter ?? userLocation ?? DEFAULT_CENTER;
    return reports.filter((r) => {
      if (r.flagged && !r.isMine) return false;
      return reportOverlapsArea(r, pt, draftRadiusMeters);
    }).length;
  }, [areaCenter, draftPoint, draftRadiusMeters, reports, userLocation]);

  const mapPins = useMemo<CanvasPin[]>(
    () =>
      filteredReports.map((r) => ({
        id: r.id,
        lat: r.lat,
        lng: r.lng,
        label: `${r.type.toUpperCase()}: ${r.title}`,
        variant:
          r.id === selectedPinReportId
            ? "selected"
            : r.status === "reunited"
              ? "reunited"
              : r.type,
      })),
    [filteredReports, selectedPinReportId],
  );

  const activeSplitReport = useMemo(() => {
    if (selectedPinReportId) {
      const found = filteredReports.find((r) => r.id === selectedPinReportId);
      if (found) return found;
    }
    return filteredReports[0] ?? null;
  }, [filteredReports, selectedPinReportId]);

  async function handleQuickPhotoFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadingPhoto(true);
    try {
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve());
      });
      const { dataUrl } = await compressImageFile(file);
      const ext = file.name.split(".").pop()?.toUpperCase() || "JPG";
      const pendingPhoto = {
        dataUrl,
        name: file.name,
        format: ext,
        sizeBytes: file.size,
      };
      if (typeof window !== "undefined") {
        try {
          window.sessionStorage.setItem(
            PENDING_MATCH_PHOTO_STORAGE_KEY,
            serializePendingMatchPhoto(pendingPhoto),
          );
        } catch {
          // Ignore sessionStorage quota errors; router state still carries the photo
        }
      }
      navigate("/match", { state: { pendingPhoto } });
    } catch {
      showToast("Could not read that photo. Try JPEG, PNG, or WebP.", "error");
    } finally {
      setUploadingPhoto(false);
    }
  }

  function handleHeroSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    const section = document.getElementById("recent-reports");
    if (section) {
      section.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  return (
    <div>
      <section className="relative overflow-hidden bg-white dark:bg-[#151A1A]">
        {/* Layer 1: Desktop/tablet right-anchored background visual */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 hidden overflow-hidden sm:block"
        >
          <img
            src="/assets/aistudio/image_a4b7e78c.png"
            alt=""
            referrerPolicy="no-referrer"
            className="ml-auto h-full w-[66%] object-contain object-right lg:w-[58%] lg:object-cover lg:object-center dark:opacity-80 dark:brightness-90"
          />
        </div>

        {/* Layer 2: Desktop/tablet directional canvas fade scrims */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 hidden sm:block bg-[linear-gradient(90deg,#ffffff_0%,#ffffff_37%,rgba(255,255,255,0.9)_48%,rgba(255,255,255,0.18)_62%,rgba(255,255,255,0)_74%)] dark:bg-[linear-gradient(90deg,#151a1a_0%,#151a1a_37%,rgba(21,26,26,0.92)_48%,rgba(21,26,26,0.45)_64%,rgba(21,26,26,0.18)_100%)]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 hidden h-6 bg-gradient-to-b from-white/70 to-transparent sm:block dark:from-[#151A1A]/70"
        />

        {/* Layer 3: Foreground copy, mobile side-by-side handover illustration & search */}
        <div className="relative z-10 mx-auto max-w-7xl px-4 pt-3 pb-3.5 sm:px-6 sm:pt-11 sm:pb-12 lg:pt-14 lg:pb-16">
          <div className="sm:max-w-xl">
            <div className="flex items-center justify-between sm:block">
              <div className="relative z-10 w-[46%] shrink-0 sm:w-auto">
                <h1 className="text-[19px] font-bold leading-[1.12] tracking-tight text-[#18181B] min-[390px]:text-[21px] sm:text-balance sm:text-4xl sm:leading-[1.12] lg:text-[44px] dark:text-white">
                  Lost something
                  <br className="sm:hidden" /> nearby?
                  <span className="hidden sm:inline">
                    <br />
                    Let&apos;s help bring it{" "}
                    <span className="relative inline-block whitespace-nowrap">
                      back
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 110 14"
                        fill="none"
                        preserveAspectRatio="none"
                        className="pointer-events-none absolute -bottom-1.5 left-0 h-3 w-full text-[#10B981] dark:text-teal-400"
                      >
                        <path
                          d="M2 10.5C32 4.5 74 2.5 108 7.5"
                          stroke="currentColor"
                          strokeWidth="4.2"
                          strokeLinecap="round"
                        />
                      </svg>
                    </span>
                    .
                  </span>
                </h1>

                {/* Mobile clean subtitle matching reference mockup */}
                <p className="mt-1.5 whitespace-nowrap text-[11.5px] font-medium leading-[1.3] text-[#52525B] min-[390px]:text-[12.5px] sm:hidden dark:text-zinc-300">
                  Let&apos;s help bring it{" "}
                  <span className="relative inline-block font-semibold text-[#18181B] dark:text-white">
                    back
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 110 14"
                      fill="none"
                      preserveAspectRatio="none"
                      className="pointer-events-none absolute -bottom-1 left-0 h-1.5 w-full text-[#10B981] dark:text-teal-400"
                    >
                      <path
                        d="M2 10.5C32 4.5 74 2.5 108 7.5"
                        stroke="currentColor"
                        strokeWidth="4.5"
                        strokeLinecap="round"
                      />
                    </svg>
                  </span>
                  .
                </p>

                {/* Desktop/tablet description */}
                <p className="mt-4 hidden max-w-lg text-[15px] leading-relaxed text-[#52525B] sm:block dark:text-zinc-300">
                  Search nearby community reports, filter by transit route, or
                  upload a photo for AI matching.
                </p>
              </div>

              {/* Mobile side-by-side full uncropped handover visual with organic curved frame */}
              <div
                aria-hidden="true"
                className="pointer-events-none relative -mr-2 -ml-3 min-w-0 flex-1 sm:hidden"
              >
                <svg
                  width="0"
                  height="0"
                  className="pointer-events-none absolute h-0 w-0 overflow-hidden"
                >
                  <defs>
                    <clipPath
                      id="refind-mobile-hero-curve"
                      clipPathUnits="objectBoundingBox"
                    >
                      <path d="M 0.03,0.58 C 0.03,0.20 0.14,0.02 0.29,0.02 C 0.38,0.02 0.44,0.11 0.54,0.10 C 0.66,0.09 0.80,0.05 0.90,0.16 C 0.97,0.27 0.97,0.62 0.92,0.82 C 0.86,0.93 0.62,0.94 0.38,0.94 C 0.18,0.94 0.03,0.86 0.03,0.58 Z" />
                    </clipPath>
                  </defs>
                </svg>
                <div className="drop-shadow-[0_6px_16px_rgba(16,185,129,0.10)] dark:drop-shadow-[0_6px_16px_rgba(0,0,0,0.35)]">
                  <img
                    src="/assets/aistudio/image_a4b7e78c.png"
                    alt=""
                    referrerPolicy="no-referrer"
                    className="h-auto w-full object-contain [clip-path:url(#refind-mobile-hero-curve)] [mask-image:linear-gradient(90deg,transparent_0%,black_7%,black_100%)] dark:opacity-85 dark:brightness-90"
                  />
                </div>
              </div>
            </div>

            <form
              onSubmit={handleHeroSearchSubmit}
              className="mt-2.5 flex items-stretch gap-2 sm:mt-5"
            >
              <div className="flex h-10 min-w-0 flex-1 items-center rounded-xl border border-[#E4E1D8] bg-white px-3 shadow-[0_4px_16px_-4px_rgba(24,24,27,0.08)] transition focus-within:border-[#0F766E] focus-within:ring-2 focus-within:ring-[#0F766E]/15 sm:h-12 sm:px-3.5 dark:border-[#272F2F] dark:bg-[#151A1A] dark:focus-within:border-teal-500">
                <Search className="mr-2 h-4 w-4 shrink-0 text-[#71717A] sm:mr-2.5" />
                <input
                  type="search"
                  enterKeyHint="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search item, color, or stop..."
                  className="min-w-0 flex-1 bg-transparent text-[13px] text-[#18181B] placeholder:text-[#71717A] focus:outline-none sm:text-sm dark:text-zinc-100 dark:placeholder:text-zinc-500"
                />
                {query && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => setQuery("")}
                    className="mr-1 rounded-md p-1 text-[#71717A] hover:bg-[#F4F2EC] hover:text-[#18181B] dark:hover:bg-[#1D2424] dark:hover:text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
                <label
                  title="Upload photo to run AI Match"
                  aria-busy={uploadingPhoto}
                  className={`cursor-pointer rounded-lg p-1.5 transition ${
                    uploadingPhoto
                      ? "bg-[#E6F4F1] text-[#0F766E] dark:bg-[#0B2E2B] dark:text-teal-400"
                      : "text-[#52525B] hover:bg-[#F4F2EC] hover:text-[#18181B] dark:text-zinc-400 dark:hover:bg-[#1D2424] dark:hover:text-white"
                  }`}
                >
                  {uploadingPhoto ? (
                    <Loader2 className="h-[18px] w-[18px] animate-spin text-[#0F766E] dark:text-teal-400" />
                  ) : (
                    <Camera className="h-[18px] w-[18px]" />
                  )}
                  <input
                    type="file"
                    accept="image/*"
                    disabled={uploadingPhoto}
                    onChange={(e) => void handleQuickPhotoFile(e)}
                    className="hidden"
                  />
                </label>
              </div>

              <button
                type="submit"
                className="inline-flex h-10 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-[#0F766E] px-3.5 text-sm font-semibold text-white shadow-xs transition hover:bg-[#0D5E57] sm:h-12 sm:px-5 dark:bg-teal-600 dark:hover:bg-teal-500"
              >
                <Search className="h-4 w-4 shrink-0" />
                <span className="hidden sm:inline">Search</span>
              </button>
            </form>

            {uploadingPhoto && (
              <div
                role="status"
                aria-live="polite"
                className="mt-2.5 flex items-center gap-2.5 rounded-xl border border-[#0F766E]/25 bg-[#E6F4F1] px-3.5 py-2 text-xs font-medium text-[#0F766E] dark:border-teal-800/60 dark:bg-[#0B2E2B] dark:text-teal-300"
              >
                <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                <span>Uploading and preparing photo for AI Match...</span>
              </div>
            )}
          </div>
        </div>

        {/* Layer 4: Curved bottom wave transitioning into Recent Reports */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 z-10 overflow-hidden leading-none"
        >
          <svg
            viewBox="0 0 1440 48"
            fill="none"
            preserveAspectRatio="none"
            className="block h-3 w-full sm:h-7 lg:h-9"
          >
            <path
              d="M0 18C260 44 560 48 860 32C1100 19 1290 6 1440 16V48H0V18Z"
              className="fill-white dark:fill-[#151A1A]"
            />
          </svg>
        </div>
      </section>

      <section
        id="recent-reports"
        className="bg-white pt-1.5 pb-6 sm:pt-4 sm:pb-9 dark:bg-[#151A1A]"
      >
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          {/* Section heading + desktop view toggle */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-baseline gap-2.5">
              <h2 className="text-lg font-bold tracking-tight text-[#18181B] sm:text-2xl dark:text-white">
                Recent Reports Nearby
              </h2>
              <span className="tabular-nums text-xs font-medium text-[#71717A] dark:text-zinc-400">
                {filteredReports.length}{" "}
                {filteredReports.length === 1 ? "case" : "cases"}
              </span>
            </div>

            <div className="hidden items-center rounded-xl border border-[#E4E1D8] bg-[#F5F4F0] p-1 lg:inline-flex dark:border-[#272F2F] dark:bg-[#0E1111]">
              <button
                type="button"
                onClick={() => setViewMode("grid")}
                title="Grid view"
                aria-label="Grid view"
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  viewMode === "grid"
                    ? "bg-white text-[#18181B] shadow-2xs dark:bg-[#1D2424] dark:text-white"
                    : "text-[#71717A] hover:text-[#18181B] dark:text-zinc-400 dark:hover:text-white"
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5 shrink-0" />
                <span>Grid</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode("split")}
                title="Split map view"
                aria-label="Split map view"
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  viewMode === "split"
                    ? "bg-white text-[#18181B] shadow-2xs dark:bg-[#1D2424] dark:text-white"
                    : "text-[#71717A] hover:text-[#18181B] dark:text-zinc-400 dark:hover:text-white"
                }`}
              >
                <MapIcon className="h-3.5 w-3.5 shrink-0" />
                <span>Map View</span>
              </button>
            </div>
          </div>

          {/* Primary filters: status bar + 3-option row (Location, Category, Recent) */}
          <div className="mt-2.5 flex flex-col gap-2.5 border-b border-[#E4E1D8] pb-3 md:mt-4 md:flex-row md:items-center md:justify-between md:pb-4 dark:border-[#272F2F]">
            <div
              role="tablist"
              aria-label="Filter by status"
              className="grid w-full grid-cols-4 rounded-xl border border-[#E4E1D8] bg-[#F5F4F0] p-1 md:inline-flex md:w-auto dark:border-[#272F2F] dark:bg-[#0E1111]"
            >
              {(
                [
                  { id: "all", label: "All" },
                  { id: "found", label: "Found" },
                  { id: "lost", label: "Lost" },
                  { id: "reunited", label: "Reunited" },
                ] as const
              ).map((tab) => {
                const active = statusFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setStatusFilter(tab.id)}
                    className={`flex h-7 items-center justify-center whitespace-nowrap rounded-lg px-2 text-xs font-semibold transition sm:h-8 md:px-3.5 ${
                      active
                        ? "bg-[#0F766E] text-white shadow-2xs dark:bg-teal-600 dark:text-white"
                        : "text-[#52525B] hover:text-[#18181B] dark:text-zinc-400 dark:hover:text-white"
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-3 gap-2 md:flex md:items-center">
              {/* Location */}
              <button
                type="button"
                onClick={() => {
                  draftPickedManuallyRef.current = Boolean(areaCenter);
                  const initialCenter =
                    areaCenter ??
                    (userLocation
                      ? {
                          lat: userLocation.lat,
                          lng: userLocation.lng,
                          label: userLocation.label,
                        }
                      : reports[0]
                        ? {
                            lat: reports[0].lat,
                            lng: reports[0].lng,
                            label: formatReportLocation(reports[0]),
                          }
                        : {
                            ...DEFAULT_CENTER,
                            label: "City Center",
                          });
                  setDraftPoint(initialCenter);
                  setDraftRadiusMeters(areaRadiusMeters);
                  setAreaModalOpen(true);
                  if (!userLocation) {
                    void refreshUserLocation({ interactive: false });
                  }
                }}
                aria-pressed={Boolean(areaCenter)}
                className={`inline-flex h-10 min-w-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border px-2.5 text-xs transition sm:h-9 sm:px-3.5 ${
                  areaCenter
                    ? "border-[#0F766E]/45 bg-[#E6F4F1] font-semibold text-[#0F766E] dark:border-teal-700 dark:bg-[#0B2E2B] dark:text-teal-300"
                    : "border-[#E4E1D8] bg-white font-medium text-[#52525B] hover:border-[#D8D4C8] hover:bg-[#F8F7F4] hover:text-[#18181B] dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-zinc-300 dark:hover:bg-[#1D2424] dark:hover:text-white"
                }`}
              >
                <MapPin className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">
                  {areaCenter
                    ? formatRadiusLabel(areaRadiusMeters)
                    : "Location"}
                </span>
              </button>

              {/* Category */}
              {(() => {
                const ActiveCatIcon = activeCategory
                  ? categoryIcon(activeCategory.id)
                  : LayoutGrid;
                return (
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    aria-expanded={moreCategoriesOpen}
                    aria-pressed={Boolean(activeCategory)}
                    onClick={() => setMoreCategoriesOpen(true)}
                    className={`inline-flex h-10 min-w-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border px-2.5 text-xs transition sm:h-9 sm:px-3.5 ${
                      activeCategory
                        ? "border-[#0F766E]/45 bg-[#E6F4F1] font-semibold text-[#0F766E] dark:border-teal-700 dark:bg-[#0B2E2B] dark:text-teal-300"
                        : "border-[#E4E1D8] bg-white font-medium text-[#52525B] hover:border-[#D8D4C8] hover:bg-[#F8F7F4] hover:text-[#18181B] dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-zinc-300 dark:hover:bg-[#1D2424] dark:hover:text-white"
                    }`}
                  >
                    <ActiveCatIcon className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate sm:hidden">
                      {activeCategory ? activeCategory.shortLabel : "Category"}
                    </span>
                    <span className="hidden truncate sm:inline">
                      {activeCategory ? activeCategory.label : "Category"}
                    </span>
                  </button>
                );
              })()}

              {/* Recent / Sort */}
              <div className="relative flex h-10 min-w-0 items-center justify-center rounded-xl border border-[#E4E1D8] bg-white text-xs text-[#52525B] transition hover:border-[#D8D4C8] hover:bg-[#F8F7F4] sm:h-9 dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-zinc-300 dark:hover:bg-[#1D2424]">
                <SlidersHorizontal className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 shrink-0 text-[#52525B] sm:left-3 dark:text-zinc-400" />
                <select
                  aria-label="Sort reports"
                  value={sortOrder}
                  onChange={(e) => setSortOrder(e.target.value as SortOrder)}
                  className="h-full w-full min-w-0 cursor-pointer appearance-none bg-transparent pl-7 pr-6 text-center text-xs font-medium text-[#18181B] outline-none sm:pl-8 sm:pr-7 dark:text-zinc-200"
                >
                  <option value="recent">Recent</option>
                  {areaCenter && <option value="nearest">Nearest</option>}
                  <option value="newest">Newest</option>
                  <option value="oldest">Oldest</option>
                  <option value="title">Title A–Z</option>
                </select>
                <ChevronDown className="pointer-events-none absolute right-2 h-3.5 w-3.5 shrink-0 text-[#71717A] sm:right-2.5" />
              </div>
            </div>
          </div>

          {(areaCenter || activeCategory) && (
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#0F766E]/25 bg-[#F2FAF8] px-3.5 py-2 text-xs text-[#0F766E] dark:border-teal-800/60 dark:bg-[#0B2220] dark:text-teal-300">
              <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                {areaCenter && (
                  <span className="inline-flex min-w-0 items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">
                      Within{" "}
                      <strong className="tabular-nums">
                        {formatRadiusLabel(areaRadiusMeters)}
                      </strong>{" "}
                      of <strong>{areaCenter.label}</strong>
                    </span>
                  </span>
                )}
                {areaCenter && activeCategory && (
                  <span aria-hidden="true" className="opacity-45">
                    ·
                  </span>
                )}
                {activeCategory && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="font-semibold">
                      {activeCategory.label}
                    </span>
                  </span>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-3">
                {areaCenter && (
                  <button
                    type="button"
                    onClick={() => {
                      setDraftPoint(areaCenter);
                      setDraftRadiusMeters(areaRadiusMeters);
                      setAreaModalOpen(true);
                    }}
                    className="font-semibold underline-offset-2 hover:underline"
                  >
                    Adjust
                  </button>
                )}
                {activeCategory && (
                  <button
                    type="button"
                    onClick={() => setMoreCategoriesOpen(true)}
                    className="font-semibold underline-offset-2 hover:underline"
                  >
                    Change
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setAreaCenter(null);
                    setCategoryFilter("all");
                    if (sortOrder === "nearest") setSortOrder("recent");
                  }}
                  className="font-semibold text-[#52525B] hover:text-[#18181B] dark:text-zinc-300 dark:hover:text-white"
                >
                  Clear
                </button>
              </div>
            </div>
          )}

          {!loading && cloudError && (
            <div role="alert" className="mt-4 flex items-center justify-between gap-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
              <span>{cloudError}</span>
              <button
                type="button"
                onClick={() => void refreshData()}
                className="shrink-0 font-semibold underline underline-offset-2"
              >
                Retry
              </button>
            </div>
          )}
          {loading ? (
            <div className="flex flex-col items-center justify-center gap-3 py-20 text-[#71717A]">
              <Loader2 className="h-7 w-7 animate-spin text-[#0F766E]" />
              <p className="text-sm">Loading community reports...</p>
            </div>
          ) : cloudError && filteredReports.length === 0 ? null : filteredReports.length === 0 ? (
            <div className="mt-6 rounded-2xl border border-dashed border-[#E4E1D8] bg-[#F8F7F4] px-6 py-16 text-center dark:border-[#272F2F] dark:bg-[#0E1111]">
              <Droplets className="mx-auto h-8 w-8 text-[#71717A]" />
              <p className="mt-3 text-base font-bold text-[#18181B] dark:text-white">
                No matching items found
              </p>
              <p className="mt-1 text-sm text-[#52525B] dark:text-zinc-400">
                Try clearing some filters or post a report so neighbors can keep an eye out.
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setStatusFilter("all");
                    setCategoryFilter("all");
                    setAreaCenter(null);
                  }}
                  className="rounded-lg border border-[#E4E1D8] bg-white px-4 py-2 text-xs font-semibold text-[#18181B] hover:bg-[#F8F7F4] dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-zinc-200"
                >
                  Reset filters
                </button>
                <button
                  type="button"
                  onClick={() =>
                    openReportModal(statusFilter === "found" ? "found" : "lost")
                  }
                  className="rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0D5E57]"
                >
                  Report Lost / Found
                </button>
                {hasMoreReports && (
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() => void loadMoreReports()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#0F766E]/30 bg-white px-4 py-2 text-xs font-semibold text-[#0F766E] hover:bg-[#F2FAF8] disabled:opacity-60 dark:border-teal-700/60 dark:bg-[#151A1A] dark:text-teal-300 dark:hover:bg-[#0B2220]"
                  >
                    {loadingMore && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    )}
                    {loadingMore ? "Loading more..." : "Load more reports"}
                  </button>
                )}
              </div>
            </div>
          ) : viewMode === "split" ? (
            <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="grid grid-cols-1 content-start gap-3 sm:grid-cols-2 lg:col-span-7">
                {filteredReports.map((report) => (
                  <ItemCard
                    key={report.id}
                    report={report}
                    variant="compact"
                    active={activeSplitReport?.id === report.id}
                    onSelect={(r) => setSelectedPinReportId(r.id)}
                  />
                ))}
                {hasMoreReports && (
                  <div className="col-span-full flex justify-center pt-2">
                    <button
                      type="button"
                      disabled={loadingMore}
                      onClick={() => void loadMoreReports()}
                      className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-[#E4E1D8] bg-white px-5 py-2.5 text-sm font-semibold text-[#18181B] shadow-2xs transition hover:border-[#0F766E]/40 hover:bg-[#F8F7F4] active:scale-[0.99] disabled:opacity-60 dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-zinc-100 dark:hover:border-teal-700 dark:hover:bg-[#1D2424]"
                    >
                      {loadingMore && (
                        <Loader2 className="h-4 w-4 animate-spin text-[#0F766E] dark:text-teal-400" />
                      )}
                      {loadingMore ? "Loading more..." : "Load more reports"}
                    </button>
                  </div>
                )}
              </div>

              <div className="lg:col-span-5">
                <div className="sticky top-20 space-y-3">
                  <div className="relative overflow-hidden rounded-2xl border border-[#E4E1D8] bg-white p-2 dark:border-[#272F2F] dark:bg-[#151A1A]">
                    <InteractiveMap
                      center={
                        activeSplitReport
                          ? {
                              lat: activeSplitReport.lat,
                              lng: activeSplitReport.lng,
                            }
                          : areaCenter ?? userLocation ?? DEFAULT_CENTER
                      }
                      zoom={14}
                      pins={mapPins}
                      selectedPoint={areaCenter}
                      radiusMeters={areaCenter ? areaRadiusMeters : undefined}
                      heightClassName="h-[520px]"
                      onPinClick={(id) => setSelectedPinReportId(id)}
                    />
                    {activeSplitReport && (
                      <div className="mt-2 flex items-center justify-between gap-3 rounded-xl border border-[#E4E1D8] bg-[#F8F7F4] p-3 dark:border-[#272F2F] dark:bg-[#0E1111]">
                        <div className="flex min-w-0 items-center gap-3">
                          <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-[#EFEDE8] dark:bg-[#1D2424]">
                            {getPhotoSrc(activeSplitReport.photos[0]) ? (
                              <FitImage
                                src={getPhotoSrc(activeSplitReport.photos[0])!}
                                alt={activeSplitReport.title}
                                backdrop="neutral"
                              />
                            ) : (
                              <Package className="m-auto h-full w-5 text-[#71717A]" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-xs font-bold text-[#18181B] dark:text-white">
                              {activeSplitReport.title}
                            </p>
                            <p className="truncate text-[11px] text-[#71717A] dark:text-zinc-400">
                              {formatReportLocation(activeSplitReport)} ·{" "}
                              {formatRelativeTime(activeSplitReport.occurredAt)}
                            </p>
                          </div>
                        </div>
                        <Link
                          to={`/cases/${encodeURIComponent(activeSplitReport.id)}`}
                          className="shrink-0 rounded-lg bg-[#0F766E] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0D5E57]"
                        >
                          {activeSplitReport.type === "found"
                            ? "Verify"
                            : "View"}
                        </Link>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <>
              <div className="mt-3.5 grid grid-cols-1 gap-3.5 sm:mt-6 sm:grid-cols-2 sm:gap-5 lg:grid-cols-4">
                {filteredReports.map((report) => (
                  <ItemCard key={report.id} report={report} />
                ))}
              </div>
              {hasMoreReports && (
                <div className="mt-6 flex justify-center">
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() => void loadMoreReports()}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#E4E1D8] bg-white px-6 py-2.5 text-sm font-semibold text-[#18181B] shadow-2xs transition hover:border-[#0F766E]/40 hover:bg-[#F8F7F4] active:scale-[0.99] disabled:opacity-60 dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-zinc-100 dark:hover:border-teal-700 dark:hover:bg-[#1D2424]"
                  >
                    {loadingMore && (
                      <Loader2 className="h-4 w-4 animate-spin text-[#0F766E] dark:text-teal-400" />
                    )}
                    {loadingMore ? "Loading more..." : "Load more reports"}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </section>

      <ModalFrame
        open={areaModalOpen}
        onClose={() => setAreaModalOpen(false)}
        ariaLabel="Filter by area and radius"
        maxWidthClassName="max-w-xl"
      >
        <div className="p-5">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-[#18181B] dark:text-white">
                Filter by area &amp; radius
              </h2>
              <p className="text-xs text-[#71717A] dark:text-zinc-400">
                Search for a place, tap GPS, or click on the map.
              </p>
            </div>
            <button
              type="button"
              aria-label="Close area filter"
              onClick={() => setAreaModalOpen(false)}
              className="rounded-lg p-1 text-[#71717A] hover:bg-[#F8F7F4] dark:hover:bg-[#1D2424]"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {!userLocation &&
            (locationStatus === "denied" ||
              locationStatus === "unavailable") && (
              <div className="mb-3 flex items-center justify-between gap-2.5 rounded-xl border border-[#0F766E]/25 bg-[#F2FAF8] px-3 py-2 text-xs text-[#0F766E] dark:border-teal-800/60 dark:bg-[#0B2220] dark:text-teal-300">
                <span className="min-w-0 leading-snug">
                  Location access is off — enable it to center near you, or pick
                  a spot on the map.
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
                      draftPickedManuallyRef.current = false;
                      setDraftPoint({
                        lat: loc.lat,
                        lng: loc.lng,
                        label: loc.label,
                      });
                      showToast(`Centered on ${loc.label}`, "success");
                    } else {
                      showToast(
                        "Location permission blocked — search or tap the map to pick an area",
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
            center={draftPoint ?? userLocation ?? DEFAULT_CENTER}
            zoom={14}
            pins={areaPickerPins}
            selectedPoint={draftPoint}
            radiusMeters={draftRadiusMeters}
            heightClassName="h-72"
            onMapClick={(pt) => {
              draftPickedManuallyRef.current = true;
              setDraftPoint(pt);
              if (!userLocation) {
                rememberUserLocation(pt, "picked");
              }
            }}
            onPinClick={(reportId) => {
              const found = reports.find((r) => r.id === reportId);
              if (found) {
                draftPickedManuallyRef.current = true;
                setDraftPoint({
                  lat: found.lat,
                  lng: found.lng,
                  label: formatReportLocation(found),
                });
              }
            }}
          />

          <div className="mt-3 flex items-center justify-between gap-2 rounded-xl bg-[#F8F7F4] px-3 py-2 text-xs dark:bg-[#0E1111]">
            <div className="flex min-w-0 items-center gap-1.5 text-[#52525B] dark:text-zinc-300">
              <MapPin className="h-3.5 w-3.5 shrink-0 text-[#0F766E] dark:text-teal-400" />
              <span className="truncate font-medium">
                {draftPoint
                  ? draftPoint.label || "Finding location name..."
                  : "Tap anywhere on the map"}
              </span>
            </div>
            <span className="tabular-nums shrink-0 font-semibold text-[#0F766E] dark:text-teal-400">
              {draftAreaMatchCount}{" "}
              {draftAreaMatchCount === 1 ? "report" : "reports"} in range
            </span>
          </div>

          <p className="mt-2 text-xs text-[#71717A] dark:text-zinc-400">
            Approximate pins are included when their area overlaps your search circle.
          </p>
          <div className="mt-4 space-y-2.5">
            <div className="flex items-center justify-between text-xs font-medium text-[#52525B] dark:text-zinc-300">
              <span>Search radius</span>
              <span className="tabular-nums font-semibold text-[#18181B] dark:text-white">
                {formatRadiusLabel(draftRadiusMeters)}
              </span>
            </div>

            <div className="grid grid-cols-6 gap-1.5">
              {AREA_RADIUS_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setDraftRadiusMeters(preset)}
                  className={`rounded-lg border py-1.5 text-[11px] font-semibold transition ${
                    draftRadiusMeters === preset
                      ? "border-[#0F766E] bg-[#E6F4F1] text-[#0F766E] dark:border-teal-600 dark:bg-[#0B2E2B] dark:text-teal-300"
                      : "border-[#E4E1D8] bg-white text-[#52525B] hover:bg-[#F8F7F4] dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-zinc-300"
                  }`}
                >
                  {formatRadiusLabel(preset)}
                </button>
              ))}
            </div>

            <input
              type="range"
              min={200}
              max={25000}
              step={100}
              value={draftRadiusMeters}
              onChange={(e) => setDraftRadiusMeters(Number(e.target.value))}
              className="w-full accent-[#0F766E]"
            />
          </div>

          <div className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setAreaCenter(null);
                if (sortOrder === "nearest") setSortOrder("recent");
                setAreaModalOpen(false);
              }}
              className="rounded-lg border border-[#E4E1D8] px-4 py-2 text-xs font-semibold text-[#18181B] hover:bg-[#F8F7F4] dark:border-[#272F2F] dark:text-zinc-200 dark:hover:bg-[#1D2424]"
            >
              Clear filter
            </button>
            <button
              type="button"
              onClick={() => {
                const target =
                  draftPoint ??
                  areaCenter ??
                  (userLocation
                    ? {
                        lat: userLocation.lat,
                        lng: userLocation.lng,
                        label: userLocation.label,
                      }
                    : {
                        ...DEFAULT_CENTER,
                        label: "City Center",
                      });
                setAreaCenter(target);
                setAreaRadiusMeters(draftRadiusMeters);
                setSortOrder("nearest");
                setAreaModalOpen(false);
                showToast(
                  `Filtered within ${formatDistance(draftRadiusMeters)} of ${target.label}`,
                  "success",
                );
              }}
              className="rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0D5E57]"
            >
              Apply area ({draftAreaMatchCount})
            </button>
          </div>
        </div>
      </ModalFrame>

      {/* Category Picker Popup (all item categories) */}
      <ModalFrame
        open={moreCategoriesOpen}
        onClose={() => setMoreCategoriesOpen(false)}
        ariaLabel="Filter by category"
        maxWidthClassName="max-w-md"
      >
        <div className="p-5 sm:p-6">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-[#18181B] dark:text-white">
                Categories
              </h3>
              <p className="mt-0.5 text-xs text-[#71717A] dark:text-zinc-400">
                Choose a category to filter nearby reports
              </p>
            </div>
            <button
              type="button"
              onClick={() => setMoreCategoriesOpen(false)}
              aria-label="Close categories"
              className="rounded-lg p-1 text-[#71717A] hover:bg-[#F8F7F4] dark:hover:bg-[#1D2424]"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2">
            <button
              type="button"
              aria-pressed={categoryFilter === "all"}
              onClick={() => {
                setCategoryFilter("all");
                setMoreCategoriesOpen(false);
              }}
              className={`flex min-h-[60px] flex-col items-center justify-center gap-1.5 rounded-xl border px-2 py-2.5 text-center text-[11px] transition ${
                categoryFilter === "all"
                  ? "border-[#0F766E]/45 bg-[#E6F4F1] font-semibold text-[#0F766E] dark:border-teal-700 dark:bg-[#0B2E2B] dark:text-teal-300"
                  : "border-[#ECE9E1] bg-[#FBFBF9] font-medium text-[#52525B] hover:border-[#D8D4C8] hover:bg-[#F5F4F0] hover:text-[#18181B] dark:border-[#232B2B] dark:bg-[#111616] dark:text-zinc-400 dark:hover:bg-[#1B2222] dark:hover:text-zinc-100"
              }`}
            >
              <LayoutGrid className="h-4.5 w-4.5 shrink-0" />
              <span className="max-w-full truncate">All</span>
            </button>

            {ITEM_CATEGORIES.map((cat) => {
              const Icon = categoryIcon(cat.id);
              const active = categoryFilter === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setCategoryFilter(cat.id);
                    setMoreCategoriesOpen(false);
                  }}
                  className={`flex min-h-[60px] flex-col items-center justify-center gap-1.5 rounded-xl border px-2 py-2.5 text-center text-[11px] transition ${
                    active
                      ? "border-[#0F766E]/45 bg-[#E6F4F1] font-semibold text-[#0F766E] dark:border-teal-700 dark:bg-[#0B2E2B] dark:text-teal-300"
                      : "border-[#ECE9E1] bg-[#FBFBF9] font-medium text-[#52525B] hover:border-[#D8D4C8] hover:bg-[#F5F4F0] hover:text-[#18181B] dark:border-[#232B2B] dark:bg-[#111616] dark:text-zinc-400 dark:hover:bg-[#1B2222] dark:hover:text-zinc-100"
                  }`}
                >
                  <Icon className="h-4.5 w-4.5 shrink-0" />
                  <span className="max-w-full truncate">{cat.shortLabel}</span>
                </button>
              );
            })}
          </div>
        </div>
      </ModalFrame>
    </div>
  );
}
