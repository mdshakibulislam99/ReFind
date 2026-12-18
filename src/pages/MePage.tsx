import React, { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Bell,
  Bookmark,
  Briefcase,
  Check,
  Loader2,
  Lock,
  LogOut,
  Mail,
  MapPin,
  MessageSquare,
  Moon,
  Plus,
  Settings,
  Sun,
  Trash2,
  User,
  X,
} from "lucide-react";
import { ItemCard } from "@/components/ItemCard";
import { ModalFrame } from "@/components/ModalFrame";
import { useToast } from "@/components/ToastProvider";
import { useRefind } from "@/context/RefindContext";
import { isSupabaseConfigured } from "@/lib/supabase";

type MeTab = "reports" | "claims" | "saved";

function parseTabParam(raw: string | null): MeTab {
  if (raw === "claims") return "claims";
  if (raw === "saved") return "saved";
  return "reports";
}

export function MePage() {
  const {
    user,
    reports,
    savedIds,
    visitedStops,
    darkMode,
    unreadMessagesCount,
    toggleDarkMode,
    toggleMatchAlerts,
    clearVisitedStops,
    openAuthModal,
    openReportModal,
    updateProfileName,
    updatePassword,
    sendPasswordReset,
    signOut,
  } = useRefind();

  const { showToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const [tab, setTabState] = useState<MeTab>(() =>
    parseTabParam(searchParams.get("tab")),
  );
  const [settingsOpen, setSettingsOpen] = useState(
    () => searchParams.get("settings") === "1",
  );

  useEffect(() => {
    const paramTab = searchParams.get("tab");
    if (paramTab) {
      setTabState(parseTabParam(paramTab));
    }
  }, [searchParams]);

  function setTab(next: MeTab) {
    setTabState(next);
    setSearchParams(next === "reports" ? {} : { tab: next }, { replace: true });
  }

  const [nameInput, setNameInput] = useState(user.name);
  const [savingName, setSavingName] = useState(false);

  const [passwordOpen, setPasswordOpen] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);
  const [sendingReset, setSendingReset] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    setNameInput(user.name);
  }, [user.name]);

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
    tab === "reports"
      ? myReports
      : tab === "claims"
        ? claimThreads
        : savedReports;

  const tabs = [
    {
      id: "reports" as const,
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

  const trimmedName = nameInput.trim();
  const nameChanged =
    !user.isGuest && trimmedName.length > 0 && trimmedName !== user.name;

  async function handleSaveName(e: React.FormEvent) {
    e.preventDefault();
    if (!nameChanged || savingName) return;
    setSavingName(true);
    try {
      await updateProfileName(trimmedName);
      showToast("Display name updated", "success");
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Could not update display name.",
        "error",
      );
    } finally {
      setSavingName(false);
    }
  }

  async function handleSavePassword(e: React.FormEvent) {
    e.preventDefault();
    if (newPassword.length < 6) {
      showToast("Password must be at least 6 characters.", "error");
      return;
    }
    if (newPassword !== confirmPassword) {
      showToast("Passwords do not match.", "error");
      return;
    }
    setSavingPassword(true);
    try {
      await updatePassword(newPassword);
      setNewPassword("");
      setConfirmPassword("");
      setPasswordOpen(false);
      showToast("Password updated", "success");
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Could not update password.",
        "error",
      );
    } finally {
      setSavingPassword(false);
    }
  }

  async function handleSendPasswordReset() {
    if (!user.email || sendingReset) return;
    setSendingReset(true);
    try {
      await sendPasswordReset(user.email);
      showToast(`Reset link sent to ${user.email}`, "success");
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Could not send reset email.",
        "error",
      );
    } finally {
      setSendingReset(false);
    }
  }

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOut();
      setSettingsOpen(false);
      showToast("Signed out of your account", "info");
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Could not sign out.",
        "error",
      );
    } finally {
      setSigningOut(false);
    }
  }

  function handleToggleAlerts() {
    const nextOn = !user.matchAlerts;
    toggleMatchAlerts();
    showToast(
      nextOn ? "Auto-match alerts turned on" : "Auto-match alerts turned off",
      "info",
    );
  }

  function handleToggleDark() {
    const nextDark = !darkMode;
    toggleDarkMode();
    showToast(
      nextDark ? "Dark appearance enabled" : "Light appearance enabled",
      "info",
    );
  }

  const EmptyIcon =
    tab === "reports" ? Briefcase : tab === "claims" ? MessageSquare : Bookmark;

  return (
    <div className="min-h-full bg-white dark:bg-[#0E1111]">
      <div className="mx-auto max-w-7xl space-y-5 px-4 py-5 sm:space-y-6 sm:px-6 lg:py-8">
        {/* Personal Profile & Account Overview */}
        <section className="overflow-hidden rounded-2xl border border-[#E4E1D8] bg-white dark:border-[#272F2F] dark:bg-[#151A1A]">
          <div className="relative flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-6 sm:pr-18">
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Account settings"
              title="Account & Settings"
              className="absolute right-3.5 top-3.5 inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#E4E1D8] bg-white text-[#52525B] transition hover:border-[#0F766E]/40 hover:bg-[#F8F7F4] hover:text-[#0F766E] active:scale-95 sm:right-5 sm:top-1/2 sm:-translate-y-1/2 dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-zinc-300 dark:hover:border-teal-700 dark:hover:bg-[#1D2424] dark:hover:text-teal-400"
            >
              <Settings className="h-4 w-4" />
            </button>

            <div className="flex items-start gap-3.5 pr-11 sm:items-center sm:pr-0">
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
                  {user.isGuest ? "Guest Account" : user.name}
                </h1>
                {user.isGuest ? (
                  <p className="mt-0.5 text-xs leading-relaxed text-[#52525B] sm:text-sm dark:text-zinc-400">
                    Sign in to manage your profile, sync alerts across devices,
                    and track your lost &amp; found cases.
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
                <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:items-center">
                  <button
                    type="button"
                    onClick={() => openAuthModal("signin")}
                    className="inline-flex h-10 items-center justify-center whitespace-nowrap rounded-xl border border-[#E4E1D8] bg-white px-4 text-xs font-semibold text-[#18181B] transition hover:bg-[#F8F7F4] sm:text-sm dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-zinc-100 dark:hover:bg-[#1D2424]"
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => openAuthModal("signup")}
                    className="inline-flex h-10 items-center justify-center whitespace-nowrap rounded-xl bg-[#0F766E] px-4 text-xs font-semibold text-white transition hover:bg-[#0D5E57] sm:text-sm dark:bg-teal-600 dark:hover:bg-teal-500"
                  >
                    Create Account
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={signingOut}
                  onClick={() => void handleSignOut()}
                  className="inline-flex h-10 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-[#E4E1D8] bg-white px-3.5 text-xs font-semibold text-[#52525B] transition hover:border-[#C2410C]/40 hover:bg-[#FFF1EB] hover:text-[#C2410C] disabled:opacity-50 sm:w-auto dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-zinc-300 dark:hover:border-orange-900/60 dark:hover:bg-[#2E160B] dark:hover:text-orange-300"
                >
                  {signingOut ? (
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                  ) : (
                    <LogOut className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span>Sign out</span>
                </button>
              )}
            </div>
          </div>

          {/* Interactive 3-part summary bar */}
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

        {/* Segmented Tabs (Reports / Claims / Saved) & Action Controls */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div
            role="tablist"
            aria-label="Personal activity views"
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
              {tab === "reports"
                ? "No posted reports yet"
                : tab === "claims"
                  ? "No active claims or conversations"
                  : "No saved items yet"}
            </h2>
            <p className="mx-auto mt-1.5 max-w-sm text-xs leading-relaxed text-[#52525B] sm:text-sm dark:text-zinc-400">
              {tab === "reports"
                ? "Post a lost or found item to track AI matches, comments, and handovers in one place."
                : tab === "claims"
                  ? "When you send a message or submit an ownership check on an item, it will appear here."
                  : "Save listings on Discover to keep an eye on potential matches."}
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              {tab === "reports" && (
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

      {/* Account & Settings Modal */}
      <ModalFrame
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        ariaLabel="Account and settings"
        maxWidthClassName="max-w-lg"
      >
        <div className="flex items-center justify-between border-b border-[#ECE9E1] px-5 py-4 dark:border-[#232B2B]">
          <div>
            <h2 className="text-base font-bold text-[#18181B] dark:text-white">
              Account &amp; Settings
            </h2>
            <p className="text-xs text-[#71717A] dark:text-zinc-400">
              Profile controls, alerts, appearance, and saved data
            </p>
          </div>
          <button
            type="button"
            aria-label="Close settings"
            onClick={() => setSettingsOpen(false)}
            className="rounded-lg p-1.5 text-[#71717A] transition hover:bg-[#F8F7F4] hover:text-[#18181B] dark:hover:bg-[#1D2424] dark:hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="max-h-[calc(92vh-4.5rem)] divide-y divide-[#ECE9E1] overflow-y-auto dark:divide-[#232B2B]">
          {/* Profile Name & Identity */}
          <div className="px-5 py-4">
            {user.isGuest ? (
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-[#18181B] dark:text-white">
                    Guest session
                  </p>
                  <p className="mt-0.5 text-xs text-[#52525B] dark:text-zinc-400">
                    Sign in to set a display name and sync across devices.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSettingsOpen(false);
                    openAuthModal("signin");
                  }}
                  className="inline-flex h-9 shrink-0 items-center justify-center rounded-xl bg-[#0F766E] px-3.5 text-xs font-semibold text-white transition hover:bg-[#0D5E57] dark:bg-teal-600 dark:hover:bg-teal-500"
                >
                  Sign In
                </button>
              </div>
            ) : (
              <div className="space-y-3.5">
                <form onSubmit={handleSaveName} className="space-y-2">
                  <label
                    htmlFor="me-display-name"
                    className="block text-xs font-semibold text-[#18181B] dark:text-zinc-200"
                  >
                    Display name
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="me-display-name"
                      type="text"
                      value={nameInput}
                      onChange={(e) => setNameInput(e.target.value)}
                      maxLength={60}
                      placeholder="Your name"
                      className="h-10 flex-1 rounded-xl border border-[#E4E1D8] bg-[#F8F7F4] px-3 text-sm text-[#18181B] outline-none transition focus:border-[#0F766E] focus:bg-white dark:border-[#272F2F] dark:bg-[#0E1111] dark:text-white dark:focus:border-teal-500"
                    />
                    <button
                      type="submit"
                      disabled={!nameChanged || savingName}
                      className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#0F766E] px-3.5 text-xs font-semibold text-white transition hover:bg-[#0D5E57] disabled:cursor-not-allowed disabled:opacity-45 dark:bg-teal-600 dark:hover:bg-teal-500"
                    >
                      {savingName ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Check className="h-3.5 w-3.5" />
                      )}
                      <span>Save</span>
                    </button>
                  </div>
                </form>

                <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
                  <div>
                    <p className="text-[11px] font-medium text-[#71717A] dark:text-zinc-400">
                      Email
                    </p>
                    <p className="mt-0.5 truncate text-xs font-medium text-[#18181B] dark:text-zinc-100">
                      {user.email}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] font-medium text-[#71717A] dark:text-zinc-400">
                      Member ID
                    </p>
                    <p className="mt-0.5 font-mono text-xs font-medium text-[#18181B] dark:text-zinc-100">
                      {user.memberCode}
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Preferences */}
          <div className="space-y-4 px-5 py-4">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#E6F4F1] text-[#0F766E] dark:bg-[#0B2E2B] dark:text-teal-400">
                  <Bell className="h-4 w-4" />
                </span>
                <div>
                  <p className="text-sm font-semibold text-[#18181B] dark:text-white">
                    Auto-match alerts
                  </p>
                  <p className="text-xs text-[#71717A] dark:text-zinc-400">
                    Notify me when new posts resemble my active items.
                  </p>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={user.matchAlerts}
                aria-label="Toggle auto-match alerts"
                onClick={handleToggleAlerts}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] ${
                  user.matchAlerts
                    ? "bg-[#0F766E] dark:bg-teal-500"
                    : "bg-[#D4D0C5] dark:bg-[#2F3838]"
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform ${
                    user.matchAlerts ? "translate-x-5" : "translate-x-0.5"
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#F5F4F0] text-[#52525B] dark:bg-[#1D2424] dark:text-amber-400">
                  {darkMode ? (
                    <Moon className="h-4 w-4" />
                  ) : (
                    <Sun className="h-4 w-4" />
                  )}
                </span>
                <div>
                  <p className="text-sm font-semibold text-[#18181B] dark:text-white">
                    Dark appearance
                  </p>
                  <p className="text-xs text-[#71717A] dark:text-zinc-400">
                    {darkMode ? "Dark theme is active." : "Light theme is active."}
                  </p>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={darkMode}
                aria-label="Toggle dark appearance"
                onClick={handleToggleDark}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] ${
                  darkMode
                    ? "bg-[#0F766E] dark:bg-teal-500"
                    : "bg-[#D4D0C5] dark:bg-[#2F3838]"
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform ${
                    darkMode ? "translate-x-5" : "translate-x-0.5"
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between gap-4 border-t border-[#E4E1D8]/70 pt-3.5 dark:border-[#272F2F]">
              <div>
                <p className="text-sm font-semibold text-[#18181B] dark:text-white">
                  Welcome guide
                </p>
                <p className="text-xs text-[#71717A] dark:text-zinc-400">
                  Replay the 3-step ReFind introduction.
                </p>
              </div>
              <Link
                to="/onboarding"
                onClick={() => setSettingsOpen(false)}
                className="inline-flex h-9 shrink-0 items-center justify-center whitespace-nowrap rounded-xl border border-[#E4E1D8] bg-white px-3 text-xs font-semibold text-[#0F766E] transition hover:bg-[#E6F4F1] dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-teal-400 dark:hover:bg-[#0B2E2B]"
              >
                Replay
              </Link>
            </div>
          </div>

          {/* Password & Security */}
          {!user.isGuest && (
            <div className="px-5 py-4">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-3">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#F5F4F0] text-[#52525B] dark:bg-[#1D2424] dark:text-zinc-300">
                    <Lock className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-[#18181B] dark:text-white">
                      Password
                    </p>
                    <p className="text-xs text-[#71717A] dark:text-zinc-400">
                      Update your sign-in password
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPasswordOpen((v) => !v)}
                    className="inline-flex h-9 items-center justify-center rounded-xl border border-[#E4E1D8] bg-white px-3 text-xs font-semibold text-[#18181B] transition hover:bg-[#F8F7F4] dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-zinc-200 dark:hover:bg-[#1D2424]"
                  >
                    {passwordOpen ? "Cancel" : "Change"}
                  </button>
                  {isSupabaseConfigured && (
                    <button
                      type="button"
                      disabled={sendingReset}
                      onClick={() => void handleSendPasswordReset()}
                      className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-[#E4E1D8] bg-white px-3 text-xs font-semibold text-[#52525B] transition hover:bg-[#F8F7F4] disabled:opacity-50 dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-zinc-300 dark:hover:bg-[#1D2424]"
                    >
                      {sendingReset ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Mail className="h-3.5 w-3.5" />
                      )}
                      <span>Reset email</span>
                    </button>
                  )}
                </div>
              </div>

              {passwordOpen && (
                <form
                  onSubmit={handleSavePassword}
                  className="mt-3.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2"
                >
                  <input
                    type="password"
                    autoComplete="new-password"
                    required
                    minLength={6}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="New password (6+ chars)"
                    aria-label="New password"
                    className="h-10 w-full rounded-xl border border-[#E4E1D8] bg-[#F8F7F4] px-3 text-xs text-[#18181B] outline-none focus:border-[#0F766E] focus:bg-white dark:border-[#272F2F] dark:bg-[#0E1111] dark:text-white"
                  />
                  <input
                    type="password"
                    autoComplete="new-password"
                    required
                    minLength={6}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Confirm password"
                    aria-label="Confirm password"
                    className="h-10 w-full rounded-xl border border-[#E4E1D8] bg-[#F8F7F4] px-3 text-xs text-[#18181B] outline-none focus:border-[#0F766E] focus:bg-white dark:border-[#272F2F] dark:bg-[#0E1111] dark:text-white"
                  />
                  <div className="sm:col-span-2 flex justify-end">
                    <button
                      type="submit"
                      disabled={savingPassword}
                      className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-[#0F766E] px-4 text-xs font-semibold text-white transition hover:bg-[#0D5E57] disabled:opacity-50 dark:bg-teal-600 dark:hover:bg-teal-500"
                    >
                      {savingPassword && (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      )}
                      <span>Update Password</span>
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* Location History & Session Actions */}
          <div className="flex items-center justify-between gap-3 px-5 py-4">
            <div className="flex items-center gap-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#F5F4F0] text-[#52525B] dark:bg-[#1D2424] dark:text-zinc-300">
                <MapPin className="h-4 w-4" />
              </span>
              <div>
                <p className="text-sm font-semibold text-[#18181B] dark:text-white">
                  Location stops
                </p>
                <p className="tabular-nums text-xs text-[#71717A] dark:text-zinc-400">
                  {visitedStops.length}{" "}
                  {visitedStops.length === 1
                    ? "saved location stop"
                    : "saved location stops"}
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={visitedStops.length === 0}
              onClick={() => {
                clearVisitedStops();
                showToast("Saved location history cleared", "info");
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#E4E1D8] bg-white px-3 text-xs font-semibold text-[#52525B] transition hover:border-[#C2410C]/40 hover:bg-[#FFF1EB] hover:text-[#C2410C] disabled:cursor-not-allowed disabled:opacity-45 dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-zinc-300 dark:hover:border-orange-900/60 dark:hover:bg-[#2E160B] dark:hover:text-orange-300"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clear</span>
            </button>
          </div>
        </div>
      </ModalFrame>
    </div>
  );
}
