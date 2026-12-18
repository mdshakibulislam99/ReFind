import React, { useEffect, useRef, useState } from "react";
import {
  Check,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { ModalFrame } from "@/components/ModalFrame";
import {
  applyRedactionBlur,
  type DocumentPrivacyScan,
  type RedactionRegion,
} from "@/lib/privacyBlur";

interface DocumentBlurModalProps {
  open: boolean;
  onClose: () => void;
  originalDataUrl: string;
  scan: DocumentPrivacyScan | null;
  onRescan: () => Promise<DocumentPrivacyScan | null>;
  onApply: (
    nextRegions: RedactionRegion[],
    blurredResult: { blob: Blob; dataUrl: string },
  ) => void;
}

export function DocumentBlurModal({
  open,
  onClose,
  originalDataUrl,
  scan,
  onRescan,
  onApply,
}: DocumentBlurModalProps) {
  const [regions, setRegions] = useState<RedactionRegion[]>(scan?.regions ?? []);
  const [previewUrl, setPreviewUrl] = useState<string>(originalDataUrl);
  const [rendering, setRendering] = useState(false);
  const [rescanning, setRescanning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [drawStart, setDrawStart] = useState<{ x: number; y: number } | null>(
    null,
  );
  const [drawCurrent, setDrawCurrent] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const imgBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setRegions(scan?.regions ?? []);
    setError(null);
  }, [open, scan]);

  useEffect(() => {
    if (!open || !originalDataUrl) return;
    let active = true;
    setRendering(true);
    void applyRedactionBlur(originalDataUrl, regions)
      .then((res) => {
        if (active) setPreviewUrl(res.dataUrl);
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof Error ? err.message : "Could not render blur preview.",
          );
        }
      })
      .finally(() => {
        if (active) setRendering(false);
      });
    return () => {
      active = false;
    };
  }, [open, originalDataUrl, regions]);

  function getRelativeCoords(e: React.PointerEvent<HTMLDivElement>): {
    x: number;
    y: number;
  } {
    const el = imgBoxRef.current;
    if (!el) return { x: 0, y: 0 };
    const rect = el.getBoundingClientRect();
    const x = Math.max(
      0,
      Math.min(1000, Math.round(((e.clientX - rect.left) / rect.width) * 1000)),
    );
    const y = Math.max(
      0,
      Math.min(1000, Math.round(((e.clientY - rect.top) / rect.height) * 1000)),
    );
    return { x, y };
  }

  function handlePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getRelativeCoords(e);
    setDrawStart(pt);
    setDrawCurrent(pt);
  }

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!drawStart) return;
    setDrawCurrent(getRelativeCoords(e));
  }

  function handlePointerUp() {
    if (!drawStart || !drawCurrent) {
      setDrawStart(null);
      setDrawCurrent(null);
      return;
    }
    const xmin = Math.min(drawStart.x, drawCurrent.x);
    const xmax = Math.max(drawStart.x, drawCurrent.x);
    const ymin = Math.min(drawStart.y, drawCurrent.y);
    const ymax = Math.max(drawStart.y, drawCurrent.y);

    setDrawStart(null);
    setDrawCurrent(null);

    if (xmax - xmin < 18 || ymax - ymin < 14) return;
    setRegions((prev) => [
      ...prev,
      {
        id: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label: "Manual blur area",
        category: "other",
        ymin,
        xmin,
        ymax,
        xmax,
        source: "manual",
        enabled: true,
      },
    ]);
  }

  async function handleRescan() {
    if (rescanning) return;
    setError(null);
    setRescanning(true);
    try {
      const next = await onRescan();
      if (next) {
        setRegions(next.regions);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not re-analyze document.",
      );
    } finally {
      setRescanning(false);
    }
  }

  async function handleConfirm() {
    setError(null);
    setRendering(true);
    try {
      const result = await applyRedactionBlur(originalDataUrl, regions);
      onApply(regions, result);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not apply blurred photo.",
      );
    } finally {
      setRendering(false);
    }
  }

  const draftRect =
    drawStart && drawCurrent
      ? {
          left: `${Math.min(drawStart.x, drawCurrent.x) / 10}%`,
          top: `${Math.min(drawStart.y, drawCurrent.y) / 10}%`,
          width: `${Math.abs(drawCurrent.x - drawStart.x) / 10}%`,
          height: `${Math.abs(drawCurrent.y - drawStart.y) / 10}%`,
        }
      : null;

  const activeCount = regions.filter((r) => r.enabled).length;

  return (
    <ModalFrame
      open={open}
      onClose={onClose}
      ariaLabel="Smart Identity Privacy Blur Editor"
      maxWidthClassName="max-w-2xl"
    >
      <div className="flex max-h-[90vh] flex-col bg-white dark:bg-[#151A1A]">
        <div className="flex items-center justify-between gap-3 border-b border-[#E4E1D8] px-5 py-4 dark:border-[#272F2F]">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4.5 w-4.5 text-[#0F766E] dark:text-teal-400" />
            <div>
              <h3 className="font-heading text-base font-bold text-[#18181B] dark:text-white">
                Smart Document Privacy Blur
              </h3>
              <p className="text-[11px] text-[#71717A] dark:text-zinc-400">
                Sensitive numbers &amp; codes are blurred; photo &amp; name stay
                clear.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close privacy blur editor"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#71717A] hover:bg-[#F4F2EC] hover:text-[#18181B] dark:hover:bg-[#1D2424] dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#0F766E]/25 bg-[#E6F4F1]/60 px-3.5 py-2.5 text-xs dark:border-teal-900/50 dark:bg-[#0B2E2B]/50">
            <div className="flex items-center gap-2 text-[#0F766E] dark:text-teal-300">
              <Lock className="h-3.5 w-3.5 shrink-0" />
              <span className="font-semibold">
                {activeCount > 0
                  ? `${activeCount} sensitive region${activeCount === 1 ? "" : "s"} hidden`
                  : "No blur regions active — drag on photo to hide any field"}
              </span>
            </div>
            <button
              type="button"
              disabled={rescanning}
              onClick={handleRescan}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0F766E] shadow-2xs transition hover:bg-[#F8F7F4] disabled:opacity-50 dark:bg-[#151A1A] dark:text-teal-300"
            >
              {rescanning ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <RefreshCw className="h-3 w-3" />
              )}
              <span>{rescanning ? "Scanning..." : "Re-scan AI"}</span>
            </button>
          </div>

          {/* Interactive Canvas Preview (drag to draw extra blur box) */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-[#71717A] dark:text-zinc-400">
              <span className="inline-flex items-center gap-1">
                <Plus className="h-3 w-3 text-[#0F766E] dark:text-teal-400" />
                Drag across any detail on the photo to add an extra blur box
              </span>
              {rendering && (
                <span className="inline-flex items-center gap-1 text-[#0F766E] dark:text-teal-300">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  Updating...
                </span>
              )}
            </div>

            <div className="flex justify-center overflow-hidden rounded-xl border border-[#E4E1D8] bg-[#FAF9F6] p-2 dark:border-[#272F2F] dark:bg-[#0E1111]">
              <div
                ref={imgBoxRef}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                className="relative inline-block max-h-[44vh] cursor-crosshair select-none overflow-hidden rounded-lg touch-none"
              >
                <img
                  src={previewUrl}
                  alt="Protected document preview"
                  draggable={false}
                  className="block max-h-[44vh] w-auto max-w-full object-contain"
                />
                {draftRect && (
                  <div
                    style={draftRect}
                    className="pointer-events-none absolute rounded border-2 border-[#0F766E] bg-[#0F766E]/25"
                  />
                )}
              </div>
            </div>
          </div>

          {scan?.keptVisible && scan.keptVisible.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#52525B] dark:text-zinc-400">
              <span className="inline-flex items-center gap-1 font-semibold text-[#18181B] dark:text-zinc-200">
                <Sparkles className="h-3 w-3 text-[#0F766E] dark:text-teal-400" />
                Kept visible for owner recognition:
              </span>
              <span>{scan.keptVisible.join(", ")}</span>
            </div>
          )}

          {/* Region toggles */}
          <div className="space-y-2">
            <p className="text-xs font-semibold text-[#18181B] dark:text-white">
              Protected fields ({regions.length})
            </p>
            {regions.length === 0 ? (
              <p className="rounded-xl border border-dashed border-[#E4E1D8] px-3.5 py-3 text-xs text-[#71717A] dark:border-[#272F2F] dark:text-zinc-400">
                No boxes yet. Drag a rectangle over any sensitive text or number
                above to blur it.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {regions.map((region) => (
                  <div
                    key={region.id}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs transition ${
                      region.enabled
                        ? "border-[#0F766E]/35 bg-[#E6F4F1] text-[#0F766E] dark:border-teal-800 dark:bg-[#0B2E2B] dark:text-teal-300"
                        : "border-[#E4E1D8] bg-[#FAF9F6] text-[#71717A] line-through dark:border-[#272F2F] dark:bg-[#0F1414]"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setRegions((prev) =>
                          prev.map((r) =>
                            r.id === region.id
                              ? { ...r, enabled: !r.enabled }
                              : r,
                          ),
                        )
                      }
                      className="inline-flex items-center gap-1 font-medium"
                      title={
                        region.enabled
                          ? "Click to unblur this field"
                          : "Click to blur this field"
                      }
                    >
                      {region.enabled ? (
                        <EyeOff className="h-3 w-3 shrink-0" />
                      ) : (
                        <Eye className="h-3 w-3 shrink-0" />
                      )}
                      <span>{region.label}</span>
                    </button>

                    {region.source === "manual" && (
                      <button
                        type="button"
                        onClick={() =>
                          setRegions((prev) =>
                            prev.filter((r) => r.id !== region.id),
                          )
                        }
                        aria-label="Delete manual blur region"
                        className="ml-0.5 rounded p-0.5 text-[#C2410C] hover:bg-black/5 dark:text-orange-400"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {error && (
            <div className="rounded-xl border border-[#C2410C]/30 bg-[#FFF1EB] px-3.5 py-2.5 text-xs text-[#9A3412] dark:border-orange-900/50 dark:bg-[#2E160B] dark:text-orange-200">
              {error}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-[#E4E1D8] px-5 py-3.5 dark:border-[#272F2F]">
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-xl border border-[#E4E1D8] px-4 text-xs font-semibold text-[#18181B] transition hover:bg-[#F8F7F4] dark:border-[#272F2F] dark:text-zinc-200 dark:hover:bg-[#1D2424]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={rendering || rescanning}
            onClick={handleConfirm}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#0F766E] px-4 text-xs font-semibold text-white transition hover:bg-[#0D5E57] disabled:opacity-60"
          >
            <Check className="h-3.5 w-3.5" />
            <span>Save Protected Photo</span>
          </button>
        </div>
      </div>
    </ModalFrame>
  );
}
