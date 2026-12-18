import React, { useEffect, useState } from "react";
import {
  Camera,
  CheckCircle2,
  KeyRound,
  Loader2,
  Lock,
  Upload,
  X,
} from "lucide-react";
import { FitImage } from "@/components/FitImage";
import { ModalFrame } from "@/components/ModalFrame";
import { compressImageFile } from "@/lib/matching";
import type { ItemReport, ReportClaim } from "@/types/refind";

interface HandoverCompletionModalProps {
  open: boolean;
  onClose: () => void;
  report: ItemReport;
  claim: ReportClaim | null;
  onConfirm: (note: string, photoBlob: Blob | null) => Promise<void>;
}

const DEFAULT_HANDOVER_NOTE =
  "Handed over in person after verifying ownership.";

export function HandoverCompletionModal({
  open,
  onClose,
  report,
  claim,
  onConfirm,
}: HandoverCompletionModalProps) {
  const [note, setNote] = useState(DEFAULT_HANDOVER_NOTE);
  const [photo, setPhoto] = useState<{
    blob: Blob;
    previewUrl: string;
  } | null>(null);
  const [compressing, setCompressing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setNote(DEFAULT_HANDOVER_NOTE);
    setPhoto(null);
    setError(null);
  }, [claim?.id, open, report.id]);

  const claimantLabel = claim?.claimantName?.trim() || "the verified claimant";
  const handoverCode = claim?.handoverCode ?? report.handoverCode;

  async function handlePhotoSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Please select a JPEG, PNG, or WebP photo.");
      return;
    }
    setError(null);
    setCompressing(true);
    try {
      const { blob, dataUrl } = await compressImageFile(file);
      setPhoto({ blob, previewUrl: dataUrl });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not process selected photo.",
      );
    } finally {
      setCompressing(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting || compressing) return;
    setError(null);
    setSubmitting(true);
    try {
      await onConfirm(note.trim() || DEFAULT_HANDOVER_NOTE, photo?.blob ?? null);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not complete handover. Please try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <ModalFrame
      open={open}
      onClose={() => {
        if (!submitting) onClose();
      }}
      ariaLabel="Mark as Claimed and Save Handover Record"
      maxWidthClassName="max-w-md"
    >
      <div className="flex items-center justify-between border-b border-[#E4E1D8] px-5 py-4 dark:border-[#272F2F]">
        <div className="flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 text-[#0F766E] dark:text-teal-400" />
          <h3 className="font-heading text-base font-bold text-[#18181B] dark:text-white">
            Mark as Claimed &amp; Handed Over
          </h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          disabled={submitting}
          aria-label="Close handover modal"
          className="flex h-8 w-8 items-center justify-center rounded-lg text-[#71717A] transition hover:bg-[#F4F2EC] hover:text-[#18181B] disabled:opacity-50 dark:hover:bg-[#1D2424] dark:hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <form
        onSubmit={handleSubmit}
        className="max-h-[calc(92vh-4rem)] space-y-4 overflow-y-auto p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E4E1D8] bg-[#FAF9F6] px-3.5 py-2.5 dark:border-[#272F2F] dark:bg-[#0F1414]">
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-[#71717A] dark:text-zinc-400">
              Handing over to
            </p>
            <p className="truncate text-sm font-bold text-[#18181B] dark:text-white">
              {claimantLabel}
            </p>
          </div>
          {handoverCode && (
            <span className="inline-flex items-center gap-1 rounded-lg bg-[#E6F4F1] px-2.5 py-1 font-mono text-xs font-bold tabular-nums text-[#0F766E] dark:bg-[#0B2E2B] dark:text-teal-300">
              <KeyRound className="h-3.5 w-3.5 shrink-0" />
              <span>{handoverCode}</span>
            </span>
          )}
        </div>

        {error && (
          <div className="rounded-xl border border-[#C2410C]/30 bg-[#FFF1EB] px-3.5 py-2.5 text-xs text-[#9A3412] dark:border-orange-900/50 dark:bg-[#2E160B] dark:text-orange-200">
            {error}
          </div>
        )}

        <div className="space-y-2.5 rounded-xl border border-[#E4E1D8] bg-[#FAF9F6] p-3.5 dark:border-[#272F2F] dark:bg-[#0F1414]">
          <div>
            <p className="flex items-center gap-1.5 text-xs font-semibold text-[#18181B] dark:text-white">
              <Camera className="h-3.5 w-3.5 text-[#0F766E] dark:text-teal-400" />
              <span>Handover security photo (recommended)</span>
            </p>
            <p className="mt-0.5 text-[11px] leading-relaxed text-[#71717A] dark:text-zinc-400">
              Take or upload a photo of the recipient holding the returned item
              as a secure handover record.
            </p>
          </div>

          {photo ? (
            <div className="space-y-2">
              <div className="relative overflow-hidden rounded-xl border border-[#0F766E]/30 bg-white dark:border-teal-900/50 dark:bg-[#151A1A]">
                <FitImage
                  src={photo.previewUrl}
                  alt="Handover security photo preview"
                  backdrop="blur"
                  className="h-52 w-full"
                />
                <button
                  type="button"
                  onClick={() => setPhoto(null)}
                  disabled={submitting}
                  aria-label="Remove handover photo"
                  className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-lg bg-black/70 px-2 py-1 text-[11px] font-semibold text-white transition hover:bg-black/85 disabled:opacity-50"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>Remove</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <label className="flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#0F766E]/40 bg-white px-3 py-2.5 text-xs font-semibold text-[#0F766E] transition hover:border-[#0F766E] hover:bg-[#E6F4F1]/50 dark:border-teal-800 dark:bg-[#151A1A] dark:text-teal-300 dark:hover:bg-[#0B2E2B]/50">
                {compressing ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Camera className="h-4 w-4 shrink-0" />
                )}
                <span>Take Camera Photo</span>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handlePhotoSelect}
                  disabled={compressing || submitting}
                  className="hidden"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#D4D0C5] bg-white px-3 py-2.5 text-xs font-semibold text-[#18181B] transition hover:border-[#0F766E] hover:text-[#0F766E] dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-zinc-200 dark:hover:border-teal-500">
                {compressing ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Upload className="h-4 w-4 shrink-0 text-[#0F766E] dark:text-teal-400" />
                )}
                <span>Upload Photo</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handlePhotoSelect}
                  disabled={compressing || submitting}
                  className="hidden"
                />
              </label>
            </div>
          )}

          <div className="flex items-start gap-2 rounded-lg border border-[#0F766E]/20 bg-[#E6F4F1]/70 px-3 py-2 text-[11px] leading-snug text-[#0F766E] dark:border-teal-900/50 dark:bg-[#0B2E2B]/60 dark:text-teal-300">
            <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              Private security record: Only you (finder) and{" "}
              <span className="font-semibold">{claimantLabel}</span> (verified
              claimant) can see this photo. Other users and other claimants cannot
              access it.
            </span>
          </div>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="handover-completion-note"
            className="block text-xs font-semibold text-[#18181B] dark:text-white"
          >
            Handover note (optional)
          </label>
          <textarea
            id="handover-completion-note"
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            disabled={submitting}
            placeholder="Add pickup location, ID check, or handover details..."
            className="w-full resize-none rounded-xl border border-[#E4E1D8] bg-[#FAF9F6] px-3.5 py-2.5 text-sm text-[#18181B] placeholder:text-[#71717A] focus:border-[#0F766E] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]/15 dark:border-[#272F2F] dark:bg-[#0F1414] dark:text-white"
          />
        </div>

        <div className="flex items-center gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="h-10 rounded-xl border border-[#E4E1D8] px-4 text-xs font-semibold text-[#18181B] transition hover:bg-[#F8F7F4] disabled:opacity-50 dark:border-[#272F2F] dark:text-zinc-200 dark:hover:bg-[#1D2424]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting || compressing}
            className="flex h-10 flex-1 items-center justify-center gap-2 rounded-xl bg-[#0F766E] px-4 text-xs font-semibold text-white transition hover:bg-[#0D5E57] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <CheckCircle2 className="h-4 w-4" />
            )}
            <span>
              {submitting ? "Saving Handover..." : "Mark as Claimed & Save Record"}
            </span>
          </button>
        </div>
      </form>
    </ModalFrame>
  );
}
