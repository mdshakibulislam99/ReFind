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
import { useRefind } from "@/context/RefindContext";
import { formatRelativeTime, formatReportLocation } from "@/lib/geo";
import { getFullPhotoSrc } from "@/lib/matching";
import { isSupabaseConfigured } from "@/lib/supabase";
import { categoryLabel } from "@/types/refind";

export default function CaseDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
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
      <div className="flex flex-col items-center justify-center gap-3 py-24 text-slate-500">
        <Loader2 className="h-7 w-7 animate-spin text-blue-600" />
        <p className="text-sm">Loading case details...</p>
      </div>
    );
  }

  if (!report) {
    return (
      <div className="mx-auto max-w-xl rounded-3xl border border-slate-200 bg-white p-8 text-center dark:border-slate-800 dark:bg-slate-900">
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">
          Report not found
        </h1>
        <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
          This listing may have been removed, marked private, or belongs to a
          signed-in account.
        </p>
        <div className="mt-6 flex justify-center gap-3">
          <Link
            href="/"
            className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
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
    !report.isMine &&
    report.type === "found" &&
    report.status === "open";

  function handleShare() {
    void navigator.clipboard?.writeText(window.location.href);
    setCopied(true);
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
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not submit answer.");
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
      setActionError(err instanceof Error ? err.message : "Could not send message.");
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/"
          className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Discover
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/match?reportId=${encodeURIComponent(report.id)}`}
            className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-100 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-300"
          >
            <Sparkles className="h-3.5 w-3.5" />
            AI Match Studio
          </Link>
          <button
            type="button"
            onClick={handleShare}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-emerald-600" />
            ) : (
              <Share2 className="h-3.5 w-3.5" />
            )}
            {copied ? "Link copied" : "Share link"}
          </button>
          <button
            type="button"
            onClick={() => toggleSaved(report.id)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <Bookmark
              className={`h-3.5 w-3.5 ${
                saved ? "fill-blue-600 text-blue-600" : ""
              }`}
            />
            {saved ? "Saved" : "Save"}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Column: Photos + Details + Map */}
        <div className="space-y-6 lg:col-span-7">
          <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="relative aspect-[4/3] w-full bg-slate-100 dark:bg-slate-800">
              {activePhotoSrc ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={activePhotoSrc}
                  alt={report.title}
                  className="h-full w-full object-contain"
                />
              ) : (
                <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-slate-400">
                  <Package className="h-14 w-14 stroke-[1.4]" />
                  <span className="text-sm">No photo uploaded</span>
                </div>
              )}
              <div className="absolute left-4 top-4 flex items-center gap-2">
                <span
                  className={`rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wide text-white ${
                    report.status === "reunited"
                      ? "bg-emerald-600"
                      : report.type === "lost"
                        ? "bg-red-600"
                        : "bg-emerald-600"
                  }`}
                >
                  {report.status === "reunited" ? "Reunited" : report.type}
                </span>
                <span className="rounded-full bg-slate-900/75 px-3 py-1 font-mono text-xs text-white">
                  {report.caseCode}
                </span>
              </div>
            </div>

            {report.photos.length > 1 && (
              <div className="flex gap-2 overflow-x-auto border-t border-slate-100 p-3 dark:border-slate-800">
                {report.photos.map((p, idx) => {
                  const thumb = getFullPhotoSrc(p);
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setPhotoIdx(idx)}
                      className={`h-16 w-16 shrink-0 overflow-hidden rounded-xl border-2 ${
                        idx === photoIdx
                          ? "border-blue-600"
                          : "border-transparent opacity-70 hover:opacity-100"
                      }`}
                    >
                      {thumb && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={thumb}
                          alt={`Thumbnail ${idx + 1}`}
                          className="h-full w-full object-cover"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="space-y-4 p-6">
              <div>
                <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
                  {report.title}
                </h1>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Posted by {report.reporterName} •{" "}
                  {formatRelativeTime(report.occurredAt)}
                </p>
              </div>

              <div className="flex flex-wrap gap-2 text-xs font-medium">
                <span className="rounded-lg bg-slate-100 px-3 py-1.5 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                  Category: {categoryLabel(report.category)}
                </span>
                <span className="rounded-lg bg-slate-100 px-3 py-1.5 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                  Color: {report.colorName}
                </span>
                <span className="rounded-lg bg-slate-100 px-3 py-1.5 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                  Brand: {report.brand || "Unbranded"}
                </span>
              </div>

              {report.description && (
                <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                  {report.description}
                </p>
              )}

              {report.isMine && (
                <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => openReportModal(report.type, report)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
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
                        } finally {
                          setBusyAction(null);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Mark Reunited
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 px-3.5 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 dark:border-red-900/50 dark:hover:bg-red-950/30"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="rounded-3xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                <MapPin className="h-4 w-4 text-blue-600" />
                {formatReportLocation(report)}
              </div>
              {user.isGuest && (
                <span className="text-[11px] text-slate-500">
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
          <div className="rounded-3xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
              <ShieldCheck className="h-5 w-5 text-emerald-600" />
              Ownership Verification &amp; Handover
            </div>

            {report.handoverCode && (
              <div className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 dark:border-emerald-900/50 dark:bg-emerald-950/30">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">
                  <KeyRound className="h-4 w-4" />
                  Approved Handover Pass
                </div>
                <p className="mt-1 font-mono text-2xl font-bold text-emerald-900 dark:text-white">
                  {report.handoverCode}
                </p>
                <p className="mt-1 text-xs text-emerald-800 dark:text-emerald-200">
                  Show this code at meetup to confirm the handover.
                </p>
              </div>
            )}

            {actionError && (
              <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
                {actionError}
              </div>
            )}

            {/* Case 1: Guest viewing */}
            {user.isGuest && isSupabaseConfigured ? (
              <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm dark:border-slate-800 dark:bg-slate-950">
                <p className="text-slate-700 dark:text-slate-300">
                  Sign in to answer the ownership check, claim this item, or
                  message the reporter securely.
                </p>
                <button
                  type="button"
                  onClick={() => setAuthModalOpen(true)}
                  className="mt-3 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  Sign in / Create Account
                </button>
              </div>
            ) : report.isMine ? (
              /* Case 2: Owner managing claim requests */
              <div className="mt-4 space-y-4">
                <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600 dark:bg-slate-950 dark:text-slate-300">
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
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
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
                      className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 px-3.5 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 dark:border-red-900/50"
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
                      className="w-full rounded-xl bg-emerald-600 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      Confirm Handover Completed
                    </button>
                  )}
              </div>
            ) : canClaim && !report.verifiedByCurrentUser ? (
              /* Case 3: Claimant answering verification question */
              <form onSubmit={handleVerifySubmit} className="mt-4 space-y-3">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200">
                  <div className="font-semibold text-slate-500 dark:text-slate-400">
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
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />

                <button
                  type="submit"
                  disabled={busyAction === "verify"}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                >
                  {busyAction === "verify" && (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  )}
                  Submit Claim Answer
                </button>
              </form>
            ) : report.type === "lost" && !report.isMine ? (
              <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
                This is a <strong>Lost Item</strong> alert. If you found this
                item, post a{" "}
                <button
                  type="button"
                  onClick={() => openReportModal("found")}
                  className="font-semibold text-blue-600 underline dark:text-blue-400"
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
              <div className="mt-6 border-t border-slate-200 pt-5 dark:border-slate-800">
                <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                  <MessageSquare className="h-4 w-4 text-blue-600" />
                  Handover Messages ({report.messages.length})
                </div>

                <div className="max-h-72 space-y-2.5 overflow-y-auto pr-1">
                  {report.messages.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      No messages yet.
                    </p>
                  ) : (
                    report.messages.map((m) => (
                      <div
                        key={m.id}
                        className={`rounded-2xl p-3 text-xs ${
                          m.isVerificationAnswer
                            ? "border border-amber-200 bg-amber-50 dark:border-amber-900/50 dark:bg-amber-950/30"
                            : "bg-slate-100 dark:bg-slate-800"
                        }`}
                      >
                        <div className="mb-1 flex items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                          <span>
                            {m.senderName}
                            {m.isVerificationAnswer ? " (Verification Answer)" : ""}
                          </span>
                          <span className="font-normal text-slate-400">
                            {formatRelativeTime(m.timestamp)}
                          </span>
                        </div>
                        <p className="text-slate-800 dark:text-slate-100">
                          {m.text}
                        </p>
                        {m.suggestedMeetup && (
                          <p className="mt-1 text-[11px] font-medium text-blue-600 dark:text-blue-400">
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
                    <form onSubmit={handleSendMessage} className="mt-3 space-y-2">
                      <input
                        type="text"
                        value={meetupNote}
                        onChange={(e) => setMeetupNote(e.target.value)}
                        placeholder="Optional meetup spot (e.g., Central Station Info Desk, 5pm)"
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                      />
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={messageText}
                          onChange={(e) => setMessageText(e.target.value)}
                          placeholder="Write a message..."
                          className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                        />
                        <button
                          type="submit"
                          disabled={busyAction === "message"}
                          className="inline-flex items-center justify-center rounded-xl bg-blue-600 px-3.5 text-white hover:bg-blue-700 disabled:opacity-60"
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

      {/* Delete Confirmation */}
      {confirmDeleteOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Delete {report.caseCode}?
            </h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              This removes the listing, its uploaded photos, and its search index
              permanently.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteOpen(false)}
                className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200"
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
                className="rounded-xl bg-red-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-700"
              >
                {busyAction === "delete" ? "Deleting..." : "Delete"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
