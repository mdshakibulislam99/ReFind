import React, { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  ChevronLeft,
  Clock,
  ExternalLink,
  KeyRound,
  Lock,
  MapPin,
  MessageSquare,
  Package,
  QrCode,
  Search,
  ShieldCheck,
  X,
  XCircle,
  ZoomIn,
} from "lucide-react";
import { CaseChatPanel } from "@/components/CaseChatPanel";
import { FitImage } from "@/components/FitImage";
import { HandoverCompletionModal } from "@/components/HandoverCompletionModal";
import { HandoverPassModal } from "@/components/HandoverPassModal";
import { ModalFrame } from "@/components/ModalFrame";
import { useToast } from "@/components/ToastProvider";
import { UserAvatar, resolveCounterpart } from "@/components/UserAvatar";
import { useRefind } from "@/context/RefindContext";
import { formatRelativeTime, formatReportLocation } from "@/lib/geo";
import { getPhotoSrc } from "@/lib/matching";
import {
  categoryLabel,
  type HandoverMessage,
  type ItemReport,
  type ReportClaim,
} from "@/types/refind";

interface ThreadEntry {
  key: string;
  report: ItemReport;
  claim: ReportClaim | null;
  lastMsg: HandoverMessage | undefined;
  lastTime: string;
}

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

function formatInboxTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  if (d.toDateString() === now.toDateString()) {
    return d
      .toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
      .replace(/\s+/g, "")
      .toLowerCase();
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) {
    return "Yesterday";
  }
  const day = String(d.getDate()).padStart(2, "0");
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const year = String(d.getFullYear()).slice(-2);
  return `${day}/${month}/${year}`;
}

function claimBadge(status: ReportClaim["status"]) {
  if (status === "approved") {
    return {
      label: "Approved",
      cls: "bg-[#E6F4F1] text-[#0F766E] dark:bg-[#0B2E2B] dark:text-teal-300",
    };
  }
  if (status === "pending") {
    return {
      label: "Pending",
      cls: "bg-[#FFF1EB] text-[#C2410C] dark:bg-[#2E160B] dark:text-orange-300",
    };
  }
  if (status === "resolved") {
    return {
      label: "Completed",
      cls: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300",
    };
  }
  return {
    label: "Rejected",
    cls: "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400",
  };
}

