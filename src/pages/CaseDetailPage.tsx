import { isAndroidApp } from "@/lib/runtime";
import React, { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Camera,
  Check,
  CheckCircle2,
  Edit3,
  Info,
  KeyRound,
  Loader2,
  Lock,
  MapPin,
  MessageSquare,
  Package,
  QrCode,
  ScanSearch,
  Send,
  Share2,
  ShieldCheck,
  Sparkles,
  Trash2,
  User,
  Users,
  X,
  XCircle,
  ZoomIn,
} from "lucide-react";
import { CaseCommentsPanel } from "@/components/CaseCommentsPanel";
import { FitImage } from "@/components/FitImage";
import { HandoverCompletionModal } from "@/components/HandoverCompletionModal";
import { HandoverPassModal } from "@/components/HandoverPassModal";
import { InteractiveMap } from "@/components/InteractiveMap";
import { ModalFrame } from "@/components/ModalFrame";
import { useToast } from "@/components/ToastProvider";
import { useRefind } from "@/context/RefindContext";
import { formatRelativeTime, formatReportLocation } from "@/lib/geo";
import {
  compressImageFile,
  getFullPhotoSrc,
  getPhotoSrc,
} from "@/lib/matching";
import { categoryLabel, type ReportClaim } from "@/types/refind";

