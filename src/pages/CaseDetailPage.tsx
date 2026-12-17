import React, { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Check,
  CheckCircle2,
  Edit3,
  KeyRound,
  Loader2,
  MapPin,
  MessageSquare,
  Package,
  QrCode,
  ScanSearch,
  Send,
  Share2,
  ShieldCheck,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { CaseCommentsPanel } from "@/components/CaseCommentsPanel";
import { HandoverPassModal } from "@/components/HandoverPassModal";
import { InteractiveMap } from "@/components/InteractiveMap";
import { ModalFrame } from "@/components/ModalFrame";
import { useToast } from "@/components/ToastProvider";
import { useRefind } from "@/context/RefindContext";
import { formatRelativeTime, formatReportLocation } from "@/lib/geo";
import { getFullPhotoSrc, getPhotoSrc } from "@/lib/matching";
import { categoryLabel } from "@/types/refind";

export function CaseDetailPage() {
  const params = useParams<{ id: string }>();
  const navigate = useNavigate();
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
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [handoverPassOpen, setHandoverPassOpen] = useState(false);
  const [messageModalOpen, setMessageModalOpen] = useState(false);
  const [claimModalOpen, setClaimModalOpen] = useState(false);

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

  const showOwnerHandoverCard =
    Boolean(report.handoverCode) ||
    (report.isMine &&
      (report.claimStatus === "pending" ||
        (report.claimStatus === "approved" && report.status === "open")));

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
    void navigator.clipboard?.writeText(window.location.href);
    setCopied(true);
    showToast("Case link copied to clipboard", "success");
    setTimeout(() => setCopied(false), 1800);
  }

  function handleOpenMessageFlow() {
    if (user.isGuest) {
      setAuthModalOpen(true);
      showToast("Please sign in to send messages.", "info");
      return;
    }
    if (report!.isMine) {
      navigate(`/messages/${encodeURIComponent(report!.id)}`);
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
    if (report!.verifiedByCurrentUser) {
      navigate(`/messages/${encodeURIComponent(report!.id)}`);
      return;
    }
    setActionError(null);
    setClaimModalOpen(true);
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
      await sendHandoverMessage(report!.id, trimmed);
      setQuickMessage("");
      setMessageModalOpen(false);
      navigate(`/messages/${encodeURIComponent(report!.id)}`);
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
      await submitVerificationAnswer(report!.id, verifyAnswer);
      setVerifyAnswer("");
      setClaimModalOpen(false);
      showToast("Verification answer sent to finder", "success");
      navigate(`/messages/${encodeURIComponent(report!.id)}`);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not submit answer.",
      );
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <div className="min-h-full bg-white dark:bg-[#0E1111]">
      <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:py-8">
        <div className="space-y-3">
          {/* Row 1: Single-line navigation + utility actions */}
          <div className="flex items-center justify-between gap-3">
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 whitespace-nowrap text-sm font-medium text-[#52525B] transition-colors hover:text-[#18181B] dark:text-zinc-300 dark:hover:text-white"
            >
              <ArrowLeft className="h-4 w-4 shrink-0" />
              <span>Back to Discover</span>
            </Link>

            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={handleShare}
                aria-label={copied ? "Link copied" : "Share case"}
                className="inline-flex h-9 w-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg text-xs font-medium text-[#52525B] transition hover:bg-[#F4F2EC] hover:text-[#18181B] sm:w-auto sm:px-2.5 dark:text-zinc-300 dark:hover:bg-[#1D2424] dark:hover:text-white"
              >
                {copied ? (
                  <Check className="h-4 w-4 text-[#0F766E] dark:text-teal-400" />
                ) : (
                  <Share2 className="h-4 w-4" />
                )}
                <span className="hidden sm:inline">
                  {copied ? "Copied" : "Share"}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  toggleSaved(report.id);
                  showToast(
                    saved ? "Removed from saved items" : "Saved to My Cases",
                    "info",
                  );
                }}
                aria-label={saved ? "Remove from saved" : "Save case"}
                className={`inline-flex h-9 w-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg text-xs font-medium transition sm:w-auto sm:px-2.5 ${
                  saved
                    ? "bg-[#E6F4F1] text-[#0F766E] dark:bg-[#0B2E2B] dark:text-teal-300"
                    : "text-[#52525B] hover:bg-[#F4F2EC] hover:text-[#18181B] dark:text-zinc-300 dark:hover:bg-[#1D2424] dark:hover:text-white"
                }`}
              >
                <Bookmark
                  className={`h-4 w-4 ${saved ? "fill-current" : ""}`}
                />
                <span className="hidden sm:inline">
                  {saved ? "Saved" : "Save"}
                </span>
              </button>

              {(showSecondaryCta || showPrimaryCta) && (
                <span
                  aria-hidden="true"
                  className="mx-1 hidden h-4 w-px bg-[#E4E1D8] md:block dark:bg-[#272F2F]"
                />
              )}

              {report.isMine ? (
                <Link
                  to={`/match?reportId=${encodeURIComponent(report.id)}`}
                  className="hidden h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#E4E1D8] bg-white px-3 text-xs font-semibold text-[#18181B] transition hover:border-[#D4D0C5] hover:bg-[#F8F7F4] md:inline-flex dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-zinc-100 dark:hover:bg-[#1D2424]"
                >
                  <ScanSearch className="h-3.5 w-3.5 text-[#0F766E] dark:text-teal-400" />
                  <span>AI Match</span>
                </Link>
              ) : canClaim ? (
                <button
                  type="button"
                  onClick={handleOpenClaimFlow}
                  className={`hidden h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 text-xs font-semibold transition md:inline-flex ${
                    report.verifiedByCurrentUser
                      ? "border-[#0F766E]/30 bg-[#E6F4F1] text-[#0F766E] hover:bg-[#D5ECE7] dark:border-teal-800 dark:bg-[#0B2E2B] dark:text-teal-300"
                      : "border-[#E4E1D8] bg-white text-[#18181B] hover:border-[#D4D0C5] hover:bg-[#F8F7F4] dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-zinc-100 dark:hover:bg-[#1D2424]"
                  }`}
                >
                  <ShieldCheck className="h-3.5 w-3.5 text-[#0F766E] dark:text-teal-400" />
                  <span>
                    {report.verifiedByCurrentUser
                      ? "Claim Submitted"
                      : "Claim Item"}
                  </span>
                </button>
              ) : null}

              {showPrimaryCta && (
                <button
                  type="button"
                  onClick={handleOpenMessageFlow}
                  className="hidden h-9 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#0F766E] px-3.5 text-xs font-semibold text-white transition hover:bg-[#0D5E57] md:inline-flex"
                >
                  <MessageSquare className="h-3.5 w-3.5" />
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

          {/* Mobile balanced primary/secondary CTA bar */}
          {(showPrimaryCta || showSecondaryCta) && (
            <div
              className={`grid gap-2.5 md:hidden ${
                showPrimaryCta && showSecondaryCta
                  ? "grid-cols-2"
                  : "grid-cols-1"
              }`}
            >
              {showPrimaryCta && (
                <button
                  type="button"
                  onClick={handleOpenMessageFlow}
                  className="inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-[#0F766E] px-4 text-xs font-semibold text-white transition hover:bg-[#0D5E57] active:scale-[0.99]"
                >
                  <MessageSquare className="h-4 w-4 shrink-0" />
                  <span>
                    {report.isMine
                      ? "Open Chat"
                      : report.type === "found"
                        ? "Message Finder"
                        : "Message Owner"}
                  </span>
                </button>
              )}

              {report.isMine ? (
                <Link
                  to={`/match?reportId=${encodeURIComponent(report.id)}`}
                  className="inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-[#E4E1D8] bg-white px-4 text-xs font-semibold text-[#18181B] transition hover:bg-[#F8F7F4] active:scale-[0.99] dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-zinc-100 dark:hover:bg-[#1D2424]"
                >
                  <ScanSearch className="h-4 w-4 shrink-0 text-[#0F766E] dark:text-teal-400" />
                  <span>AI Match</span>
                </Link>
              ) : canClaim ? (
                <button
                  type="button"
                  onClick={handleOpenClaimFlow}
                  className={`inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-xl border px-4 text-xs font-semibold transition active:scale-[0.99] ${
                    report.verifiedByCurrentUser
                      ? "border-[#0F766E]/30 bg-[#E6F4F1] text-[#0F766E] hover:bg-[#D5ECE7] dark:border-teal-800 dark:bg-[#0B2E2B] dark:text-teal-300"
                      : "border-[#E4E1D8] bg-white text-[#18181B] hover:bg-[#F8F7F4] dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-zinc-100 dark:hover:bg-[#1D2424]"
                  }`}
                >
                  <ShieldCheck className="h-4 w-4 shrink-0 text-[#0F766E] dark:text-teal-400" />
                  <span>
                    {report.verifiedByCurrentUser
                      ? "Claim Submitted"
                      : "Claim Item"}
                  </span>
                </button>
              ) : null}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left column: Photo, Details & Map */}
          <div className="space-y-6 lg:col-span-7">
            <div className="overflow-hidden rounded-2xl border border-[#E4E1D8] bg-white dark:border-[#272F2F] dark:bg-[#151A1A]">
              <div className="relative aspect-[4/3] w-full bg-[#EFEDE8] dark:bg-[#1D2424]">
                {activePhotoSrc ? (
                  <img
                    src={activePhotoSrc}
                    alt={report.title}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-[#71717A]">
                    <Package className="h-14 w-14 stroke-[1.4]" />
                    <span className="text-sm">No photo uploaded</span>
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
                          <img
                            src={thumb}
                            alt={`Thumbnail ${idx + 1}`}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="space-y-4 p-5 sm:p-6">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span
                    className={`inline-block rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${statusTag.cls}`}
                  >
                    {statusTag.label}
                  </span>
                  <span className="font-mono text-xs text-[#71717A]">
                    {report.caseCode}
                  </span>
                  <span className="text-xs text-[#71717A]">·</span>
                  <span className="tabular-nums text-xs text-[#71717A]">
                    {formatRelativeTime(report.occurredAt)}
                  </span>
                </div>

                <div>
                  <h1 className="text-2xl font-bold tracking-tight text-[#18181B] dark:text-white">
                    {report.title}
                  </h1>
                  <p className="mt-1.5 text-sm text-[#52525B] dark:text-zinc-400">
                    {categoryLabel(report.category)} · {report.colorName} ·{" "}
                    {report.brand || "Unbranded"} · Posted by{" "}
                    {report.reporterName}
                  </p>
                </div>

                {report.description && (
                  <p className="text-sm leading-relaxed text-[#52525B] dark:text-zinc-300">
                    {report.description}
                  </p>
                )}

                {report.isMine && (
                  <div className="flex flex-wrap gap-2 border-t border-[#E4E1D8] pt-4 dark:border-[#272F2F]">
                    <button
                      type="button"
                      onClick={() => openReportModal(report.type, report)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#E4E1D8] px-3.5 py-2 text-xs font-semibold text-[#18181B] hover:bg-[#F8F7F4] dark:border-[#272F2F] dark:text-zinc-200 dark:hover:bg-[#1D2424]"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      Edit
                    </button>
                    {report.status === "open" && (
                      <button
                        type="button"
                        disabled={busyAction === "resolve"}
                        onClick={async () => {
                          setBusyAction("resolve");
                          try {
                            await resolveReport(
                              report.id,
                              "Item returned to owner.",
                            );
                            showToast("Marked as reunited", "success");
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
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-[#E4E1D8] bg-white p-5 dark:border-[#272F2F] dark:bg-[#151A1A]">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#18181B] dark:text-white">
                  <MapPin className="h-4 w-4 text-[#0F766E] dark:text-teal-400" />
                  {formatReportLocation(report)}
                </div>
                {user.isGuest && (
                  <span className="text-[11px] text-[#71717A]">
                    Approximate privacy radius
                  </span>
                )}
              </div>

              <InteractiveMap
                center={{ lat: report.lat, lng: report.lng }}
                zoom={14}
                enableSearch={false}
                heightClassName="h-56"
                pins={[
                  {
                    id: report.id,
                    lat: report.lat,
                    lng: report.lng,
                    label: report.title,
                    variant:
                      report.status === "reunited" ? "reunited" : report.type,
                  },
                ]}
              />
            </div>
          </div>

          {/* Right column: Active Handover Status (if any) + Community Comments & Sightings */}
          <div className="space-y-4 lg:col-span-5">
            <div className="space-y-4 lg:sticky lg:top-24">
              {showOwnerHandoverCard && (
                <div className="overflow-hidden rounded-2xl border border-[#0F766E]/25 bg-white dark:border-teal-900/50 dark:bg-[#141A1A]">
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
                        onClick={() => setHandoverPassOpen(true)}
                        className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-[#0F766E] shadow-2xs transition hover:bg-[#F8F7F4] dark:bg-[#151A1A] dark:text-teal-300"
                      >
                        <QrCode className="h-3.5 w-3.5" />
                        Show QR
                      </button>
                    </div>
                  )}

                  {report.isMine && report.claimStatus === "pending" && (
                    <div className="space-y-3 p-4">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#18181B] dark:text-white">
                          Pending ownership claim
                        </span>
                        <Link
                          to={`/messages/${encodeURIComponent(report.id)}`}
                          className="text-xs font-semibold text-[#0F766E] hover:underline dark:text-teal-400"
                        >
                          Review in Inbox →
                        </Link>
                      </div>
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

                  {report.isMine &&
                    report.claimStatus === "approved" &&
                    report.status === "open" && (
                      <div className="border-t border-[#E4E1D8] p-4 dark:border-[#272F2F]">
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={async () => {
                            setBusyAction("resolveClaim");
                            try {
                              await resolveClaim(
                                report.id,
                                "Handover completed with code.",
                              );
                              showToast("Handover marked completed", "success");
                            } finally {
                              setBusyAction(null);
                            }
                          }}
                          className="w-full rounded-xl bg-[#0F766E] py-2.5 text-xs font-semibold text-white transition hover:bg-[#0D5E57]"
                        >
                          Confirm Handover Completed
                        </button>
                      </div>
                    )}
                </div>
              )}

              <CaseCommentsPanel report={report} />
            </div>
          </div>
        </div>
      </div>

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
                <img
                  src={thumbPhotoSrc}
                  alt={report.title}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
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

      {/* Claim & Ownership Verification Modal */}
      <ModalFrame
        open={claimModalOpen}
        onClose={() => setClaimModalOpen(false)}
        ariaLabel="Claim Item"
        maxWidthClassName="max-w-md"
      >
        <div className="flex items-center justify-between border-b border-[#E4E1D8] px-5 py-4 dark:border-[#272F2F]">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[#0F766E] dark:text-teal-400" />
            <h3 className="font-heading text-base font-bold text-[#18181B] dark:text-white">
              Apply to Claim Item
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
          <div>
            <p className="text-xs font-medium text-[#71717A] dark:text-zinc-400">
              Finder&apos;s verification question
            </p>
            <p className="mt-1 text-sm font-semibold leading-snug text-[#18181B] dark:text-white">
              {report.verificationQuestion ||
                "Describe a distinctive detail not shown in the photos."}
            </p>
          </div>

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
            placeholder="Share a specific detail only the real owner would know (at least 6 characters)..."
            className="w-full resize-none rounded-xl border border-[#E4E1D8] bg-[#FAF9F6] px-3.5 py-2.5 text-sm text-[#18181B] placeholder:text-[#71717A] focus:border-[#0F766E] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]/15 dark:border-[#272F2F] dark:bg-[#0F1414] dark:text-white"
          />

          <p className="text-xs text-[#71717A] dark:text-zinc-400">
            Your answer is sent privately to the finder so they can confirm
            ownership and issue a handover pass.
          </p>

          <button
            type="submit"
            disabled={busyAction === "verify"}
            className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-[#0F766E] px-4 text-sm font-semibold text-white transition hover:bg-[#0D5E57] disabled:opacity-60"
          >
            {busyAction === "verify" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ShieldCheck className="h-4 w-4" />
            )}
            <span>Submit Claim &amp; Open Inbox</span>
          </button>
        </form>
      </ModalFrame>

      <HandoverPassModal
        open={handoverPassOpen}
        onClose={() => setHandoverPassOpen(false)}
        report={report}
      />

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
