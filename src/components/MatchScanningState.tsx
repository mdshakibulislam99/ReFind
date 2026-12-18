import React, { useId } from "react";
import { Check, ChevronRight, Loader2, Search } from "lucide-react";

export interface MatchScanningStateProps {
  phase: "analyzing" | "comparing";
  currentIndex: number;
  totalCount: number;
  categoryLabel?: string | null;
  statusText?: string;
}

function VisualMatchIllustration() {
  const uid = useId().replace(/:/g, "");
  const frontSkyId = `refind-match-sky-${uid}`;
  const frontMtnDarkId = `refind-match-mtn-dark-${uid}`;
  const frontMtnLightId = `refind-match-mtn-light-${uid}`;
  const cardShadowId = `refind-match-shadow-${uid}`;
  const scanGlowId = `refind-match-scan-glow-${uid}`;
  const scanLineGradId = `refind-match-scan-line-${uid}`;
  const lensGradId = `refind-match-lens-ring-${uid}`;

  return (
    <svg
      viewBox="0 0 320 215"
      fill="none"
      aria-hidden="true"
      className="mx-auto h-auto w-[235px] max-w-full sm:w-[270px]"
    >
      <defs>
        <linearGradient
          id={frontSkyId}
          x1="80"
          y1="40"
          x2="170"
          y2="145"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#E1F6F1" />
          <stop offset="1" stopColor="#C8EEE5" />
        </linearGradient>
        <linearGradient
          id={frontMtnDarkId}
          x1="85"
          y1="100"
          x2="120"
          y2="150"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#3BBBA2" />
          <stop offset="1" stopColor="#1B9A83" />
        </linearGradient>
        <linearGradient
          id={frontMtnLightId}
          x1="120"
          y1="95"
          x2="165"
          y2="150"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#58CDB6" />
          <stop offset="1" stopColor="#2BAA93" />
        </linearGradient>
        <filter id={cardShadowId} x="-15%" y="-15%" width="130%" height="135%">
          <feDropShadow
            dx="0"
            dy="8"
            stdDeviation="7"
            floodColor="#0F766E"
            floodOpacity="0.11"
          />
        </filter>
        <linearGradient
          id={scanLineGradId}
          x1="44"
          y1="0"
          x2="258"
          y2="0"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0" stopColor="#4DD4BA" stopOpacity="0" />
          <stop offset="0.16" stopColor="#2CC1A5" stopOpacity="0.95" />
          <stop offset="0.5" stopColor="#7DE8D3" stopOpacity="1" />
          <stop offset="0.84" stopColor="#2CC1A5" stopOpacity="0.95" />
          <stop offset="1" stopColor="#4DD4BA" stopOpacity="0" />
        </linearGradient>
        <filter id={scanGlowId} x="-10%" y="-250%" width="120%" height="600%">
          <feGaussianBlur stdDeviation="3.2" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <linearGradient
          id={lensGradId}
          x1="150"
          y1="110"
          x2="215"
          y2="178"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#09A68B" />
          <stop offset="1" stopColor="#007C67" />
        </linearGradient>
      </defs>

      {/* Top-right burst ticks */}
      <g className="text-[#0F766E] dark:text-teal-400">
        <line
          x1="212"
          y1="26"
          x2="216"
          y2="14"
          stroke="currentColor"
          strokeWidth="4"
          strokeLinecap="round"
        />
        <line
          x1="224"
          y1="31"
          x2="233"
          y2="21"
          stroke="currentColor"
          strokeWidth="4"
          strokeLinecap="round"
        />
        <line
          x1="230"
          y1="42"
          x2="241"
          y2="37"
          stroke="currentColor"
          strokeWidth="4"
          strokeLinecap="round"
        />
      </g>

      {/* Back tilted candidate photo card */}
      <g
        transform="rotate(9 194 106)"
        opacity="0.78"
        filter={`url(#${cardShadowId})`}
      >
        <rect
          x="148"
          y="48"
          width="94"
          height="108"
          rx="13"
          className="fill-white/95 stroke-[#E0F2EE] dark:fill-[#1A2927] dark:stroke-[#2A423F]"
          strokeWidth="3"
        />
        <rect
          x="156"
          y="56"
          width="78"
          height="92"
          rx="8"
          className="fill-[#E7F5F2] dark:fill-[#203331]"
        />
        <circle
          cx="210"
          cy="78"
          r="9"
          className="fill-white/90 dark:fill-teal-200/30"
        />
        <path
          d="M156 132 L182 98 L204 126 L218 109 L234 132 L234 148 L156 148 Z"
          className="fill-[#CCE6E0] dark:fill-[#2B4743]"
        />
      </g>

      {/* Front tilted query photo card */}
      <g transform="rotate(-10 118 106)" filter={`url(#${cardShadowId})`}>
        <rect
          x="60"
          y="39"
          width="116"
          height="122"
          rx="15"
          className="fill-white stroke-[#E4F6F2] dark:fill-[#162422] dark:stroke-[#27403D]"
          strokeWidth="3"
        />
        <rect
          x="69"
          y="48"
          width="98"
          height="104"
          rx="10"
          fill={`url(#${frontSkyId})`}
          className="dark:opacity-85"
        />
        {/* Warm yellow sun */}
        <circle cx="137" cy="76" r="12" fill="#F9CE56" />
        {/* Mountains */}
        <path
          d="M69 128 L103 87 L133 125 L146 112 L167 134 L167 152 L69 152 Z"
          fill={`url(#${frontMtnLightId})`}
        />
        <path
          d="M69 133 L103 87 L127 128 L127 152 L69 152 Z"
          fill={`url(#${frontMtnDarkId})`}
          opacity="0.92"
        />
        {/* Lower translucent tint band below scan plane */}
        <rect
          x="69"
          y="108"
          width="98"
          height="44"
          rx="10"
          className="fill-[#59D3BC]/28 dark:fill-teal-400/20"
        />
      </g>

      {/* Horizontal glowing scan line sweeping gently */}
      <g className="refind-scan-sweep">
        <rect
          x="44"
          y="106"
          width="216"
          height="4.5"
          rx="2.25"
          fill={`url(#${scanLineGradId})`}
          filter={`url(#${scanGlowId})`}
        />
      </g>

      {/* Floating emerald magnifying glass with viewfinder brackets */}
      <g filter={`url(#${cardShadowId})`}>
        {/* Handle */}
        <rect
          x="204"
          y="174"
          width="17"
          height="36"
          rx="8.5"
          transform="rotate(-38 204 174)"
          className="fill-[#008C74] dark:fill-teal-500"
        />
        {/* Outer lens ring */}
        <circle
          cx="182"
          cy="144"
          r="35"
          fill={`url(#${lensGradId})`}
        />
        {/* Inner crisp white lens */}
        <circle
          cx="182"
          cy="144"
          r="26"
          className="fill-white dark:fill-[#111B1A]"
        />
        {/* Four rounded viewfinder brackets */}
        <g
          stroke="currentColor"
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="text-[#008C74] dark:text-teal-400"
        >
          <path d="M170 137 v-3 a3 3 0 0 1 3 -3 h3" />
          <path d="M188 131 h3 a3 3 0 0 1 3 3 v3" />
          <path d="M170 151 v3 a3 3 0 0 0 3 3 h3" />
          <path d="M188 157 h3 a3 3 0 0 0 3 -3 v-3" />
        </g>
      </g>
    </svg>
  );
}

