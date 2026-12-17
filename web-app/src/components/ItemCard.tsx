"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Bookmark, Check, Package, Share2 } from "lucide-react";
import { useToast } from "@/components/ToastProvider";
import { useRefind } from "@/context/RefindContext";
import { formatRelativeTime, formatReportLocation } from "@/lib/geo";
import { getPhotoSrc } from "@/lib/matching";
import { categoryLabel, type ItemReport } from "@/types/refind";

interface ItemCardProps {
  report: ItemReport;
  variant?: "editorial" | "compact";
  active?: boolean;
  onSelect?: (report: ItemReport) => void;
}

export function ItemCard({
  report,
  variant = "editorial",
  active = false,
  onSelect,
}: ItemCardProps) {
  const { isSaved, toggleSaved } = useRefind();
  const { showToast } = useToast();
  const [copied, setCopied] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  const saved = isSaved(report.id);
  const photoSrc = !imgFailed ? getPhotoSrc(report.photos[0]) : null;

  const statusMeta =
    report.status === "reunited"
      ? {
          label: "REUNITED",
          cls: "bg-[#EFEDE8] text-[#3F3F46] dark:bg-[#1D2424] dark:text-zinc-300",
        }
      : report.type === "lost"
        ? {
            label: "LOST",
            cls: "bg-[#FFF1EB] text-[#C2410C] dark:bg-[#2E160B] dark:text-orange-300",
          }
        : {
            label: "FOUND",
            cls: "bg-[#E6F4F1] text-[#0F766E] dark:bg-[#0B2E2B] dark:text-teal-300",
          };

  function handleShare(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    const url = `${window.location.origin}/cases/${encodeURIComponent(report.id)}`;
    void navigator.clipboard?.writeText(url);
    setCopied(true);
    showToast("Case link copied to clipboard", "success");
    setTimeout(() => setCopied(false), 1800);
  }

  function handleSave(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    toggleSaved(report.id);
    showToast(saved ? "Removed from saved items" : "Saved to My Cases", "info");
  }

  const locationText = formatReportLocation(report);
  const metaLine = `${categoryLabel(report.category)} · ${report.colorName} · ${locationText}`;

  if (variant === "compact") {
    const content = (
      <div
        className={`group flex items-center gap-3.5 rounded-xl border bg-white p-3 transition duration-200 ease-settle dark:bg-[#151A1A] ${
          active
            ? "border-[#0F766E] ring-1 ring-[#0F766E]/25 dark:border-teal-500"
            : "border-[#E4E1D8] hover:border-[#0F766E]/45 dark:border-[#272F2F] dark:hover:border-teal-700"
        }`}
      >
        <div className="relative h-20 w-24 shrink-0 overflow-hidden rounded-lg bg-[#EFEDE8] dark:bg-[#1D2424]">
          {photoSrc ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={photoSrc}
              alt={report.title}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-[#71717A]">
              <Package className="h-6 w-6 stroke-[1.5]" />
            </div>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span
              className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${statusMeta.cls}`}
            >
              {statusMeta.label}
            </span>
            <span className="tabular-nums text-[11px] text-[#71717A] dark:text-zinc-400">
              {formatRelativeTime(report.occurredAt)}
            </span>
          </div>
          <h3 className="mt-1 truncate text-sm font-bold text-[#18181B] group-hover:text-[#0F766E] dark:text-zinc-100 dark:group-hover:text-teal-400">
            {report.title}
          </h3>
          <p className="mt-0.5 truncate text-xs text-[#71717A] dark:text-zinc-400">
            {metaLine}
          </p>
        </div>
      </div>
    );

    if (onSelect) {
      return (
        <button
          type="button"
          onClick={() => onSelect(report)}
          className="w-full text-left"
        >
          {content}
        </button>
      );
    }

    return (
      <Link href={`/cases/${encodeURIComponent(report.id)}`} className="block">
        {content}
      </Link>
    );
  }

  return (
    <Link
      href={`/cases/${encodeURIComponent(report.id)}`}
      className="group flex flex-col overflow-hidden rounded-xl border border-[#E4E1D8] bg-white shadow-[0_1px_2px_rgba(24,24,27,0.04)] transition duration-200 ease-settle hover:-translate-y-0.5 hover:border-[#0F766E]/45 hover:shadow-md dark:border-[#272F2F] dark:bg-[#151A1A] dark:hover:border-teal-700"
    >
      {/* Photo Surface */}
      <div className="relative aspect-[16/10] w-full overflow-hidden bg-[#EFEDE8] sm:aspect-[4/3] dark:bg-[#1D2424]">
        {photoSrc ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={photoSrc}
            alt={report.title}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="h-full w-full object-cover transition duration-300 ease-settle group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-[#71717A] dark:text-zinc-400">
            <Package className="h-9 w-9 stroke-[1.5]" />
            <span className="text-xs font-medium">
              {categoryLabel(report.category)}
            </span>
          </div>
        )}

        {/* Quiet utility actions (top-right, visible on hover or when saved) */}
        <div
          className={`absolute right-2.5 top-2.5 flex items-center gap-1.5 transition-opacity duration-150 ${
            saved || copied
              ? "opacity-100"
              : "opacity-90 sm:opacity-0 sm:group-hover:opacity-100"
          }`}
        >
          <button
            type="button"
            onClick={handleShare}
            title="Copy share link"
            aria-label="Copy share link"
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-black/10 bg-white/90 text-[#18181B] shadow-xs backdrop-blur-xs transition hover:bg-white dark:border-white/10 dark:bg-[#151A1A]/90 dark:text-zinc-100"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-[#0F766E] dark:text-teal-400" />
            ) : (
              <Share2 className="h-3.5 w-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={handleSave}
            title={saved ? "Remove bookmark" : "Save item"}
            aria-label={saved ? "Remove bookmark" : "Save item"}
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-black/10 bg-white/90 text-[#18181B] shadow-xs backdrop-blur-xs transition hover:bg-white dark:border-white/10 dark:bg-[#151A1A]/90 dark:text-zinc-100"
          >
            <Bookmark
              className={`h-3.5 w-3.5 ${
                saved ? "fill-[#0F766E] text-[#0F766E] dark:fill-teal-400 dark:text-teal-400" : ""
              }`}
            />
          </button>
        </div>
      </div>

      {/* Editorial Metadata */}
      <div className="flex flex-1 flex-col justify-between p-3 sm:p-4">
        <div>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span
                className={`inline-block rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${statusMeta.cls}`}
              >
                {statusMeta.label}
              </span>
              {report.isMine && (
                <span className="text-[11px] font-semibold text-[#52525B] dark:text-zinc-400">
                  Yours
                </span>
              )}
            </div>
            <span className="tabular-nums text-[11px] font-medium text-[#71717A] dark:text-zinc-500">
              {formatRelativeTime(report.occurredAt)}
            </span>
          </div>

          <h3 className="mt-2 line-clamp-1 text-[15px] font-bold tracking-tight text-[#18181B] group-hover:text-[#0F766E] dark:text-zinc-100 dark:group-hover:text-teal-400">
            {report.title}
          </h3>

          <p className="mt-1 truncate text-xs text-[#71717A] dark:text-zinc-400">
            {metaLine}
          </p>
        </div>
      </div>
    </Link>
  );
}
