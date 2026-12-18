import React, { useId } from "react";
import { Check, ChevronRight, Info, Send, ShieldCheck } from "lucide-react";

export interface PrivacyProtectionOverlayProps {
  publishStage: "blurring" | "posting" | "done";
  publishProgress: number;
  blurProgress: { current: number; total: number } | null;
  hasBlurStep: boolean;
  editingReport: boolean;
  isLost: boolean;
}

function IdCardPrivacyIllustration() {
  const uid = useId().replace(/:/g, "");
  const blurTextId = `refind-id-text-blur-${uid}`;
  const blurQrId = `refind-id-qr-blur-${uid}`;
  const shieldGradId = `refind-id-shield-grad-${uid}`;
  const shadowGradId = `refind-id-shadow-${uid}`;

  return (
    <svg
      viewBox="0 0 320 190"
      fill="none"
      aria-hidden="true"
      className="mx-auto h-auto w-[230px] max-w-full sm:w-[260px]"
    >
      <defs>
        <filter id={blurTextId} x="-15%" y="-60%" width="130%" height="220%">
          <feGaussianBlur stdDeviation="2.6" />
        </filter>
        <filter id={blurQrId} x="-18%" y="-18%" width="136%" height="136%">
          <feGaussianBlur stdDeviation="1.9" />
        </filter>
        <linearGradient
          id={shieldGradId}
          x1="210"
          y1="26"
          x2="256"
          y2="92"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#0DA387" />
          <stop offset="1" stopColor="#006B58" />
        </linearGradient>
        <radialGradient
          id={shadowGradId}
          cx="0"
          cy="0"
          r="1"
          gradientUnits="userSpaceOnUse"
          gradientTransform="translate(160 169) scale(118 11)"
        >
          <stop stopColor="#D7ECE6" stopOpacity="0.95" />
          <stop offset="1" stopColor="#D7ECE6" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Soft ground shadow ellipse */}
      <ellipse cx="160" cy="169" rx="116" ry="10.5" fill={`url(#${shadowGradId})`} className="dark:opacity-20" />

      {/* Outer card frame */}
      <rect
        x="48"
        y="46"
        width="224"
        height="122"
        rx="20"
        className="fill-[#E7F5F1] stroke-[#D7ECE6] dark:fill-[#1A2D2A] dark:stroke-[#27423E]"
        strokeWidth="1.5"
      />

      {/* Crisp white inner card face */}
      <rect
        x="54"
        y="52"
        width="212"
        height="110"
        rx="15"
        className="fill-white dark:fill-[#14201F]"
      />

      {/* Pale mint card header band */}
      <rect
        x="68"
        y="62"
        width="174"
        height="16"
        rx="5"
        className="fill-[#C8E7DF] dark:fill-[#1D3935]"
      />

      {/* Left portrait frame */}
      <g>
        <rect
          x="68"
          y="90"
          width="54"
          height="58"
          rx="10"
          className="fill-[#E4F4F0] dark:fill-[#1D3330]"
        />
        {/* Shoulders / teal shirt */}
        <path
          d="M74 148c0-11 9.5-18 21-18s21 7 21 18H74Z"
          className="fill-[#1CA28B] dark:fill-[#14B8A6]"
        />
        {/* Neck */}
        <rect
          x="90.5"
          y="123"
          width="9"
          height="10"
          rx="3"
          fill="#F5DAC2"
        />
        {/* Ears */}
        <circle cx="83.5" cy="113" r="3" fill="#F1D0B5" />
        <circle cx="106.5" cy="113" r="3" fill="#F1D0B5" />
        {/* Head */}
        <ellipse cx="95" cy="112" rx="11.5" ry="13.5" fill="#F7DEC7" />
        {/* Hair */}
        <path
          d="M83.2 110.5c0-8.6 5.1-13.5 12-13.5 6.8 0 11.6 4.7 11.6 13.5 0 1.4-.2 2.4-.5 2.9-.8-4.7-3.4-7.4-7.7-7.8-4.2-.4-7.6.2-10.3-.6-2.4-.7-3.9 2.3-4.6 7.5-.3-.6-.5-1.3-.5-2Z"
          fill="#263B3D"
        />
      </g>

      {/* Visible name & subtitle lines */}
      <rect
        x="134"
        y="93"
        width="64"
        height="5.5"
        rx="2.75"
        className="fill-[#6D7D83] dark:fill-zinc-300"
      />
      <rect
        x="134"
        y="105"
        width="44"
        height="4.5"
        rx="2.25"
        className="fill-[#BDC8CC] dark:fill-zinc-500"
      />

      {/* Blurred sensitive ID number bars */}
      <g filter={`url(#${blurTextId})`} opacity="0.88">
        <rect
          x="132"
          y="119"
          width="68"
          height="9"
          rx="4.5"
          className="fill-[#6E7072] dark:fill-zinc-400"
        />
        <rect
          x="132"
          y="136"
          width="68"
          height="9"
          rx="4.5"
          className="fill-[#6E7072] dark:fill-zinc-400"
        />
      </g>

      {/* Blurred QR code block */}
      <g filter={`url(#${blurQrId})`} opacity="0.82" className="fill-[#4E5154] dark:fill-zinc-400">
        {/* Top-left finder */}
        <rect x="212" y="106" width="12" height="12" rx="1.5" />
        <rect x="214.5" y="108.5" width="7" height="7" className="fill-white dark:fill-[#14201F]" />
        <rect x="216.3" y="110.3" width="3.4" height="3.4" />
        {/* Top-right finder */}
        <rect x="236" y="106" width="12" height="12" rx="1.5" />
        <rect x="238.5" y="108.5" width="7" height="7" className="fill-white dark:fill-[#14201F]" />
        <rect x="240.3" y="110.3" width="3.4" height="3.4" />
        {/* Bottom-left finder */}
        <rect x="212" y="130" width="12" height="12" rx="1.5" />
        <rect x="214.5" y="132.5" width="7" height="7" className="fill-white dark:fill-[#14201F]" />
        <rect x="216.3" y="134.3" width="3.4" height="3.4" />
        {/* QR data modules */}
        <rect x="227" y="107" width="4" height="4" />
        <rect x="228" y="114" width="5" height="5" />
        <rect x="213" y="121" width="6" height="6" />
        <rect x="222" y="120" width="5" height="4" />
        <rect x="230" y="122" width="6" height="5" />
        <rect x="240" y="121" width="7" height="5" />
        <rect x="227" y="130" width="5" height="5" />
        <rect x="235" y="129" width="6" height="6" />
        <rect x="243" y="131" width="5" height="4" />
        <rect x="228" y="138" width="6" height="4" />
        <rect x="237" y="137" width="4" height="5" />
        <rect x="243" y="138" width="5" height="4" />
      </g>

      {/* Celebration / protection burst dashes top-right of shield */}
      <g className="stroke-[#007B66] dark:stroke-teal-400" strokeWidth="3.6" strokeLinecap="round">
        <line x1="251" y1="21" x2="253" y2="11" />
        <line x1="260" y1="26" x2="269" y2="17" />
        <line x1="266" y1="36" x2="275" y2="33" />
      </g>

      {/* Floating shield badge with soft outer halo */}
      <g>
        <path
          d="M233 28c10.5 7 21.5 9.2 28.5 9.8v23.4c0 17.8-12 31.6-28.5 38.2-16.5-6.6-28.5-20.4-28.5-38.2V37.8c7-.6 18-2.8 28.5-9.8Z"
          className="fill-[#E7F5F1] dark:fill-[#0E2421]"
        />
        <path
          d="M233 34c8.7 5.7 17.8 7.6 23.6 8.1v19.2c0 14.6-9.8 26-23.6 31.5-13.8-5.5-23.6-16.9-23.6-31.5V42.1c5.8-.5 14.9-2.4 23.6-8.1Z"
          fill={`url(#${shieldGradId})`}
        />
        <path
          d="M223.8 62.6l6.2 6.2 12.6-12.8"
          stroke="#FFFFFF"
          strokeWidth="5.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
    </svg>
  );
}

function BlurScanIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M3 7V5a2 2 0 0 1 2-2h2M13 3h2a2 2 0 0 1 2 2v2M17 13v2a2 2 0 0 1-2 2h-2M7 17H5a2 2 0 0 1-2-2v-2"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M10 13.4c-.3-.18-3.1-1.9-3.1-3.9a1.85 1.85 0 0 1 3.1-1.2 1.85 1.85 0 0 1 3.1 1.2c0 2-2.8 3.72-3.1 3.9Z"
        className="fill-[#007B66] dark:fill-teal-400"
      />
    </svg>
  );
}

function SmoothRingSpinner() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      className="h-[18px] w-[18px] shrink-0 animate-spin motion-reduce:animate-none"
    >
      <circle
        cx="10"
        cy="10"
        r="7.5"
        className="stroke-[#D4E2DF] dark:stroke-[#2A3B39]"
        strokeWidth="2.4"
      />
      <path
        d="M10 2.5a7.5 7.5 0 0 1 7.5 7.5"
        className="stroke-[#007B66] dark:stroke-teal-400"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function PrivacyProtectionOverlay({
  publishStage,
  publishProgress,
  blurProgress,
  hasBlurStep,
  editingReport,
  isLost,
}: PrivacyProtectionOverlayProps) {
  const isBlurring = publishStage === "blurring";
  const isDone = publishStage === "done";
  const isPosting = publishStage === "posting";
  const useTealTheme = hasBlurStep || isBlurring || isDone || !isLost;

  const progressPct = Math.round(Math.min(100, Math.max(0, publishProgress)));
  const activeChevrons = isDone ? 6 : isPosting ? 5 : 3;

  const headline = isDone
    ? editingReport
      ? "Changes saved!"
      : "Report published!"
    : isBlurring
      ? blurProgress && blurProgress.total > 1
        ? `Protecting ID photo ${blurProgress.current} of ${blurProgress.total}`
        : "Protecting your ID photo"
      : editingReport
        ? "Saving your changes"
        : "Publishing your report";

  const description = isDone
    ? "Your listing is now live on ReFind."
    : isBlurring
      ? "We’re hiding sensitive numbers, QR codes and private details before publishing."
      : publishProgress >= 95
        ? "Still finishing indexing — hang tight, almost ready."
        : "Almost done — your report will appear in the community feed shortly.";

  const cardLabel = isDone
    ? "Complete"
    : isBlurring
      ? "Protecting privacy"
      : publishProgress >= 95
        ? "Finalizing..."
        : "Uploading & indexing";

  const cardDetail = isDone
    ? hasBlurStep
      ? "Sensitive details hidden and published."
      : "Listing saved successfully."
    : isBlurring
      ? "Blurring sensitive details (QR, numbers, etc.)..."
      : publishProgress >= 95
        ? "Wrapping up search indexing..."
        : "Publishing your report securely...";

  const accentBg = useTealTheme
    ? "bg-[#007B66] dark:bg-teal-400"
    : "bg-[#D44800] dark:bg-orange-400";
  const accentText = useTealTheme
    ? "text-[#007B66] dark:text-teal-400"
    : "text-[#D44800] dark:text-orange-400";

  return (
    <div
      role="status"
      aria-live="polite"
      className="absolute inset-0 z-30 flex flex-col items-center overflow-y-auto rounded-[28px] bg-white px-5 py-6 text-center sm:px-8 sm:py-8 dark:bg-[#121919]"
    >
      <div className="my-auto flex w-full max-w-[420px] flex-col items-center">
      {/* Hero visual */}
      {hasBlurStep || isBlurring ? (
        <div className="mb-3 sm:mb-4">
          <IdCardPrivacyIllustration />
        </div>
      ) : (
        <div className="relative mb-5 flex h-16 w-16 items-center justify-center">
          {!isDone && (
            <span
              className={`absolute inset-0 animate-ping rounded-full opacity-20 motion-reduce:animate-none ${accentBg}`}
            />
          )}
          <span
            className={`relative flex h-16 w-16 items-center justify-center rounded-2xl ${
              isDone || useTealTheme
                ? "bg-[#E2F4EE] text-[#007B66] dark:bg-[#0D3530] dark:text-teal-300"
                : "bg-[#FFF1EB] text-[#D44800] dark:bg-[#2E160B] dark:text-orange-300"
            }`}
          >
            {isDone ? (
              <Check className="h-7 w-7 stroke-[2.5]" />
            ) : (
              <ShieldCheck className="h-7 w-7" />
            )}
          </span>
        </div>
      )}

      {/* Title & copy */}
      <h3 className="text-balance text-[25px] font-extrabold leading-[1.16] tracking-[-0.025em] text-[#0E1721] sm:text-[30px] dark:text-white">
        {headline}
      </h3>

      <p className="mt-2.5 max-w-[36ch] text-balance text-[14.5px] leading-[1.5] text-[#45505B] sm:text-[15.5px] dark:text-zinc-400">
        {description}
      </p>

      {/* Step track bar: Blur ID  > > > > > >  Publish */}
      {hasBlurStep && (
        <div className="mt-6 flex w-full max-w-[400px] items-center justify-between gap-1.5 rounded-full border border-[#E2E8E6] bg-white p-1.5 sm:mt-7 sm:gap-2 dark:border-[#243433] dark:bg-[#0F1716]">
          <span
            className={`inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-3.5 py-2 text-[13px] font-bold transition-colors sm:px-5 sm:text-[13.5px] ${
              isBlurring
                ? "bg-[#DFF4EE] text-[#0E1721] dark:bg-[#0D3530] dark:text-teal-50"
                : "bg-[#E9F7F3] text-[#007B66] dark:bg-[#0B2E2B] dark:text-teal-300"
            }`}
          >
            {isBlurring ? (
              <BlurScanIcon className="h-[17px] w-[17px] shrink-0 text-[#0E1721] dark:text-teal-100" />
            ) : (
              <Check className="h-4 w-4 shrink-0 stroke-[2.75]" />
            )}
            <span>Blur ID</span>
          </span>

          <span
            aria-hidden="true"
            className="flex min-w-0 flex-1 items-center justify-center gap-0.5 sm:gap-1"
          >
            {[0, 1, 2, 3, 4, 5].map((idx) => (
              <ChevronRight
                key={idx}
                className={`h-4 w-4 shrink-0 stroke-[3.2] transition-colors sm:h-[17px] sm:w-[17px] ${
                  idx < activeChevrons
                    ? "text-[#007B66] dark:text-teal-400"
                    : "text-[#D4DDE0] dark:text-[#2A3A38]"
                }`}
              />
            ))}
          </span>

          <span
            className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-2 text-[13px] font-semibold transition-colors sm:px-5 sm:text-[13.5px] ${
              isDone
                ? "bg-[#DFF4EE] text-[#007B66] dark:bg-[#0D3530] dark:text-teal-300"
                : isPosting
                  ? "bg-[#DFF4EE] text-[#0E1721] dark:bg-[#0D3530] dark:text-teal-50"
                  : "bg-[#F3F5F5] text-[#64748B] dark:bg-[#1A2423] dark:text-zinc-400"
            }`}
          >
            {isDone ? (
              <Check className="h-4 w-4 shrink-0 stroke-[2.75]" />
            ) : (
              <Send className="h-[15px] w-[15px] shrink-0" />
            )}
            <span>{editingReport ? "Save" : "Publish"}</span>
          </span>
        </div>
      )}

      {/* Privacy progress panel */}
      <div className="mt-4 w-full max-w-[400px] rounded-2xl border border-[#DCECE7] bg-[#EFF7F5] px-4 py-3.5 text-left sm:px-5 sm:py-4 dark:border-[#1E3633] dark:bg-[#0F1E1C]">
        <div className="flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-2 text-[15px] font-bold text-[#0E1721] dark:text-white">
            <ShieldCheck className={`h-5 w-5 shrink-0 ${accentText}`} />
            <span>{cardLabel}</span>
          </span>
          <span
            className={`tabular-nums text-[15px] font-bold ${
              isDone ? accentText : "text-[#0E1721] dark:text-white"
            }`}
          >
            {progressPct}%
          </span>
        </div>

        <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-[#DCE4E7] dark:bg-[#223230]">
          <div
            className={`h-full rounded-full transition-[width] ease-out ${
              isDone ? "duration-150" : "duration-200"
            } ${accentBg}`}
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <div className="mt-3 flex items-center gap-2.5 text-[13px] text-[#3F4A55] sm:text-[13.5px] dark:text-zinc-300">
          {isDone ? (
            <Check className={`h-[17px] w-[17px] shrink-0 stroke-[2.75] ${accentText}`} />
          ) : (
            <SmoothRingSpinner />
          )}
          <span className="min-w-0 truncate">{cardDetail}</span>
        </div>
      </div>

      {/* Bottom reassurance line */}
      {hasBlurStep && (
        <p className="mt-5 inline-flex items-center justify-center gap-2 text-[13.5px] text-[#3F4B57] sm:text-[14.5px] dark:text-zinc-300">
          <Info className="h-[19px] w-[19px] shrink-0 text-[#007B66] dark:text-teal-400" />
          <span>Your name and face photo remain visible.</span>
        </p>
      )}
      </div>
    </div>
  );
}
