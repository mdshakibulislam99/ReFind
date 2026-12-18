import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowUp,
  Camera,
  CheckCircle2,
  ExternalLink,
  Lock,
  MapPin,
  MessageSquare,
  ShieldCheck,
  X,
  ZoomIn,
} from "lucide-react";
import { ModalFrame } from "@/components/ModalFrame";
import { useToast } from "@/components/ToastProvider";
import { useRefind } from "@/context/RefindContext";
import { formatRelativeTime } from "@/lib/geo";
import { compressImageFile } from "@/lib/matching";
import type { ItemReport, ReportClaim } from "@/types/refind";

interface CaseChatPanelProps {
  report: ItemReport;
  claim?: ReportClaim | null;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  showOpenInInboxLink?: boolean;
  /** When true, omits outer card border & header so it nests cleanly inside a parent card */
  embedded?: boolean;
  /** Optional slim banner rendered right above the message stream */
  topBanner?: React.ReactNode;
  className?: string;
  listHeightClass?: string;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function CaseChatPanel({
  report,
  claim = null,
  inputRef,
  showOpenInInboxLink = false,
  embedded = false,
  topBanner,
  className = "",
  listHeightClass = "min-h-[260px] max-h-[380px]",
}: CaseChatPanelProps) {
  const {
    user,
    roomPresence,
    joinChatRoom,
    leaveChatRoom,
    markThreadRead,
    sendHandoverMessage,
    setAuthModalOpen,
  } = useRefind();
  const { showToast } = useToast();

  const [text, setText] = useState("");
  const [meetupNote, setMeetupNote] = useState("");
  const [showMeetupInput, setShowMeetupInput] = useState(false);
  const [stagedProof, setStagedProof] = useState<{
    blob: Blob;
    previewUrl: string;
  } | null>(null);
  const [compressingPhoto, setCompressingPhoto] = useState(false);
  const [zoomPhotoUrl, setZoomPhotoUrl] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const internalInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  const messages = useMemo(
    () => (claim ? claim.messages : report.messages),
    [claim, report.messages],
  );
  const prevCountRef = useRef(messages.length);

  const resolvedInputRef = inputRef ?? internalInputRef;

  const canAttachPrivatePhoto =
    Boolean(claim) || (report.type === "found" && !report.isMine);

  useEffect(() => {
    joinChatRoom(report.id);
    return () => {
      leaveChatRoom(report.id);
    };
  }, [joinChatRoom, leaveChatRoom, report.id]);

  useEffect(() => {
    markThreadRead(report.id);
  }, [markThreadRead, report.id, messages.length]);

  useEffect(() => {
    if (messages.length > prevCountRef.current) {
      scrollEndRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    }
    prevCountRef.current = messages.length;
  }, [messages.length]);

  const otherOnlineParticipants = useMemo(() => {
    const list = roomPresence[report.id] ?? [];
    return list.filter((p) => p.userId !== user.id);
  }, [report.id, roomPresence, user.id]);

  const counterpartName = claim
    ? report.isMine
      ? claim.claimantName || "Claimant"
      : report.reporterName || "Finder"
    : report.isMine
      ? "Owner & Finder Chat"
      : report.reporterName || (report.type === "found" ? "Finder" : "Lost Owner");

  const counterpartRole = claim
    ? report.isMine
      ? "Claimant · Private Verification Thread"
      : "Finder · Private Claim Thread"
    : report.isMine
      ? "Direct item messages"
      : report.type === "found"
        ? "Finder"
        : "Lost Owner";

  const quickPrompts = useMemo(() => {
    if (report.isMine) {
      return [
        "Hi! Thanks for reaching out — could you share a quick detail to confirm?",
        "I can meet near the campus library entrance.",
      ];
    }
    if (report.type === "found") {
      return [
        "Hi! I believe this is my lost item — can I confirm a few details?",
        "Where on campus would be convenient to meet for pickup?",
      ];
    }
    return [
      "Hi! I think I found an item matching your post — can you describe it?",
      "I have it safe right now. Let me know when you can meet.",
    ];
  }, [report.isMine, report.type]);

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      showToast("Please select a JPEG, PNG, or WebP image.", "error");
      return;
    }
    setCompressingPhoto(true);
    try {
      const { blob, dataUrl } = await compressImageFile(file);
      setStagedProof({ blob, previewUrl: dataUrl });
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Could not process photo.",
        "error",
      );
    } finally {
      setCompressingPhoto(false);
    }
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (user.isGuest) {
      setAuthModalOpen(true);
      showToast("Please sign in to send messages.", "info");
      return;
    }
    const trimmed = text.trim();
    if (
      (!trimmed && !stagedProof) ||
      sending ||
      report.status === "reunited"
    ) {
      return;
    }

    setSending(true);
    try {
      await sendHandoverMessage(
        report.id,
        trimmed,
        showMeetupInput ? meetupNote.trim() || null : null,
        claim?.id,
        stagedProof?.blob ?? null,
      );
      setText("");
      setMeetupNote("");
      setShowMeetupInput(false);
      setStagedProof(null);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Could not send message.",
        "error",
      );
    } finally {
      setSending(false);
    }
  }

  function applyQuickPrompt(prompt: string) {
    setText(prompt);
    resolvedInputRef.current?.focus();
  }

  const wrapperClass = embedded
    ? `flex flex-col ${className}`
    : `flex flex-col overflow-hidden rounded-2xl border border-[#E4E1D8] bg-white dark:border-[#272F2F] dark:bg-[#141A1A] ${className}`;

  const inboxHref = claim
    ? `/messages/${encodeURIComponent(report.id)}?claimId=${encodeURIComponent(claim.id)}`
    : `/messages/${encodeURIComponent(report.id)}`;

  return (
    <div className={wrapperClass}>
      {/* Standalone Header (hidden when embedded in unified CaseDetail card) */}
      {!embedded && (
        <div className="flex items-center justify-between gap-3 border-b border-[#E4E1D8] px-4 py-3.5 dark:border-[#272F2F] sm:px-5">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#E6F4F1] text-xs font-bold text-[#0F766E] dark:bg-[#0B2E2B] dark:text-teal-300">
              {getInitials(counterpartName)}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="truncate font-heading text-sm font-bold text-[#18181B] dark:text-white">
                  {counterpartName}
                </h2>
              </div>
              <div className="flex items-center gap-1.5 text-xs text-[#71717A] dark:text-zinc-400">
                <span className="truncate">{counterpartRole}</span>
                {otherOnlineParticipants.length > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex shrink-0 items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                      Online
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          {showOpenInInboxLink && (
            <Link
              to={inboxHref}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#E4E1D8] px-2.5 py-1.5 text-xs font-medium text-[#52525B] transition hover:bg-[#F8F7F4] hover:text-[#18181B] dark:border-[#272F2F] dark:text-zinc-300 dark:hover:bg-[#1D2424]"
            >
              <span>Inbox</span>
              <ExternalLink className="h-3 w-3" />
            </Link>
          )}
        </div>
      )}

      {topBanner}

      {/* Message Stream */}
      <div
        className={`flex-1 space-y-3 overflow-y-auto bg-[#FAF9F6] px-4 py-4 dark:bg-[#0F1414] sm:px-5 ${listHeightClass}`}
      >
        {messages.length === 0 ? (
          <div className="flex h-full min-h-[210px] flex-col items-center justify-center py-4 text-center">
            <div className="mb-2.5 flex h-10 w-10 items-center justify-center rounded-full bg-white text-[#0F766E] shadow-2xs ring-1 ring-[#E4E1D8] dark:bg-[#192020] dark:text-teal-400 dark:ring-[#272F2F]">
              <MessageSquare className="h-4 w-4" />
            </div>
            <p className="text-sm font-semibold text-[#18181B] dark:text-zinc-100">
              Start a direct conversation
            </p>
            <p className="mt-1 max-w-[260px] text-xs leading-relaxed text-[#71717A] dark:text-zinc-400">
              {report.type === "found"
                ? "Confirm identifying details privately and arrange a safe campus handover."
                : "Let the owner know what you found and coordinate a safe meetup spot."}
            </p>

            {report.status === "open" && !user.isGuest && (
              <div className="mt-4 w-full space-y-2 text-left">
                {quickPrompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => applyQuickPrompt(prompt)}
                    className="block w-full rounded-xl border border-[#E4E1D8] bg-white px-3.5 py-2.5 text-left text-xs leading-snug text-[#52525B] transition hover:border-[#0F766E]/50 hover:text-[#0F766E] dark:border-[#272F2F] dark:bg-[#151B1B] dark:text-zinc-300 dark:hover:border-teal-600/50 dark:hover:text-teal-300"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          messages.map((m, idx) => {
            const isMine = m.senderId === user.id;
            const prev = idx > 0 ? messages[idx - 1] : null;
            const isSameSenderAsPrev = prev?.senderId === m.senderId;
            const roleLabel =
              m.senderRole === "owner"
                ? "Claimant / Owner"
                : m.senderRole === "finder"
                  ? "Finder"
                  : null;

            return (
              <div
                key={m.id}
                className={`flex items-end gap-2 ${
                  isMine ? "justify-end" : "justify-start"
                } ${isSameSenderAsPrev ? "-mt-1.5" : ""}`}
              >
                {!isMine && (
                  <div className="w-7 shrink-0">
                    {!isSameSenderAsPrev && (
                      <div className="flex h-7 w-7 items-center justify-center rounded-full bg-[#E6F4F1] text-[10px] font-bold text-[#0F766E] dark:bg-[#0B2E2B] dark:text-teal-300">
                        {getInitials(m.senderName)}
                      </div>
                    )}
                  </div>
                )}

                <div
                  className={`flex max-w-[82%] flex-col ${
                    isMine ? "items-end" : "items-start"
                  }`}
                >
                  {!isMine && !isSameSenderAsPrev && (
                    <div className="mb-1 flex items-center gap-1.5 px-1 text-[11px] text-[#71717A] dark:text-zinc-400">
                      <span className="font-semibold text-[#3F3F46] dark:text-zinc-200">
                        {m.senderName}
                      </span>
                      {roleLabel && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{roleLabel}</span>
                        </>
                      )}
                    </div>
                  )}

                  <div
                    className={`rounded-2xl px-3.5 py-2 text-sm leading-relaxed ${
                      isMine
                        ? "rounded-br-sm bg-[#0F766E] text-white"
                        : "rounded-bl-sm border border-[#E4E1D8] bg-white text-[#18181B] dark:border-[#272F2F] dark:bg-[#192020] dark:text-zinc-100"
                    }`}
                  >
                    {m.isVerificationAnswer && (
                      <div
                        className={`mb-1.5 flex items-center gap-1 text-[11px] font-semibold ${
                          isMine
                            ? "text-teal-100"
                            : "text-[#0F766E] dark:text-teal-400"
                        }`}
                      >
                        <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                        <span>Ownership verification answer</span>
                      </div>
                    )}

                    <p className="whitespace-pre-wrap break-words">{m.text}</p>

                    {m.proofPhotoUrl && (
                      <div className="mt-2">
                        <button
                          type="button"
                          onClick={() => setZoomPhotoUrl(m.proofPhotoUrl!)}
                          className="group relative block overflow-hidden rounded-xl border border-black/10 bg-black/5 text-left dark:border-white/10"
                        >
                          <img
                            src={m.proofPhotoUrl}
                            alt={
                              claim?.handoverPhotoUrl &&
                              m.proofPhotoUrl === claim.handoverPhotoUrl
                                ? "Handover security photo"
                                : "Private ownership proof"
                            }
                            className="max-h-48 w-full max-w-[240px] object-cover transition group-hover:opacity-95"
                          />
                          <div className="flex items-center justify-between gap-2 bg-black/65 px-2.5 py-1 text-[10px] font-medium text-white">
                            <span className="inline-flex items-center gap-1">
                              <Lock className="h-3 w-3" />
                              {claim?.handoverPhotoUrl &&
                              m.proofPhotoUrl === claim.handoverPhotoUrl
                                ? "Handover security photo"
                                : "Private proof"}{" "}
                              (you &amp; {report.isMine ? "claimant" : "finder"}{" "}
                              only)
                            </span>
                            <ZoomIn className="h-3 w-3 shrink-0" />
                          </div>
                        </button>
                      </div>
                    )}

                    {m.suggestedMeetup && (
                      <div
                        className={`mt-2 flex items-center gap-1.5 border-t pt-1.5 text-xs ${
                          isMine
                            ? "border-white/20 text-teal-50"
                            : "border-[#E4E1D8] text-[#52525B] dark:border-[#272F2F] dark:text-zinc-300"
                        }`}
                      >
                        <MapPin className="h-3.5 w-3.5 shrink-0" />
                        <span>Meetup: {m.suggestedMeetup}</span>
                      </div>
                    )}
                  </div>

                  <span className="mt-1 px-1 tabular-nums text-[10px] text-[#71717A] dark:text-zinc-500">
                    {formatRelativeTime(m.timestamp)}
                  </span>
                </div>
              </div>
            );
          })
        )}
        <div ref={scrollEndRef} />
      </div>

      {/* Unified Composer / Auth Gate */}
      {report.status === "reunited" ? (
        <div className="flex items-center gap-2 border-t border-[#E4E1D8] bg-emerald-50/70 px-4 py-3 text-xs font-medium text-emerald-800 dark:border-[#272F2F] dark:bg-emerald-950/30 dark:text-emerald-300 sm:px-5">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>This case is reunited. Messaging is closed.</span>
        </div>
      ) : user.isGuest ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E4E1D8] bg-white px-4 py-3.5 dark:border-[#272F2F] dark:bg-[#141A1A] sm:px-5">
          <div className="flex items-center gap-2 text-xs text-[#52525B] dark:text-zinc-300">
            <Lock className="h-4 w-4 shrink-0 text-[#0F766E] dark:text-teal-400" />
            <span>Sign in to send messages in this conversation.</span>
          </div>
          <button
            type="button"
            onClick={() => setAuthModalOpen(true)}
            className="inline-flex h-9 shrink-0 items-center justify-center whitespace-nowrap rounded-lg bg-[#0F766E] px-4 text-xs font-semibold text-white transition hover:bg-[#0D5E57]"
          >
            Sign in
          </button>
        </div>
      ) : (
        <form
          onSubmit={handleSend}
          className="border-t border-[#E4E1D8] bg-white p-3 dark:border-[#272F2F] dark:bg-[#141A1A] sm:px-4"
        >
          {stagedProof && (
            <div className="mb-2 flex items-center justify-between gap-3 rounded-xl border border-[#0F766E]/25 bg-[#E6F4F1]/60 p-2 dark:border-teal-900/50 dark:bg-[#0B2E2B]/50">
              <div className="flex min-w-0 items-center gap-2.5">
                <img
                  src={stagedProof.previewUrl}
                  alt="Staged private proof"
                  className="h-11 w-11 shrink-0 rounded-lg object-cover"
                />
                <div className="min-w-0">
                  <p className="flex items-center gap-1 text-xs font-semibold text-[#0F766E] dark:text-teal-300">
                    <Lock className="h-3 w-3 shrink-0" />
                    <span>Private proof photo ready</span>
                  </p>
                  <p className="truncate text-[11px] text-[#52525B] dark:text-zinc-400">
                    Visible only to you &amp; {report.isMine ? "this claimant" : "the finder"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setStagedProof(null)}
                aria-label="Remove proof photo"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#52525B] hover:bg-white/80 dark:text-zinc-300 dark:hover:bg-[#1D2424]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {showMeetupInput && (
            <div className="mb-2 flex items-center gap-2 rounded-xl border border-[#E4E1D8] bg-[#FAF9F6] px-2.5 py-1.5 dark:border-[#272F2F] dark:bg-[#0F1414]">
              <MapPin className="h-3.5 w-3.5 shrink-0 text-[#0F766E] dark:text-teal-400" />
              <input
                type="text"
                value={meetupNote}
                onChange={(e) => setMeetupNote(e.target.value)}
                placeholder="Suggested meetup spot (e.g., Library Desk, 3 PM)"
                className="min-w-0 flex-1 bg-transparent text-xs text-[#18181B] placeholder:text-[#71717A] focus:outline-none dark:text-zinc-100"
              />
              <button
                type="button"
                onClick={() => {
                  setShowMeetupInput(false);
                  setMeetupNote("");
                }}
                aria-label="Remove meetup spot"
                className="flex h-6 w-6 items-center justify-center rounded-md text-[#71717A] hover:bg-zinc-200/70 hover:text-[#18181B] dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={handleFileSelect}
            className="hidden"
          />

          <div className="flex items-center gap-1.5 rounded-xl border border-[#E4E1D8] bg-[#FAF9F6] px-1.5 py-1.5 transition focus-within:border-[#0F766E] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#0F766E]/15 dark:border-[#272F2F] dark:bg-[#0F1414] dark:focus-within:border-teal-500 dark:focus-within:bg-[#151B1B]">
            <button
              type="button"
              onClick={() => setShowMeetupInput((v) => !v)}
              title="Add meetup spot"
              aria-label="Add meetup spot"
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition ${
                showMeetupInput
                  ? "bg-[#E6F4F1] text-[#0F766E] dark:bg-[#0B2E2B] dark:text-teal-300"
                  : "text-[#71717A] hover:bg-zinc-200/60 hover:text-[#18181B] dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
              }`}
            >
              <MapPin className="h-4 w-4" />
            </button>

            {canAttachPrivatePhoto && (
              <button
                type="button"
                disabled={compressingPhoto}
                onClick={() => fileInputRef.current?.click()}
                title="Attach private ownership proof photo"
                aria-label="Attach private ownership proof photo"
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition ${
                  stagedProof
                    ? "bg-[#E6F4F1] text-[#0F766E] dark:bg-[#0B2E2B] dark:text-teal-300"
                    : "text-[#71717A] hover:bg-zinc-200/60 hover:text-[#18181B] dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                }`}
              >
                <Camera className="h-4 w-4" />
              </button>
            )}

            <input
              ref={resolvedInputRef}
              type="text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={
                stagedProof
                  ? "Add a note with your proof photo (optional)..."
                  : "Write a message..."
              }
              className="h-8 min-w-0 flex-1 bg-transparent px-1 text-sm text-[#18181B] placeholder:text-[#71717A] focus:outline-none dark:text-zinc-100 dark:placeholder:text-zinc-500"
            />

            <button
              type="submit"
              disabled={sending || compressingPhoto || (!text.trim() && !stagedProof)}
              aria-label="Send message"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0F766E] text-white transition hover:bg-[#0D5E57] disabled:cursor-not-allowed disabled:bg-zinc-200 disabled:text-zinc-400 dark:disabled:bg-zinc-800 dark:disabled:text-zinc-600"
            >
              <ArrowUp className="h-4 w-4 stroke-[2.25]" />
            </button>
          </div>
        </form>
      )}

      <ModalFrame
        open={Boolean(zoomPhotoUrl)}
        onClose={() => setZoomPhotoUrl(null)}
        ariaLabel={
          claim?.handoverPhotoUrl && zoomPhotoUrl === claim.handoverPhotoUrl
            ? "Handover security record photo"
            : "Private ownership proof photo"
        }
        maxWidthClassName="max-w-lg"
      >
        <div className="space-y-3 p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-[#18181B] dark:text-white">
              <Lock className="h-4 w-4 text-[#0F766E] dark:text-teal-400" />
              <span>
                {claim?.handoverPhotoUrl &&
                zoomPhotoUrl === claim.handoverPhotoUrl
                  ? "Handover Security Record"
                  : "Private Ownership Proof"}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setZoomPhotoUrl(null)}
              aria-label="Close photo preview"
              className="rounded-lg p-1 text-[#71717A] hover:bg-[#F8F7F4] dark:hover:bg-[#1D2424]"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {zoomPhotoUrl && (
            <div className="overflow-hidden rounded-xl border border-[#E4E1D8] bg-[#FAF9F6] dark:border-[#272F2F] dark:bg-[#0E1111]">
              <img
                src={zoomPhotoUrl}
                alt={
                  claim?.handoverPhotoUrl &&
                  zoomPhotoUrl === claim.handoverPhotoUrl
                    ? "Handover security record"
                    : "Full private ownership proof"
                }
                className="max-h-[65vh] w-full object-contain"
              />
            </div>
          )}

          <p className="text-xs text-[#52525B] dark:text-zinc-400">
            Security notice:{" "}
            {claim?.handoverPhotoUrl && zoomPhotoUrl === claim.handoverPhotoUrl
              ? "This handover security photo is restricted strictly to the verified claimant who received the item and the finder who handed it over."
              : "This private proof photo is restricted to the claimant who uploaded it and the item's finder. Other users and claimants cannot see it."}
          </p>
        </div>
      </ModalFrame>
    </div>
  );
}

