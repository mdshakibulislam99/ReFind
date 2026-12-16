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
    <div className="space-y-6">
      {/* Account Card */}
      <section className="rounded-3xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex items-center gap-4">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-600 text-xl font-bold text-white">
              {user.isGuest ? (
                <User className="h-7 w-7" />
              ) : (
                user.name.slice(0, 1).toUpperCase()
              )}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-bold text-slate-900 dark:text-white">
                  {user.isGuest ? "Guest Workspace" : user.name}
                </h1>
                <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  <Cloud className="h-3 w-3" />
                  {usingDemoFallback
                    ? "Local Demo"
                    : user.isGuest
                      ? "Public Browse"
                      : `Cloud Synced • ${user.memberCode}`}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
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
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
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
                    ? "border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300"
                    : "border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300"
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
                  className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  Sign In / Sign Up
                </button>
              )
            ) : (
              <button
                type="button"
                onClick={() => void signOut()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 dark:border-red-900/50 dark:hover:bg-red-950/30"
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
        <div className="inline-flex rounded-2xl border border-slate-200 bg-white p-1 dark:border-slate-800 dark:bg-slate-900">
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
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                  tab === t.id
                    ? "bg-slate-900 text-white dark:bg-blue-600"
                    : "text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800"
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
          className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
        >
          <Plus className="h-4 w-4" />
          New Report
        </button>
      </div>

      {/* Content */}
      {activeList.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-12 text-center dark:border-slate-700 dark:bg-slate-900">
          <p className="text-sm font-semibold text-slate-900 dark:text-white">
            {tab === "mine"
              ? "You haven't posted any reports yet"
              : tab === "claims"
                ? "No active claim conversations"
                : "No saved items yet"}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {tab === "mine"
              ? "Report a lost or found item to track matches and handovers here."
              : tab === "claims"
                ? "When you answer an ownership check or receive a claim, it appears here."
                : "Bookmark items on the Discover page to keep track of them."}
          </p>
          <div className="mt-5 flex justify-center gap-2">
            <Link
              href="/"
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
            >
              Browse Discover
            </Link>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {activeList.map((r) => (
            <ItemCard key={r.id} report={r} />
          ))}
        </div>
      )}
    </div>
  );
}
