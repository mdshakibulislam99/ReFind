import React, { useEffect, useState } from "react";
import {
  ArrowUp,
  Info,
  Loader2,
  MapPin,
  MessageCircle,
  MessageSquare,
  Trash2,
  X,
} from "lucide-react";
import { useToast } from "@/components/ToastProvider";
import { useRefind } from "@/context/RefindContext";
import {
  chatSocket,
  deleteCaseComment,
  fetchCaseComments,
  postCaseComment,
  type CaseComment,
} from "@/lib/chatClient";
import { formatRelativeTime } from "@/lib/geo";
import type { ItemReport } from "@/types/refind";

interface CaseCommentsPanelProps {
  report: ItemReport;
  variant?: "card" | "inline";
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function CaseCommentsPanel({
  report,
  variant = "card",
}: CaseCommentsPanelProps) {
  const { user, setAuthModalOpen } = useRefind();
  const { showToast } = useToast();

  const [comments, setComments] = useState<CaseComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState("");
  const [locationTip, setLocationTip] = useState("");
  const [showLocationInput, setShowLocationInput] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void fetchCaseComments(report.id)
      .then((list) => {
        if (active) setComments(list);
      })
      .catch(() => {
        if (active) setComments([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    const unsubscribe = chatSocket.subscribe((event) => {
      if (event.type === "comment:added" && event.reportId === report.id) {
        setComments((prev) => {
          if (prev.some((c) => c.id === event.comment.id)) return prev;
          return [...prev, event.comment];
        });
      } else if (
        event.type === "comment:deleted" &&
        event.reportId === report.id
      ) {
        setComments((prev) => prev.filter((c) => c.id !== event.commentId));
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [report.id]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (user.isGuest) {
      setAuthModalOpen(true);
      showToast("Please sign in to post a comment.", "info");
      return;
    }
    const trimmed = text.trim();
    if (!trimmed || submitting) return;

    const draft: CaseComment = {
      id: `cmt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      authorId: user.id,
      authorName: user.name,
      isPoster: report.isMine,
      text: trimmed,
      locationTip: showLocationInput ? locationTip.trim() || null : null,
      timestamp: new Date().toISOString(),
    };

    setSubmitting(true);
    setComments((prev) => [...prev, draft]);
    try {
      const saved = await postCaseComment(report.id, draft);
      setComments((prev) =>
        prev.map((c) => (c.id === draft.id ? saved : c)),
      );
      setText("");
      setLocationTip("");
      setShowLocationInput(false);
    } catch (err) {
      setComments((prev) => prev.filter((c) => c.id !== draft.id));
      showToast(
        err instanceof Error ? err.message : "Could not post comment.",
        "error",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(commentId: string) {
    if (user.isGuest || deletingId) return;
    setDeletingId(commentId);
    try {
      await deleteCaseComment(report.id, commentId, user.id);
      setComments((prev) => prev.filter((c) => c.id !== commentId));
      showToast("Comment removed", "info");
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Could not delete comment.",
        "error",
      );
    } finally {
      setDeletingId(null);
    }
  }

  const isInline = variant === "inline";

  const composerEl = !user.isGuest ? (
    <form
      onSubmit={handleSubmit}
      className={
        isInline
          ? "pt-3"
          : "border-t border-[#E4E1D8] bg-white p-3.5 dark:border-[#272F2F] dark:bg-[#141A1A]"
      }
    >
      {showLocationInput && (
        <div className="mb-2 flex items-center gap-2 rounded-xl border border-[#E4E1D8] bg-[#FAF9F6] px-2.5 py-1.5 dark:border-[#272F2F] dark:bg-[#0F1414]">
          <MapPin className="h-3.5 w-3.5 shrink-0 text-[#0F766E] dark:text-teal-400" />
          <input
            type="text"
            value={locationTip}
            onChange={(e) => setLocationTip(e.target.value)}
            placeholder="Where did you spot it? (e.g., Library 2nd Floor)"
            className="min-w-0 flex-1 bg-transparent text-xs text-[#18181B] placeholder:text-[#71717A] focus:outline-none dark:text-zinc-100"
          />
          <button
            type="button"
            onClick={() => {
              setShowLocationInput(false);
              setLocationTip("");
            }}
            aria-label="Remove sighting spot"
            className="flex h-6 w-6 items-center justify-center rounded-md text-[#71717A] hover:bg-zinc-200/70 hover:text-[#18181B] dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div className="flex items-center gap-1.5 rounded-xl border border-[#E4E1D8] bg-[#FAF9F6] px-1.5 py-1.5 transition focus-within:border-[#0F766E] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#0F766E]/15 dark:border-[#272F2F] dark:bg-[#0F1414] dark:focus-within:border-teal-500 dark:focus-within:bg-[#151B1B]">
        <button
          type="button"
          onClick={() => setShowLocationInput((v) => !v)}
          title="Add sighting location"
          aria-label="Add sighting location"
          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition ${
            showLocationInput
              ? "bg-[#E6F4F1] text-[#0F766E] dark:bg-[#0B2E2B] dark:text-teal-300"
              : "text-[#71717A] hover:bg-zinc-200/60 hover:text-[#18181B] dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
          }`}
        >
          <MapPin className="h-4 w-4" />
        </button>

        <input
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Add a comment or sighting..."
          className="h-8 min-w-0 flex-1 bg-transparent px-1 text-sm text-[#18181B] placeholder:text-[#71717A] focus:outline-none dark:text-zinc-100 dark:placeholder:text-zinc-500"
        />

        <button
          type="submit"
          disabled={submitting || !text.trim()}
          aria-label="Post comment"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0F766E] text-white transition hover:bg-[#0D5E57] disabled:cursor-not-allowed disabled:bg-zinc-200 disabled:text-zinc-400 dark:disabled:bg-zinc-800 dark:disabled:text-zinc-600"
        >
          <ArrowUp className="h-4 w-4 stroke-[2.25]" />
        </button>
      </div>
    </form>
  ) : null;

  const commentsListEl = (
    <div
      className={
        isInline
          ? "max-h-[360px] divide-y divide-[#F0EEE8] overflow-y-auto dark:divide-[#1F2727]"
          : "max-h-[400px] divide-y divide-[#F0EEE8] overflow-y-auto px-4 sm:px-5 dark:divide-[#1F2727]"
      }
    >
      {comments.map((c) => {
        const isMine = !user.isGuest && c.authorId === user.id;
        return (
          <div key={c.id} className="group flex items-start gap-3 py-3.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#E6F4F1] text-[11px] font-bold text-[#0F766E] dark:bg-[#0B2E2B] dark:text-teal-300">
              {getInitials(c.authorName)}
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5 text-xs">
                  <span className="truncate font-semibold text-[#18181B] dark:text-zinc-100">
                    {c.authorName}
                  </span>
                  {c.isPoster && (
                    <>
                      <span aria-hidden="true" className="text-[#A1A1AA]">
                        ·
                      </span>
                      <span className="shrink-0 font-semibold text-[#0F766E] dark:text-teal-400">
                        Poster
                      </span>
                    </>
                  )}
                  <span aria-hidden="true" className="text-[#A1A1AA]">
                    ·
                  </span>
                  <span className="shrink-0 tabular-nums text-[#71717A] dark:text-zinc-500">
                    {formatRelativeTime(c.timestamp)}
                  </span>
                </div>

                {isMine && (
                  <button
                    type="button"
                    disabled={deletingId === c.id}
                    onClick={() => void handleDelete(c.id)}
                    aria-label="Delete comment"
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[#A1A1AA] transition hover:bg-[#FFF1EB] hover:text-[#C2410C] dark:hover:bg-[#2E160B] dark:hover:text-orange-400"
                  >
                    {deletingId === c.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="h-3.5 w-3.5" />
                    )}
                  </button>
                )}
              </div>

              <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed text-[#3F3F46] dark:text-zinc-200">
                {c.text}
              </p>

              {c.locationTip && (
                <div className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-[#0F766E] dark:text-teal-400">
                  <MapPin className="h-3.5 w-3.5 shrink-0" />
                  <span>Spotted near: {c.locationTip}</span>
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );

  if (isInline) {
    return (
      <section aria-label="Comments and Sightings" className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <MessageSquare className="h-4 w-4 text-[#0F766E] dark:text-teal-400" />
            <h2 className="font-heading text-base font-bold text-[#18181B] dark:text-white">
              Comments &amp; Sightings
            </h2>
          </div>
          <span className="tabular-nums text-xs font-medium text-[#71717A] dark:text-zinc-400">
            {comments.length} {comments.length === 1 ? "comment" : "comments"}
          </span>
        </div>

        <div className="flex items-start gap-2.5 rounded-xl border border-[#E4E1D8] bg-[#FAF9F6] px-3.5 py-2.5 text-xs leading-relaxed text-[#52525B] dark:border-[#272F2F] dark:bg-[#101515] dark:text-zinc-400">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0F766E] dark:text-teal-400" />
          <span>
            Share public sightings or tips here. Keep private ownership proof
            inside{" "}
            <strong className="font-semibold text-[#18181B] dark:text-zinc-200">
              Claim Item
            </strong>{" "}
            or{" "}
            <strong className="font-semibold text-[#18181B] dark:text-zinc-200">
              Messages
            </strong>
            .
          </span>
        </div>

        {loading ? (
          <div className="flex h-24 items-center justify-center gap-2 text-xs text-[#71717A]">
            <Loader2 className="h-4 w-4 animate-spin text-[#0F766E]" />
            <span>Loading comments...</span>
          </div>
        ) : comments.length === 0 ? (
          <div className="flex flex-col items-center px-4 py-7 text-center">
            <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-[#F4F2EC] text-[#71717A] dark:bg-[#1D2424] dark:text-zinc-400">
              <MessageCircle className="h-5 w-5" />
            </div>
            <p className="text-sm font-bold text-[#18181B] dark:text-white">
              No comments or sightings yet
            </p>
            <p className="mt-1 max-w-xs text-xs leading-relaxed text-[#71717A] dark:text-zinc-400">
              Recognize this item or know whose it might be? Leave a public note
              to help reunite it.
            </p>
            {user.isGuest && (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="mt-4 inline-flex h-10 items-center justify-center whitespace-nowrap rounded-xl bg-[#0F766E] px-5 text-xs font-semibold text-white transition hover:bg-[#0D5E57]"
              >
                Sign in to comment
              </button>
            )}
          </div>
        ) : (
          commentsListEl
        )}

        {user.isGuest
          ? comments.length > 0 && (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-[#E4E1D8] bg-[#FAF9F6]/70 px-4 py-2.5 dark:border-[#272F2F] dark:bg-[#101515]">
                <span className="text-xs text-[#71717A] dark:text-zinc-400">
                  Sign in to add a comment or sighting
                </span>
                <button
                  type="button"
                  onClick={() => setAuthModalOpen(true)}
                  className="text-xs font-semibold text-[#0F766E] underline-offset-2 hover:underline dark:text-teal-400"
                >
                  Sign in
                </button>
              </div>
            )
          : composerEl}
      </section>
    );
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-[#E4E1D8] bg-white dark:border-[#272F2F] dark:bg-[#141A1A]">
      {/* Header */}
      <div className="flex items-center justify-between gap-3 border-b border-[#E4E1D8] px-4 py-3 sm:px-5 dark:border-[#272F2F]">
        <div className="flex items-center gap-2">
          <MessageCircle className="h-4 w-4 text-[#0F766E] dark:text-teal-400" />
          <h2 className="font-heading text-sm font-bold text-[#18181B] dark:text-white">
            Comments &amp; Sightings
          </h2>
        </div>
        <span className="tabular-nums text-xs font-medium text-[#71717A] dark:text-zinc-400">
          {comments.length} {comments.length === 1 ? "comment" : "comments"}
        </span>
      </div>

      {/* Comments List */}
      {loading ? (
        <div className="flex h-20 items-center justify-center gap-2 px-4 text-xs text-[#71717A]">
          <Loader2 className="h-4 w-4 animate-spin text-[#0F766E]" />
          <span>Loading comments...</span>
        </div>
      ) : comments.length === 0 ? (
        <div className="px-4 py-5 text-center sm:px-5">
          <p className="text-sm font-medium text-[#52525B] dark:text-zinc-300">
            No comments yet
          </p>
          {user.isGuest && (
            <p className="mt-1 text-xs text-[#71717A] dark:text-zinc-400">
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="font-semibold text-[#0F766E] underline-offset-2 hover:underline dark:text-teal-400"
              >
                Sign in
              </button>{" "}
              to add a comment or sighting.
            </p>
          )}
        </div>
      ) : (
        commentsListEl
      )}

      {/* Composer / Sign-in Gate */}
      {user.isGuest
        ? comments.length > 0 && (
            <div className="flex items-center justify-between gap-3 border-t border-[#E4E1D8] bg-[#FAF9F6]/70 px-4 py-2.5 sm:px-5 dark:border-[#272F2F] dark:bg-[#101515]">
              <span className="text-xs text-[#71717A] dark:text-zinc-400">
                Sign in to post a comment
              </span>
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="text-xs font-semibold text-[#0F766E] underline-offset-2 hover:underline dark:text-teal-400"
              >
                Sign in
              </button>
            </div>
          )
        : composerEl}
    </div>
  );
}
