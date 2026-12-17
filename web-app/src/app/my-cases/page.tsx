"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  Bell,
  Bookmark,
  Briefcase,
  Cloud,
  LogOut,
  MessageSquare,
  Moon,
  Plus,
  Sun,
  User,
} from "lucide-react";
import { ItemCard } from "@/components/ItemCard";
import { useRefind } from "@/context/RefindContext";
import { isSupabaseConfigured } from "@/lib/supabase";

type CasesTab = "mine" | "claims" | "saved";

export default function MyCasesPage() {
  const {
    user,
    reports,
    savedIds,
    darkMode,
    usingDemoFallback,
    toggleDarkMode,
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
          r.messages.length > 0,
      ),
    [reports],
  );

  const savedReports = useMemo(
    () => reports.filter((r) => savedIds.includes(r.id) && !r.flagged),
    [reports, savedIds],
  );

  const activeList =
    tab === "mine" ? myReports : tab === "claims" ? claimThreads : savedReports;

  return (
    <div className="min-h-full bg-white dark:bg-[#0E1111]">
      <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:py-8">
        {/* Account Card */}
        <section className="rounded-2xl border border-[#E4E1D8] bg-white p-5 sm:p-6 dark:border-[#272F2F] dark:bg-[#151A1A]">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="flex items-center gap-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#0F766E] text-lg font-bold text-white sm:h-14 sm:w-14 sm:text-xl">
                {user.isGuest ? (
                  <User className="h-6 w-6" />
                ) : (
                  user.name.slice(0, 1).toUpperCase()
                )}
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-xl font-bold tracking-tight text-[#18181B] dark:text-white">
                    {user.isGuest ? "Guest Workspace" : user.name}
                  </h1>
                  <span className="inline-flex items-center gap-1 rounded bg-[#EFEDE8] px-2 py-0.5 text-[11px] font-semibold text-[#52525B] dark:bg-[#1D2424] dark:text-zinc-300">
                    <Cloud className="h-3 w-3" />
                    {usingDemoFallback
                      ? "Local Workspace"
                      : user.isGuest
                        ? "Public Browse"
                        : `Cloud Synced · ${user.memberCode}`}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-[#71717A] dark:text-zinc-400">
                  {user.isGuest
                    ? "Sign in to sync your reports, handover chats, and saved items across devices."
                    : user.email}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={toggleDarkMode}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#E4E1D8] px-3 py-2 text-xs font-medium text-[#18181B] hover:bg-[#F8F7F4] dark:border-[#272F2F] dark:text-zinc-200 dark:hover:bg-[#1D2424]"
              >
                {darkMode ? (
                  <Sun className="h-4 w-4 text-amber-400" />
                ) : (
                  <Moon className="h-4 w-4" />
                )}
                {darkMode ? "Light mode" : "Dark mode"}
              </button>

              {!user.isGuest && (
                <button
                  type="button"
                  onClick={toggleMatchAlerts}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium ${
                    user.matchAlerts
                      ? "border-[#0F766E] bg-[#E6F4F1] text-[#0F766E] dark:border-teal-600 dark:bg-[#0B2E2B] dark:text-teal-300"
                      : "border-[#E4E1D8] text-[#52525B] dark:border-[#272F2F] dark:text-zinc-300"
                  }`}
                >
                  <Bell className="h-4 w-4" />
                  Match Alerts {user.matchAlerts ? "On" : "Off"}
                </button>
              )}

              {user.isGuest ? (
                isSupabaseConfigured && (
                  <button
                    type="button"
                    onClick={() => setAuthModalOpen(true)}
                    className="rounded-xl bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0D5E57]"
                  >
                    Sign In / Sign Up
                  </button>
                )
              ) : (
                <button
                  type="button"
                  onClick={() => void signOut()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#C2410C]/30 px-3 py-2 text-xs font-semibold text-[#C2410C] hover:bg-[#FFF1EB] dark:border-orange-900/50 dark:text-orange-400 dark:hover:bg-[#2E160B]"
                >
                  <LogOut className="h-4 w-4" />
                  Sign out
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap rounded-xl border border-[#E4E1D8] bg-white p-1 dark:border-[#272F2F] dark:bg-[#151A1A]">
            {(
              [
                {
                  id: "mine",
                  label: `My Reports (${myReports.length})`,
                  icon: Briefcase,
                },
                {
                  id: "claims",
                  label: `Claims & Chats (${claimThreads.length})`,
                  icon: MessageSquare,
                },
                {
                  id: "saved",
                  label: `Saved (${savedReports.length})`,
                  icon: Bookmark,
                },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                    tab === t.id
                      ? "bg-[#0F766E] text-white dark:bg-teal-600"
                      : "text-[#52525B] hover:bg-[#F8F7F4] dark:text-zinc-300 dark:hover:bg-[#1D2424]"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {t.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => openReportModal("lost")}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0D5E57]"
          >
            <Plus className="h-4 w-4" />
            New Report
          </button>
        </div>

        {/* Content */}
        {activeList.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#E4E1D8] bg-white p-12 text-center dark:border-[#272F2F] dark:bg-[#151A1A]">
            <p className="text-sm font-bold text-[#18181B] dark:text-white">
              {tab === "mine"
                ? "You haven't posted any reports yet"
                : tab === "claims"
                  ? "No active claim conversations"
                  : "No saved items yet"}
            </p>
            <p className="mt-1 text-xs text-[#71717A] dark:text-zinc-400">
              {tab === "mine"
                ? "Report a lost or found item to track matches and handovers here."
                : tab === "claims"
                  ? "When you answer an ownership check or receive a claim, it appears here."
                  : "Bookmark items on Discover to keep track of them."}
            </p>
            <div className="mt-5 flex justify-center gap-2">
              <Link
                href="/"
                className="rounded-xl border border-[#E4E1D8] px-4 py-2 text-xs font-semibold text-[#18181B] hover:bg-[#F8F7F4] dark:border-[#272F2F] dark:text-zinc-200"
              >
                Browse Discover
              </Link>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {activeList.map((r) => (
              <ItemCard key={r.id} report={r} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
