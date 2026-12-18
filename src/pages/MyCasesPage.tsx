import React, { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Bell,
  Bookmark,
  Briefcase,
  LogOut,
  MessageSquare,
  Plus,
  User,
} from "lucide-react";
import { ItemCard } from "@/components/ItemCard";
import { useRefind } from "@/context/RefindContext";

type CasesTab = "mine" | "claims" | "saved";

export function MyCasesPage() {
  const {
    user,
    reports,
    savedIds,
    unreadMessagesCount,
    toggleMatchAlerts,
    setAuthModalOpen,
    openReportModal,
    signOut,
  } = useRefind();

  const [tab, setTab] = useState<CasesTab>("mine");

  const myReports = useMemo(
    () => reports.filter((r) => r.isMine),
    [reports],
  );

  const claimThreads = useMemo(
    () =>
      reports.filter(
        (r) =>
          r.claimStatus !== "none" ||
          r.verifiedByCurrentUser ||
          r.messages.length > 0 ||
          (r.claims?.length ?? 0) > 0,
      ),
    [reports],
  );

  const savedReports = useMemo(
    () => reports.filter((r) => savedIds.includes(r.id) && !r.flagged),
    [reports, savedIds],
  );

  const activeList =
    tab === "mine" ? myReports : tab === "claims" ? claimThreads : savedReports;

  const tabs = [
    {
      id: "mine" as const,
      label: "Reports",
      desktopLabel: "My Reports",
      count: myReports.length,
      icon: Briefcase,
    },
    {
      id: "claims" as const,
      label: "Claims",
      desktopLabel: "Claims & Chats",
      count: claimThreads.length,
      icon: MessageSquare,
    },
    {
      id: "saved" as const,
      label: "Saved",
      desktopLabel: "Saved",
      count: savedReports.length,
      icon: Bookmark,
    },
  ];

  const EmptyIcon =
    tab === "mine" ? Briefcase : tab === "claims" ? MessageSquare : Bookmark;

  return (
    <div className="min-h-full bg-white dark:bg-[#0E1111]">
      <div className="mx-auto max-w-7xl space-y-5 px-4 py-5 sm:space-y-6 sm:px-6 lg:py-8">
        {/* Account Overview Header */}
        <section className="overflow-hidden rounded-2xl border border-[#E4E1D8] bg-white dark:border-[#272F2F] dark:bg-[#151A1A]">
          <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-6">
            <div className="flex items-start gap-3.5 sm:items-center">
              <div
                className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-lg font-bold sm:h-13 sm:w-13 ${
                  user.isGuest
                    ? "bg-[#E6F4F1] text-[#0F766E] dark:bg-[#0B2E2B] dark:text-teal-400"
                    : "bg-[#0F766E] text-white dark:bg-teal-600"
                }`}
              >
                {user.isGuest ? (
                  <User className="h-5 w-5" />
                ) : (
                  user.name.slice(0, 1).toUpperCase()
                )}
              </div>

              <div className="min-w-0 flex-1">
                <h1 className="truncate text-lg font-bold tracking-tight text-[#18181B] sm:text-xl dark:text-white">
                  {user.isGuest ? "Your Cases" : user.name}
                </h1>
                {user.isGuest ? (
                  <p className="mt-0.5 text-xs leading-relaxed text-[#52525B] sm:text-sm dark:text-zinc-400">
                    Sign in to track your lost &amp; found posts, message owners,
                    and verify claims.
                  </p>
                ) : (
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#52525B] sm:text-sm dark:text-zinc-400">
                    <span className="truncate">{user.email}</span>
                    <span aria-hidden="true">&middot;</span>
                    <span className="tabular-nums font-medium text-[#71717A] dark:text-zinc-400">
                      {user.memberCode}
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 sm:shrink-0">
              {user.isGuest ? (
                <button
                  type="button"
                  onClick={() => setAuthModalOpen(true)}
                  className="inline-flex h-10 w-full items-center justify-center whitespace-nowrap rounded-xl bg-[#0F766E] px-4 text-xs font-semibold text-white transition hover:bg-[#0D5E57] sm:w-auto sm:text-sm dark:bg-teal-600 dark:hover:bg-teal-500"
                >
                  Sign In / Sign Up
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={toggleMatchAlerts}
                    className={`inline-flex h-10 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border px-3.5 text-xs font-semibold transition sm:flex-initial ${
                      user.matchAlerts
                        ? "border-[#0F766E]/35 bg-[#E6F4F1] text-[#0F766E] dark:border-teal-700 dark:bg-[#0B2E2B] dark:text-teal-300"
                        : "border-[#E4E1D8] bg-white text-[#52525B] hover:bg-[#F8F7F4] dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-zinc-300"
                    }`}
                  >
                    <Bell className="h-3.5 w-3.5 shrink-0" />
                    <span>Alerts {user.matchAlerts ? "On" : "Off"}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void signOut()}
                    className="inline-flex h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-[#E4E1D8] bg-white px-3.5 text-xs font-semibold text-[#52525B] transition hover:border-[#C2410C]/40 hover:bg-[#FFF1EB] hover:text-[#C2410C] dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-zinc-300 dark:hover:border-orange-900/60 dark:hover:bg-[#2E160B] dark:hover:text-orange-300"
                  >
                    <LogOut className="h-3.5 w-3.5 shrink-0" />
                    <span>Sign out</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Interactive summary bar */}
          <div className="grid grid-cols-3 divide-x divide-[#ECE9E1] border-t border-[#ECE9E1] bg-[#FBFBF9] dark:divide-[#232B2B] dark:border-[#232B2B] dark:bg-[#111616]">
            {tabs.map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={`stat-${item.id}`}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`flex flex-col items-center justify-center px-2 py-3 text-center transition sm:flex-row sm:gap-2.5 sm:py-3.5 ${
                    active
                      ? "bg-white dark:bg-[#151A1A]"
                      : "hover:bg-white/60 dark:hover:bg-[#151A1A]/60"
                  }`}
                >
                  <span
                    className={`tabular-nums text-base font-bold sm:text-lg ${
                      active
                        ? "text-[#0F766E] dark:text-teal-400"
                        : "text-[#18181B] dark:text-zinc-100"
                    }`}
                  >
                    {item.count}
                  </span>
                  <span className="text-[11px] font-medium text-[#71717A] sm:text-xs dark:text-zinc-400">
                    <span className="sm:hidden">{item.label}</span>
                    <span className="hidden sm:inline">{item.desktopLabel}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Single-row Segmented Tabs & Balanced Action Controls */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div
            role="tablist"
            aria-label="Case views"
            className="grid w-full grid-cols-3 rounded-xl border border-[#E4E1D8] bg-[#F5F4F0] p-1 sm:inline-flex sm:w-auto dark:border-[#272F2F] dark:bg-[#111616]"
          >
            {tabs.map((t) => {
              const Icon = t.icon;
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setTab(t.id)}
                  className={`inline-flex min-h-[38px] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-semibold transition sm:px-3.5 ${
                    active
                      ? "bg-white text-[#18181B] shadow-2xs dark:bg-[#1E2626] dark:text-white"
                      : "text-[#52525B] hover:text-[#18181B] dark:text-zinc-400 dark:hover:text-zinc-100"
                  }`}
                >
                  <Icon
                    className={`h-3.5 w-3.5 shrink-0 ${
                      active
                        ? "text-[#0F766E] dark:text-teal-400"
                        : "text-[#71717A] dark:text-zinc-500"
                    }`}
                  />
                  <span className="sm:hidden">{t.label}</span>
                  <span className="hidden sm:inline">{t.desktopLabel}</span>
                  <span
                    className={`tabular-nums text-[11px] ${
                      active
                        ? "text-[#0F766E] dark:text-teal-400"
                        : "text-[#71717A] dark:text-zinc-500"
                    }`}
                  >
                    {t.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:flex sm:items-center">
            <Link
              to="/messages"
              className="inline-flex h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-[#E4E1D8] bg-white px-3.5 text-xs font-semibold text-[#18181B] transition hover:bg-[#F8F7F4] dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-zinc-200 dark:hover:bg-[#1D2424]"
            >
              <MessageSquare className="h-3.5 w-3.5 shrink-0 text-[#0F766E] dark:text-teal-400" />
              <span>Messages</span>
              {unreadMessagesCount > 0 && (
                <span className="tabular-nums ml-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#C2410C] px-1 text-[10px] font-bold text-white">
                  {unreadMessagesCount > 9 ? "9+" : unreadMessagesCount}
                </span>
              )}
            </Link>

            <button
              type="button"
              onClick={() => openReportModal("lost")}
              className={`inline-flex h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-4 text-xs font-semibold transition ${
                user.isGuest
                  ? "border border-[#0F766E]/35 bg-[#E6F4F1] text-[#0F766E] hover:bg-[#D5ECE7] dark:border-teal-700 dark:bg-[#0B2E2B] dark:text-teal-300"
                  : "bg-[#0F766E] text-white hover:bg-[#0D5E57] dark:bg-teal-600 dark:hover:bg-teal-500"
              }`}
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span>New Report</span>
            </button>
          </div>
        </div>

        {/* Listings Grid or Empty State */}
        {activeList.length === 0 ? (
          <div className="rounded-2xl border border-[#E4E1D8] bg-[#FBFBF9] px-6 py-12 text-center sm:py-14 dark:border-[#272F2F] dark:bg-[#131818]">
            <div className="mx-auto mb-3.5 flex h-11 w-11 items-center justify-center rounded-xl bg-[#E6F4F1] text-[#0F766E] dark:bg-[#0B2E2B] dark:text-teal-400">
              <EmptyIcon className="h-5 w-5" />
            </div>
            <h2 className="text-sm font-bold text-[#18181B] sm:text-base dark:text-white">
              {tab === "mine"
                ? "No posted reports yet"
                : tab === "claims"
                  ? "No active claims or conversations"
                  : "No saved items yet"}
            </h2>
            <p className="mx-auto mt-1.5 max-w-sm text-xs leading-relaxed text-[#52525B] sm:text-sm dark:text-zinc-400">
              {tab === "mine"
                ? "Post a lost or found item to track AI matches, comments, and handovers in one place."
                : tab === "claims"
                  ? "When you send a message or submit an ownership check on an item, it will appear here."
                  : "Save listings on Discover to keep an eye on potential matches."}
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              {tab === "mine" && (
                <button
                  type="button"
                  onClick={() => openReportModal("lost")}
                  className="inline-flex h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-[#0F766E] px-4 text-xs font-semibold text-white transition hover:bg-[#0D5E57] dark:bg-teal-600 dark:hover:bg-teal-500"
                >
                  <Plus className="h-4 w-4" />
                  <span>Post a Report</span>
                </button>
              )}
              {tab === "claims" && (
                <Link
                  to="/messages"
                  className="inline-flex h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-[#0F766E] px-4 text-xs font-semibold text-white transition hover:bg-[#0D5E57] dark:bg-teal-600 dark:hover:bg-teal-500"
                >
                  <MessageSquare className="h-4 w-4" />
                  <span>Open Inbox</span>
                </Link>
              )}
              <Link
                to="/"
                className="inline-flex h-10 items-center justify-center whitespace-nowrap rounded-xl border border-[#E4E1D8] bg-white px-4 text-xs font-semibold text-[#18181B] transition hover:bg-[#F8F7F4] dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-zinc-200 dark:hover:bg-[#1D2424]"
              >
                Browse Discover
              </Link>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5 lg:grid-cols-4">
            {activeList.map((r) => (
              <ItemCard key={r.id} report={r} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
