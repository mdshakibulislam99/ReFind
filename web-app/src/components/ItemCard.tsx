"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  Bookmark,
  Check,
  MapPin,
  Package,
  Share2,
} from "lucide-react";
import { useRefind } from "@/context/RefindContext";
import { formatRelativeTime, formatReportLocation } from "@/lib/geo";
import { getPhotoSrc } from "@/lib/matching";
import { categoryLabel, type ItemReport } from "@/types/refind";

export function ItemCard({ report }: { report: ItemReport }) {
  const { isSaved, toggleSaved } = useRefind();
  const [copied, setCopied] = useState(false);

  const saved = isSaved(report.id);
  const photoSrc = getPhotoSrc(report.photos[0]);

  const statusBadge =
    report.status === "reunited"
      ? {
          label: "Reunited",
          cls: "bg-emerald-600 text-white",
        }
      : report.type === "lost"
        ? {
            label: "Lost",
            cls: "bg-red-600 text-white",
          }
        : {
            label: "Found",
            cls: "bg-emerald-600 text-white",
          };

  function handleShare(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    const url = `${window.location.origin}/cases/${encodeURIComponent(report.id)}`;
    void navigator.clipboard?.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <Link
      href={`/cases/${encodeURIComponent(report.id)}`}
      className="group flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs transition hover:-translate-y-0.5 hover:border-blue-300 hover:shadow-md dark:border-slate-800 dark:bg-slate-900 dark:hover:border-blue-700"
    >
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-slate-100 dark:bg-slate-800">
        {photoSrc ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={photoSrc}
            alt={report.title}
            className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-slate-400">
            <Package className="h-10 w-10 stroke-[1.5]" />
            <span className="text-xs font-medium">
              {categoryLabel(report.category)}
            </span>
          </div>
        )}

        <div className="absolute left-3 top-3 flex items-center gap-1.5">
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide shadow-xs ${statusBadge.cls}`}
          >
            {statusBadge.label}
          </span>
          {report.isMine && (
            <span className="rounded-full bg-slate-900/80 px-2 py-0.5 text-[11px] font-semibold text-white backdrop-blur-xs">
              Yours
            </span>
          )}
        </div>

        <div className="absolute right-2.5 top-2.5 flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleShare}
            title="Copy share link"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-white/90 text-slate-700 shadow-xs backdrop-blur-xs hover:bg-white dark:bg-slate-900/90 dark:text-slate-200"
          >
            {copied ? (
              <Check className="h-4 w-4 text-emerald-600" />
            ) : (
              <Share2 className="h-3.5 w-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              toggleSaved(report.id);
            }}
            title={saved ? "Remove bookmark" : "Save item"}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-white/90 text-slate-700 shadow-xs backdrop-blur-xs hover:bg-white dark:bg-slate-900/90 dark:text-slate-200"
          >
            <Bookmark
              className={`h-4 w-4 ${saved ? "fill-blue-600 text-blue-600" : ""}`}
            />
          </button>
        </div>
      </div>

      <div className="flex flex-1 flex-col justify-between p-4">
        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px] font-medium text-slate-500 dark:text-slate-400">
            <span className="font-mono">{report.caseCode}</span>
            <span>{formatRelativeTime(report.occurredAt)}</span>
          </div>

          <h3 className="line-clamp-2 text-sm font-semibold text-slate-900 group-hover:text-blue-600 dark:text-white dark:group-hover:text-blue-400">
            {report.title}
          </h3>

          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
            <span className="rounded-md bg-slate-100 px-2 py-0.5 dark:bg-slate-800">
              {categoryLabel(report.category)}
            </span>
            <span className="rounded-md bg-slate-100 px-2 py-0.5 dark:bg-slate-800">
              {report.colorName}
            </span>
            {report.brand && report.brand !== "Unbranded" && (
              <span className="rounded-md bg-slate-100 px-2 py-0.5 dark:bg-slate-800">
                {report.brand}
              </span>
            )}
          </div>
        </div>

        <div className="mt-3 flex items-center gap-1.5 border-t border-slate-100 pt-2.5 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
          <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          <span className="truncate">{formatReportLocation(report)}</span>
        </div>
      </div>
    </Link>
  );
}