function useIsDesktop(): boolean {
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== "undefined"
      ? window.matchMedia("(min-width: 768px)").matches
      : true,
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(min-width: 768px)");
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    setIsDesktop(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  return isDesktop;
}

export function CaseDetailPage() {
  const params = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { showToast } = useToast();
  const reportId = decodeURIComponent(params.id ?? "");

  const {
    user,
    reports,
    loading,
    isSaved,
    toggleSaved,
    openReportModal,
    setAuthModalOpen,
    deleteReport,
    resolveReport,
    submitVerificationAnswer,
    sendHandoverMessage,
    approveClaim,
    rejectClaim,
    resolveClaim,
  } = useRefind();

  const report = useMemo(
    () => reports.find((r) => r.id === reportId) ?? null,
    [reportId, reports],
  );

  const [photoIdx, setPhotoIdx] = useState(0);
  const [copied, setCopied] = useState(false);
  const [quickMessage, setQuickMessage] = useState("");
  const [verifyAnswer, setVerifyAnswer] = useState("");
  const [claimProof, setClaimProof] = useState<{
    blob: Blob;
    previewUrl: string;
  } | null>(null);
  const [compressingClaimProof, setCompressingClaimProof] = useState(false);
  const [zoomMedia, setZoomMedia] = useState<{
    url: string;
    title: string;
    notice: string;
  } | null>(null);
  const [selectedHandoverCode, setSelectedHandoverCode] = useState<
    string | null
  >(null);
  const [completingClaim, setCompletingClaim] = useState<ReportClaim | null>(
    null,
  );
  const [completingLegacyHandover, setCompletingLegacyHandover] =
    useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [handoverPassOpen, setHandoverPassOpen] = useState(false);
  const [messageModalOpen, setMessageModalOpen] = useState(false);
  const [claimModalOpen, setClaimModalOpen] = useState(false);
  const isDesktop = useIsDesktop();

  useEffect(() => {
    if (!report || searchParams.get("claimAction") !== "verify") return;
    const existingClaim = report.claims?.find(
      (claim) => claim.claimantId === user.id,
    );
    const canSubmitClaim =
      !existingClaim ||
      existingClaim.status === "rejected" ||
      (existingClaim.status === "pending" &&
        !existingClaim.verifiedByClaimant);
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete("claimAction");
        return next;
      },
      { replace: true },
    );
    if (
      !report.isMine &&
      report.type === "found" &&
      report.status === "open" &&
      canSubmitClaim
    ) {
      setClaimModalOpen(true);
    } else {
      showToast(
        report.status !== "open"
          ? "This item is no longer available for claims."
          : "This claim is no longer accepting a response.",
        "info",
      );
    }
  }, [report, searchParams, setSearchParams, showToast, user.id]);

  if (loading && !report) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-24 text-[#71717A]">
        <Loader2 className="h-7 w-7 animate-spin text-[#0F766E]" />
        <p className="text-sm">Loading case details...</p>
      </div>
    );
  }

  if (!report) {
    return (
      <div className="mx-auto my-12 max-w-xl rounded-2xl border border-[#E4E1D8] bg-white p-8 text-center dark:border-[#272F2F] dark:bg-[#151A1A]">
        <h1 className="text-xl font-bold text-[#18181B] dark:text-white">
          Report not found
        </h1>
        <p className="mt-2 text-sm text-[#71717A] dark:text-zinc-400">
          This listing may have been removed, marked private, or belongs to a
          signed-in account.
        </p>
        <div className="mt-6 flex justify-center gap-3">
          <Link
            to="/"
            className="rounded-xl bg-[#0F766E] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0D5E57]"
          >
            Back to Discover
          </Link>
        </div>
      </div>
    );
  }

  const activePhotoSrc = getFullPhotoSrc(report.photos[photoIdx]);
  const thumbPhotoSrc = getPhotoSrc(report.photos[0]);
  const saved = isSaved(report.id);

  const canClaim =
    !report.isMine && report.type === "found" && report.status === "open";

  const showSecondaryCta = report.isMine || canClaim;
  const showPrimaryCta = report.status === "open";

  const claims = report.claims ?? [];
  const approvedClaim = claims.find((c) => c.status === "approved") ?? null;
  const handoverClaim = approvedClaim ??
    claims.find((c) => c.status === "resolved" && c.verifiedByClaimant);
  const canFinishLegacyHandover = claims.length === 0 && report.claimStatus === "approved";
  const myClaim: ReportClaim | null =
    !report.isMine && !user.isGuest
      ? (claims.find((c) => c.claimantId === user.id) ?? claims[0] ?? null)
      : null;
  const needsClaimAnswer =
    myClaim !== null &&
    myClaim.status === "pending" &&
    !myClaim.verifiedByClaimant;
  const needsClaimResubmission =
    myClaim?.status === "rejected" && report.status === "open";
  const claimCtaLabel = needsClaimResubmission
    ? "Reapply Claim"
    : needsClaimAnswer
      ? "Answer Claim Question"
      : report.verifiedByCurrentUser
        ? report.type === "lost"
          ? "Match Sent"
          : "Claim Submitted"
        : report.type === "lost"
          ? "I Found This"
          : "Claim Item";

  const showOwnerHandoverCard =
    (report.isMine &&
      (claims.length > 0 ||
        Boolean(report.handoverCode) ||
        report.claimStatus === "pending" ||
        (report.claimStatus === "approved" && report.status === "open"))) ||
    (!report.isMine && !user.isGuest && (Boolean(myClaim) || Boolean(report.handoverCode)));

  const statusTag =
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

  const starterSuggestions =
    report.type === "found"
      ? [
          "Hi! I believe this is my lost item — can I confirm a few details?",
          "Where on campus would be convenient to meet for pickup?",
        ]
      : [
          "Hi! I think I found an item matching your post — can you describe it?",
          "I have it safe right now. Let me know when you can meet.",
        ];

  function handleShare() {
    const value = isAndroidApp ? report!.caseCode : window.location.href;
    void navigator.clipboard?.writeText(value);
    setCopied(true);
    showToast(isAndroidApp ? "Case code copied to clipboard" : "Case link copied to clipboard", "success");
    setTimeout(() => setCopied(false), 1800);
  }

  function handleOpenMessageFlow() {
    if (user.isGuest) {
      setAuthModalOpen(true);
      showToast("Please sign in to send messages.", "info");
      return;
    }
    if (report!.isMine) {
      const targetClaim = claims[0];
      navigate(
        targetClaim
          ? `/messages/${encodeURIComponent(report!.id)}?claimId=${encodeURIComponent(targetClaim.id)}`
          : `/messages/${encodeURIComponent(report!.id)}`,
      );
      return;
    }
    setActionError(null);
    setMessageModalOpen(true);
  }

  function handleOpenClaimFlow() {
    if (user.isGuest) {
      setAuthModalOpen(true);
      showToast("Please sign in to claim this item.", "info");
      return;
    }
    if (
      myClaim?.status !== "rejected" &&
      (report!.verifiedByCurrentUser || myClaim?.verifiedByClaimant)
    ) {
      navigate(
        myClaim
          ? `/messages/${encodeURIComponent(report!.id)}?claimId=${encodeURIComponent(myClaim.id)}`
          : `/messages/${encodeURIComponent(report!.id)}`,
      );
      return;
    }
    setActionError(null);
    setClaimModalOpen(true);
  }

  async function handleClaimProofSelect(
    e: React.ChangeEvent<HTMLInputElement>,
  ) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setActionError("Please upload a JPEG, PNG, or WebP image.");
      return;
    }
    setActionError(null);
    setCompressingClaimProof(true);
    try {
      const { blob, dataUrl } = await compressImageFile(file);
      setClaimProof({ blob, previewUrl: dataUrl });
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not process photo.",
      );
    } finally {
      setCompressingClaimProof(false);
    }
  }

  async function handleQuickSend(e: React.FormEvent) {
    e.preventDefault();
    if (user.isGuest) {
      setMessageModalOpen(false);
      setAuthModalOpen(true);
      showToast("Please sign in to send messages.", "info");
      return;
    }
    const trimmed = quickMessage.trim();
    if (!trimmed) return;

    setActionError(null);
    setBusyAction("message");
    try {
      await sendHandoverMessage(report!.id, trimmed, null, myClaim?.id);
      setQuickMessage("");
      setMessageModalOpen(false);
      navigate(
        myClaim
          ? `/messages/${encodeURIComponent(report!.id)}?claimId=${encodeURIComponent(myClaim.id)}`
          : `/messages/${encodeURIComponent(report!.id)}`,
      );
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not send message.",
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handleVerifySubmit(e: React.FormEvent) {
    e.preventDefault();
    if (user.isGuest) {
      setClaimModalOpen(false);
      setAuthModalOpen(true);
      showToast("Please sign in to submit a claim.", "info");
      return;
    }
    setActionError(null);
    setBusyAction("verify");
    try {
      await submitVerificationAnswer(
        report!.id,
        verifyAnswer,
        claimProof?.blob ?? null,
      );
      setVerifyAnswer("");
      setClaimProof(null);
      setClaimModalOpen(false);
      showToast("Private claim & proof sent to finder", "success");
      navigate(
        myClaim
          ? `/messages/${encodeURIComponent(report!.id)}?claimId=${encodeURIComponent(myClaim.id)}`
          : `/messages/${encodeURIComponent(report!.id)}`,
      );
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not submit answer.",
      );
    } finally {
      setBusyAction(null);
    }
  }

  const ownerActionsSection = report.isMine ? (
    <div className="flex flex-wrap gap-2">
      <button
        type="button"
        onClick={() => openReportModal(report.type, report)}
        className="inline-flex items-center gap-1.5 rounded-xl border border-[#E4E1D8] px-3.5 py-2 text-xs font-semibold text-[#18181B] hover:bg-[#F8F7F4] dark:border-[#272F2F] dark:text-zinc-200 dark:hover:bg-[#1D2424]"
      >
        <Edit3 className="h-3.5 w-3.5" />
        Edit
      </button>
      {report.status === "open" &&
        (report.type === "lost" || handoverClaim || canFinishLegacyHandover) && (
        <button
          type="button"
          disabled={busyAction === "resolve"}
          onClick={async () => {
            if (handoverClaim) {
              setCompletingClaim(handoverClaim);
              return;
            }
            if (canFinishLegacyHandover) {
              setCompletingLegacyHandover(true);
              return;
            }
            setBusyAction("resolve");
            try {
              await resolveReport(report.id, "Item recovered by owner.");
              showToast("Marked as reunited", "success");
            } catch (error) {
              showToast(error instanceof Error ? error.message : "Could not resolve this report.", "error");
            } finally {
              setBusyAction(null);
            }
          }}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F766E] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0D5E57]"
        >
          <CheckCircle2 className="h-3.5 w-3.5" />
          Mark Reunited
        </button>
      )}
      <button
        type="button"
        onClick={() => setConfirmDeleteOpen(true)}
        className="inline-flex items-center gap-1.5 rounded-xl border border-[#C2410C]/30 px-3.5 py-2 text-xs font-semibold text-[#C2410C] hover:bg-[#FFF1EB] dark:border-orange-900/50 dark:text-orange-400"
      >
        <Trash2 className="h-3.5 w-3.5" />
        Delete
      </button>
    </div>
  ) : null;

  return (
    <div className="min-h-full bg-white dark:bg-[#0E1111]">
      {isDesktop ? (
        <div className="mx-auto max-w-7xl px-6 py-7">
          {/* Desktop back navigation */}
          <div className="mb-5 flex items-center">
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 whitespace-nowrap text-sm font-medium text-[#52525B] transition-colors hover:text-[#18181B] dark:text-zinc-300 dark:hover:text-white"
            >
              <ArrowLeft className="h-4 w-4 shrink-0" />
              <span>Back to reports</span>
            </Link>
          </div>

          <div className="grid grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] items-start gap-8">
            {/* Desktop Left Column: Photo Card + Approximate Location Card */}
            <div className="space-y-5">
              <div className="overflow-hidden rounded-2xl border border-[#E4E1D8] bg-white dark:border-[#272F2F] dark:bg-[#151A1A]">
                <div className="relative aspect-[16/10] w-full bg-[#EFEDE8] dark:bg-[#1D2424]">
                  {activePhotoSrc ? (
                    <FitImage
                      src={activePhotoSrc}
                      alt={report.title}
                      backdrop="blur"
                    />
                  ) : (
                    <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-[#71717A]">
                      <Package className="h-14 w-14 stroke-[1.4]" />
                      <span className="text-sm">No photo uploaded</span>
                    </div>
                  )}

                  {/* Top-right Share & Save buttons */}
                  <div className="absolute right-3.5 top-3.5 z-10 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleShare}
                      aria-label={copied ? "Link copied" : "Share case"}
                      title={copied ? "Link copied" : "Share case"}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-white/95 text-[#18181B] shadow-sm ring-1 ring-black/10 backdrop-blur-sm transition hover:bg-white dark:bg-[#151A1A]/90 dark:text-white dark:ring-white/15 dark:hover:bg-[#1D2424]"
                    >
                      {copied ? (
                        <Check className="h-4 w-4 text-[#0F766E] dark:text-teal-400" />
                      ) : (
                        <Share2 className="h-4 w-4" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        toggleSaved(report.id);
                        showToast(
                          saved
                            ? "Removed from saved items"
                            : "Saved to your profile",
                          "info",
                        );
                      }}
                      aria-label={saved ? "Remove from saved" : "Save case"}
                      title={saved ? "Saved" : "Save case"}
                      className={`inline-flex h-9 w-9 items-center justify-center rounded-xl shadow-sm ring-1 backdrop-blur-sm transition ${
                        saved
                          ? "bg-[#E6F4F1]/95 text-[#0F766E] ring-[#0F766E]/30 dark:bg-[#0B2E2B]/95 dark:text-teal-300 dark:ring-teal-500/30"
                          : "bg-white/95 text-[#18181B] ring-black/10 hover:bg-white dark:bg-[#151A1A]/90 dark:text-white dark:ring-white/15 dark:hover:bg-[#1D2424]"
                      }`}
                    >
                      <Bookmark
                        className={`h-4 w-4 ${saved ? "fill-current" : ""}`}
                      />
                    </button>
                  </div>

                  {/* Bottom-right photo count indicator */}
                  {report.photos.length > 0 && (
                    <div className="pointer-events-none absolute bottom-3.5 right-3.5 z-10 rounded-lg bg-white/95 px-2.5 py-1 text-xs font-semibold tabular-nums text-[#18181B] shadow-sm ring-1 ring-black/10 backdrop-blur-sm dark:bg-[#151A1A]/90 dark:text-zinc-100 dark:ring-white/15">
                      {photoIdx + 1} / {report.photos.length}
                    </div>
                  )}
                </div>

                {report.photos.length > 1 && (
                  <div className="flex gap-2 overflow-x-auto border-t border-[#E4E1D8] p-3 dark:border-[#272F2F]">
                    {report.photos.map((p, idx) => {
                      const thumb = getFullPhotoSrc(p);
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setPhotoIdx(idx)}
                          className={`h-16 w-16 shrink-0 overflow-hidden rounded-lg border-2 ${
                            idx === photoIdx
                              ? "border-[#0F766E]"
                              : "border-transparent opacity-70 hover:opacity-100"
                          }`}
                        >
                          {thumb && (
                            <FitImage
                              src={thumb}
                              alt={`Thumbnail ${idx + 1}`}
                              backdrop="neutral"
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Approximate Location Card */}
              <div
                id="case-location-map"
                className="rounded-2xl border border-[#E4E1D8] bg-white p-5 dark:border-[#272F2F] dark:bg-[#151A1A]"
              >
                <div className="mb-3.5 flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2">
                    <MapPin className="h-4 w-4 shrink-0 text-[#0F766E] dark:text-teal-400" />
                    <h2 className="shrink-0 text-sm font-bold text-[#18181B] dark:text-white">
                      Approximate Location
                    </h2>
                    <span className="truncate text-sm text-[#52525B] dark:text-zinc-400">
                      {formatReportLocation(report)}
                    </span>
                  </div>
                  <span
                    title="Exact coordinates are kept private within an 800 m radius"
                    className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#E4E1D8] bg-[#FAF9F6] px-2.5 py-1 text-xs font-medium tabular-nums text-[#52525B] dark:border-[#272F2F] dark:bg-[#101515] dark:text-zinc-300"
                  >
                    <span>Approx. 800 m</span>
                    <Info className="h-3.5 w-3.5 text-[#71717A] dark:text-zinc-400" />
                  </span>
                </div>

                <InteractiveMap
                  center={{ lat: report.lat, lng: report.lng }}
                  zoom={14}
                  enableSearch={false}
                  privacyRadiusMeters={800}
                  heightClassName="h-48 lg:h-52"
                  pins={[
                    {
                      id: report.id,
                      lat: report.lat,
                      lng: report.lng,
                      label: formatReportLocation(report),
                      variant:
                        report.status === "reunited" ? "reunited" : report.type,
                    },
                  ]}
                />

                <div className="mt-3 flex items-center gap-2.5 rounded-xl border border-[#E4E1D8] bg-[#FAF9F6] px-3.5 py-2.5 text-xs text-[#52525B] dark:border-[#272F2F] dark:bg-[#101515] dark:text-zinc-400">
                  <Info className="h-4 w-4 shrink-0 text-[#0F766E] dark:text-teal-400" />
                  <span>
                    This shows an approximate area to help with recovery while
                    keeping the exact location private.
                  </span>
                </div>
              </div>
            </div>

            {/* Desktop Right Column: Header Info, Description, Actions & Comments */}
            <div className="space-y-5">
              <div className="space-y-3 border-b border-[#E4E1D8] pb-4 dark:border-[#272F2F]">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span
                    className={`inline-block rounded-md px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider ${statusTag.cls}`}
                  >
                    {statusTag.label}
                  </span>
                  <span className="font-mono text-xs font-medium text-[#52525B] dark:text-zinc-400">
                    {report.caseCode}
                  </span>
                  <span className="text-xs text-[#71717A]">·</span>
                  <span className="tabular-nums text-xs text-[#52525B] dark:text-zinc-400">
                    {formatRelativeTime(report.occurredAt)}
                  </span>
                </div>

                <div>
                  <h1 className="text-2xl font-bold leading-tight tracking-tight text-[#18181B] lg:text-[28px] dark:text-white">
                    {report.title}
                  </h1>
                  <p className="mt-1 text-sm text-[#52525B] dark:text-zinc-400">
                    {categoryLabel(report.category)} ·{" "}
                    {report.colorName || "Color not specified"} ·{" "}
                    {report.brand || "Unbranded"}
                  </p>
                </div>

                <div className="space-y-1.5 pt-0.5">
                  <div className="flex items-center gap-2 text-sm text-[#18181B] dark:text-zinc-200">
                    <User className="h-4 w-4 shrink-0 text-[#52525B] dark:text-zinc-400" />
                    <span>Posted by {report.reporterName}</span>
                  </div>
                  <div className="flex items-center gap-2 text-sm">
                    <MapPin className="h-4 w-4 shrink-0 text-[#0F766E] dark:text-teal-400" />
                    <button
                      type="button"
                      onClick={() =>
                        document
                          .getElementById("case-location-map")
                          ?.scrollIntoView({
                            behavior: "smooth",
                            block: "center",
                          })
                      }
                      className="text-left font-medium text-[#0F766E] transition hover:underline dark:text-teal-400"
                    >
                      {formatReportLocation(report)}
                    </button>
                  </div>
                </div>
              </div>

              {report.description && (
                <p className="text-[15px] leading-relaxed text-[#3F3F46] dark:text-zinc-300">
                  {report.description}
                </p>
              )}

              {(report.type === "found" && report.custodyStatus) ||
              (report.type === "lost" &&
                (report.contactPreference || report.rewardOffered)) ? (
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#52525B] dark:text-zinc-400">
                  {report.type === "found" && report.custodyStatus && (
                    <span>
                      {report.custodyStatus === "handed_to_desk"
                        ? `Turned in to desk${report.custodyLocation ? ` · ${report.custodyLocation}` : ""}`
                        : "Kept safely by finder"}
                    </span>
                  )}
                  {report.type === "lost" && report.contactPreference && (
                    <span>
                      Preferred handover:{" "}
                      <span className="font-medium text-[#18181B] dark:text-zinc-200">
                        {report.contactPreference === "in_app_chat"
                          ? "In-app chat"
                          : report.contactPreference === "public_meetup"
                            ? "Public meetup"
                            : "Desk drop-off"}
                      </span>
                    </span>
                  )}
                  {report.type === "lost" &&
                    report.contactPreference &&
                    report.rewardOffered && (
                      <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-600">
                        ·
                      </span>
                    )}
                  {report.type === "lost" && report.rewardOffered && (
                    <span className="font-semibold text-[#D44800] dark:text-orange-400">
                      Reward: {report.rewardLabel || "Small thanks offered"}
                    </span>
                  )}
                </div>
              ) : null}

              {/* Primary CTA row */}
              {(showPrimaryCta || showSecondaryCta) && (
                <div
                  className={`grid gap-3 ${
                    showPrimaryCta && showSecondaryCta
                      ? "grid-cols-2"
                      : "grid-cols-1"
                  }`}
                >
                  {report.isMine ? (
                    <Link
                      to={`/match?reportId=${encodeURIComponent(report.id)}`}
                      className="inline-flex h-11 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-[#E4E1D8] bg-white px-4 text-sm font-semibold text-[#18181B] transition hover:border-[#D4D0C5] hover:bg-[#F8F7F4] dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-zinc-100 dark:hover:bg-[#1D2424]"
                    >
                      <ScanSearch className="h-4 w-4 shrink-0 text-[#0F766E] dark:text-teal-400" />
                      <span>AI Match</span>
                    </Link>
                  ) : canClaim ? (
                    <button
                      type="button"
                      onClick={handleOpenClaimFlow}
                      className={`inline-flex h-11 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-4 text-sm font-semibold transition ${
                        report.verifiedByCurrentUser
                          ? "border border-[#0F766E]/30 bg-[#E6F4F1] text-[#0F766E] hover:bg-[#D5ECE7] dark:border-teal-800 dark:bg-[#0B2E2B] dark:text-teal-300"
                          : "bg-[#0F766E] text-white hover:bg-[#0D5E57]"
                      }`}
                    >
                      <ShieldCheck className="h-4 w-4 shrink-0" />
                      <span>{claimCtaLabel}</span>
                    </button>
                  ) : null}

                  {showPrimaryCta && (
                    <button
                      type="button"
                      onClick={handleOpenMessageFlow}
                      className={
                        report.isMine || !canClaim
                          ? "inline-flex h-11 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-[#0F766E] px-4 text-sm font-semibold text-white transition hover:bg-[#0D5E57]"
                          : "inline-flex h-11 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-[#E4E1D8] bg-white px-4 text-sm font-semibold text-[#18181B] transition hover:border-[#D4D0C5] hover:bg-[#F8F7F4] dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-zinc-100 dark:hover:bg-[#1D2424]"
                      }
                    >
                      <MessageSquare
                        className={`h-4 w-4 shrink-0 ${
                          report.isMine || !canClaim
                            ? ""
                            : "text-[#0F766E] dark:text-teal-400"
                        }`}
                      />
                      <span>
                        {report.isMine
                          ? "Open Chat"
                          : report.type === "found"
                            ? "Message Finder"
                            : "Message Owner"}
                      </span>
                    </button>
                  )}
                </div>
              )}

              {ownerActionsSection}

              {report.isMine && report.status === "open" && (
                <div className="rounded-2xl border border-[#0F766E]/25 bg-[#F4FBF9] p-4 dark:border-teal-900/50 dark:bg-[#0B2220]">
                  <div className="flex items-start gap-2.5">
                    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#0F766E] text-white dark:bg-teal-600">
                      <Sparkles className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <h2 className="text-sm font-bold text-[#18181B] dark:text-white">
                        AI Match Check
                      </h2>
                      <p className="mt-0.5 text-xs leading-relaxed text-[#52525B] dark:text-zinc-300">
                        Automatically scan all open Lost and Found reports to
                        find visual matches in this area.
                      </p>
                      <div className="mt-3">
                        {report.photos[0] ? (
                          <Link
                            to={`/match?reportId=${encodeURIComponent(report.id)}`}
                            className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-[#0F766E] px-4 text-xs font-semibold text-white transition hover:bg-[#0D5E57] dark:bg-teal-600 dark:hover:bg-teal-500"
                          >
                            <ScanSearch className="h-3.5 w-3.5 shrink-0" />
                            <span>Find All Matching Posts</span>
                          </Link>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openReportModal(report.type, report)}
                            className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-[#0F766E]/30 bg-white px-4 text-xs font-semibold text-[#0F766E] transition hover:bg-[#E6F4F1] dark:border-teal-800 dark:bg-[#151A1A] dark:text-teal-300"
                          >
                            <Camera className="h-3.5 w-3.5 shrink-0" />
                            <span>Add a Photo to Run AI Match</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Claims review / Active handover card on desktop */}
              <div id="desktop-claims-anchor" className="empty:hidden">
                {showOwnerHandoverCard && report.isMine && (
                  <div className="overflow-hidden rounded-2xl border border-[#0F766E]/25 bg-white dark:border-teal-900/50 dark:bg-[#141A1A]">
                    <div className="flex items-center justify-between gap-2 border-b border-[#E4E1D8] bg-[#FAF9F6] px-4 py-3 dark:border-[#272F2F] dark:bg-[#111717]">
                      <div className="flex items-center gap-2">
                        <Users className="h-4 w-4 text-[#0F766E] dark:text-teal-400" />
                        <h2 className="text-xs font-bold uppercase tracking-wider text-[#18181B] dark:text-white">
                          Claims Review
                        </h2>
                        {claims.length > 0 && (
                          <span className="tabular-nums rounded-full bg-[#E6F4F1] px-2 py-0.5 text-[11px] font-bold text-[#0F766E] dark:bg-[#0B2E2B] dark:text-teal-300">
                            {claims.length}
                          </span>
                        )}
                      </div>
                      <Link
                        to={`/messages/${encodeURIComponent(report.id)}`}
                        className="text-xs font-semibold text-[#0F766E] hover:underline dark:text-teal-400"
                      >
                        Inbox →
                      </Link>
                    </div>
                    {claims.length > 0 ? (
                      <div className="divide-y divide-[#E4E1D8] dark:divide-[#272F2F]">
                        {claims.map((claim) => {
                          const badge =
                            claim.status === "approved"
                              ? {
                                  label: "Approved",
                                  cls: "bg-[#E6F4F1] text-[#0F766E] dark:bg-[#0B2E2B] dark:text-teal-300",
                                }
                              : claim.status === "pending"
                                ? {
                                    label: "Pending",
                                    cls: "bg-[#FFF1EB] text-[#C2410C] dark:bg-[#2E160B] dark:text-orange-300",
                                  }
                                : claim.status === "resolved"
                                  ? {
                                      label: "Completed",
                                      cls: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300",
                                    }
                                  : {
                                      label: "Rejected",
                                      cls: "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400",
                                    };
                          const anotherApproved =
                            Boolean(approvedClaim) &&
                            approvedClaim?.id !== claim.id;

                          return (
                            <div key={claim.id} className="space-y-3 p-4">
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="truncate text-sm font-bold text-[#18181B] dark:text-white">
                                      {claim.claimantName || "Claimant"}
                                    </span>
                                    <span
                                      className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${badge.cls}`}
                                    >
                                      {badge.label}
                                    </span>
                                  </div>
                                  <p className="mt-0.5 tabular-nums text-[11px] text-[#71717A] dark:text-zinc-400">
                                    Updated {formatRelativeTime(claim.updatedAt)}
                                  </p>
                                </div>
                                <Link
                                  to={`/messages/${encodeURIComponent(report.id)}?claimId=${encodeURIComponent(claim.id)}`}
                                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#E4E1D8] px-2.5 py-1 text-xs font-semibold text-[#18181B] transition hover:bg-[#F8F7F4] dark:border-[#272F2F] dark:text-zinc-200 dark:hover:bg-[#1D2424]"
                                >
                                  <MessageSquare className="h-3 w-3 text-[#0F766E] dark:text-teal-400" />
                                  <span>Chat</span>
                                </Link>
                              </div>

                              {claim.verificationAnswer && (
                                <div className="rounded-xl border border-[#E4E1D8] bg-[#FAF9F6] p-3 dark:border-[#272F2F] dark:bg-[#0F1414]">
                                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[#71717A]">
                                    Verification Answer
                                  </p>
                                  <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-[#18181B] dark:text-zinc-200">
                                    {claim.verificationAnswer}
                                  </p>
                                </div>
                              )}

                              {claim.proofPhotoUrl && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setZoomMedia({
                                      url: claim.proofPhotoUrl!,
                                      title: "Private Ownership Proof",
                                      notice:
                                        "Security notice: Only the claimant who submitted this proof and the item's finder can view it.",
                                    })
                                  }
                                  className="group relative block w-full overflow-hidden rounded-xl border border-[#E4E1D8] bg-[#FAF9F6] dark:border-[#272F2F] dark:bg-[#0E1111]"
                                >
                                  <FitImage
                                    src={claim.proofPhotoUrl}
                                    alt={`Private proof from ${claim.claimantName}`}
                                    backdrop="blur"
                                    className="h-36 w-full"
                                    imgClassName="transition group-hover:opacity-95"
                                  />
                                  <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-lg bg-black/70 px-2 py-1 text-[10px] font-semibold text-white">
                                    <ZoomIn className="h-3 w-3" />
                                    Inspect
                                  </span>
                                </button>
                              )}

                              {claim.handoverCode && (
                                <div className="flex items-center justify-between gap-3 rounded-xl bg-[#E6F4F1] px-3.5 py-2.5 dark:bg-[#0B2E2B]">
                                  <div className="min-w-0">
                                    <p className="flex items-center gap-1 text-[11px] font-semibold text-[#0F766E] dark:text-teal-300">
                                      <KeyRound className="h-3 w-3 shrink-0" />
                                      <span>Handover Pass</span>
                                    </p>
                                    <p className="font-mono text-base font-bold tabular-nums text-[#18181B] dark:text-white">
                                      {claim.handoverCode}
                                    </p>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedHandoverCode(
                                        claim.handoverCode ?? null,
                                      );
                                      setHandoverPassOpen(true);
                                    }}
                                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-xs font-semibold text-[#0F766E] shadow-2xs hover:bg-[#F8F7F4] dark:bg-[#151A1A] dark:text-teal-300"
                                  >
                                    <QrCode className="h-3.5 w-3.5" />
                                    Show QR
                                  </button>
                                </div>
                              )}

                              {claim.status === "pending" && (
                                <div className="space-y-2">
                                  {!claim.verifiedByClaimant && (
                                    <p className="text-[11px] text-[#71717A] dark:text-zinc-400">
                                      Waiting for the claimant to answer the verification question.
                                    </p>
                                  )}
                                  <div className="flex flex-wrap gap-2">
                                    <button
                                      type="button"
                                      disabled={
                                        busyAction !== null ||
                                        anotherApproved ||
                                        !claim.verifiedByClaimant
                                      }
                                      title={
                                        !claim.verifiedByClaimant
                                          ? "The claimant must answer the verification question first."
                                          : undefined
                                      }
                                      onClick={async () => {
                                        setBusyAction(`approve-${claim.id}`);
                                        try {
                                          await approveClaim(report.id, claim.id);
                                          showToast(
                                            `Approved ${claim.claimantName || "claim"} & issued handover pass`,
                                            "success",
                                          );
                                        } catch (err) {
                                          showToast(
                                            err instanceof Error
                                              ? err.message
                                              : "Approval failed.",
                                            "error",
                                          );
                                        } finally {
                                          setBusyAction(null);
                                        }
                                      }}
                                      className="inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-[#0F766E] px-3 py-2 text-xs font-semibold text-white transition hover:bg-[#0D5E57] disabled:cursor-not-allowed disabled:opacity-50"
                                    >
                                      <CheckCircle2 className="h-3.5 w-3.5" />
                                      Approve &amp; Issue Code
                                    </button>
                                    <button
                                      type="button"
                                      disabled={busyAction !== null}
                                      onClick={async () => {
                                        setBusyAction(`reject-${claim.id}`);
                                        try {
                                          await rejectClaim(report.id, claim.id);
                                          showToast("Claim rejected", "info");
                                        } finally {
                                          setBusyAction(null);
                                        }
                                      }}
                                      className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-[#C2410C]/30 px-3 py-2 text-xs font-semibold text-[#C2410C] transition hover:bg-[#FFF1EB] dark:border-orange-900/50 dark:text-orange-400"
                                    >
                                      <XCircle className="h-3.5 w-3.5" />
                                      Reject
                                    </button>
                                  </div>
                                </div>
                              )}

                              {claim.status === "approved" &&
                                report.status === "open" && (
                                  <button
                                    type="button"
                                    disabled={busyAction !== null}
                                    onClick={() => setCompletingClaim(claim)}
                                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#0F766E] py-2 text-xs font-semibold text-white transition hover:bg-[#0D5E57] disabled:opacity-50"
                                  >
                                    <Camera className="h-3.5 w-3.5" />
                                    <span>Mark as Claimed &amp; Take Photo</span>
                                  </button>
                                )}
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      report.handoverCode && (
                        <div className="flex items-center justify-between gap-3 bg-[#E6F4F1] px-5 py-3.5 dark:bg-[#0B2E2B]">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#0F766E] dark:text-teal-300">
                              <KeyRound className="h-3.5 w-3.5 shrink-0" />
                              <span>Approved Handover Pass</span>
                            </div>
                            <p className="mt-0.5 font-mono text-lg font-bold tracking-tight tabular-nums text-[#18181B] dark:text-white">
                              {report.handoverCode}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedHandoverCode(
                                report.handoverCode ?? null,
                              );
                              setHandoverPassOpen(true);
                            }}
                            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-[#0F766E] shadow-2xs transition hover:bg-[#F8F7F4] dark:bg-[#151A1A] dark:text-teal-300"
                          >
                            <QrCode className="h-3.5 w-3.5" />
                            Show QR
                          </button>
                        </div>
                      )
                    )}
                  </div>
                )}

                {showOwnerHandoverCard &&
                  !report.isMine &&
                  !user.isGuest &&
                  myClaim && (
                    <div className="overflow-hidden rounded-2xl border border-[#0F766E]/25 bg-white p-4 dark:border-teal-900/50 dark:bg-[#141A1A]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#18181B] dark:text-white">
                          Your Claim Status
                        </span>
                        <span className="rounded bg-[#E6F4F1] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#0F766E] dark:bg-[#0B2E2B] dark:text-teal-300">
                          {myClaim.status}
                        </span>
                      </div>
                      {myClaim.handoverCode && (
                        <div className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-[#E6F4F1] px-4 py-2.5 dark:bg-[#0B2E2B]">
                          <div>
                            <p className="text-[11px] font-semibold text-[#0F766E] dark:text-teal-300">
                              Approved Handover Pass
                            </p>
                            <p className="font-mono text-base font-bold tabular-nums text-[#18181B] dark:text-white">
                              {myClaim.handoverCode}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedHandoverCode(
                                myClaim.handoverCode ?? null,
                              );
                              setHandoverPassOpen(true);
                            }}
                            className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-xs font-semibold text-[#0F766E] dark:bg-[#151A1A] dark:text-teal-300"
                          >
                            <QrCode className="h-3.5 w-3.5" />
                            Show QR
                          </button>
                        </div>
                      )}
                      {needsClaimAnswer && (
                        <p className="mt-2 text-xs leading-relaxed text-[#71717A] dark:text-zinc-400">
                          Answer the finder&apos;s question before your claim can
                          be reviewed.
                        </p>
                      )}
                      {myClaim.status === "rejected" &&
                        report.status !== "open" && (
                          <p className="mt-2 text-xs leading-relaxed text-[#71717A] dark:text-zinc-400">
                            You can no longer reapply because this item has
                            been marked as claimed.
                          </p>
                        )}
                      {needsClaimResubmission && (
                        <button
                          type="button"
                          onClick={handleOpenClaimFlow}
                          className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#0F766E] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#0D5E57]"
                        >
                          <ShieldCheck className="h-3.5 w-3.5" />
                          Reapply Claim
                        </button>
                      )}
                      <Link
                        to={`/messages/${encodeURIComponent(report.id)}?claimId=${encodeURIComponent(myClaim.id)}`}
                        className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#E4E1D8] px-3.5 py-2 text-xs font-semibold text-[#18181B] transition hover:bg-[#F8F7F4] dark:border-[#272F2F] dark:text-zinc-200 dark:hover:bg-[#1D2424]"
                      >
                        <MessageSquare className="h-3.5 w-3.5 text-[#0F766E] dark:text-teal-400" />
                        <span>Open Private Claim Chat</span>
                      </Link>
                    </div>
                  )}
              </div>

              <div className="border-t border-[#E4E1D8] pt-5 dark:border-[#272F2F]">
                {!isAndroidApp && <CaseCommentsPanel report={report} variant="inline" />}
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="mx-auto max-w-7xl px-4 pt-3 pb-24 sm:px-6 sm:pt-5">
          <div className="grid grid-cols-1 gap-6">
            {/* Mobile: Unified Photo, Details & Map Card */}
            <div className="space-y-6">
              <div className="overflow-hidden rounded-2xl border border-[#E4E1D8] bg-white dark:border-[#272F2F] dark:bg-[#151A1A]">
                <div className="relative aspect-[4/3] w-full bg-[#EFEDE8] dark:bg-[#1D2424]">
                  {activePhotoSrc ? (
                    <FitImage
                      src={activePhotoSrc}
                      alt={report.title}
                      backdrop="blur"
                    />
                  ) : (
                    <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-[#71717A]">
                      <Package className="h-14 w-14 stroke-[1.4]" />
                      <span className="text-sm">No photo uploaded</span>
                    </div>
                  )}

                  {/* Mobile overlaid top bar inside image: Back on left, Share & Save on right */}
                  {activePhotoSrc && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/30 to-transparent"
                    />
                  )}
                  <div className="absolute inset-x-0 top-0 z-10 flex items-center justify-between p-3">
                    <Link
                      to="/"
                      aria-label="Back to Discover"
                      className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-white/90 text-[#18181B] shadow-sm ring-1 ring-black/10 backdrop-blur-md transition hover:bg-white active:scale-95 dark:bg-[#151A1A]/85 dark:text-white dark:ring-white/15"
                    >
                      <ArrowLeft className="h-4 w-4 shrink-0" />
                    </Link>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleShare}
                        aria-label={copied ? "Link copied" : "Share case"}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-white/90 text-[#18181B] shadow-sm ring-1 ring-black/10 backdrop-blur-md transition hover:bg-white active:scale-95 dark:bg-[#151A1A]/85 dark:text-white dark:ring-white/15"
                      >
                        {copied ? (
                          <Check className="h-4 w-4 text-[#0F766E] dark:text-teal-400" />
                        ) : (
                          <Share2 className="h-4 w-4" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          toggleSaved(report.id);
                          showToast(
                            saved
                              ? "Removed from saved items"
                              : "Saved to your profile",
                            "info",
                          );
                        }}
                        aria-label={saved ? "Remove from saved" : "Save case"}
                        className={`inline-flex h-9 w-9 items-center justify-center rounded-full shadow-sm ring-1 backdrop-blur-md transition active:scale-95 ${
                          saved
                            ? "bg-[#E6F4F1]/95 text-[#0F766E] ring-[#0F766E]/30 dark:bg-[#0B2E2B]/90 dark:text-teal-300 dark:ring-teal-500/30"
                            : "bg-white/90 text-[#18181B] ring-black/10 hover:bg-white dark:bg-[#151A1A]/85 dark:text-white dark:ring-white/15"
                        }`}
                      >
                        <Bookmark
                          className={`h-4 w-4 ${saved ? "fill-current" : ""}`}
                        />
                      </button>
                    </div>
                  </div>
                </div>

                {report.photos.length > 1 && (
                  <div className="flex gap-2 overflow-x-auto border-t border-[#E4E1D8] p-3 dark:border-[#272F2F]">
                    {report.photos.map((p, idx) => {
                      const thumb = getFullPhotoSrc(p);
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setPhotoIdx(idx)}
                          className={`h-16 w-16 shrink-0 overflow-hidden rounded-lg border-2 ${
                            idx === photoIdx
                              ? "border-[#0F766E]"
                              : "border-transparent opacity-70 hover:opacity-100"
                          }`}
                        >
                          {thumb && (
                            <FitImage
                              src={thumb}
                              alt={`Thumbnail ${idx + 1}`}
                              backdrop="neutral"
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="space-y-3.5 p-4 sm:p-6">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span
                      className={`inline-block rounded-md px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider ${statusTag.cls}`}
                    >
                      {statusTag.label}
                    </span>
                    <span className="font-mono text-xs font-medium text-[#52525B] dark:text-zinc-400">
                      {report.caseCode}
                    </span>
                    <span className="text-xs text-[#71717A]">·</span>
                    <span className="tabular-nums text-xs text-[#52525B] dark:text-zinc-400">
                      {formatRelativeTime(report.occurredAt)}
                    </span>
                  </div>

                  <div>
                    <h1 className="text-[22px] font-bold leading-snug tracking-tight text-[#18181B] sm:text-2xl dark:text-white">
                      {report.title}
                    </h1>
                    <p className="mt-1 text-sm text-[#52525B] dark:text-zinc-400">
                      {categoryLabel(report.category)} ·{" "}
                      {report.colorName || "Color not specified"} ·{" "}
                      {report.brand || "Unbranded"}
                    </p>
                  </div>

                  <div className="space-y-2 border-b border-[#E4E1D8] pb-3.5 dark:border-[#272F2F]">
                    <div className="flex items-center gap-2 text-xs sm:text-sm text-[#52525B] dark:text-zinc-300">
                      <User className="h-4 w-4 shrink-0 text-[#52525B] dark:text-zinc-400" />
                      <span>Posted by {report.reporterName}</span>
                    </div>
                    <div className="flex items-center gap-2 text-xs sm:text-sm">
                      <MapPin className="h-4 w-4 shrink-0 text-[#0F766E] dark:text-teal-400" />
                      <button
                        type="button"
                        onClick={() =>
                          document
                            .getElementById("case-location-map")
                            ?.scrollIntoView({
                              behavior: "smooth",
                              block: "center",
                            })
                        }
                        className="text-left font-medium text-[#0F766E] transition hover:underline dark:text-teal-400"
                      >
                        {formatReportLocation(report)}
                      </button>
                    </div>
                  </div>

                  {report.description && (
                    <p className="text-sm leading-relaxed text-[#52525B] dark:text-zinc-300">
                      {report.description}
                    </p>
                  )}

                  <div id="case-location-map" className="pt-1">
                    <InteractiveMap
                      center={{ lat: report.lat, lng: report.lng }}
                      zoom={14}
                      enableSearch={false}
                      privacyRadiusMeters={800}
                      privacyBadgeText="Approx. 800 m"
                      heightClassName="h-44 sm:h-52"
                      pins={[
                        {
                          id: report.id,
                          lat: report.lat,
                          lng: report.lng,
                          label: formatReportLocation(report),
                          variant:
                            report.status === "reunited"
                              ? "reunited"
                              : report.type,
                        },
                      ]}
                    />
                  </div>

                  {ownerActionsSection && (
                    <div className="border-t border-[#E4E1D8] pt-4 dark:border-[#272F2F]">
                      {ownerActionsSection}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Mobile: Owner AI Match + Active Handover Status + Community Comments */}
            <div className="space-y-4">
              <div className="space-y-4">
              {report.isMine && report.status === "open" && (
                <div className="rounded-2xl border border-[#0F766E]/25 bg-[#F4FBF9] p-4 dark:border-teal-900/50 dark:bg-[#0B2220]">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-2.5">
                      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#0F766E] text-white dark:bg-teal-600">
                        <Sparkles className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <h2 className="text-sm font-bold text-[#18181B] dark:text-white">
                          AI Match Check
                        </h2>
                        <p className="mt-0.5 text-xs leading-relaxed text-[#52525B] dark:text-zinc-300">
                          Automatically scan all open Lost and Found reports to
                          find visual matches in this area.
                        </p>
                      </div>
                    </div>
                  </div>
                  <div className="mt-3">
                    {report.photos[0] ? (
                      <Link
                        to={`/match?reportId=${encodeURIComponent(report.id)}`}
                        className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-[#0F766E] px-4 text-xs font-semibold text-white transition hover:bg-[#0D5E57] dark:bg-teal-600 dark:hover:bg-teal-500"
                      >
                        <ScanSearch className="h-3.5 w-3.5 shrink-0" />
                        <span>Find All Matching Posts</span>
                      </Link>
                    ) : (
                      <button
                        type="button"
                        onClick={() => openReportModal(report.type, report)}
                        className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-[#0F766E]/30 bg-white px-4 text-xs font-semibold text-[#0F766E] transition hover:bg-[#E6F4F1] dark:border-teal-800 dark:bg-[#151A1A] dark:text-teal-300"
                      >
                        <Camera className="h-3.5 w-3.5 shrink-0" />
                        <span>Add a Photo to Run AI Match</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {showOwnerHandoverCard && report.isMine && (
                <div className="overflow-hidden rounded-2xl border border-[#0F766E]/25 bg-white dark:border-teal-900/50 dark:bg-[#141A1A]">
                  <div className="flex items-center justify-between gap-2 border-b border-[#E4E1D8] bg-[#FAF9F6] px-4 py-3 dark:border-[#272F2F] dark:bg-[#111717]">
                    <div className="flex items-center gap-2">
                      <Users className="h-4 w-4 text-[#0F766E] dark:text-teal-400" />
                      <h2 className="text-xs font-bold uppercase tracking-wider text-[#18181B] dark:text-white">
                        Claims Review
                      </h2>
                      {claims.length > 0 && (
                        <span className="tabular-nums rounded-full bg-[#E6F4F1] px-2 py-0.5 text-[11px] font-bold text-[#0F766E] dark:bg-[#0B2E2B] dark:text-teal-300">
                          {claims.length}
                        </span>
                      )}
                    </div>
                    <Link
                      to={`/messages/${encodeURIComponent(report.id)}`}
                      className="text-xs font-semibold text-[#0F766E] hover:underline dark:text-teal-400"
                    >
                      Inbox →
                    </Link>
                  </div>

                  {claims.length > 0 ? (
                    <div className="divide-y divide-[#E4E1D8] dark:divide-[#272F2F]">
                      {claims.map((claim) => {
                        const badge =
                          claim.status === "approved"
                            ? {
                                label: "Approved",
                                cls: "bg-[#E6F4F1] text-[#0F766E] dark:bg-[#0B2E2B] dark:text-teal-300",
                              }
                            : claim.status === "pending"
                              ? {
                                  label: "Pending",
                                  cls: "bg-[#FFF1EB] text-[#C2410C] dark:bg-[#2E160B] dark:text-orange-300",
                                }
                              : claim.status === "resolved"
                                ? {
                                    label: "Completed",
                                    cls: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300",
                                  }
                                : {
                                    label: "Rejected",
                                    cls: "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400",
                                  };
                        const anotherApproved =
                          Boolean(approvedClaim) &&
                          approvedClaim?.id !== claim.id;

                        return (
                          <div key={claim.id} className="space-y-3 p-4">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="truncate text-sm font-bold text-[#18181B] dark:text-white">
                                    {claim.claimantName || "Claimant"}
                                  </span>
                                  <span
                                    className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${badge.cls}`}
                                  >
                                    {badge.label}
                                  </span>
                                </div>
                                <p className="mt-0.5 tabular-nums text-[11px] text-[#71717A] dark:text-zinc-400">
                                  Updated {formatRelativeTime(claim.updatedAt)}
                                </p>
                              </div>
                              <Link
                                to={`/messages/${encodeURIComponent(report.id)}?claimId=${encodeURIComponent(claim.id)}`}
                                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#E4E1D8] px-2.5 py-1 text-xs font-semibold text-[#18181B] transition hover:bg-[#F8F7F4] dark:border-[#272F2F] dark:text-zinc-200 dark:hover:bg-[#1D2424]"
                              >
                                <MessageSquare className="h-3 w-3 text-[#0F766E] dark:text-teal-400" />
                                <span>Chat</span>
                              </Link>
                            </div>

                            {claim.verificationAnswer && (
                              <div className="rounded-xl border border-[#E4E1D8] bg-[#FAF9F6] p-3 dark:border-[#272F2F] dark:bg-[#0F1414]">
                                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#71717A]">
                                  Verification Answer
                                </p>
                                <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-[#18181B] dark:text-zinc-200">
                                  {claim.verificationAnswer}
                                </p>
                              </div>
                            )}

                            {claim.proofPhotoUrl && (
                              <div className="space-y-1.5">
                                <p className="flex items-center gap-1 text-[11px] font-semibold text-[#0F766E] dark:text-teal-400">
                                  <Lock className="h-3 w-3 shrink-0" />
                                  <span>
                                    Private proof photo (only you &amp;{" "}
                                    {claim.claimantName || "this claimant"})
                                  </span>
                                </p>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setZoomMedia({
                                      url: claim.proofPhotoUrl!,
                                      title: "Private Ownership Proof",
                                      notice:
                                        "Security notice: Only the claimant who submitted this proof and the item's finder can view it.",
                                    })
                                  }
                                  className="group relative block w-full overflow-hidden rounded-xl border border-[#E4E1D8] bg-[#FAF9F6] dark:border-[#272F2F] dark:bg-[#0E1111]"
                                >
                                  <FitImage
                                    src={claim.proofPhotoUrl}
                                    alt={`Private proof from ${claim.claimantName}`}
                                    backdrop="blur"
                                    className="h-36 w-full"
                                    imgClassName="transition group-hover:opacity-95"
                                  />
                                  <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-lg bg-black/70 px-2 py-1 text-[10px] font-semibold text-white">
                                    <ZoomIn className="h-3 w-3" />
                                    Inspect
                                  </span>
                                </button>
                              </div>
                            )}

                            {claim.handoverCode && (
                              <div className="flex items-center justify-between gap-3 rounded-xl bg-[#E6F4F1] px-3.5 py-2.5 dark:bg-[#0B2E2B]">
                                <div className="min-w-0">
                                  <p className="flex items-center gap-1 text-[11px] font-semibold text-[#0F766E] dark:text-teal-300">
                                    <KeyRound className="h-3 w-3 shrink-0" />
                                    <span>Handover Pass</span>
                                  </p>
                                  <p className="font-mono text-base font-bold tabular-nums text-[#18181B] dark:text-white">
                                    {claim.handoverCode}
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedHandoverCode(
                                      claim.handoverCode ?? null,
                                    );
                                    setHandoverPassOpen(true);
                                  }}
                                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-xs font-semibold text-[#0F766E] shadow-2xs hover:bg-[#F8F7F4] dark:bg-[#151A1A] dark:text-teal-300"
                                >
                                  <QrCode className="h-3.5 w-3.5" />
                                  Show QR
                                </button>
                              </div>
                            )}

                            {claim.status === "pending" && (
                              <div className="space-y-2">
                                {!claim.verifiedByClaimant && (
                                  <p className="text-[11px] text-[#71717A] dark:text-zinc-400">
                                    Waiting for the claimant to answer the verification question.
                                  </p>
                                )}
                                {anotherApproved && (
                                  <p className="text-[11px] text-[#71717A] dark:text-zinc-400">
                                    Another claim is already approved for pickup.
                                  </p>
                                )}
                                <div className="flex flex-wrap gap-2">
                                  <button
                                    type="button"
                                    disabled={
                                      busyAction !== null ||
                                      anotherApproved ||
                                      !claim.verifiedByClaimant
                                    }
                                    title={
                                      !claim.verifiedByClaimant
                                        ? "The claimant must answer the verification question first."
                                        : undefined
                                    }
                                    onClick={async () => {
                                      setBusyAction(`approve-${claim.id}`);
                                      try {
                                        await approveClaim(report.id, claim.id);
                                        showToast(
                                          `Approved ${claim.claimantName || "claim"} & issued handover pass`,
                                          "success",
                                        );
                                      } catch (err) {
                                        showToast(
                                          err instanceof Error
                                            ? err.message
                                            : "Approval failed.",
                                          "error",
                                        );
                                      } finally {
                                        setBusyAction(null);
                                      }
                                    }}
                                    className="inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-[#0F766E] px-3 py-2 text-xs font-semibold text-white transition hover:bg-[#0D5E57] disabled:cursor-not-allowed disabled:opacity-50"
                                  >
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                    Approve &amp; Issue Code
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busyAction !== null}
                                    onClick={async () => {
                                      setBusyAction(`reject-${claim.id}`);
                                      try {
                                        await rejectClaim(report.id, claim.id);
                                        showToast("Claim rejected", "info");
                                      } finally {
                                        setBusyAction(null);
                                      }
                                    }}
                                    className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-[#C2410C]/30 px-3 py-2 text-xs font-semibold text-[#C2410C] transition hover:bg-[#FFF1EB] dark:border-orange-900/50 dark:text-orange-400"
                                  >
                                    <XCircle className="h-3.5 w-3.5" />
                                    Reject
                                  </button>
                                </div>
                              </div>
                            )}

                            {claim.status === "approved" &&
                              report.status === "open" && (
                                <button
                                  type="button"
                                  disabled={busyAction !== null}
                                  onClick={() => setCompletingClaim(claim)}
                                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#0F766E] py-2 text-xs font-semibold text-white transition hover:bg-[#0D5E57] disabled:opacity-50"
                                >
                                  <Camera className="h-3.5 w-3.5" />
                                  <span>Mark as Claimed &amp; Take Photo</span>
                                </button>
                              )}

                            {claim.status === "resolved" &&
                              (claim.handoverPhotoUrl || claim.handoverNote) && (
                                <div className="space-y-2 rounded-xl border border-emerald-200/80 bg-emerald-50/60 p-3 dark:border-emerald-900/50 dark:bg-emerald-950/30">
                                  <div className="flex items-center justify-between gap-2">
                                    <p className="flex items-center gap-1 text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
                                      <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                                      <span>Handover Security Record</span>
                                    </p>
                                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#0F766E] dark:text-teal-300">
                                      <Lock className="h-3 w-3 shrink-0" />
                                      Private
                                    </span>
                                  </div>
                                  {claim.handoverNote && (
                                    <p className="text-xs leading-relaxed text-[#18181B] dark:text-zinc-200">
                                      {claim.handoverNote}
                                    </p>
                                  )}
                                  {claim.handoverPhotoUrl && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setZoomMedia({
                                          url: claim.handoverPhotoUrl!,
                                          title: "Handover Security Record",
                                          notice: `Security notice: Only you (finder) and ${claim.claimantName || "the verified claimant"} can view this handover photo.`,
                                        })
                                      }
                                      className="group relative block w-full overflow-hidden rounded-xl border border-emerald-200 bg-white dark:border-emerald-900/50 dark:bg-[#0E1111]"
                                    >
                                      <FitImage
                                        src={claim.handoverPhotoUrl}
                                        alt={`Handover security photo for ${claim.claimantName || "claimant"}`}
                                        backdrop="blur"
                                        className="h-36 w-full"
                                        imgClassName="transition group-hover:opacity-95"
                                      />
                                      <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-lg bg-black/70 px-2 py-1 text-[10px] font-semibold text-white">
                                        <ZoomIn className="h-3 w-3" />
                                        Inspect
                                      </span>
                                    </button>
                                  )}
                                  <p className="text-[11px] text-[#52525B] dark:text-zinc-400">
                                    Handed over to{" "}
                                    <span className="font-semibold">
                                      {claim.claimantName || "verified claimant"}
                                    </span>{" "}
                                    · Visible only to you &amp; them
                                  </p>
                                </div>
                              )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <>
                      {report.handoverCode && (
                        <div className="flex items-center justify-between gap-3 bg-[#E6F4F1] px-5 py-3.5 dark:bg-[#0B2E2B]">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#0F766E] dark:text-teal-300">
                              <KeyRound className="h-3.5 w-3.5 shrink-0" />
                              <span>Approved Handover Pass</span>
                            </div>
                            <p className="mt-0.5 font-mono text-lg font-bold tracking-tight tabular-nums text-[#18181B] dark:text-white">
                              {report.handoverCode}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedHandoverCode(
                                report.handoverCode ?? null,
                              );
                              setHandoverPassOpen(true);
                            }}
                            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-[#0F766E] shadow-2xs transition hover:bg-[#F8F7F4] dark:bg-[#151A1A] dark:text-teal-300"
                          >
                            <QrCode className="h-3.5 w-3.5" />
                            Show QR
                          </button>
                        </div>
                      )}

                      {report.claimStatus === "pending" && (
                        <div className="space-y-3 p-4">
                          <span className="text-xs font-bold text-[#18181B] dark:text-white">
                            Pending ownership claim
                          </span>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              disabled={busyAction !== null}
                              onClick={async () => {
                                setBusyAction("approve");
                                try {
                                  await approveClaim(report.id);
                                  showToast(
                                    "Claim approved & handover pass issued",
                                    "success",
                                  );
                                } catch (err) {
                                  showToast(
                                    err instanceof Error
                                      ? err.message
                                      : "Approval failed.",
                                    "error",
                                  );
                                } finally {
                                  setBusyAction(null);
                                }
                              }}
                              className="inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-[#0F766E] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#0D5E57]"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Approve &amp; Issue Code
                            </button>
                            <button
                              type="button"
                              disabled={busyAction !== null}
                              onClick={async () => {
                                setBusyAction("reject");
                                try {
                                  await rejectClaim(report.id);
                                  showToast("Claim rejected", "info");
                                } finally {
                                  setBusyAction(null);
                                }
                              }}
                              className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-[#C2410C]/30 px-3.5 py-2 text-xs font-semibold text-[#C2410C] transition hover:bg-[#FFF1EB] dark:border-orange-900/50 dark:text-orange-400"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              Reject
                            </button>
                          </div>
                        </div>
                      )}

                      {report.claimStatus === "approved" &&
                        report.status === "open" && (
                          <div className="border-t border-[#E4E1D8] p-4 dark:border-[#272F2F]">
                            <button
                              type="button"
                              disabled={busyAction !== null}
                              onClick={() => setCompletingLegacyHandover(true)}
                              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#0F766E] py-2.5 text-xs font-semibold text-white transition hover:bg-[#0D5E57]"
                            >
                              <Camera className="h-3.5 w-3.5" />
                              <span>Mark as Claimed &amp; Take Photo</span>
                            </button>
                          </div>
                        )}
                    </>
                  )}
                </div>
              )}

              {showOwnerHandoverCard && !report.isMine && !user.isGuest && (
                <div className="overflow-hidden rounded-2xl border border-[#0F766E]/25 bg-white dark:border-teal-900/50 dark:bg-[#141A1A]">
                  {(myClaim?.handoverCode || report.handoverCode) && (
                    <div className="flex items-center justify-between gap-3 bg-[#E6F4F1] px-5 py-3.5 dark:bg-[#0B2E2B]">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#0F766E] dark:text-teal-300">
                          <KeyRound className="h-3.5 w-3.5 shrink-0" />
                          <span>Approved Handover Pass</span>
                        </div>
                        <p className="mt-0.5 font-mono text-lg font-bold tracking-tight tabular-nums text-[#18181B] dark:text-white">
                          {myClaim?.handoverCode ?? report.handoverCode}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedHandoverCode(
                            myClaim?.handoverCode ?? report.handoverCode ?? null,
                          );
                          setHandoverPassOpen(true);
                        }}
                        className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-[#0F766E] shadow-2xs transition hover:bg-[#F8F7F4] dark:bg-[#151A1A] dark:text-teal-300"
                      >
                        <QrCode className="h-3.5 w-3.5" />
                        Show QR
                      </button>
                    </div>
                  )}

                  {myClaim && (
                    <div className="space-y-3 p-4">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#18181B] dark:text-white">
                          Your Claim Status
                        </span>
                        <span
                          className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                            myClaim.status === "approved"
                              ? "bg-[#E6F4F1] text-[#0F766E] dark:bg-[#0B2E2B] dark:text-teal-300"
                              : myClaim.status === "pending"
                                ? "bg-[#FFF1EB] text-[#C2410C] dark:bg-[#2E160B] dark:text-orange-300"
                                : myClaim.status === "resolved"
                                  ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300"
                                  : "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400"
                          }`}
                        >
                          {myClaim.status}
                        </span>
                      </div>

                      {myClaim.verificationAnswer && (
                        <p className="rounded-xl border border-[#E4E1D8] bg-[#FAF9F6] p-3 text-xs leading-relaxed text-[#52525B] dark:border-[#272F2F] dark:bg-[#0F1414] dark:text-zinc-300">
                          {myClaim.verificationAnswer}
                        </p>
                      )}

                      {myClaim.proofPhotoUrl && (
                        <div className="space-y-1">
                          <p className="flex items-center gap-1 text-[11px] font-medium text-[#0F766E] dark:text-teal-400">
                            <Lock className="h-3 w-3 shrink-0" />
                            <span>
                              Private proof (visible only to you &amp; finder)
                            </span>
                          </p>
                          <button
                            type="button"
                            onClick={() =>
                              setZoomMedia({
                                url: myClaim.proofPhotoUrl!,
                                title: "Private Ownership Proof",
                                notice:
                                  "Security notice: Only you and the item's finder can view this proof photo.",
                              })
                            }
                            className="group relative block w-full overflow-hidden rounded-xl border border-[#E4E1D8] dark:border-[#272F2F]"
                          >
                            <FitImage
                              src={myClaim.proofPhotoUrl}
                              alt="Your private ownership proof"
                              backdrop="blur"
                              className="h-32 w-full"
                              imgClassName="transition group-hover:opacity-95"
                            />
                            <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-lg bg-black/70 px-2 py-1 text-[10px] font-semibold text-white">
                              <ZoomIn className="h-3 w-3" />
                              Inspect
                            </span>
                          </button>
                        </div>
                      )}

                      {myClaim.status === "resolved" &&
                        (myClaim.handoverPhotoUrl || myClaim.handoverNote) && (
                          <div className="space-y-2 rounded-xl border border-emerald-200/80 bg-emerald-50/60 p-3 dark:border-emerald-900/50 dark:bg-emerald-950/30">
                            <div className="flex items-center justify-between gap-2">
                              <p className="flex items-center gap-1 text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
                                <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                                <span>Handover Security Record</span>
                              </p>
                              <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#0F766E] dark:text-teal-300">
                                <Lock className="h-3 w-3 shrink-0" />
                                Private
                              </span>
                            </div>
                            {myClaim.handoverNote && (
                              <p className="text-xs leading-relaxed text-[#18181B] dark:text-zinc-200">
                                {myClaim.handoverNote}
                              </p>
                            )}
                            {myClaim.handoverPhotoUrl && (
                              <button
                                type="button"
                                onClick={() =>
                                  setZoomMedia({
                                    url: myClaim.handoverPhotoUrl!,
                                    title: "Handover Security Record",
                                    notice:
                                      "Security notice: Only you (verified claimant) and the finder who handed over this item can view this photo.",
                                  })
                                }
                                className="group relative block w-full overflow-hidden rounded-xl border border-emerald-200 bg-white dark:border-emerald-900/50 dark:bg-[#0E1111]"
                              >
                                <FitImage
                                  src={myClaim.handoverPhotoUrl}
                                  alt="Handover security record photo"
                                  backdrop="blur"
                                  className="h-32 w-full"
                                  imgClassName="transition group-hover:opacity-95"
                                />
                                <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-lg bg-black/70 px-2 py-1 text-[10px] font-semibold text-white">
                                  <ZoomIn className="h-3 w-3" />
                                  Inspect
                                </span>
                              </button>
                            )}
                            <p className="text-[11px] text-[#52525B] dark:text-zinc-400">
                              Handed over to <span className="font-semibold">You</span>{" "}
                              · Visible only to you &amp; finder
                            </p>
                          </div>
                        )}

                      <Link
                        to={`/messages/${encodeURIComponent(report.id)}?claimId=${encodeURIComponent(myClaim.id)}`}
                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#E4E1D8] px-3.5 py-2 text-xs font-semibold text-[#18181B] transition hover:bg-[#F8F7F4] dark:border-[#272F2F] dark:text-zinc-200 dark:hover:bg-[#1D2424]"
                      >
                        <MessageSquare className="h-3.5 w-3.5 text-[#0F766E] dark:text-teal-400" />
                        <span>Open Private Claim Chat</span>
                      </Link>
                    </div>
                  )}
                </div>
              )}

              {!isAndroidApp && <CaseCommentsPanel report={report} />}
            </div>
          </div>
        </div>
        </div>
      )}

      {/* Mobile sticky bottom CTA bar docked right above bottom nav */}
      {!isDesktop && (showPrimaryCta || showSecondaryCta) && (
        <div className="fixed bottom-[calc(3.5rem+env(safe-area-inset-bottom))] left-0 right-0 z-30 border-t border-[#E4E1D8] bg-white/95 px-4 py-2.5 backdrop-blur-md md:hidden dark:border-[#272F2F] dark:bg-[#151A1A]/95">
          <div
            className={`mx-auto grid max-w-lg gap-2.5 ${
              showPrimaryCta && showSecondaryCta ? "grid-cols-2" : "grid-cols-1"
            }`}
          >
            {report.isMine ? (
              <Link
                to={`/match?reportId=${encodeURIComponent(report.id)}`}
                className="inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-[#0F766E] px-4 text-xs font-semibold text-white transition hover:bg-[#0D5E57] active:scale-[0.99]"
              >
                <ScanSearch className="h-4 w-4 shrink-0" />
                <span>AI Match</span>
              </Link>
            ) : canClaim ? (
              <button
                type="button"
                onClick={handleOpenClaimFlow}
                className={`inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-4 text-xs font-semibold transition active:scale-[0.99] ${
                  report.verifiedByCurrentUser
                    ? "border border-[#0F766E]/30 bg-[#E6F4F1] text-[#0F766E] hover:bg-[#D5ECE7] dark:border-teal-800 dark:bg-[#0B2E2B] dark:text-teal-300"
                    : "bg-[#0F766E] text-white hover:bg-[#0D5E57]"
                }`}
              >
                <ShieldCheck className="h-4 w-4 shrink-0" />
                <span>{claimCtaLabel}</span>
              </button>
            ) : null}

            {showPrimaryCta && (
              <button
                type="button"
                onClick={handleOpenMessageFlow}
                className="inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-[#E4E1D8] bg-white px-4 text-xs font-semibold text-[#18181B] transition hover:bg-[#F8F7F4] active:scale-[0.99] dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-zinc-100 dark:hover:bg-[#1D2424]"
              >
                <MessageSquare className="h-4 w-4 shrink-0 text-[#52525B] dark:text-zinc-300" />
                <span>
                  {report.isMine
                    ? "Open Chat"
                    : report.type === "found"
                      ? "Message Finder"
                      : "Message Owner"}
                </span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Send Message Modal -> Redirects to Inbox */}
      <ModalFrame
        open={messageModalOpen}
        onClose={() => setMessageModalOpen(false)}
        ariaLabel={
          report.type === "found" ? "Message Finder" : "Message Owner"
        }
        maxWidthClassName="max-w-md"
      >
        <div className="flex items-center justify-between border-b border-[#E4E1D8] px-5 py-4 dark:border-[#272F2F]">
          <div className="flex items-center gap-2">
            <MessageSquare className="h-4 w-4 text-[#0F766E] dark:text-teal-400" />
            <h3 className="font-heading text-base font-bold text-[#18181B] dark:text-white">
              {report.type === "found" ? "Message Finder" : "Message Owner"}
            </h3>
          </div>
          <button
            type="button"
            onClick={() => setMessageModalOpen(false)}
            aria-label="Close message dialog"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#71717A] transition hover:bg-[#F4F2EC] hover:text-[#18181B] dark:hover:bg-[#1D2424] dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleQuickSend} className="space-y-4 p-5">
          {/* Compact item preview */}
          <div className="flex items-center gap-3 rounded-xl border border-[#E4E1D8] bg-[#FAF9F6] p-3 dark:border-[#272F2F] dark:bg-[#0F1414]">
            <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-[#EFEDE8] dark:bg-[#1D2424]">
              {thumbPhotoSrc ? (
                <FitImage
                  src={thumbPhotoSrc}
                  alt={report.title}
                  backdrop="neutral"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-[#71717A]">
                  <Package className="h-5 w-5" />
                </div>
              )}
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-[#18181B] dark:text-white">
                {report.title}
              </p>
              <p className="truncate text-xs text-[#71717A] dark:text-zinc-400">
                {report.reporterName} · {formatReportLocation(report)}
              </p>
            </div>
          </div>

          {actionError && (
            <div className="rounded-xl border border-[#C2410C]/30 bg-[#FFF1EB] px-3.5 py-2.5 text-xs text-[#9A3412] dark:border-orange-900/50 dark:bg-[#2E160B] dark:text-orange-200">
              {actionError}
            </div>
          )}

          {report.messages.length === 0 && (
            <div className="space-y-1.5">
              {starterSuggestions.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => setQuickMessage(prompt)}
                  className="block w-full rounded-xl border border-[#E4E1D8] bg-white px-3 py-2 text-left text-xs text-[#52525B] transition hover:border-[#0F766E]/50 hover:text-[#0F766E] dark:border-[#272F2F] dark:bg-[#141A1A] dark:text-zinc-300 dark:hover:border-teal-600/50 dark:hover:text-teal-300"
                >
                  {prompt}
                </button>
              ))}
            </div>
          )}

          <textarea
            rows={4}
            required
            autoFocus
            value={quickMessage}
            onChange={(e) => setQuickMessage(e.target.value)}
            placeholder={
              report.type === "found"
                ? "Ask about this found item or share a detail to confirm it's yours..."
                : "Let the owner know what you found and where you can safely meet..."
            }
            className="w-full resize-none rounded-xl border border-[#E4E1D8] bg-[#FAF9F6] px-3.5 py-2.5 text-sm text-[#18181B] placeholder:text-[#71717A] focus:border-[#0F766E] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]/15 dark:border-[#272F2F] dark:bg-[#0F1414] dark:text-white"
          />

          <div className="flex flex-col gap-2">
            <button
              type="submit"
              disabled={busyAction === "message" || !quickMessage.trim()}
              className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-[#0F766E] px-4 text-sm font-semibold text-white transition hover:bg-[#0D5E57] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {busyAction === "message" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              <span>Send Message &amp; Open Inbox</span>
            </button>

            {report.messages.length > 0 && (
              <Link
                to={`/messages/${encodeURIComponent(report.id)}`}
                onClick={() => setMessageModalOpen(false)}
                className="flex items-center justify-center gap-1.5 py-1.5 text-xs font-semibold text-[#0F766E] hover:underline dark:text-teal-400"
              >
                <span>
                  Go to existing chat ({report.messages.length}{" "}
                  {report.messages.length === 1 ? "message" : "messages"})
                </span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            )}
          </div>
        </form>
      </ModalFrame>

      {/* Claim & Ownership Verification / Found Match Modal */}
      <ModalFrame
        open={claimModalOpen}
        onClose={() => setClaimModalOpen(false)}
        ariaLabel={report.type === "lost" ? "Report Found Match" : "Claim Item"}
        maxWidthClassName="max-w-md"
      >
        <div className="flex items-center justify-between border-b border-[#E4E1D8] px-5 py-4 dark:border-[#272F2F]">
          <div className="flex items-center gap-2">
            <ShieldCheck
              className={`h-4 w-4 ${
                report.type === "lost"
                  ? "text-[#D44800] dark:text-orange-400"
                  : "text-[#0F766E] dark:text-teal-400"
              }`}
            />
            <h3 className="font-heading text-base font-bold text-[#18181B] dark:text-white">
              {report.type === "lost"
                ? "Report Found Match"
              : needsClaimResubmission
                ? "Reapply Claim"
                : "Apply to Claim Item"}
            </h3>
          </div>
          <button
            type="button"
            onClick={() => setClaimModalOpen(false)}
            aria-label="Close claim dialog"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#71717A] transition hover:bg-[#F4F2EC] hover:text-[#18181B] dark:hover:bg-[#1D2424] dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleVerifySubmit} className="space-y-4 p-5">
          {report.type === "lost" ? (
            <div className="space-y-1">
              <p className="text-xs font-medium text-[#71717A] dark:text-zinc-400">
                Help return this item to the owner
              </p>
              <p className="text-sm font-semibold leading-snug text-[#18181B] dark:text-white">
                Share where you found it and how you&apos;d like to hand it over.
              </p>
              {(report.contactPreference || report.rewardOffered) && (
                <p className="pt-0.5 text-xs text-[#52525B] dark:text-zinc-400">
                  {report.contactPreference === "public_meetup"
                    ? "Owner prefers a public meetup"
                    : report.contactPreference === "desk_dropoff"
                      ? "Owner prefers a desk drop-off"
                      : "Owner prefers in-app chat"}
                  {report.rewardOffered &&
                    ` · Reward: ${report.rewardLabel || "Small thanks offered"}`}
                </p>
              )}
            </div>
          ) : (
            <div>
              <p className="text-xs font-medium text-[#71717A] dark:text-zinc-400">
                Finder&apos;s verification question
              </p>
              <p className="mt-1 text-sm font-semibold leading-snug text-[#18181B] dark:text-white">
                {report.verificationQuestion ||
                  "Describe a distinctive detail not shown in the photos."}
              </p>
            </div>
          )}

          {actionError && (
            <div className="rounded-xl border border-[#C2410C]/30 bg-[#FFF1EB] px-3.5 py-2.5 text-xs text-[#9A3412] dark:border-orange-900/50 dark:bg-[#2E160B] dark:text-orange-200">
              {actionError}
            </div>
          )}

          <textarea
            rows={4}
            required
            autoFocus
            value={verifyAnswer}
            onChange={(e) => setVerifyAnswer(e.target.value)}
            placeholder={
              report.type === "lost"
                ? "Let the owner know where you found it and a safe time to meet (at least 6 characters)..."
                : "Share a specific detail only the real owner would know (at least 6 characters)..."
            }
            className="w-full resize-none rounded-xl border border-[#E4E1D8] bg-[#FAF9F6] px-3.5 py-2.5 text-sm text-[#18181B] placeholder:text-[#71717A] focus:border-[#0F766E] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]/15 dark:border-[#272F2F] dark:bg-[#0F1414] dark:text-white"
          />

          <div className="space-y-2 rounded-xl border border-[#E4E1D8] bg-[#FAF9F6] p-3.5 dark:border-[#272F2F] dark:bg-[#0F1414]">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="flex items-center gap-1.5 text-xs font-semibold text-[#18181B] dark:text-white">
                  <Lock className="h-3.5 w-3.5 text-[#0F766E] dark:text-teal-400" />
                  <span>Private real photo proof (optional)</span>
                </p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-[#71717A] dark:text-zinc-400">
                  Upload a photo of you with the item or proof of ownership.
                  Strictly hidden from other users — only you &amp; the finder
                  can view it.
                </p>
              </div>
            </div>

            {claimProof ? (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-[#0F766E]/25 bg-white p-2 dark:border-teal-900/50 dark:bg-[#151A1A]">
                <div className="flex min-w-0 items-center gap-2.5">
                  <FitImage
                    src={claimProof.previewUrl}
                    alt="Selected private ownership proof"
                    backdrop="neutral"
                    className="h-14 w-14 shrink-0 rounded-lg"
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#0F766E] dark:text-teal-300">
                      Private proof attached
                    </p>
                    <p className="text-[11px] text-[#71717A] dark:text-zinc-400">
                      Visible only to you &amp; finder
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setClaimProof(null)}
                  aria-label="Remove proof photo"
                  className="rounded-lg p-1.5 text-[#71717A] hover:bg-[#F4F2EC] hover:text-[#18181B] dark:hover:bg-[#1D2424]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-[#D4D0C5] bg-white px-3 py-2.5 text-xs font-semibold text-[#18181B] transition hover:border-[#0F766E] hover:text-[#0F766E] dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-zinc-200 dark:hover:border-teal-500">
                {compressingClaimProof ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Camera className="h-4 w-4 text-[#0F766E] dark:text-teal-400" />
                )}
                <span>
                  {compressingClaimProof
                    ? "Preparing photo..."
                    : "Upload Real Photo Proof"}
                </span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleClaimProofSelect}
                  disabled={compressingClaimProof}
                  className="hidden"
                />
              </label>
            )}
          </div>

          <p className="text-xs text-[#71717A] dark:text-zinc-400">
            Your answer and private photo are sent only to the finder so they
            can confirm ownership and issue a handover pass.
          </p>

          <button
            type="submit"
            disabled={busyAction === "verify" || compressingClaimProof}
            className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-[#0F766E] px-4 text-sm font-semibold text-white transition hover:bg-[#0D5E57] disabled:opacity-60"
          >
            {busyAction === "verify" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ShieldCheck className="h-4 w-4" />
            )}
            <span>
              {report.type === "lost"
                ? "Send Match & Open Inbox"
                : needsClaimResubmission
                  ? "Reapply Claim & Open Inbox"
                  : "Submit Claim & Open Inbox"}
            </span>
          </button>
        </form>
      </ModalFrame>

      <HandoverPassModal
        open={handoverPassOpen}
        onClose={() => {
          setHandoverPassOpen(false);
          setSelectedHandoverCode(null);
        }}
        report={report}
        handoverCode={selectedHandoverCode}
      />

      <HandoverCompletionModal
        open={Boolean(completingClaim) || completingLegacyHandover}
        onClose={() => {
          setCompletingClaim(null);
          setCompletingLegacyHandover(false);
        }}
        report={report}
        claim={completingClaim}
        onConfirm={async (note, photoBlob) => {
          await resolveClaim(
            report.id,
            note,
            completingClaim?.id,
            photoBlob,
          );
          showToast(
            "Handover marked as claimed & security record saved",
            "success",
          );
        }}
      />

      <ModalFrame
        open={Boolean(zoomMedia)}
        onClose={() => setZoomMedia(null)}
        ariaLabel={zoomMedia?.title ?? "Private photo"}
        maxWidthClassName="max-w-lg"
      >
        <div className="space-y-3 p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-[#18181B] dark:text-white">
              <Lock className="h-4 w-4 text-[#0F766E] dark:text-teal-400" />
              <span>{zoomMedia?.title ?? "Private Photo"}</span>
            </div>
            <button
              type="button"
              onClick={() => setZoomMedia(null)}
              aria-label="Close photo preview"
              className="rounded-lg p-1 text-[#71717A] hover:bg-[#F8F7F4] dark:hover:bg-[#1D2424]"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          {zoomMedia && (
            <div className="overflow-hidden rounded-xl border border-[#E4E1D8] bg-[#FAF9F6] dark:border-[#272F2F] dark:bg-[#0E1111]">
              <img
                src={zoomMedia.url}
                alt={zoomMedia.title}
                className="max-h-[65vh] w-full object-contain"
              />
            </div>
          )}
          <p className="text-xs text-[#52525B] dark:text-zinc-400">
            {zoomMedia?.notice ??
              "Security notice: Only the claimant and the item's finder can view this photo."}
          </p>
        </div>
      </ModalFrame>

      <ModalFrame
        open={confirmDeleteOpen}
        onClose={() => setConfirmDeleteOpen(false)}
        ariaLabel={`Delete ${report.caseCode}`}
        maxWidthClassName="max-w-sm"
      >
        <div className="p-6">
          <h3 className="text-base font-bold text-[#18181B] dark:text-white">
            Delete {report.caseCode}?
          </h3>
          <p className="mt-1 text-xs text-[#71717A] dark:text-zinc-400">
            This removes the listing, its uploaded photos, and its search index
            permanently.
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setConfirmDeleteOpen(false)}
              className="rounded-xl border border-[#E4E1D8] px-3.5 py-2 text-xs font-medium text-[#18181B] dark:border-[#272F2F] dark:text-zinc-200"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busyAction === "delete"}
              onClick={async () => {
                setBusyAction("delete");
                try {
                  await deleteReport(report.id);
                  showToast("Report deleted", "info");
                  navigate("/");
                } catch (err) {
                  setActionError(
                    err instanceof Error ? err.message : "Delete failed.",
                  );
                  setConfirmDeleteOpen(false);
                } finally {
                  setBusyAction(null);
                }
              }}
              className="rounded-xl bg-[#C2410C] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#9A3412]"
            >
              {busyAction === "delete" ? "Deleting..." : "Delete"}
            </button>
          </div>
        </div>
      </ModalFrame>
    </div>
  );
}
