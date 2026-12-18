import React, { useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  Clock,
  ExternalLink,
  KeyRound,
  Lock,
  MapPin,
  MessageSquare,
  Package,
  QrCode,
  Search,
  X,
  XCircle,
  ZoomIn,
} from "lucide-react";
import { CaseChatPanel } from "@/components/CaseChatPanel";
import { HandoverCompletionModal } from "@/components/HandoverCompletionModal";
import { HandoverPassModal } from "@/components/HandoverPassModal";
import { ModalFrame } from "@/components/ModalFrame";
import { useToast } from "@/components/ToastProvider";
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
  const { showToast } = useToast();
  const {
    reports,
    unreadByReport,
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
          return (
            entry.report.title.toLowerCase().includes(q) ||
            entry.report.caseCode.toLowerCase().includes(q) ||
            entry.report.reporterName.toLowerCase().includes(q) ||
            claimantText.toLowerCase().includes(q) ||
            lastText.toLowerCase().includes(q)
          );
        })
      : entries;

    return filtered.sort((a, b) => b.lastTime.localeCompare(a.lastTime));
  }, [decodedId, query, reports]);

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
  const activeThumb = activeReport ? getPhotoSrc(activeReport.photos[0]) : null;
  const anotherClaimApproved = Boolean(
    activeReport &&
      activeClaim &&
      activeReport.claims?.some(
        (c) => c.status === "approved" && c.id !== activeClaim.id,
      ),
  );

  const claimBanner =
    activeReport && activeClaim ? (
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#E4E1D8] bg-[#F8F7F4] px-4 py-2.5 text-xs dark:border-[#272F2F] dark:bg-[#111717] sm:px-5">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span
            className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${claimBadge(activeClaim.status).cls}`}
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
        </div>

        {activeReport.isMine && activeClaim.status === "pending" && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={busyClaimAction !== null || anotherClaimApproved}
              title={
                anotherClaimApproved
                  ? "Another claim is already approved for pickup"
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
            <aside
              className={`md:col-span-5 lg:col-span-4 ${
                decodedId ? "hidden md:block" : "block"
              }`}
            >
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
                    const thumb = getPhotoSrc(item.photos[0]);
                    const unread = unreadByReport[item.id] ?? 0;
                    const isSelected = activeEntry?.key === entry.key;
                    const badge = claim ? claimBadge(claim.status) : null;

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
                        className={`flex w-full items-start gap-3 p-3.5 text-left transition ${
                          isSelected
                            ? "bg-[#E6F4F1]/70 dark:bg-[#0B2E2B]/60"
                            : "hover:bg-[#F8F7F4] dark:hover:bg-[#1A2121]"
                        }`}
                      >
                        <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-[#EFEDE8] dark:bg-[#1D2424]">
                          {thumb ? (
                            <img
                              src={thumb}
                              alt={item.title}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-[#71717A]">
                              <Package className="h-5 w-5" />
                            </div>
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-sm font-semibold text-[#18181B] dark:text-white">
                              {item.title}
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
                            <span className="truncate">
                              {claim
                                ? item.isMine
                                  ? `Claimant: ${claim.claimantName || "Member"}`
                                  : item.reporterName
                                : item.reporterName}
                            </span>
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
                                ? `${lastMsg.senderId === user.id ? "You: " : `${lastMsg.senderName}: `}${lastMsg.text}`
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
            <section
              className={`md:col-span-7 lg:col-span-8 ${
                decodedId ? "block" : "hidden md:block"
              }`}
            >
              {activeReport ? (
                <div className="overflow-hidden rounded-2xl border border-[#E4E1D8] bg-white dark:border-[#272F2F] dark:bg-[#141A1A]">
                  {/* Product Context Details Card */}
                  <div className="border-b border-[#E4E1D8] bg-[#FAF9F6]/60 px-4 py-4 dark:border-[#272F2F] dark:bg-[#111717] sm:px-5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-3.5">
                        <button
                          type="button"
                          onClick={() => navigate("/messages")}
                          aria-label="Back to conversations"
                          className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#E4E1D8] bg-white text-[#52525B] hover:bg-[#F8F7F4] md:hidden dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-zinc-300"
                        >
                          <ArrowLeft className="h-4 w-4" />
                        </button>

                        <Link
                          to={`/cases/${encodeURIComponent(activeReport.id)}`}
                          className="h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-[#E4E1D8] bg-[#EFEDE8] dark:border-[#272F2F] dark:bg-[#1D2424]"
                        >
                          {activeThumb ? (
                            <img
                              src={activeThumb}
                              alt={activeReport.title}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-[#71717A]">
                              <Package className="h-6 w-6" />
                            </div>
                          )}
                        </Link>

                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-[11px]">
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
                            <span className="font-mono text-[#71717A] dark:text-zinc-400">
                              {activeReport.caseCode}
                            </span>
                            <span aria-hidden="true" className="text-[#A1A1AA]">
                              ·
                            </span>
                            <span className="text-[#71717A] dark:text-zinc-400">
                              Posted by {activeReport.reporterName}
                            </span>
                          </div>

                          <h2 className="mt-0.5 truncate font-heading text-base font-bold text-[#18181B] dark:text-white">
                            {activeReport.title}
                          </h2>

                          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#52525B] dark:text-zinc-400">
                            <span>{categoryLabel(activeReport.category)}</span>
                            <span aria-hidden="true" className="text-[#A1A1AA]">
                              ·
                            </span>
                            <span>{activeReport.colorName}</span>
                            {activeReport.brand && (
                              <>
                                <span
                                  aria-hidden="true"
                                  className="text-[#A1A1AA]"
                                >
                                  ·
                                </span>
                                <span>{activeReport.brand}</span>
                              </>
                            )}
                          </div>

                          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#71717A] dark:text-zinc-400">
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="h-3.5 w-3.5 shrink-0 text-[#0F766E] dark:text-teal-400" />
                              <span className="truncate">
                                {formatReportLocation(activeReport)}
                              </span>
                            </span>
                            <span className="inline-flex items-center gap-1 tabular-nums">
                              <Clock className="h-3.5 w-3.5 shrink-0" />
                              <span>
                                {formatRelativeTime(activeReport.occurredAt)}
                              </span>
                            </span>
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
    </div>
  );
}