export function MessagesPage() {
  const { reportId } = useParams<{ reportId?: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const isDesktop = useIsDesktop();
  const { showToast } = useToast();
  const {
    reports,
    unreadByReport,
    roomPresence,
    user,
    setAuthModalOpen,
    approveClaim,
    rejectClaim,
    resolveClaim,
  } = useRefind();

  const [query, setQuery] = useState("");
  const [busyClaimAction, setBusyClaimAction] = useState<string | null>(null);
  const [handoverOpen, setHandoverOpen] = useState(false);
  const [handoverCompleteOpen, setHandoverCompleteOpen] = useState(false);
  const [zoomMedia, setZoomMedia] = useState<{
    url: string;
    title: string;
    notice: string;
  } | null>(null);

  const decodedId = reportId ? decodeURIComponent(reportId) : null;
  const selectedClaimId = searchParams.get("claimId");

  const threads = useMemo(() => {
    const entries: ThreadEntry[] = [];

    for (const r of reports) {
      const claims = r.claims ?? [];
      if (claims.length > 0) {
        for (const c of claims) {
          const msgs = c.messages ?? [];
          const lastMsg = msgs[msgs.length - 1];
          const lastTime = lastMsg?.timestamp ?? c.updatedAt ?? r.updatedAt ?? r.createdAt;
          entries.push({
            key: `${r.id}::${c.id}`,
            report: r,
            claim: c,
            lastMsg,
            lastTime,
          });
        }
        continue;
      }

      if (
        r.messages.length > 0 ||
        r.claimStatus !== "none" ||
        r.verifiedByCurrentUser ||
        r.id === decodedId
      ) {
        const lastMsg = r.messages[r.messages.length - 1];
        const lastTime = lastMsg?.timestamp ?? r.updatedAt ?? r.createdAt;
        entries.push({
          key: r.id,
          report: r,
          claim: null,
          lastMsg,
          lastTime,
        });
      }
    }

    const q = query.trim().toLowerCase();
    const filtered = q
      ? entries.filter((entry) => {
          const lastText = entry.lastMsg?.text ?? "";
          const claimantText = entry.claim?.claimantName ?? "";
          const counterpartName = resolveCounterpart(
            entry.report,
            entry.claim,
            user.id,
          ).name;
          return (
            entry.report.title.toLowerCase().includes(q) ||
            entry.report.caseCode.toLowerCase().includes(q) ||
            entry.report.reporterName.toLowerCase().includes(q) ||
            claimantText.toLowerCase().includes(q) ||
            counterpartName.toLowerCase().includes(q) ||
            lastText.toLowerCase().includes(q)
          );
        })
      : entries;

    return filtered.sort((a, b) => b.lastTime.localeCompare(a.lastTime));
  }, [decodedId, query, reports, user.id]);

  const activeEntry = useMemo<ThreadEntry | null>(() => {
    if (decodedId) {
      if (selectedClaimId) {
        const exact = threads.find(
          (t) =>
            t.report.id === decodedId && t.claim?.id === selectedClaimId,
        );
        if (exact) return exact;
      }
      const byReport = threads.find((t) => t.report.id === decodedId);
      if (byReport) return byReport;

      const rawReport = reports.find((r) => r.id === decodedId);
      if (rawReport) {
        const fallbackClaim =
          (selectedClaimId
            ? rawReport.claims?.find((c) => c.id === selectedClaimId)
            : rawReport.claims?.[0]) ?? null;
        return {
          key: fallbackClaim ? `${rawReport.id}::${fallbackClaim.id}` : rawReport.id,
          report: rawReport,
          claim: fallbackClaim,
          lastMsg: fallbackClaim
            ? fallbackClaim.messages[fallbackClaim.messages.length - 1]
            : rawReport.messages[rawReport.messages.length - 1],
          lastTime: rawReport.updatedAt ?? rawReport.createdAt,
        };
      }
      return null;
    }
    return threads[0] ?? null;
  }, [decodedId, reports, selectedClaimId, threads]);

  const activeReport = activeEntry?.report ?? null;
  const activeClaim = activeEntry?.claim ?? null;
  const activeCounterpart = useMemo(
    () =>
      activeReport
        ? resolveCounterpart(activeReport, activeClaim, user.id)
        : null,
    [activeClaim, activeReport, user.id],
  );
  const activeThumb = activeReport ? getPhotoSrc(activeReport.photos[0]) : null;
  const anotherClaimApproved = Boolean(
    activeReport &&
      activeClaim &&
      activeReport.claims?.some(
        (c) => c.status === "approved" && c.id !== activeClaim.id,
      ),
  );
  const needsClaimVerification = Boolean(
    activeReport &&
      activeClaim &&
      !activeReport.isMine &&
      activeReport.type === "found" &&
      activeReport.status === "open" &&
      activeClaim.claimantId === user.id &&
      activeClaim.status === "pending" &&
      !activeClaim.verifiedByClaimant,
  );
  const canResubmitClaim = Boolean(
    activeReport &&
      activeClaim &&
      !activeReport.isMine &&
      activeReport.type === "found" &&
      activeReport.status === "open" &&
      activeClaim.claimantId === user.id &&
      activeClaim.status === "rejected",
  );

  const isCounterpartOnline = useMemo(() => {
    if (!activeReport) return false;
    const list = roomPresence[activeReport.id] ?? [];
    return list.some((p) => p.userId !== user.id);
  }, [activeReport, roomPresence, user.id]);

  const claimBanner =
    activeReport && activeClaim ? (
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFECE6] bg-[#FAF9F6] px-4 py-2 text-xs dark:border-[#232B2B] dark:bg-[#111717] sm:px-5 sm:py-2.5">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${claimBadge(activeClaim.status).cls}`}
          >
            {claimBadge(activeClaim.status).label}
          </span>
          <span className="truncate font-semibold text-[#18181B] dark:text-white">
            {activeReport.isMine
              ? `Claimant: ${activeClaim.claimantName || "Member"}`
              : "Private Ownership Claim"}
          </span>
          {activeClaim.handoverCode && (
            <button
              type="button"
              onClick={() => setHandoverOpen(true)}
              className="inline-flex items-center gap-1 rounded-lg bg-[#E6F4F1] px-2 py-0.5 font-mono text-[11px] font-bold text-[#0F766E] hover:bg-[#D5ECE7] dark:bg-[#0B2E2B] dark:text-teal-300"
            >
              <KeyRound className="h-3 w-3" />
              <span>{activeClaim.handoverCode}</span>
              <QrCode className="h-3 w-3" />
            </button>
          )}
          {activeClaim.proofPhotoUrl && (
            <button
              type="button"
              onClick={() =>
                setZoomMedia({
                  url: activeClaim.proofPhotoUrl!,
                  title: "Private Ownership Proof",
                  notice:
                    "Security notice: Only the claimant who submitted this photo and the item's finder can view it.",
                })
              }
              className="inline-flex items-center gap-1 rounded-lg border border-[#0F766E]/30 bg-white px-2 py-0.5 text-[11px] font-semibold text-[#0F766E] hover:bg-[#E6F4F1] dark:border-teal-800 dark:bg-[#151A1A] dark:text-teal-300"
            >
              <Lock className="h-3 w-3" />
              <span>Private Proof</span>
              <ZoomIn className="h-3 w-3" />
            </button>
          )}
          {activeClaim.handoverPhotoUrl && (
            <button
              type="button"
              onClick={() =>
                setZoomMedia({
                  url: activeClaim.handoverPhotoUrl!,
                  title: "Handover Security Record",
                  notice:
                    "Security notice: Only the verified claimant who received this item and the finder who handed it over can view this photo.",
                })
              }
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
            >
              <Lock className="h-3 w-3" />
              <Camera className="h-3 w-3" />
              <span>Handover Photo</span>
              <ZoomIn className="h-3 w-3" />
            </button>
          )}
          {activeClaim.status === "pending" &&
            !activeClaim.verifiedByClaimant && (
              <span className="text-[11px] text-[#71717A] dark:text-zinc-400">
                {activeReport.isMine
                  ? "Waiting for claimant to answer the verification question"
                  : "Answer the finder’s question before your claim can be reviewed"}
              </span>
            )}
          {canResubmitClaim && (
            <span className="text-[11px] text-[#71717A] dark:text-zinc-400">
              Your claim was rejected. You can revise your answer and reapply.
            </span>
          )}
          {!activeReport.isMine &&
            activeClaim.claimantId === user.id &&
            activeClaim.status === "rejected" &&
            activeReport.status !== "open" && (
              <span className="text-[11px] text-[#71717A] dark:text-zinc-400">
                This item has been marked as claimed; reapplications are closed.
              </span>
            )}
        </div>

        {(needsClaimVerification || canResubmitClaim) && (
          <Link
            to={`/cases/${encodeURIComponent(activeReport.id)}?claimAction=verify`}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-[#0D5E57]"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>
              {canResubmitClaim ? "Reapply claim" : "Answer claim question"}
            </span>
          </Link>
        )}

        {activeReport.isMine && activeClaim.status === "pending" && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={
                busyClaimAction !== null ||
                anotherClaimApproved ||
                !activeClaim.verifiedByClaimant
              }
              title={
                anotherClaimApproved
                  ? "Another claim is already approved for pickup"
                  : !activeClaim.verifiedByClaimant
                    ? "The claimant must answer the verification question first."
                  : undefined
              }
              onClick={async () => {
                setBusyClaimAction("approve");
                try {
                  await approveClaim(activeReport.id, activeClaim.id);
                  showToast("Claim approved & handover pass issued", "success");
                } catch (err) {
                  showToast(
                    err instanceof Error ? err.message : "Approval failed.",
                    "error",
                  );
                } finally {
                  setBusyClaimAction(null);
                }
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-[#0F766E] px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-[#0D5E57] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <CheckCircle2 className="h-3 w-3" />
              <span>Approve</span>
            </button>
            <button
              type="button"
              disabled={busyClaimAction !== null}
              onClick={async () => {
                setBusyClaimAction("reject");
                try {
                  await rejectClaim(activeReport.id, activeClaim.id);
                  showToast("Claim rejected", "info");
                } finally {
                  setBusyClaimAction(null);
                }
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-[#C2410C]/30 px-2.5 py-1 text-[11px] font-semibold text-[#C2410C] transition hover:bg-[#FFF1EB] dark:border-orange-900/50 dark:text-orange-400"
            >
              <XCircle className="h-3 w-3" />
              <span>Reject</span>
            </button>
          </div>
        )}

        {activeReport.isMine &&
          activeClaim.status === "approved" &&
          activeReport.status === "open" && (
            <button
              type="button"
              onClick={() => setHandoverCompleteOpen(true)}
              className="inline-flex items-center gap-1 rounded-lg bg-[#0F766E] px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-[#0D5E57]"
            >
              <Camera className="h-3 w-3" />
              <span>Mark Claimed</span>
            </button>
          )}
      </div>
    ) : undefined;

  return (
    <>
      {!isDesktop ? (
        decodedId ? (
          /* Mobile Inside-Chat View (no global header, no footer) */
          <div className="flex h-[100dvh] flex-col overflow-hidden bg-white dark:bg-[#0E1111]">
            {activeReport ? (
              <>
                <header className="flex h-16 shrink-0 items-center justify-between gap-2 border-b border-[#EFECE6] bg-white px-2 dark:border-[#232B2B] dark:bg-[#141A1A]">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => navigate("/messages")}
                      aria-label="Back to messages"
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#18181B] transition hover:bg-[#F2F2F4] active:scale-95 dark:text-zinc-100 dark:hover:bg-[#1D2424]"
                    >
                      <ChevronLeft className="h-6 w-6" />
                    </button>

                    <Link
                      to={`/cases/${encodeURIComponent(activeReport.id)}`}
                      className="flex min-w-0 items-center gap-3"
                    >
                      <div className="relative h-10 w-10 shrink-0">
                        <UserAvatar
                          name={activeCounterpart?.name ?? "Member"}
                          seed={activeCounterpart?.id}
                          size="md"
                        />
                        {isCounterpartOnline && (
                          <span
                            aria-label="Active now"
                            className="absolute bottom-0 right-0 h-3 w-3 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#141A1A]"
                          />
                        )}
                      </div>

                      <div className="min-w-0">
                        <h1 className="truncate text-[15px] font-bold leading-tight text-[#18181B] dark:text-white">
                          {activeCounterpart?.name ?? "Member"}
                        </h1>
                        <p
                          className={`mt-0.5 truncate text-[12px] leading-tight ${
                            isCounterpartOnline
                              ? "font-medium text-emerald-600 dark:text-emerald-400"
                              : "text-[#71717A] dark:text-zinc-400"
                          }`}
                        >
                          {isCounterpartOnline
                            ? "Active now"
                            : `${activeReport.title} · ${activeReport.caseCode}`}
                        </p>
                      </div>
                    </Link>
                  </div>

                  <Link
                    to={`/cases/${encodeURIComponent(activeReport.id)}`}
                    className="inline-flex h-10 shrink-0 items-center gap-1 rounded-full px-3 text-xs font-semibold text-[#0F766E] transition hover:bg-[#E6F4F1]/70 dark:text-teal-400 dark:hover:bg-[#0B2E2B]/60"
                  >
                    <span>Case</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </Link>
                </header>

                <CaseChatPanel
                  report={activeReport}
                  claim={activeClaim}
                  topBanner={claimBanner}
                  variant="mobile-clean"
                  embedded
                  listHeightClass=""
                  className="min-h-0 flex-1"
                />
              </>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
                <p className="text-sm font-medium text-[#71717A] dark:text-zinc-400">
                  Conversation not found.
                </p>
                <button
                  type="button"
                  onClick={() => navigate("/messages")}
                  className="mt-4 inline-flex h-11 items-center gap-2 rounded-full bg-[#0F766E] px-5 text-sm font-semibold text-white"
                >
                  <ArrowLeft className="h-4 w-4" />
                  <span>Back to Messages</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          /* Mobile Conversation List View */
          <div className="min-h-full bg-white dark:bg-[#0E1111]">
            <div className="px-4 pt-4 pb-2">
              <div className="flex items-center justify-between gap-3">
                <h1 className="font-heading text-2xl font-bold tracking-tight text-[#18181B] dark:text-white">
                  Messages
                </h1>
                <Link
                  to="/"
                  className="text-xs font-semibold text-[#0F766E] dark:text-teal-400"
                >
                  Browse Items
                </Link>
              </div>

              {(threads.length > 0 || query.trim().length > 0) && (
                <div className="relative mt-3">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#71717A]" />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search messages"
                    className="h-10 w-full rounded-full bg-[#F2F2F4] pl-10 pr-4 text-sm text-[#18181B] placeholder:text-[#71717A] outline-none transition focus:ring-2 focus:ring-[#0F766E]/25 dark:bg-[#192020] dark:text-white dark:placeholder:text-zinc-400"
                  />
                </div>
              )}
            </div>

            {user.isGuest && (
              <div className="mx-4 mt-2 flex items-center justify-between gap-3 rounded-2xl bg-[#FAF9F6] px-4 py-3 dark:bg-[#141A1A]">
                <div className="flex min-w-0 items-center gap-2.5">
                  <Lock className="h-4 w-4 shrink-0 text-[#0F766E] dark:text-teal-400" />
                  <p className="truncate text-xs font-medium text-[#18181B] dark:text-zinc-200">
                    Sign in to message finders &amp; owners
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setAuthModalOpen(true)}
                  className="shrink-0 rounded-full bg-[#0F766E] px-3.5 py-1.5 text-xs font-semibold text-white"
                >
                  Sign in
                </button>
              </div>
            )}

            {threads.length === 0 ? (
              <div className="px-6 py-16 text-center">
                <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-[#E6F4F1] text-[#0F766E] dark:bg-[#0B2E2B] dark:text-teal-400">
                  <MessageSquare className="h-6 w-6" />
                </div>
                <h2 className="font-heading text-base font-bold text-[#18181B] dark:text-white">
                  No conversations yet
                </h2>
                <p className="mx-auto mt-1.5 max-w-xs text-sm text-[#71717A] dark:text-zinc-400">
                  Open an item listing and tap{" "}
                  <span className="font-semibold text-[#18181B] dark:text-zinc-200">
                    Message Finder
                  </span>{" "}
                  or{" "}
                  <span className="font-semibold text-[#18181B] dark:text-zinc-200">
                    Claim Item
                  </span>{" "}
                  to start chatting.
                </p>
                <Link
                  to="/"
                  className="mt-5 inline-flex items-center gap-2 rounded-full bg-[#0F766E] px-5 py-2.5 text-sm font-semibold text-white"
                >
                  Explore Items
                </Link>
              </div>
            ) : (
              <div className="mt-1 divide-y divide-[#F4F3EF] dark:divide-[#1D2424]">
                {threads.map((entry) => {
                  const { report: item, claim, lastMsg, lastTime } = entry;
                  const unread = unreadByReport[item.id] ?? 0;
                  const counterpart = resolveCounterpart(item, claim, user.id);
                  const previewText = lastMsg
                    ? `${lastMsg.senderId === user.id ? "You: " : ""}${lastMsg.text || (lastMsg.proofPhotoUrl ? "Sent a proof photo" : "")}`
                    : claim?.verificationAnswer ||
                      "Start messaging about this item...";

                  return (
                    <button
                      key={entry.key}
                      type="button"
                      onClick={() =>
                        navigate(
                          claim
                            ? `/messages/${encodeURIComponent(item.id)}?claimId=${encodeURIComponent(claim.id)}`
                            : `/messages/${encodeURIComponent(item.id)}`,
                        )
                      }
                      className="flex w-full items-center gap-3.5 px-4 py-3.5 text-left transition active:bg-[#F8F7F4] dark:active:bg-[#161C1C]"
                    >
                      <UserAvatar
                        name={counterpart.name}
                        seed={counterpart.id}
                        size="lg"
                      />

                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline gap-1.5">
                          <span className="truncate text-[15px] font-bold text-[#18181B] dark:text-white">
                            {counterpart.name}
                          </span>
                          <span className="truncate text-[12.5px] font-normal text-[#71717A] dark:text-zinc-400">
                            · {item.title}
                          </span>
                        </div>
                        <p
                          className={`mt-0.5 truncate text-[13.5px] ${
                            unread > 0
                              ? "font-medium text-[#18181B] dark:text-zinc-100"
                              : "text-[#71717A] dark:text-zinc-400"
                          }`}
                        >
                          {previewText}
                        </p>
                      </div>

                      <div className="flex shrink-0 flex-col items-end justify-center gap-1.5 pl-1">
                        <span
                          className={`tabular-nums text-[12px] ${
                            unread > 0
                              ? "font-semibold text-[#0F766E] dark:text-teal-400"
                              : "text-[#71717A] dark:text-zinc-400"
                          }`}
                        >
                          {formatInboxTime(lastTime)}
                        </span>
                        {unread > 0 && (
                          <span className="tabular-nums flex h-5 min-w-5 items-center justify-center rounded-full bg-[#0F766E] px-1.5 text-[11px] font-bold text-white">
                            {unread > 99 ? "99+" : unread}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )
      ) : (
        /* Desktop Split-Pane View (unchanged) */
        <div className="min-h-full bg-white dark:bg-[#0E1111]">
          <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:py-8">
            <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
              <div>
                <h1 className="font-heading text-2xl font-bold tracking-tight text-[#18181B] dark:text-white">
                  Messages
                </h1>
                <p className="mt-1 text-sm text-[#71717A] dark:text-zinc-400">
                  Private verification threads between claimants and item finders.
                </p>
              </div>
              <Link
                to="/"
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#E4E1D8] bg-white px-3.5 py-2 text-xs font-semibold text-[#18181B] transition hover:bg-[#F8F7F4] dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-zinc-200 dark:hover:bg-[#1D2424]"
              >
                Browse Items
              </Link>
            </div>

            {user.isGuest && (
              <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E4E1D8] bg-[#FAF9F6] px-5 py-4 dark:border-[#272F2F] dark:bg-[#141A1A]">
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#E6F4F1] text-[#0F766E] dark:bg-[#0B2E2B] dark:text-teal-300">
                    <Lock className="h-4 w-4" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-[#18181B] dark:text-white">
                      Sign in to send and receive messages
                    </p>
                    <p className="text-xs text-[#71717A] dark:text-zinc-400">
                      Create a free account or sign in to message finders and lost
                      item owners.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setAuthModalOpen(true)}
                  className="inline-flex h-9 shrink-0 items-center justify-center whitespace-nowrap rounded-xl bg-[#0F766E] px-4 text-xs font-semibold text-white transition hover:bg-[#0D5E57]"
                >
                  Sign in / Create Account
                </button>
              </div>
            )}

            {threads.length === 0 && !activeReport ? (
              <div className="rounded-2xl border border-dashed border-[#E4E1D8] bg-[#FAF9F6] px-6 py-16 text-center dark:border-[#272F2F] dark:bg-[#141A1A]">
                <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#E6F4F1] text-[#0F766E] dark:bg-[#0B2E2B] dark:text-teal-400">
                  <MessageSquare className="h-6 w-6" />
                </div>
                <h2 className="font-heading text-base font-bold text-[#18181B] dark:text-white">
                  No conversations yet
                </h2>
                <p className="mx-auto mt-1.5 max-w-md text-sm text-[#71717A] dark:text-zinc-400">
                  Open any lost or found item listing and click{" "}
                  <span className="font-semibold text-[#18181B] dark:text-zinc-200">
                    Message Finder
                  </span>{" "}
                  or{" "}
                  <span className="font-semibold text-[#18181B] dark:text-zinc-200">
                    Claim Item
                  </span>{" "}
                  to start a private chat.
                </p>
                <Link
                  to="/"
                  className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#0F766E] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#0D5E57]"
                >
                  Explore Lost &amp; Found Feed
                </Link>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-5 md:grid-cols-12">
                {/* Thread List */}
                <aside className="md:col-span-5 lg:col-span-4">
                  <div className="flex h-full flex-col overflow-hidden rounded-2xl border border-[#E4E1D8] bg-white dark:border-[#272F2F] dark:bg-[#141A1A]">
                    <div className="border-b border-[#E4E1D8] p-3 dark:border-[#272F2F]">
                      <div className="relative">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#71717A]" />
                        <input
                          type="text"
                          value={query}
                          onChange={(e) => setQuery(e.target.value)}
                          placeholder="Search conversations or claimants..."
                          className="h-9 w-full rounded-xl border border-[#E4E1D8] bg-[#F8F7F4] pl-9 pr-3 text-xs text-[#18181B] outline-none transition focus:border-[#0F766E] focus:bg-white dark:border-[#272F2F] dark:bg-[#0E1111] dark:text-white"
                        />
                      </div>
                    </div>

                    <div className="max-h-[560px] divide-y divide-[#F0EEE8] overflow-y-auto dark:divide-[#1F2727]">
                      {threads.map((entry) => {
                        const { report: item, claim, lastMsg } = entry;
                        const unread = unreadByReport[item.id] ?? 0;
                        const isSelected = activeEntry?.key === entry.key;
                        const badge = claim ? claimBadge(claim.status) : null;
                        const counterpart = resolveCounterpart(
                          item,
                          claim,
                          user.id,
                        );

                        return (
                          <button
                            key={entry.key}
                            type="button"
                            onClick={() =>
                              navigate(
                                claim
                                  ? `/messages/${encodeURIComponent(item.id)}?claimId=${encodeURIComponent(claim.id)}`
                                  : `/messages/${encodeURIComponent(item.id)}`,
                              )
                            }
                            className={`flex w-full items-center gap-3 p-3.5 text-left transition ${
                              isSelected
                                ? "bg-[#E6F4F1]/70 dark:bg-[#0B2E2B]/60"
                                : "hover:bg-[#F8F7F4] dark:hover:bg-[#1A2121]"
                            }`}
                          >
                            <UserAvatar
                              name={counterpart.name}
                              seed={counterpart.id}
                              size="lg"
                            />

                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="truncate text-sm font-semibold text-[#18181B] dark:text-white">
                                  {counterpart.name}
                                </span>
                                {lastMsg && (
                                  <span className="shrink-0 tabular-nums text-[11px] text-[#71717A]">
                                    {formatRelativeTime(lastMsg.timestamp)}
                                  </span>
                                )}
                              </div>

                              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#71717A] dark:text-zinc-400">
                                <span
                                  className={`font-semibold uppercase ${
                                    item.type === "lost"
                                      ? "text-[#C2410C] dark:text-orange-400"
                                      : "text-[#0F766E] dark:text-teal-400"
                                  }`}
                                >
                                  {item.type}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="truncate">{item.title}</span>
                                {badge && (
                                  <span
                                    className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide ${badge.cls}`}
                                  >
                                    {badge.label}
                                  </span>
                                )}
                              </div>

                              <div className="mt-1 flex items-center justify-between gap-2">
                                <p className="truncate text-xs text-[#52525B] dark:text-zinc-300">
                                  {lastMsg
                                    ? `${lastMsg.senderId === user.id ? "You: " : ""}${lastMsg.text || (lastMsg.proofPhotoUrl ? "Sent a proof photo" : "")}`
                                    : claim?.verificationAnswer ||
                                      "Start messaging about this item..."}
                                </p>
                                {unread > 0 && (
                                  <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-[#C2410C] px-1.5 text-[10px] font-bold text-white">
                                    {unread}
                                  </span>
                                )}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </aside>

                {/* Active Chat Pane */}
                <section className="md:col-span-7 lg:col-span-8">
                  {activeReport ? (
                    <div className="overflow-hidden rounded-2xl border border-[#E4E1D8] bg-white dark:border-[#272F2F] dark:bg-[#141A1A]">
                      {/* Active User Header + Item Context */}
                      <div className="border-b border-[#E4E1D8] bg-[#FAF9F6]/60 px-4 py-3.5 dark:border-[#272F2F] dark:bg-[#111717] sm:px-5">
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex min-w-0 items-center gap-3">
                            <div className="relative h-10 w-10 shrink-0">
                              <UserAvatar
                                name={activeCounterpart?.name ?? "Member"}
                                seed={activeCounterpart?.id}
                                size="md"
                              />
                              {isCounterpartOnline && (
                                <span
                                  aria-label="Active now"
                                  className="absolute bottom-0 right-0 h-3 w-3 rounded-full bg-emerald-500 ring-2 ring-[#FAF9F6] dark:ring-[#111717]"
                                />
                              )}
                            </div>

                            <div className="min-w-0">
                              <h2 className="truncate font-heading text-base font-bold text-[#18181B] dark:text-white">
                                {activeCounterpart?.name ?? "Member"}
                              </h2>
                              <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#71717A] dark:text-zinc-400">
                                <span>{activeCounterpart?.role ?? "Member"}</span>
                                {isCounterpartOnline && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-medium text-emerald-600 dark:text-emerald-400">
                                      Active now
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>

                          <Link
                            to={`/cases/${encodeURIComponent(activeReport.id)}`}
                            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#E4E1D8] bg-white px-3 py-1.5 text-xs font-semibold text-[#18181B] transition hover:bg-[#F8F7F4] dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-zinc-200 dark:hover:bg-[#1D2424]"
                          >
                            <span>View Case</span>
                            <ExternalLink className="h-3.5 w-3.5" />
                          </Link>
                        </div>

                        <Link
                          to={`/cases/${encodeURIComponent(activeReport.id)}`}
                          className="mt-3 flex items-center gap-3 rounded-xl border border-[#E4E1D8] bg-white px-3 py-2 transition hover:border-[#0F766E]/40 dark:border-[#272F2F] dark:bg-[#151A1A] dark:hover:border-teal-700/60"
                        >
                          <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-[#EFEDE8] dark:bg-[#1D2424]">
                            {activeThumb ? (
                              <FitImage
                                src={activeThumb}
                                alt={activeReport.title}
                                backdrop="neutral"
                              />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center text-[#71717A]">
                                <Package className="h-4 w-4" />
                              </div>
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                              <span
                                className={`font-bold uppercase tracking-wide ${
                                  activeReport.type === "lost"
                                    ? "text-[#C2410C] dark:text-orange-400"
                                    : "text-[#0F766E] dark:text-teal-400"
                                }`}
                              >
                                {activeReport.type === "lost"
                                  ? "Lost Item"
                                  : "Found Item"}
                              </span>
                              <span aria-hidden="true" className="text-[#A1A1AA]">
                                ·
                              </span>
                              <span className="truncate font-semibold text-[#18181B] dark:text-white">
                                {activeReport.title}
                              </span>
                              <span aria-hidden="true" className="text-[#A1A1AA]">
                                ·
                              </span>
                              <span className="font-mono text-[#71717A] dark:text-zinc-400">
                                {activeReport.caseCode}
                              </span>
                            </div>

                            <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-[#71717A] dark:text-zinc-400">
                              <span>{categoryLabel(activeReport.category)}</span>
                              <span className="inline-flex items-center gap-1">
                                <MapPin className="h-3 w-3 shrink-0 text-[#0F766E] dark:text-teal-400" />
                                <span className="truncate">
                                  {formatReportLocation(activeReport)}
                                </span>
                              </span>
                              <span className="inline-flex items-center gap-1 tabular-nums">
                                <Clock className="h-3 w-3 shrink-0" />
                                <span>
                                  {formatRelativeTime(activeReport.occurredAt)}
                                </span>
                              </span>
                            </div>
                          </div>
                        </Link>
                      </div>

                      <CaseChatPanel
                        report={activeReport}
                        claim={activeClaim}
                        topBanner={claimBanner}
                        embedded
                        listHeightClass="min-h-[340px] max-h-[480px]"
                      />
                    </div>
                  ) : (
                    <div className="flex h-80 items-center justify-center rounded-2xl border border-[#E4E1D8] bg-[#FAF9F6] text-sm text-[#71717A] dark:border-[#272F2F] dark:bg-[#141A1A]">
                      Select a conversation to start chatting.
                    </div>
                  )}
                </section>
              </div>
            )}
          </div>
        </div>
      )}

      {activeReport && activeClaim && (
        <>
          <HandoverPassModal
            open={handoverOpen}
            onClose={() => setHandoverOpen(false)}
            report={activeReport}
            handoverCode={activeClaim.handoverCode}
          />
          <HandoverCompletionModal
            open={handoverCompleteOpen}
            onClose={() => setHandoverCompleteOpen(false)}
            report={activeReport}
            claim={activeClaim}
            onConfirm={async (note, photoBlob) => {
              await resolveClaim(
                activeReport.id,
                note,
                activeClaim.id,
                photoBlob,
              );
              showToast(
                "Handover marked as claimed & security record saved",
                "success",
              );
            }}
          />
        </>
      )}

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
    </>
  );
}

