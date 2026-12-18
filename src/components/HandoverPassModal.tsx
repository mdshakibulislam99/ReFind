import React, { useMemo, useState } from "react";
import { Check, CheckCircle2, Copy, X } from "lucide-react";
import { ModalFrame } from "@/components/ModalFrame";
import { useToast } from "@/components/ToastProvider";
import { formatReportLocation } from "@/lib/geo";
import type { ItemReport } from "@/types/refind";

interface HandoverPassModalProps {
  open: boolean;
  onClose: () => void;
  report: ItemReport;
  handoverCode?: string | null;
}

/**
 * Deterministic 11x11 verification matrix derived from the handover code,
 * matching the Flutter HandoverPassSheet ticket.
 */
function HandoverCodeMatrix({ code }: { code: string }) {
  const cells = useMemo(() => {
    const grid = 11;
    const filled: boolean[][] = Array.from({ length: grid }, () =>
      Array.from({ length: grid }, () => false),
    );

    const drawFinder = (ox: number, oy: number) => {
      for (let y = 0; y < 3; y++) {
        for (let x = 0; x < 3; x++) {
          const isBorder = x === 0 || y === 0 || x === 2 || y === 2;
          const isCenter = x === 1 && y === 1;
          if (isBorder || isCenter) {
            filled[oy + y][ox + x] = true;
          }
        }
      }
    };

    drawFinder(0, 0);
    drawFinder(grid - 3, 0);
    drawFinder(0, grid - 3);

    let hash = 2166136261;
    for (let i = 0; i < code.length; i++) {
      hash ^= code.charCodeAt(i);
      hash = Math.imul(hash, 16777619) >>> 0;
    }

    for (let y = 0; y < grid; y++) {
      for (let x = 0; x < grid; x++) {
        const inTopLeft = x < 4 && y < 4;
        const inTopRight = x >= grid - 4 && y < 4;
        const inBotLeft = x < 4 && y >= grid - 4;
        if (inTopLeft || inTopRight || inBotLeft) continue;

        const bitIdx = (y * grid + x) % 31;
        const mixed = (hash ^ (y * 73 + x * 31)) >>> (bitIdx % 16);
        if ((mixed & 1) === 1) {
          filled[y][x] = true;
        }
      }
    }
    return filled;
  }, [code]);

  return (
    <svg
      viewBox="0 0 110 110"
      className="h-32 w-32"
      role="img"
      aria-label={`Verification pattern for ${code}`}
    >
      <rect width="110" height="110" fill="#ffffff" />
      {cells.map((row, y) =>
        row.map((on, x) =>
          on ? (
            <rect
              key={`${x}-${y}`}
              x={x * 10 + 0.5}
              y={y * 10 + 0.5}
              width={9}
              height={9}
              rx={1}
              fill="#111827"
            />
          ) : null,
        ),
      )}
    </svg>
  );
}

export function HandoverPassModal({
  open,
  onClose,
  report,
  handoverCode,
}: HandoverPassModalProps) {
  const { showToast } = useToast();
  const [copied, setCopied] = useState(false);

  const code =
    handoverCode ??
    report.handoverCode ??
    `HND-${report.caseCode.split("-").pop() ?? "0000"}`;
  const locationLabel = formatReportLocation(report);
  const statusLabel =
    report.status === "reunited"
      ? "Returned & Closed"
      : handoverCode || report.claimStatus === "approved"
        ? "Approved for Pickup"
        : "Pending Owner Confirmation";

  function handleCopy() {
    void navigator.clipboard?.writeText(code);
    setCopied(true);
    showToast(`Pickup code ${code} copied`, "success");
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <ModalFrame
      open={open}
      onClose={onClose}
      ariaLabel={`Handover Pass ${code}`}
      maxWidthClassName="max-w-md"
    >
      <div className="space-y-4 p-6">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-[#18181B] dark:text-white">
              Handover Pass
            </h2>
            <p className="text-xs font-semibold text-[#0F766E] dark:text-teal-400">
              {statusLabel} · {report.caseCode}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close handover pass"
            onClick={onClose}
            className="rounded-lg p-1 text-[#71717A] hover:bg-[#F8F7F4] dark:hover:bg-[#1D2424]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex flex-col items-center rounded-2xl border border-[#E4E1D8] bg-[#F8F7F4] p-5 text-center dark:border-[#272F2F] dark:bg-[#0E1111]">
          <div className="rounded-xl border border-[#E4E1D8] bg-white p-3">
            <HandoverCodeMatrix code={code} />
          </div>
          <p className="mt-3 font-mono text-2xl font-bold text-[#18181B] dark:text-white">
            {code}
          </p>
          <p className="mt-1 text-xs text-[#71717A] dark:text-zinc-400">
            Show this code in person near {locationLabel}
          </p>
          <button
            type="button"
            onClick={handleCopy}
            className="mt-3 inline-flex items-center gap-1.5 rounded-xl border border-[#E4E1D8] bg-white px-3.5 py-2 text-xs font-semibold text-[#18181B] hover:bg-[#F8F7F4] dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-zinc-200"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-[#0F766E]" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            {copied ? "Copied" : "Copy pickup code"}
          </button>
        </div>

        <div className="space-y-2 border-t border-[#E4E1D8] pt-3 text-xs text-[#52525B] dark:border-[#272F2F] dark:text-zinc-400">
          <p className="font-semibold text-[#18181B] dark:text-zinc-200">
            Safe pickup checklist
          </p>
          <div className="flex items-start gap-2">
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0F766E] dark:text-teal-400" />
            <span>Meet in a well-lit public location or staffed desk.</span>
          </div>
          <div className="flex items-start gap-2">
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0F766E] dark:text-teal-400" />
            <span>Match the pickup code before handing over the item.</span>
          </div>
        </div>
      </div>
    </ModalFrame>
  );
}
