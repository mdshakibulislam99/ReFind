"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Bell,
  Briefcase,
  Compass,
  MapPin,
  Moon,
  Plus,
  Sparkles,
  Sun,
  User,
} from "lucide-react";
import { useRefind } from "@/context/RefindContext";
import { formatRelativeTime } from "@/lib/geo";

const NAV_ITEMS = [
  { href: "/", label: "Discover", icon: Compass },
  { href: "/match", label: "AI Match", icon: Sparkles },
  { href: "/map", label: "Map & Routes", icon: MapPin },
  { href: "/my-cases", label: "My Cases", icon: Briefcase },
];

export function Navbar() {
  const pathname = usePathname();
  const {
    user,
    darkMode,
    toggleDarkMode,
    openReportModal,
    setAuthModalOpen,
    alerts,
    unreadNotificationsCount,
    markAlertRead,
    markAllAlertsRead,
    reports,
  } = useRefind();

  const [notifOpen, setNotifOpen] = useState(false);

  const pendingClaims = reports.filter(
    (r) => r.isMine && r.claimStatus === "pending",
  );

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/90 backdrop-blur-md dark:border-slate-800 dark:bg-slate-950/90">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-7">
            <Link href="/" className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm">
                <Compass className="h-5 w-5" />
              </div>
              <div className="leading-tight">
                <span className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">
                  ReFind
                </span>
                <span className="ml-2 hidden rounded-md bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-blue-700 sm:inline-block dark:bg-blue-950/70 dark:text-blue-300">
                  Lost &amp; Found
                </span>
              </div>
            </Link>

            <nav className="hidden items-center gap-1 lg:flex">
              {NAV_ITEMS.map((item) => {
                const active =
                  item.href === "/"
                    ? pathname === "/" || pathname.startsWith("/cases/")
                    : pathname.startsWith(item.href);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`inline-flex items-center gap-2 whitespace-nowrap rounded-xl px-3.5 py-2 text-sm font-medium transition ${
                      active
                        ? "bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300"
                        : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-900 dark:hover:text-white"
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => openReportModal("lost")}
              className="hidden items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 sm:inline-flex"
            >
              <Plus className="h-4 w-4" />
              Report Item
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                aria-label="Notifications"
                className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Bell className="h-4 w-4" />
                {unreadNotificationsCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">
                    {unreadNotificationsCount > 9
                      ? "9+"
                      : unreadNotificationsCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 top-full z-50 mt-2 w-80 rounded-2xl border border-slate-200 bg-white p-3 shadow-xl dark:border-slate-800 dark:bg-slate-900">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-sm font-semibold text-slate-900 dark:text-white">
                      Activity &amp; Alerts
                    </span>
                    {alerts.some((a) => !a.isRead) && (
                      <button
                        type="button"
                        onClick={markAllAlertsRead}
                        className="text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
                      >
                        Mark all read
                      </button>
                    )}
                  </div>

                  {pendingClaims.length === 0 && alerts.length === 0 ? (
                    <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                      No new claim requests or match alerts yet.
                    </p>
                  ) : (
                    <div className="max-h-72 space-y-2 overflow-y-auto">
                      {pendingClaims.map((r) => (
                        <Link
                          key={`claim-${r.id}`}
                          href={`/cases/${encodeURIComponent(r.id)}`}
                          onClick={() => setNotifOpen(false)}
                          className="block rounded-xl border border-amber-200 bg-amber-50/70 p-2.5 text-xs hover:bg-amber-50 dark:border-amber-900/50 dark:bg-amber-950/30"
                        >
                          <p className="font-semibold text-amber-900 dark:text-amber-200">
                            Pending claim on {r.title}
                          </p>
                          <p className="mt-0.5 text-amber-700 dark:text-amber-300">
                            Review the verification answer and reply.
                          </p>
                        </Link>
                      ))}

                      {alerts.map((a) => (
                        <Link
                          key={a.id}
                          href={`/cases/${encodeURIComponent(a.foundReportId)}`}
                          onClick={() => {
                            markAlertRead(a.id);
                            setNotifOpen(false);
                          }}
                          className={`block rounded-xl border p-2.5 text-xs transition ${
                            a.isRead
                              ? "border-slate-200 bg-slate-50/60 dark:border-slate-800 dark:bg-slate-900"
                              : "border-blue-200 bg-blue-50/70 dark:border-blue-900/60 dark:bg-blue-950/30"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              {a.title}
                            </span>
                            <span className="shrink-0 text-[10px] text-slate-400">
                              {formatRelativeTime(a.createdAt)}
                            </span>
                          </div>
                          <p className="mt-0.5 text-slate-600 dark:text-slate-400">
                            {a.subtitle}
                          </p>
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={toggleDarkMode}
              aria-label="Toggle theme"
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {darkMode ? (
                <Sun className="h-4 w-4 text-amber-400" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>

            {user.isGuest ? (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
              >
                <User className="h-4 w-4" />
                <span>Sign in</span>
              </button>
            ) : (
              <Link
                href="/my-cases"
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-blue-600 text-xs font-bold text-white">
                  {user.name.slice(0, 1).toUpperCase()}
                </span>
                <span className="hidden max-w-[110px] truncate sm:inline">
                  {user.name}
                </span>
              </Link>
            )}
          </div>
        </div>
      </header>

      {/* Mobile & tablet bottom bar */}
      <nav className="fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur-md lg:hidden dark:border-slate-800 dark:bg-slate-950/95">
        <div className="grid h-16 grid-cols-5 items-center px-1">
          {NAV_ITEMS.slice(0, 2).map((item) => {
            const active =
              item.href === "/"
                ? pathname === "/" || pathname.startsWith("/cases/")
                : pathname.startsWith(item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex flex-col items-center justify-center gap-1 text-[11px] font-medium ${
                  active
                    ? "text-blue-600 dark:text-blue-400"
                    : "text-slate-500 dark:text-slate-400"
                }`}
              >
                <Icon className="h-5 w-5" />
                <span>{item.label}</span>
              </Link>
            );
          })}

          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => openReportModal("lost")}
              aria-label="Report lost or found item"
              className="flex h-11 w-12 items-center justify-center rounded-2xl bg-blue-600 text-white shadow-md hover:bg-blue-700"
            >
              <Plus className="h-6 w-6" />
            </button>
          </div>

          {NAV_ITEMS.slice(2).map((item) => {
            const active = pathname.startsWith(item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex flex-col items-center justify-center gap-1 text-[11px] font-medium ${
                  active
                    ? "text-blue-600 dark:text-blue-400"
                    : "text-slate-500 dark:text-slate-400"
                }`}
              >
                <Icon className="h-5 w-5" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </>
  );
}
