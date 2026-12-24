import React, { useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  BookOpen,
  Briefcase,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Coffee,
  FileText,
  Glasses,
  HeartPulse,
  Info,
  KeyRound,
  MapPin,
  MessageSquare,
  Package,
  PawPrint,
  Search,
  Shirt,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Tag,
  Trophy,
  Umbrella,
  Wallet,
  Watch,
} from "lucide-react";
import { FitImage } from "@/components/FitImage";
import { formatDistance } from "@/lib/geo";
import { getFullPhotoSrc, getPhotoSrc } from "@/lib/matching";
import {
  categoryLabel,
  type AiMatchVerdict,
  type ItemCategory,
  type ItemReport,
} from "@/types/refind";

export interface VerifiedMatchItem {
  report: ItemReport;
  group: "nearby" | "outside_area";
  distanceMeters: number;
  verdict: AiMatchVerdict;
}

interface SimilarProductsPanelProps {
  items: VerifiedMatchItem[];
  fallbackCategory?: ItemCategory | string;
}

export function SimilarProductsPanel({
  items,
  fallbackCategory,
}: SimilarProductsPanelProps) {
  const [expanded, setExpanded] = useState(false);

  if (items.length === 0) return null;

  const primaryCategory = items[0]?.report.category ?? fallbackCategory ?? "accessories";
  const categoryName = categoryLabel(primaryCategory);
  const visible = expanded ? items : items.slice(0, 4);
  const hasMoreToExpand = items.length > 4 && !expanded;

  return (
    <section
      aria-label="Similar products"
      className="mt-3 rounded-[24px] border border-[#E4ECEA] bg-white p-3.5 shadow-[0_10px_30px_-20px_rgba(15,23,42,0.12)] sm:p-4 dark:border-[#272F2F] dark:bg-[#151A1A] dark:shadow-[0_10px_30px_-20px_rgba(0,0,0,0.55)]"
    >
      <div className="flex items-start justify-between gap-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Tag className="h-4.5 w-4.5 shrink-0 text-[#0F766E] dark:text-teal-400" />
            <h3 className="truncate text-[16px] font-extrabold tracking-[-0.02em] text-[#0F172A] sm:text-[18px] dark:text-white">
              View Similar Products
            </h3>
          </div>
          <p className="mt-0.5 text-[12px] leading-snug text-[#475569] sm:text-[13px] dark:text-zinc-400">
            Similar items (35%+ similarity) in {categoryName}, not exact matches.
          </p>
        </div>

        {hasMoreToExpand ? (
          <button
            type="button"
            onClick={() => setExpanded(true)}
            className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-[#CBD5E1] bg-white px-3 text-xs font-semibold text-[#0F766E] transition hover:border-[#0F766E]/40 hover:bg-[#E6F4F1] dark:border-[#2F3A3A] dark:bg-[#0E1111] dark:text-teal-400 dark:hover:bg-[#0B2E2B]"
          >
            <span>See more</span>
            <ArrowRight className="h-3.5 w-3.5 shrink-0" />
          </button>
        ) : (
          <Link
            to={`/?category=${encodeURIComponent(primaryCategory)}`}
            className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-[#CBD5E1] bg-white px-3 text-xs font-semibold text-[#0F766E] transition hover:border-[#0F766E]/40 hover:bg-[#E6F4F1] dark:border-[#2F3A3A] dark:bg-[#0E1111] dark:text-teal-400 dark:hover:bg-[#0B2E2B]"
          >
            <span>See more</span>
            <ArrowRight className="h-3.5 w-3.5 shrink-0" />
          </Link>
        )}
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {visible.map(({ report, verdict }) => {
          const thumb = getPhotoSrc(report.photos[0]);
          const shortType = report.type === "found" ? "Found" : "Lost";
          return (
            <Link
              key={report.id}
              to={`/cases/${encodeURIComponent(report.id)}`}
              className="group overflow-hidden rounded-2xl border border-[#E6ECEB] bg-white transition hover:border-[#0F766E]/40 hover:shadow-sm dark:border-[#272F2F] dark:bg-[#0E1111] dark:hover:border-teal-700"
            >
              <div className="aspect-[1.08/1] w-full overflow-hidden bg-[#F4F6F6] dark:bg-[#192020]">
                {thumb ? (
                  <FitImage
                    src={thumb}
                    alt={report.title}
                    backdrop="blur"
                    imgClassName="transition-transform duration-200 group-hover:scale-[1.03]"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-zinc-400">
                    <Package className="h-6 w-6" />
                  </div>
                )}
              </div>
              <div className="p-2">
                <p className="truncate text-[12px] font-bold text-[#0F172A] sm:text-[12.5px] dark:text-white">
                  {report.title}
                </p>
                <p className="mt-0.5 truncate tabular-nums text-[10.5px] text-[#64748B] sm:text-[11px] dark:text-zinc-400">
                  {shortType} · {verdict.confidence}% similar
                </p>
              </div>
            </Link>
          );
        })}
      </div>

      <div className="mt-3 flex items-center gap-2 rounded-xl bg-[#EEF8F4] px-3 py-2 text-[11.5px] text-[#0F172A] sm:text-xs dark:bg-[#0B2E2B]/75 dark:text-teal-100">
        <Info className="h-4 w-4 shrink-0 text-[#0F766E] dark:text-teal-400" />
        <p className="leading-snug">
          These are visually similar items (35%+ confidence),{" "}
          <span className="underline decoration-[#0F766E]/50 underline-offset-2 dark:decoration-teal-400/60">
            not confirmed matches
          </span>
          .
        </p>
      </div>
    </section>
  );
}

interface MatchResultShowcaseProps {
  matches: VerifiedMatchItem[];
  similarItems: VerifiedMatchItem[];
  activeMatchId: string | null;
  onSelectMatch: (reportId: string) => void;
  queryPreview: string | null;
  searchScope: "all" | "found" | "lost";
  searchCenterLabel: string;
  radiusMeters: number;
  onSelectScope: (scope: "all" | "found" | "lost") => void;
  onBack: () => void;
  backHref?: string;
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

function CategoryGlyph({ category }: { category: ItemCategory | string }) {
  const cls = "h-5 w-5";
  switch (category) {
    case "documents":
      return <FileText className={cls} />;
    case "electronics":
      return <Smartphone className={cls} />;
    case "wallets":
      return <Wallet className={cls} />;
    case "bags":
      return <Briefcase className={cls} />;
    case "keysAndIds":
      return <KeyRound className={cls} />;
    case "eyewear":
      return <Glasses className={cls} />;
    case "clothing":
      return <Shirt className={cls} />;
    case "jewelry":
      return <Watch className={cls} />;
    case "drinkware":
      return <Coffee className={cls} />;
    case "umbrellas":
      return <Umbrella className={cls} />;
    case "books":
      return <BookOpen className={cls} />;
    case "sports":
      return <Trophy className={cls} />;
    case "pets":
      return <PawPrint className={cls} />;
    case "medical":
      return <HeartPulse className={cls} />;
    default:
      return <Package className={cls} />;
  }
}

function deriveMatchingTraits(
  verdict: AiMatchVerdict,
  report: ItemReport,
): string[] {
  const raw = (verdict.matchingFeatures ?? [])
    .map((entry) => entry.trim())
    .filter(Boolean);

  if (raw.length > 0) {
    const compact = raw
      .map((entry) => {
        const lower = entry.toLowerCase();
        if (lower.includes("type") || lower.includes("category") || lower.includes("shape") || lower.includes("silhouette")) {
          return "Item type";
        }
        if (lower.includes("color") || lower.includes("colour") || lower.includes("hue") || lower.includes("red") || lower.includes("black") || lower.includes("tone")) {
          return "Color";
        }
        if (lower.includes("pattern") || lower.includes("web") || lower.includes("texture") || lower.includes("knit") || lower.includes("mesh")) {
          return "Pattern";
        }
        if (lower.includes("brand") || lower.includes("logo") || lower.includes("text")) {
          return "Brand";
        }
        if (lower.includes("material") || lower.includes("leather") || lower.includes("finish")) {
          return "Material";
        }
        if (lower.includes("design") || lower.includes("feature") || lower.includes("detail") || lower.includes("lens") || lower.includes("eye")) {
          return "Design";
        }
        const words = entry
          .replace(/^(identical|matching|same|similar|consistent)\s+/i, "")
          .replace(/[.;,]+$/, "")
          .trim()
          .split(/\s+/)
          .slice(0, 2)
          .join(" ");
        return words ? words.charAt(0).toUpperCase() + words.slice(1) : "";
      })
      .filter(Boolean);

    const unique = Array.from(new Set(compact));
    const defaults = ["Item type", "Color", "Pattern", "Design"];
    for (const d of defaults) {
      if (unique.length >= 4) break;
      if (!unique.includes(d)) unique.push(d);
    }
    return unique.slice(0, 4);
  }

  if (report.brand && report.brand !== "Unbranded") {
    return ["Item type", "Color", "Brand", "Design"];
  }
  return ["Item type", "Color", "Pattern", "Design"];
}

export function MatchResultShowcase({
  matches,
  similarItems,
  activeMatchId,
  onSelectMatch,
  queryPreview,
  searchScope,
  searchCenterLabel,
  radiusMeters,
  onSelectScope,
  onBack,
  backHref,
}: MatchResultShowcaseProps) {
  const [swapped, setSwapped] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const touchStartXRef = useRef<number | null>(null);

  const activeIndex = useMemo(() => {
    if (!activeMatchId) return 0;
    const found = matches.findIndex((m) => m.report.id === activeMatchId);
    return found >= 0 ? found : 0;
  }, [activeMatchId, matches]);

  const active = matches[activeIndex] ?? matches[0];
  if (!active) return null;

  const { report, verdict, distanceMeters, group } = active;
  const candidatePhoto =
    getFullPhotoSrc(report.photos[0]) ?? getPhotoSrc(report.photos[0]);
  const traits = deriveMatchingTraits(verdict, report);
  const scopePhrase =
    searchScope === "all"
      ? "open reports"
      : searchScope === "found"
        ? "open Found reports"
        : "open Lost reports";
  const hasMultiple = matches.length > 1;
  const hasSimilar = similarItems.length > 0;

  const goPrev = () => {
    const nextIdx = (activeIndex - 1 + matches.length) % matches.length;
    onSelectMatch(matches[nextIdx].report.id);
  };

  const goNext = () => {
    const nextIdx = (activeIndex + 1) % matches.length;
    onSelectMatch(matches[nextIdx].report.id);
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (!hasMultiple) return;
    touchStartXRef.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (!hasMultiple || touchStartXRef.current === null) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartXRef.current;
    const delta = endX - touchStartXRef.current;
    touchStartXRef.current = null;
    if (Math.abs(delta) < 48) return;
    if (delta < 0) goNext();
    else goPrev();
  };

  const leftPanel = swapped
    ? {
        src: candidatePhoto,
        alt: report.title,
        label: report.type === "found" ? "Found report" : "Lost report",
        isReport: true,
      }
    : {
        src: queryPreview,
        alt: "Your uploaded photo",
        label: "Your photo",
        isReport: false,
      };

  const rightPanel = swapped
    ? {
        src: queryPreview,
        alt: "Your uploaded photo",
        label: "Your photo",
        isReport: false,
      }
    : {
        src: candidatePhoto,
        alt: report.title,
        label: report.type === "found" ? "Found report" : "Lost report",
        isReport: true,
      };

  return (
    <div
      className={`fixed inset-0 z-50 flex h-[100dvh] flex-col bg-[#F7FAF9] text-[#0F172A] lg:relative lg:inset-auto lg:z-auto lg:h-full lg:bg-transparent dark:bg-[#0E1111] dark:text-zinc-100 lg:dark:bg-transparent ${
        hasSimilar ? "overflow-y-auto" : "overflow-hidden lg:overflow-y-auto"
      }`}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      {/* Subtle pale-mint curved arc backdrop on mobile */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 left-1/2 h-64 w-[135%] -translate-x-1/2 rounded-b-[100%] bg-gradient-to-b from-[#E5F4EE]/90 via-[#EDF7F3]/75 to-transparent lg:hidden dark:from-[#0B2E2B]/75 dark:via-[#0B2E2B]/35"
      />
      {/* Seamless radial mint glow on desktop — fades smoothly to transparent before container edges */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-0 hidden h-56 w-[min(100%,560px)] -translate-x-1/2 bg-[radial-gradient(ellipse_55%_65%_at_50%_30%,rgba(220,244,234,0.85)_0%,rgba(235,248,242,0.45)_45%,transparent_75%)] lg:block dark:bg-[radial-gradient(ellipse_55%_65%_at_50%_30%,rgba(11,46,43,0.75)_0%,rgba(11,46,43,0.3)_45%,transparent_75%)]"
      />

      {/* Single Mobile Top Bar */}
      <header className="relative z-20 flex h-13 shrink-0 items-center justify-between px-3.5 pt-[env(safe-area-inset-top)] sm:px-5 lg:hidden">
        <div className="flex min-w-0 items-center gap-2">
          {backHref ? (
            <Link
              to={backHref}
              aria-label="Back to post"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[#0F172A] transition hover:bg-black/5 dark:text-white dark:hover:bg-white/10"
            >
              <ArrowLeft className="h-5 w-5" />
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => {
                setFilterOpen(false);
                onBack();
              }}
              aria-label="Back to search setup"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[#0F172A] transition hover:bg-black/5 dark:text-white dark:hover:bg-white/10"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
          )}
          <h1 className="truncate text-[17px] font-bold tracking-tight text-[#0F172A] dark:text-white">
            AI Match Result
          </h1>
        </div>

        <button
          type="button"
          aria-label="Filter Look in options"
          aria-expanded={filterOpen}
          onClick={() => setFilterOpen((v) => !v)}
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition ${
            filterOpen
              ? "border-[#0F766E]/40 bg-[#E6F4F1] text-[#0F766E] dark:border-teal-700 dark:bg-[#0B2E2B] dark:text-teal-300"
              : "border-[#E3EAE8] bg-white text-[#1E293B] shadow-[0_2px_8px_-2px_rgba(15,23,42,0.08)] hover:bg-zinc-50 dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-zinc-200"
          }`}
        >
          <SlidersHorizontal className="h-4 w-4" />
        </button>

        {filterOpen && (
          <div className="absolute right-3.5 top-[calc(100%+4px)] z-30 w-[min(300px,calc(100vw-28px))] space-y-3 rounded-2xl border border-[#E2E8F0] bg-white p-3.5 shadow-xl dark:border-[#272F2F] dark:bg-[#151A1A]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#334155] dark:text-zinc-300">
                Look in
              </span>
              <div className="grid flex-1 max-w-[195px] grid-cols-3 rounded-lg bg-[#F1F5F9] p-0.5 dark:bg-[#0E1111]">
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
                    onClick={() => {
                      setFilterOpen(false);
                      onSelectScope(s.id);
                    }}
                    className={`min-h-[28px] whitespace-nowrap rounded-md px-2 text-xs font-semibold transition ${
                      searchScope === s.id
                        ? "bg-white text-[#0F766E] shadow-2xs dark:bg-[#1D2424] dark:text-teal-400"
                        : "text-[#64748B] hover:text-[#0F172A] dark:text-zinc-400 dark:hover:text-white"
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-[#E2E8F0]/80 pt-2.5 dark:border-[#272F2F]">
              <p className="min-w-0 truncate text-[11px] text-[#64748B] dark:text-zinc-400">
                {searchCenterLabel} · {formatDistance(radiusMeters)}
              </p>
              <button
                type="button"
                onClick={() => {
                  setFilterOpen(false);
                  onBack();
                }}
                className="shrink-0 whitespace-nowrap text-xs font-semibold text-[#0F766E] hover:underline dark:text-teal-400"
              >
                Edit search
              </button>
            </div>
          </div>
        )}
      </header>

      {/* Main Content */}
      <div
        className={`relative z-10 flex flex-col px-3.5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-1 sm:px-5 lg:px-0 lg:pb-3 lg:pt-2 ${
          hasSimilar ? "flex-none" : "min-h-0 flex-1"
        }`}
      >
        {/* Celebration Header */}
        <div className="flex shrink-0 flex-col items-center pb-3 pt-1 text-center sm:pb-4 lg:pb-3">
          <div className="relative mb-2 flex items-center justify-center sm:mb-2.5">
            <svg
              viewBox="0 0 132 60"
              fill="none"
              aria-hidden="true"
              className="pointer-events-none absolute -top-3.5 left-1/2 h-13 w-32 -translate-x-1/2"
            >
              <path
                d="M66 13L67 4"
                stroke="#22C55E"
                strokeWidth="4"
                strokeLinecap="round"
              />
              <path
                d="M80 17L88 6"
                stroke="#22C55E"
                strokeWidth="4"
                strokeLinecap="round"
              />
              <path
                d="M100 31L109 28"
                stroke="#4ADE80"
                strokeWidth="3.5"
                strokeLinecap="round"
              />
              <path
                d="M36 22L28 16"
                stroke="#FACC15"
                strokeWidth="3.5"
                strokeLinecap="round"
              />
              <path
                d="M31 31L23 28"
                stroke="#EAB308"
                strokeWidth="3"
                strokeLinecap="round"
              />
            </svg>
            <span className="relative flex h-13 w-13 items-center justify-center rounded-full bg-[#34C759] text-white shadow-[0_10px_24px_-8px_rgba(52,199,89,0.55)] sm:h-14 sm:w-14">
              <Check className="h-7 w-7 stroke-[3.3]" />
            </span>
          </div>

          <h2 className="text-[28px] font-extrabold leading-[1.08] tracking-[-0.03em] text-[#0F172A] sm:text-[32px] dark:text-white">
            {matches.length === 1 ? "Match Found!" : "Matches Found!"}
          </h2>
          <p className="mt-1 text-[13.5px] leading-snug text-[#475569] sm:text-[15px] dark:text-zinc-300">
            We found{" "}
            <span className="tabular-nums font-semibold text-[#0F172A] dark:text-white">
              {matches.length}
            </span>{" "}
            highly similar item{matches.length === 1 ? "" : "s"} from{" "}
            {scopePhrase}.
          </p>
        </div>

        {/* Found Product Showcase Card */}
        <article
          key={report.id}
          className={`flex animate-[fadeIn_180ms_cubic-bezier(0.16,1,0.3,1)] flex-col rounded-[24px] border border-[#E4ECEA] bg-white p-3.5 shadow-[0_14px_38px_-20px_rgba(15,23,42,0.14)] motion-reduce:animate-none sm:p-4.5 lg:p-5 dark:border-[#272F2F] dark:bg-[#151A1A] dark:shadow-[0_14px_38px_-20px_rgba(0,0,0,0.6)] ${
            hasSimilar ? "" : "min-h-0 flex-1"
          }`}
        >
          {/* Row 1: Similarity pill + Distance (+ compact prev/next only if multiple matches) */}
          <div className="flex shrink-0 items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-[#E3F5EE] px-3 py-1 text-[12px] font-bold text-[#065F46] sm:text-[13px] dark:bg-[#0B2E2B] dark:text-teal-300">
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              <span className="tabular-nums">
                {verdict.confidence}% Visual Similarity
              </span>
            </span>

            <div className="flex shrink-0 items-center gap-2">
              {hasMultiple && (
                <div className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#475569] dark:text-zinc-400">
                  <button
                    type="button"
                    onClick={goPrev}
                    aria-label="Previous match"
                    className="flex h-6 w-6 items-center justify-center rounded-full border border-[#E2E8F0] hover:bg-zinc-100 dark:border-[#2F3A3A] dark:hover:bg-[#1D2424]"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <span className="tabular-nums px-0.5">
                    {activeIndex + 1}/{matches.length}
                  </span>
                  <button
                    type="button"
                    onClick={goNext}
                    aria-label="Next match"
                    className="flex h-6 w-6 items-center justify-center rounded-full border border-[#E2E8F0] hover:bg-zinc-100 dark:border-[#2F3A3A] dark:hover:bg-[#1D2424]"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              <span className="tabular-nums inline-flex items-center gap-1 whitespace-nowrap text-[12px] font-medium text-[#475569] sm:text-[13px] dark:text-zinc-400">
                <MapPin className="h-3.5 w-3.5 shrink-0 text-[#64748B] dark:text-zinc-400" />
                <span>≈ {formatDistance(distanceMeters)}</span>
              </span>
            </div>
          </div>

          {/* Row 2: Category Icon + Title + Date | Location */}
          <div className="mt-3 flex shrink-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#E8F6F1] text-[#0F766E] sm:h-11 sm:w-11 dark:bg-[#0B2E2B] dark:text-teal-400">
              <CategoryGlyph category={report.category} />
            </span>

            <div className="min-w-0 flex-1">
              <h3 className="truncate text-[18px] font-extrabold leading-tight tracking-[-0.02em] text-[#0F172A] sm:text-[21px] dark:text-white">
                {report.title}
              </h3>
              <div className="mt-0.5 flex items-center gap-2 overflow-hidden text-[11.5px] text-[#64748B] sm:text-[12.5px] dark:text-zinc-400">
                <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap">
                  <Calendar className="h-3 w-3 shrink-0" />
                  <span>
                    {report.type === "found" ? "Found" : "Lost"} on{" "}
                    {formatShortDate(report.occurredAt)}
                  </span>
                </span>
                <span
                  aria-hidden="true"
                  className="shrink-0 text-[#CBD5E1] dark:text-zinc-600"
                >
                  |
                </span>
                <span className="inline-flex min-w-0 items-center gap-1">
                  <MapPin className="h-3 w-3 shrink-0" />
                  <span className="truncate">
                    {report.locationNote || "Approximate area"}
                    {group === "outside_area" ? " · Wider" : ""}
                  </span>
                </span>
              </div>
            </div>
          </div>

          {/* Row 3: Side-by-side comparison photos */}
          <div
            className={`relative mt-3 grid grid-cols-2 gap-1.5 sm:gap-2 ${
              hasSimilar ? "h-[195px] sm:h-[225px]" : "min-h-[145px] flex-1"
            }`}
          >
            {[leftPanel, rightPanel].map((panel, i) => (
              <div
                key={`${panel.label}-${i}`}
                className="relative h-full min-h-[145px] overflow-hidden rounded-2xl bg-[#F4F4F5] dark:bg-[#0E1111]"
              >
                {panel.src ? (
                  <FitImage
                    src={panel.src}
                    alt={panel.alt}
                    backdrop="blur"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-zinc-400">
                    <Package className="h-7 w-7" />
                  </div>
                )}

                <span
                  className={`pointer-events-none absolute bottom-2 left-2 rounded-full px-2.5 py-1 text-[11px] font-semibold backdrop-blur-sm sm:text-xs ${
                    panel.isReport
                      ? "bg-[#ECFDF5]/92 text-[#065F46] dark:bg-[#0B2E2B]/90 dark:text-teal-200"
                      : "bg-white/92 text-[#18181B] dark:bg-[#151A1A]/90 dark:text-zinc-100"
                  }`}
                >
                  {panel.label}
                </span>
              </div>
            ))}

            <button
              type="button"
              onClick={() => setSwapped((v) => !v)}
              aria-label="Swap comparison photos"
              title="Swap comparison photos"
              className="absolute left-1/2 top-1/2 z-10 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-[#0F766E] bg-white text-[#0F766E] shadow-md transition hover:scale-105 hover:bg-[#E6F4F1] active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] dark:border-teal-400 dark:bg-[#151A1A] dark:text-teal-400 dark:hover:bg-[#0B2E2B]"
            >
              <ArrowLeftRight className="h-4 w-4 stroke-[2.25]" />
            </button>
          </div>

          {/* Row 4: Matching Details Title + Single-line Traits Underneath */}
          <div className="mt-3 flex shrink-0 flex-col gap-1.5 rounded-xl bg-[#F3F6F6] px-3 py-2.5 sm:px-3.5 dark:bg-[#1C2323]">
            <span className="whitespace-nowrap text-[11.5px] font-bold text-[#0F172A] sm:text-xs dark:text-white">
              Matching details
            </span>
            <div className="flex flex-nowrap items-center justify-between gap-2 overflow-x-auto">
              {traits.map((trait) => (
                <span
                  key={trait}
                  className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[11px] font-medium text-[#1E293B] sm:text-xs dark:text-zinc-200"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#0F766E] dark:text-teal-400" />
                  <span>{trait}</span>
                </span>
              ))}
            </div>
          </div>

          {/* Row 5: Side-by-Side Primary Actions */}
          <div className="mt-3 grid shrink-0 grid-cols-2 gap-2.5">
            <Link
              to={`/messages/${encodeURIComponent(report.id)}`}
              className="inline-flex h-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-[#CBD5E1] bg-white px-2.5 text-[12.5px] font-bold text-[#0F172A] transition hover:border-[#0F766E]/45 hover:bg-[#F8FAFC] active:scale-[0.99] sm:h-12 sm:gap-2 sm:rounded-2xl sm:px-4 sm:text-sm dark:border-[#2F3A3A] dark:bg-[#0E1111] dark:text-white dark:hover:bg-[#1D2424]"
            >
              <MessageSquare className="h-4 w-4 shrink-0 text-[#0F766E] dark:text-teal-400" />
              <span>Send Message</span>
            </Link>

            <Link
              to={`/cases/${encodeURIComponent(report.id)}`}
              className="inline-flex h-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-[#0F766E] px-2.5 text-[12.5px] font-bold text-white transition hover:bg-[#0D5E57] active:scale-[0.99] sm:h-12 sm:gap-2 sm:rounded-2xl sm:px-4 sm:text-sm dark:bg-teal-600 dark:hover:bg-teal-500"
            >
              <span>View Case Details</span>
              <ArrowRight className="h-4 w-4 shrink-0" />
            </Link>
          </div>
        </article>

        {/* Similar Products Container (only shown when real similar non-matched items exist) */}
        {hasSimilar && (
          <SimilarProductsPanel
            items={similarItems}
            fallbackCategory={report.category}
          />
        )}
      </div>
    </div>
  );
}

export interface NoMatchShowcaseProps {
  similarItems: VerifiedMatchItem[];
  nearbyFallback?: ItemReport[] | null;
  checkedCount: number;
  detectedQueryItem?: string | null;
  searchScope: "all" | "found" | "lost";
  searchCenterLabel: string;
  radiusMeters: number;
  onSelectScope: (scope: "all" | "found" | "lost") => void;
  onRefineSearch: () => void;
  onTryAnotherPhoto: () => void;
  onPostLostReport: () => void;
  backHref?: string;
}

export function NoMatchShowcase({
  similarItems,
  nearbyFallback,
  checkedCount,
  detectedQueryItem,
  searchScope,
  searchCenterLabel,
  radiusMeters,
  onSelectScope,
  onRefineSearch,
  onTryAnotherPhoto,
  onPostLostReport,
  backHref,
}: NoMatchShowcaseProps) {
  const [filterOpen, setFilterOpen] = useState(false);

  const scopePhrase =
    searchScope === "all"
      ? "open reports"
      : searchScope === "found"
        ? "open Found reports"
        : "open Lost reports";
  const hasSimilar = similarItems.length > 0;

  return (
    <div className="fixed inset-0 z-50 flex h-[100dvh] flex-col overflow-y-auto bg-[#FBFBFB] text-[#0F172A] lg:relative lg:inset-auto lg:z-auto lg:h-full lg:bg-transparent dark:bg-[#0E1111] dark:text-zinc-100 lg:dark:bg-transparent">
      {/* Soft pale-rose curved arc backdrop on mobile */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 left-1/2 h-68 w-[138%] -translate-x-1/2 rounded-b-[100%] bg-gradient-to-b from-[#FCE8EC]/95 via-[#FEF2F4]/80 to-transparent lg:hidden dark:from-[#3B171F]/70 dark:via-[#261016]/35"
      />
      {/* Seamless radial rose glow on desktop — fades to transparent before container edges */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-0 hidden h-60 w-[min(100%,580px)] -translate-x-1/2 bg-[radial-gradient(ellipse_55%_65%_at_50%_30%,rgba(252,228,232,0.9)_0%,rgba(254,240,242,0.45)_48%,transparent_76%)] lg:block dark:bg-[radial-gradient(ellipse_55%_65%_at_50%_30%,rgba(76,25,35,0.68)_0%,rgba(59,18,27,0.28)_48%,transparent_76%)]"
      />

      {/* Mobile Top Bar */}
      <header className="relative z-20 flex h-13 shrink-0 items-center justify-between px-3.5 pt-[env(safe-area-inset-top)] sm:px-5 lg:hidden">
        <div className="flex min-w-0 items-center gap-2">
          {backHref ? (
            <Link
              to={backHref}
              aria-label="Back to post"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[#0F172A] transition hover:bg-black/5 dark:text-white dark:hover:bg-white/10"
            >
              <ArrowLeft className="h-5 w-5" />
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => {
                setFilterOpen(false);
                onRefineSearch();
              }}
              aria-label="Back to search setup"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[#0F172A] transition hover:bg-black/5 dark:text-white dark:hover:bg-white/10"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
          )}
          <h1 className="truncate text-[17px] font-bold tracking-tight text-[#0F172A] dark:text-white">
            AI Match Result
          </h1>
        </div>

        <button
          type="button"
          aria-label="Filter Look in options"
          aria-expanded={filterOpen}
          onClick={() => setFilterOpen((v) => !v)}
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition ${
            filterOpen
              ? "border-[#0F766E]/40 bg-[#E6F4F1] text-[#0F766E] dark:border-teal-700 dark:bg-[#0B2E2B] dark:text-teal-300"
              : "border-[#E9E4E5] bg-white text-[#1E293B] shadow-[0_2px_8px_-2px_rgba(15,23,42,0.08)] hover:bg-zinc-50 dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-zinc-200"
          }`}
        >
          <SlidersHorizontal className="h-4 w-4" />
        </button>

        {filterOpen && (
          <div className="absolute right-3.5 top-[calc(100%+4px)] z-30 w-[min(300px,calc(100vw-28px))] space-y-3 rounded-2xl border border-[#E2E8F0] bg-white p-3.5 shadow-xl dark:border-[#272F2F] dark:bg-[#151A1A]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#334155] dark:text-zinc-300">
                Look in
              </span>
              <div className="grid max-w-[195px] flex-1 grid-cols-3 rounded-lg bg-[#F1F5F9] p-0.5 dark:bg-[#0E1111]">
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
                    onClick={() => {
                      setFilterOpen(false);
                      onSelectScope(s.id);
                    }}
                    className={`min-h-[28px] whitespace-nowrap rounded-md px-2 text-xs font-semibold transition ${
                      searchScope === s.id
                        ? "bg-white text-[#0F766E] shadow-2xs dark:bg-[#1D2424] dark:text-teal-400"
                        : "text-[#64748B] hover:text-[#0F172A] dark:text-zinc-400 dark:hover:text-white"
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-[#E2E8F0]/80 pt-2.5 dark:border-[#272F2F]">
              <p className="min-w-0 truncate text-[11px] text-[#64748B] dark:text-zinc-400">
                {searchCenterLabel} · {formatDistance(radiusMeters)}
              </p>
              <button
                type="button"
                onClick={() => {
                  setFilterOpen(false);
                  onRefineSearch();
                }}
                className="shrink-0 whitespace-nowrap text-xs font-semibold text-[#0F766E] hover:underline dark:text-teal-400"
              >
                Edit search
              </button>
            </div>
          </div>
        )}
      </header>

      {/* Main Content */}
      <div className="relative z-10 flex flex-1 flex-col justify-between px-3.5 pb-[max(1.1rem,env(safe-area-inset-bottom))] pt-2 sm:px-5 lg:justify-start lg:px-0 lg:pb-3 lg:pt-4">
        {/* Hero Status Header */}
        <div className="flex shrink-0 flex-col items-center pb-5 pt-3 text-center sm:pb-6 lg:pb-5">
          <div className="relative mb-2.5 flex h-16 w-28 items-center justify-center sm:mb-3">
            <svg
              viewBox="0 0 132 76"
              fill="none"
              aria-hidden="true"
              className="h-18 w-32"
            >
              {/* Top-right rose/red rays */}
              <path
                d="M84 14L88 5"
                stroke="#F43F5E"
                strokeWidth="4"
                strokeLinecap="round"
              />
              <path
                d="M91 22L101 16"
                stroke="#F43F5E"
                strokeWidth="3.5"
                strokeLinecap="round"
              />
              {/* Bottom-left amber rays */}
              <path
                d="M35 42L25 36"
                stroke="#FBBF24"
                strokeWidth="3.5"
                strokeLinecap="round"
              />
              <path
                d="M33 52L23 55"
                stroke="#F59E0B"
                strokeWidth="3.5"
                strokeLinecap="round"
              />
              {/* Red magnifying glass with X */}
              <circle
                cx="62"
                cy="38"
                r="19"
                stroke="#EF232C"
                strokeWidth="5"
              />
              <path
                d="M55 31L69 45M69 31L55 45"
                stroke="#EF232C"
                strokeWidth="4.8"
                strokeLinecap="round"
              />
              <path
                d="M76 52L89 65"
                stroke="#EF232C"
                strokeWidth="7.5"
                strokeLinecap="round"
              />
            </svg>
          </div>

          <h2 className="text-[28px] font-extrabold leading-[1.08] tracking-[-0.03em] text-[#0F172A] sm:text-[32px] dark:text-white">
            {nearbyFallback ? "Photo verification unavailable" : "No Match Found"}
          </h2>
          <p className="mt-1.5 max-w-md text-[14px] leading-snug text-[#475569] sm:text-[15px] dark:text-zinc-300">
            {nearbyFallback
              ? "Try photo matching again in a moment. You can review nearby reports now."
              : checkedCount === 0
              ? `No ${scopePhrase} found within ${formatDistance(radiusMeters)} of ${searchCenterLabel}.`
              : `We couldn't find an exact match within ${formatDistance(radiusMeters)} of ${searchCenterLabel}.`}
          </p>
        </div>

        <div className="flex flex-col gap-3.5">
          {nearbyFallback && nearbyFallback.length > 0 && (
            <section className="space-y-2 rounded-2xl border border-zinc-200 p-4 dark:border-zinc-700">
              <h3 className="text-sm font-bold">Nearby reports to review</h3>
              {nearbyFallback.map((report) => (
                <Link
                  key={report.id}
                  to={`/cases/${encodeURIComponent(report.id)}`}
                  className="flex items-center justify-between gap-2 py-2 text-sm text-[#0F766E] dark:text-teal-400"
                >
                  <span>{report.title}</span>
                  <ArrowRight className="h-4 w-4 shrink-0" />
                </Link>
              ))}
            </section>
          )}
          {/* Visually Similar Products Card (strictly 35%+ AI confidence within selected area) */}
          {hasSimilar ? (
            <SimilarProductsPanel items={similarItems} />
          ) : (
            <div className="flex flex-col items-center gap-2 text-center">
              {!nearbyFallback && detectedQueryItem && checkedCount > 0 && (
                <p className="max-w-sm text-[12.5px] text-[#64748B] dark:text-zinc-400">
                  Checked {checkedCount}{" "}
                  {searchScope === "all" ? "open" : searchScope} report
                  {checkedCount === 1 ? "" : "s"} for &ldquo;{detectedQueryItem}
                  &rdquo; in this area.
                </p>
              )}
              <button
                type="button"
                onClick={onPostLostReport}
                className="inline-flex h-9 items-center justify-center rounded-xl px-3 text-xs font-semibold text-[#0F766E] transition hover:bg-[#EEF8F4] dark:text-teal-400 dark:hover:bg-[#0B2E2B]"
              >
                Post Lost report
              </button>
            </div>
          )}

          {/* Contextual quick action when user searched only Found or Lost */}
          {searchScope !== "all" && (
            <div className="text-center">
              <button
                type="button"
                onClick={() => onSelectScope("all")}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F766E] hover:underline dark:text-teal-400"
              >
                <span>Check all open reports instead</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Bottom Side-by-Side Primary Actions */}
          <div className="grid shrink-0 grid-cols-2 gap-2.5 pt-0.5">
            <button
              type="button"
              onClick={onRefineSearch}
              className="inline-flex h-12 items-center justify-center gap-1.5 whitespace-nowrap rounded-2xl border border-[#CBD5E1] bg-white px-3 text-[13px] font-bold text-[#0F172A] transition hover:border-[#0F766E]/45 hover:bg-[#F8FAFC] active:scale-[0.99] sm:gap-2 sm:px-4 sm:text-sm dark:border-[#2F3A3A] dark:bg-[#151A1A] dark:text-white dark:hover:bg-[#1D2424]"
            >
              <Search className="h-4.5 w-4.5 shrink-0 text-[#0F766E] dark:text-teal-400" />
              <span>Refine Search</span>
            </button>

            <button
              type="button"
              onClick={onTryAnotherPhoto}
              className="inline-flex h-12 items-center justify-center gap-1.5 whitespace-nowrap rounded-2xl bg-[#0F766E] px-3 text-[13px] font-bold text-white transition hover:bg-[#0D5E57] active:scale-[0.99] sm:gap-2 sm:px-4 sm:text-sm dark:bg-teal-600 dark:hover:bg-teal-500"
            >
              <Camera className="h-4.5 w-4.5 shrink-0" />
              <span>Try Another Photo</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default MatchResultShowcase;