export function MatchScanningState({
  phase,
  currentIndex,
  totalCount,
  categoryLabel,
  statusText,
}: MatchScanningStateProps) {
  const isAnalyzing = phase === "analyzing";
  const pct =
    !isAnalyzing && totalCount > 0
      ? Math.min(100, Math.max(8, Math.round((currentIndex / totalCount) * 100)))
      : 0;

  const fallbackLabel = isAnalyzing
    ? "Analyzing your photo..."
    : totalCount > 0
      ? `Checking ${Math.max(1, currentIndex)} of ${totalCount}${
          categoryLabel ? ` in ${categoryLabel}` : ""
        }...`
      : `Checking ${categoryLabel ? `${categoryLabel} reports` : "open reports"}...`;

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex h-full min-h-[340px] flex-col items-center justify-center rounded-2xl bg-white px-5 py-8 text-center sm:px-8 dark:bg-[#121717]"
    >
      <VisualMatchIllustration />

      <h3 className="mt-2 text-2xl font-extrabold tracking-tight text-[#0B172A] sm:text-[28px] dark:text-white">
        Finding visual matches...
      </h3>
      <p className="mt-1.5 max-w-sm text-sm text-[#475569] sm:text-[15px] dark:text-zinc-400">
        {categoryLabel && !isAnalyzing
          ? `Comparing your item with ${categoryLabel} reports nearby.`
          : "Comparing your item with nearby open reports."}
      </p>

      {/* Two-step pill progress bar */}
      <div className="mt-6 flex w-full max-w-[380px] flex-nowrap items-center justify-center gap-1.5 sm:gap-2.5">
        <span
          className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-[11.5px] font-semibold sm:gap-2 sm:px-4 sm:py-2 sm:text-[13.5px] ${
            isAnalyzing
              ? "border border-[#0F766E]/45 bg-[#E9F7F3] text-[#0B172A] dark:border-teal-500/60 dark:bg-[#0D2E2A] dark:text-white"
              : "bg-[#E9F7F3] text-[#0B172A] dark:bg-[#0D2E2A] dark:text-teal-50"
          }`}
        >
          {isAnalyzing ? (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#008C74] sm:h-4 sm:w-4 dark:text-teal-400" />
          ) : (
            <span className="flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full bg-[#008C74] text-white sm:h-5 sm:w-5 dark:bg-teal-500">
              <Check className="h-2.5 w-2.5 stroke-[3] sm:h-3 sm:w-3" />
            </span>
          )}
          <span>Analyze photo</span>
        </span>

        <span
          aria-hidden="true"
          className="inline-flex shrink-0 items-center -space-x-2 sm:-space-x-1.5"
        >
          {[0, 1, 2].map((idx) => (
            <ChevronRight
              key={idx}
              className={`h-3.5 w-3.5 stroke-[2.75] sm:h-4 sm:w-4 ${
                !isAnalyzing
                  ? "text-[#1CA88E] dark:text-teal-400"
                  : idx === 0
                    ? "text-[#29B79D] dark:text-teal-500"
                    : "text-[#9FDED1] dark:text-teal-800"
              }`}
            />
          ))}
        </span>

        <span
          className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-[11.5px] font-semibold transition sm:px-4 sm:py-2 sm:text-[13.5px] ${
            !isAnalyzing
              ? "border-[#008C74] bg-[#F1FBF8] text-[#064E3B] dark:border-teal-400 dark:bg-[#0B2E2B] dark:text-teal-100"
              : "border-[#9CD7CB] bg-white text-[#1E3A36] dark:border-teal-800 dark:bg-[#151D1C] dark:text-zinc-300"
          }`}
        >
          <Search className="h-3.5 w-3.5 shrink-0 text-[#008C74] sm:h-4 sm:w-4 dark:text-teal-400" />
          <span>Compare reports</span>
        </span>
      </div>

      {/* Smooth horizontal progress track */}
      <div className="mt-6 w-full max-w-[340px]">
        <div className="relative h-2 w-full overflow-hidden rounded-full bg-[#D9F1EB] dark:bg-[#1A2E2B]">
          {isAnalyzing || totalCount === 0 ? (
            <div className="refind-indeterminate-bar absolute inset-y-0 w-1/2 rounded-full bg-gradient-to-r from-[#D9F1EB] via-[#009B7D] to-[#D9F1EB] dark:from-transparent dark:via-teal-400 dark:to-transparent" />
          ) : (
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#0FA88B] to-[#007F69] transition-all duration-300 ease-out dark:from-teal-500 dark:to-teal-300"
              style={{ width: `${pct}%` }}
            />
          )}
        </div>
        <p className="mt-2.5 truncate text-xs font-medium text-[#475569] sm:text-[13px] dark:text-zinc-400">
          {statusText || fallbackLabel}
        </p>
      </div>
    </div>
  );
}
