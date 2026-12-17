"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  Bookmark,
  Check,
  CheckCircle2,
  Edit3,
  KeyRound,
  Loader2,
  MapPin,
  MessageSquare,
  Package,
  Send,
  Share2,
  ShieldCheck,
  Sparkles,
  Trash2,
  XCircle,
} from "lucide-react";
import { InteractiveMap } from "@/components/InteractiveMap";
import { ModalFrame } from "@/components/ModalFrame";
import { useToast } from "@/components/ToastProvider";
import { useRefind } from "@/context/RefindContext";
import { formatRelativeTime, formatReportLocation } from "@/lib/geo";
import { getFullPhotoSrc } from "@/lib/matching";
import { isSupabaseConfigured } from "@/lib/supabase";
import { categoryLabel } from "@/types/refind";

export default function CaseDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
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
  const [verifyAnswer, setVerifyAnswer] = useState("");
  const [messageText, setMessageText] = useState("");
  const [meetupNote, setMeetupNote] = useState("");
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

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
            href="/"
            className="rounded-xl bg-[#0F766E] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0D5E57]"
          >
            Back to Discover
          </Link>
        </div>
      </div>
    );
  }

  const activePhotoSrc = getFullPhotoSrc(report.photos[photoIdx]);
  const saved = isSaved(report.id);

  const canClaim =
    !report.isMine && report.type === "found" && report.status === "open";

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

  function handleShare() {
    void navigator.clipboard?.writeText(window.location.href);
    setCopied(true);
    showToast("Case link copied to clipboard", "success");
    setTimeout(() => setCopied(false), 1800);
  }

  async function handleVerifySubmit(e: React.FormEvent) {
    e.preventDefault();
    if (user.isGuest && isSupabaseConfigured) {
      setAuthModalOpen(true);
      return;
    }
    setActionError(null);
    setBusyAction("verify");
    try {
      await submitVerificationAnswer(report!.id, verifyAnswer);
      setVerifyAnswer("");
      showToast("Verification answer sent to reporter", "success");
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not submit answer.",
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSendMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!messageText.trim()) return;
    if (user.isGuest && isSupabaseConfigured) {
      setAuthModalOpen(true);
      return;
    }
    setActionError(null);
    setBusyAction("message");
    try {
      await sendHandoverMessage(
        report!.id,
        messageText,
        meetupNote.trim() || null,
      );
      setMessageText("");
      setMeetupNote("");
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not send message.",
      );
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <div className="min-h-full bg-white dark:bg-[#0E1111]">
      <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:py-8">
        {/* Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-sm font-medium text-[#52525B] hover:text-[#18181B] dark:text-zinc-300 dark:hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Discover
          </Link>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/match?reportId=${encodeURIComponent(report.id)}`}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#0F766E]/25 bg-[#E6F4F1] px-3 py-2 text-xs font-semibold text-[#0F766E] hover:bg-[#D5ECE7] dark:border-teal-900/50 dark:bg-[#0B2E2B] dark:text-teal-300"
            >
              <Sparkles className="h-3.5 w-3.5" />
              AI Match Studio
            </Link>
            <button
              type="button"
              onClick={handleShare}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E4E1D8] bg-white px-3 py-2 text-xs font-medium text-[#18181B] hover:bg-[#F8F7F4] dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-zinc-200"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-[#0F766E]" />
              ) : (
                <Share2 className="h-3.5 w-3.5" />
              )}
              {copied ? "Link copied" : "Share"}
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
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E4E1D8] bg-white px-3 py-2 text-xs font-medium text-[#18181B] hover:bg-[#F8F7F4] dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-zinc-200"
            >
              <Bookmark
                className={`h-3.5 w-3.5 ${
                  saved
                    ? "fill-[#0F766E] text-[#0F766E] dark:fill-teal-400 dark:text-teal-400"
                    : ""
                }`}
              />
              {saved ? "Saved" : "Save"}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left Column: Photos + Details + Map */}
          <div className="space-y-6 lg:col-span-7">
            <div className="overflow-hidden rounded-2xl border border-[#E4E1D8] bg-white dark:border-[#272F2F] dark:bg-[#151A1A]">
              <div className="relative aspect-[4/3] w-full bg-[#EFEDE8] dark:bg-[#1D2424]">
                {activePhotoSrc ? (
                  // eslint-disable-next-line @next/next/no-img-element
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
                          // eslint-disable-next-line @next/next/no-img-element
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

          {/* Right Column: Ownership Verification & Handover Chat */}
          <div className="space-y-5 lg:col-span-5">
            <div className="rounded-2xl border border-[#E4E1D8] bg-white p-5 sm:p-6 dark:border-[#272F2F] dark:bg-[#151A1A]">
              <div className="flex items-center gap-2 text-base font-bold text-[#18181B] dark:text-white">
                <ShieldCheck className="h-5 w-5 text-[#0F766E] dark:text-teal-400" />
                Ownership Verification &amp; Handover
              </div>

              {report.handoverCode && (
                <div className="mt-4 rounded-xl border border-[#0F766E]/25 bg-[#E6F4F1] p-4 dark:border-teal-900/50 dark:bg-[#0B2E2B]">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[#0F766E] dark:text-teal-300">
                    <KeyRound className="h-4 w-4" />
                    Approved Handover Pass
                  </div>
                  <p className="mt-1 font-mono text-2xl font-bold text-[#18181B] dark:text-white">
                    {report.handoverCode}
                  </p>
                  <p className="mt-1 text-xs text-[#0F766E] dark:text-teal-200">
                    Show this code at meetup to confirm the handover.
                  </p>
                </div>
              )}

              {actionError && (
                <div className="mt-3 rounded-xl border border-[#C2410C]/30 bg-[#FFF1EB] px-3 py-2 text-xs text-[#9A3412] dark:border-orange-900/50 dark:bg-[#2E160B] dark:text-orange-200">
                  {actionError}
                </div>
              )}

              {/* Case 1: Guest viewing */}
              {user.isGuest && isSupabaseConfigured ? (
                <div className="mt-4 rounded-xl border border-[#E4E1D8] bg-[#F8F7F4] p-4 text-sm dark:border-[#272F2F] dark:bg-[#0E1111]">
                  <p className="text-[#52525B] dark:text-zinc-300">
                    Sign in to answer the ownership check, claim this item, or
                    message the reporter securely.
                  </p>
                  <button
                    type="button"
                    onClick={() => setAuthModalOpen(true)}
                    className="mt-3 rounded-xl bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0D5E57]"
                  >
                    Sign in / Create Account
                  </button>
                </div>
              ) : report.isMine ? (
                <div className="mt-4 space-y-4">
                  <div className="rounded-xl bg-[#F8F7F4] p-3 text-xs text-[#52525B] dark:bg-[#0E1111] dark:text-zinc-300">
                    <span className="font-semibold">Your question:</span>{" "}
                    {report.verificationQuestion || "None set"}
                  </div>

                  {report.claimStatus === "pending" && (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={async () => {
                          setBusyAction("approve");
                          setActionError(null);
                          try {
                            await approveClaim(report.id);
                          } catch (err) {
                            setActionError(
                              err instanceof Error
                                ? err.message
                                : "Approval failed.",
                            );
                          } finally {
                            setBusyAction(null);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F766E] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0D5E57]"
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
                          } finally {
                            setBusyAction(null);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[#C2410C]/30 px-3.5 py-2 text-xs font-semibold text-[#C2410C] hover:bg-[#FFF1EB] dark:border-orange-900/50 dark:text-orange-400"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        Reject Claim
                      </button>
                    </div>
                  )}

                  {report.claimStatus === "approved" &&
                    report.status === "open" && (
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
                          } finally {
                            setBusyAction(null);
                          }
                        }}
                        className="w-full rounded-xl bg-[#0F766E] py-2.5 text-xs font-semibold text-white hover:bg-[#0D5E57]"
                      >
                        Confirm Handover Completed
                      </button>
                    )}
                </div>
              ) : canClaim && !report.verifiedByCurrentUser ? (
                <form onSubmit={handleVerifySubmit} className="mt-4 space-y-3">
                  <div className="rounded-xl border border-[#E4E1D8] bg-[#F8F7F4] p-3.5 text-xs text-[#18181B] dark:border-[#272F2F] dark:bg-[#0E1111] dark:text-zinc-200">
                    <div className="font-semibold text-[#71717A] dark:text-zinc-400">
                      Finder&apos;s question:
                    </div>
                    <p className="mt-1 text-sm font-medium">
                      {report.verificationQuestion ||
                        "Describe a distinctive detail not shown in the photos."}
                    </p>
                  </div>

                  <textarea
                    rows={3}
                    required
                    value={verifyAnswer}
                    onChange={(e) => setVerifyAnswer(e.target.value)}
                    placeholder="Write your answer (at least 6 characters)..."
                    className="w-full rounded-xl border border-[#E4E1D8] bg-[#F8F7F4] px-3.5 py-2.5 text-sm text-[#18181B] outline-none focus:border-[#0F766E] focus:bg-white dark:border-[#272F2F] dark:bg-[#0E1111] dark:text-white"
                  />

                  <button
                    type="submit"
                    disabled={busyAction === "verify"}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0F766E] py-2.5 text-sm font-semibold text-white hover:bg-[#0D5E57] disabled:opacity-60"
                  >
                    {busyAction === "verify" && (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    )}
                    Submit Claim Answer
                  </button>
                </form>
              ) : report.type === "lost" && !report.isMine ? (
                <div className="mt-4 rounded-xl border border-[#E4E1D8] bg-[#F8F7F4] p-4 text-xs text-[#52525B] dark:border-[#272F2F] dark:bg-[#0E1111] dark:text-zinc-300">
                  This is a <strong>Lost Item</strong> alert. If you found this
                  item, post a{" "}
                  <button
                    type="button"
                    onClick={() => openReportModal("found")}
                    className="font-semibold text-[#0F766E] underline dark:text-teal-400"
                  >
                    Found Item report
                  </button>{" "}
                  so AI Match can link the two cases and keep both sides safe.
                </div>
              ) : null}

              {/* Handover Conversation Thread */}
              {(report.verifiedByCurrentUser ||
                report.messages.length > 0 ||
                (report.isMine && report.claimStatus !== "none")) && (
                <div className="mt-6 border-t border-[#E4E1D8] pt-5 dark:border-[#272F2F]">
                  <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-[#18181B] dark:text-white">
                    <MessageSquare className="h-4 w-4 text-[#0F766E] dark:text-teal-400" />
                    Handover Messages ({report.messages.length})
                  </div>

                  <div className="max-h-72 space-y-2.5 overflow-y-auto pr-1">
                    {report.messages.length === 0 ? (
                      <p className="text-xs text-[#71717A]">No messages yet.</p>
                    ) : (
                      report.messages.map((m) => (
                        <div
                          key={m.id}
                          className={`rounded-xl p-3 text-xs ${
                            m.isVerificationAnswer
                              ? "border border-[#D97706]/30 bg-amber-50 dark:border-amber-900/50 dark:bg-amber-950/30"
                              : "bg-[#F8F7F4] dark:bg-[#0E1111]"
                          }`}
                        >
                          <div className="mb-1 flex items-center justify-between text-[11px] font-semibold text-[#52525B] dark:text-zinc-300">
                            <span>
                              {m.senderName}
                              {m.isVerificationAnswer
                                ? " (Verification Answer)"
                                : ""}
                            </span>
                            <span className="tabular-nums font-normal text-[#71717A]">
                              {formatRelativeTime(m.timestamp)}
                            </span>
                          </div>
                          <p className="text-[#18181B] dark:text-zinc-100">
                            {m.text}
                          </p>
                          {m.suggestedMeetup && (
                            <p className="mt-1 text-[11px] font-medium text-[#0F766E] dark:text-teal-400">
                              Suggested meetup: {m.suggestedMeetup}
                            </p>
                          )}
                        </div>
                      ))
                    )}
                  </div>

                  {report.claimStatus !== "rejected" &&
                    report.claimStatus !== "resolved" &&
                    report.status === "open" && (
                      <form
                        onSubmit={handleSendMessage}
                        className="mt-3 space-y-2"
                      >
                        <input
                          type="text"
                          value={meetupNote}
                          onChange={(e) => setMeetupNote(e.target.value)}
                          placeholder="Optional meetup spot (e.g., Central Metro Info Desk, 5pm)"
                          className="w-full rounded-xl border border-[#E4E1D8] bg-[#F8F7F4] px-3 py-2 text-xs text-[#18181B] outline-none focus:border-[#0F766E] dark:border-[#272F2F] dark:bg-[#0E1111] dark:text-white"
                        />
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={messageText}
                            onChange={(e) => setMessageText(e.target.value)}
                            placeholder="Write a message..."
                            className="flex-1 rounded-xl border border-[#E4E1D8] bg-white px-3 py-2 text-sm text-[#18181B] outline-none focus:border-[#0F766E] dark:border-[#272F2F] dark:bg-[#0E1111] dark:text-white"
                          />
                          <button
                            type="submit"
                            disabled={busyAction === "message"}
                            aria-label="Send message"
                            className="inline-flex items-center justify-center rounded-xl bg-[#0F766E] px-3.5 text-white hover:bg-[#0D5E57] disabled:opacity-60"
                          >
                            <Send className="h-4 w-4" />
                          </button>
                        </div>
                      </form>
                    )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Delete Confirmation */}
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
                  router.push("/");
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
