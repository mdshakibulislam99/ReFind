import { BrandLogo } from "@/components/BrandLogo";
import React, { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  ArrowRight,
  Bell,
  Compass,
  MessageSquare,
  Moon,
  Plus,
  ScanSearch,
  ShieldCheck,
  Sun,
  User,
} from "lucide-react";
import { useRefind } from "@/context/RefindContext";
import { formatRelativeTime } from "@/lib/geo";

const DESKTOP_NAV_ITEMS = [
  { href: "/", label: "Discover", icon: Compass },
  { href: "/match", label: "AI Match", icon: ScanSearch },
  { href: "/messages", label: "Messages", icon: MessageSquare },
  { href: "/me", label: "Me", icon: User },
];

const MOBILE_NAV_ITEMS = [
  { href: "/", mobileLabel: "Discover", icon: Compass },
  { href: "/match", mobileLabel: "Match", icon: ScanSearch },
  { href: "/messages", mobileLabel: "Messages", icon: MessageSquare },
  { href: "/me", mobileLabel: "Me", icon: User },
];

interface PendingClaimNotification {
  key: string;
  reportId: string;
  claimId?: string;
  title: string;
  claimantName: string | null;
  verifiedByClaimant: boolean;
}

export function Navbar() {
  const { pathname } = useLocation();
  const {
    user,
    darkMode,
    toggleDarkMode,
    openReportModal,
    openAuthModal,
    alerts,
    unreadNotificationsCount,
    unreadMessagesCount,
    markAlertRead,
    markAllAlertsRead,
    reports,
  } = useRefind();

  const [notifOpenPath, setNotifOpenPath] = useState<string | null>(null);
  const notifOpen = notifOpenPath === pathname;
  const setNotifOpen = (updater: boolean | ((prev: boolean) => boolean)) => {
    setNotifOpenPath((prevPath) => {
      const prev = prevPath === pathname;
      const next = typeof updater === "function" ? updater(prev) : updater;
      return next ? pathname : null;
    });
  };
  const notifContainerRef = useRef<HTMLDivElement | null>(null);

  const pendingClaimItems = reports.flatMap<PendingClaimNotification>((r) => {
    if (!r.isMine) return [];
    if (r.claims && r.claims.length > 0) {
      return r.claims
        .filter((c) => c.status === "pending")
        .map((c) => ({
          key: `claim-${r.id}-${c.id}`,
          reportId: r.id,
          claimId: c.id,
          title: r.title,
          claimantName: c.claimantName || null,
          verifiedByClaimant: c.verifiedByClaimant === true,
        }));
    }
    if (r.claimStatus === "pending") {
      return [
        {
          key: `claim-${r.id}`,
          reportId: r.id,
          title: r.title,
          claimantName: null,
          verifiedByClaimant: false,
        },
      ];
    }
    return [];
  });

  useEffect(() => {
    if (!notifOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        notifContainerRef.current &&
        !notifContainerRef.current.contains(e.target as Node)
      ) {
        setNotifOpenPath(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setNotifOpenPath(null);
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [notifOpen]);

  const isMobileChatRoom =
    pathname.startsWith("/messages/") && pathname.length > "/messages/".length;

  return (
    <>
      <header
        className={`fixed top-0 left-0 right-0 z-40 border-b border-[#E4E1D8] bg-white/95 backdrop-blur-md android:backdrop-blur-none dark:border-[#272F2F] dark:bg-[#151A1A]/95 ${
          isMobileChatRoom ? "hidden md:block" : ""
        }`}
      >
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 md:h-16">
          <div className="flex h-full items-center gap-7 lg:gap-9">
            <Link
              to="/"
              className="flex shrink-0 items-center gap-2 whitespace-nowrap"
            >
              <BrandLogo />
            </Link>

            <nav
              aria-label="Primary navigation"
              className="hidden h-full items-center gap-6 md:flex"
            >
              {DESKTOP_NAV_ITEMS.map((item) => {
                const active =
                  item.href === "/"
                    ? pathname === "/" || pathname.startsWith("/cases/")
                    : pathname.startsWith(item.href);
                const showUnread =
                  item.href === "/messages" && unreadMessagesCount > 0;
                return (
                  <Link
                    key={item.href}
                    to={item.href}
                    className={`relative inline-flex h-full items-center gap-1.5 whitespace-nowrap text-sm font-medium transition-colors ${
                      active
                        ? "font-semibold text-[#0F766E] dark:text-teal-400"
                        : "text-[#52525B] hover:text-[#18181B] dark:text-zinc-400 dark:hover:text-white"
                    }`}
                  >
                    <span>{item.label}</span>
                    {showUnread && (
                      <span className="tabular-nums flex h-4 min-w-4 items-center justify-center rounded-full bg-[#C2410C] px-1 text-[10px] font-bold text-white">
                        {unreadMessagesCount > 9 ? "9+" : unreadMessagesCount}
                      </span>
                    )}
                    {active && (
                      <span
                        aria-hidden="true"
                        className="absolute bottom-0 left-0 right-0 h-[2px] rounded-full bg-[#0F766E] dark:bg-teal-400"
                      />
                    )}
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5">
            <div ref={notifContainerRef} className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                aria-label="Notifications"
                aria-expanded={notifOpen}
                className="relative flex h-8 w-8 items-center justify-center rounded-lg border border-[#E4E1D8] bg-white text-[#52525B] transition hover:bg-[#F8F7F4] hover:text-[#18181B] sm:h-9 sm:w-9 dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-zinc-300 dark:hover:bg-[#1D2424]"
              >
                <Bell className="h-4 w-4" />
                {unreadNotificationsCount > 0 && (
                  <span className="tabular-nums absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#C2410C] px-1 text-[10px] font-bold text-white">
                    {unreadNotificationsCount > 9
                      ? "9+"
                      : unreadNotificationsCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="fixed left-3 right-3 top-16 z-50 rounded-2xl border border-[#E4E1D8] bg-white p-3.5 shadow-xl sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 sm:w-80 dark:border-[#272F2F] dark:bg-[#151A1A]">
                  <div className="mb-2.5 flex items-center justify-between">
                    <span className="text-sm font-semibold text-[#18181B] dark:text-white">
                      Activity &amp; Alerts
                    </span>
                    {alerts.some((a) => !a.isRead) && (
                      <button
                        type="button"
                        onClick={markAllAlertsRead}
                        className="text-xs font-medium text-[#0F766E] hover:underline dark:text-teal-400"
                      >
                        Mark all read
                      </button>
                    )}
                  </div>

                  {pendingClaimItems.length === 0 && alerts.length === 0 ? (
                    <p className="py-6 text-center text-xs text-[#71717A] dark:text-zinc-400">
                      No new claim requests or match alerts yet.
                    </p>
                  ) : (
                    <div className="max-h-72 space-y-2 overflow-y-auto">
                      {pendingClaimItems.map((item) => (
                        <Link
                          key={item.key}
                          to={
                            item.claimId
                              ? `/cases/${encodeURIComponent(item.reportId)}?claimId=${encodeURIComponent(item.claimId)}`
                              : `/cases/${encodeURIComponent(item.reportId)}`
                          }
                          onClick={() => setNotifOpen(false)}
                          className="group flex gap-3 rounded-xl border border-[#E4E1D8] bg-white p-3 transition hover:border-[#F2B8A4] hover:bg-[#FFFAF8] dark:border-[#272F2F] dark:bg-[#151A1A] dark:hover:border-orange-900/70 dark:hover:bg-[#211713]"
                        >
                          <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FFF1EB] text-[#C2410C] dark:bg-[#2E160B] dark:text-orange-300">
                            <ShieldCheck className="h-5 w-5" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center justify-between gap-2">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-[#C2410C] dark:text-orange-300">
                                Claim request
                              </span>
                              <span
                                className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                  item.verifiedByClaimant
                                    ? "bg-[#E6F4F1] text-[#0F766E] dark:bg-[#0B2E2B] dark:text-teal-300"
                                    : "bg-[#FFF1EB] text-[#9A3412] dark:bg-[#2E160B] dark:text-orange-200"
                                }`}
                              >
                                {item.verifiedByClaimant
                                  ? "Ready to review"
                                  : "Awaiting answer"}
                              </span>
                            </span>
                            <span className="mt-1 block text-sm font-semibold leading-snug text-[#18181B] dark:text-white">
                              {item.claimantName
                                ? `${item.claimantName} wants to claim ${item.title}`
                                : `Claim request for ${item.title}`}
                            </span>
                            <span className="mt-1 block text-xs leading-relaxed text-[#71717A] dark:text-zinc-400">
                              {item.verifiedByClaimant
                                ? "Review their ownership answer and proof."
                                : "The claimant needs to answer the ownership question."}
                            </span>
                            <span className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[#0F766E] transition group-hover:gap-1.5 dark:text-teal-400">
                              Open claim
                              <ArrowRight className="h-3.5 w-3.5" />
                            </span>
                          </span>
                        </Link>
                      ))}

                      {alerts.map((a) => (
                        <Link
                          key={a.id}
                          to={`/cases/${encodeURIComponent(a.foundReportId)}`}
                          onClick={() => {
                            markAlertRead(a.id);
                            setNotifOpen(false);
                          }}
                          className={`block rounded-xl border p-2.5 text-xs transition ${
                            a.isRead
                              ? "border-[#E4E1D8] bg-[#F8F7F4] dark:border-[#272F2F] dark:bg-[#0E1111]"
                              : "border-[#0F766E]/25 bg-[#E6F4F1] dark:border-teal-900/60 dark:bg-[#0B2E2B]"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[#18181B] dark:text-zinc-100">
                              {a.title}
                            </span>
                            <span className="tabular-nums shrink-0 text-[10px] text-[#71717A]">
                              {formatRelativeTime(a.createdAt)}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[#52525B] dark:text-zinc-400">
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
              aria-label="Toggle color theme"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E4E1D8] bg-white text-[#52525B] transition hover:bg-[#F8F7F4] hover:text-[#18181B] sm:h-9 sm:w-9 dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-zinc-300 dark:hover:bg-[#1D2424]"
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
                onClick={() => openAuthModal("signin")}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E4E1D8] bg-white px-2.5 text-xs font-semibold text-[#18181B] transition hover:bg-[#F8F7F4] sm:h-9 sm:border-transparent sm:bg-transparent sm:text-sm dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-zinc-100 sm:dark:border-transparent sm:dark:bg-transparent sm:dark:hover:bg-[#1D2424]"
              >
                <User className="h-3.5 w-3.5 sm:hidden" />
                <span>Sign in</span>
              </button>
            ) : (
              <Link
                to="/me"
                className="inline-flex h-8 items-center gap-2 rounded-lg border border-[#E4E1D8] bg-white px-2 text-xs font-medium text-[#18181B] hover:bg-[#F8F7F4] sm:h-9 sm:px-2.5 sm:text-sm dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-zinc-100 dark:hover:bg-[#1D2424]"
              >
                <span className="flex h-5 w-5 items-center justify-center rounded-md bg-[#0F766E] text-[11px] font-bold text-white sm:h-6 sm:w-6 sm:text-xs">
                  {user.name.slice(0, 1).toUpperCase()}
                </span>
                <span className="hidden max-w-[100px] truncate sm:inline">
                  {user.name}
                </span>
              </Link>
            )}

            <button
              type="button"
              onClick={() => openReportModal("lost")}
              className="hidden items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#0F766E] px-3.5 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-[#0D5E57] md:inline-flex dark:bg-teal-600 dark:hover:bg-teal-500"
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span>Report Lost / Found</span>
            </button>
          </div>
        </div>
      </header>

      {!isMobileChatRoom && (
        <nav
          aria-label="Mobile navigation"
          className="fixed bottom-0 left-0 right-0 z-40 border-t border-[#E4E1D8] bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md android:backdrop-blur-none md:hidden dark:border-[#272F2F] dark:bg-[#151A1A]/95"
        >
        <div className="grid h-14 grid-cols-5 items-center px-1">
          {MOBILE_NAV_ITEMS.slice(0, 2).map((item) => {
            const active =
              item.href === "/"
                ? pathname === "/" || pathname.startsWith("/cases/")
                : pathname.startsWith(item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                to={item.href}
                className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors ${
                  active
                    ? "text-[#0F766E] dark:text-teal-400"
                    : "text-[#71717A] dark:text-zinc-400"
                }`}
              >
                <Icon className="h-5 w-5" />
                <span>{item.mobileLabel}</span>
              </Link>
            );
          })}

          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => openReportModal("lost")}
              aria-label="Report lost or found item"
              className="flex h-10 w-11 items-center justify-center rounded-xl bg-[#0F766E] text-white shadow-sm transition hover:bg-[#0D5E57] active:scale-95 dark:bg-teal-600 dark:hover:bg-teal-500"
            >
              <Plus className="h-5 w-5 stroke-[2.25]" />
            </button>
          </div>

          {MOBILE_NAV_ITEMS.slice(2).map((item) => {
            const active = pathname.startsWith(item.href);
            const Icon = item.icon;
            const showUnread =
              item.href === "/messages" && unreadMessagesCount > 0;
            return (
              <Link
                key={item.href}
                to={item.href}
                className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors ${
                  active
                    ? "text-[#0F766E] dark:text-teal-400"
                    : "text-[#71717A] dark:text-zinc-400"
                }`}
              >
                <span className="relative inline-flex">
                  <Icon className="h-5 w-5" />
                  {showUnread && (
                    <span className="tabular-nums absolute -right-2 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#C2410C] px-1 text-[10px] font-bold text-white">
                      {unreadMessagesCount > 9 ? "9+" : unreadMessagesCount}
                    </span>
                  )}
                </span>
                <span>{item.mobileLabel}</span>
              </Link>
            );
          })}
        </div>
      </nav>
      )}
    </>
  );
}
