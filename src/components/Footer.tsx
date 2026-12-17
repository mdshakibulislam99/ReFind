import React, { useMemo } from "react";
import { Link, useLocation } from "react-router-dom";
import { ArrowUp, Moon, Plus, Sun } from "lucide-react";
import { useRefind } from "@/context/RefindContext";

export function Footer() {
  const { pathname } = useLocation();
  const {
    user,
    reports,
    darkMode,
    toggleDarkMode,
    openReportModal,
    setAuthModalOpen,
  } = useRefind();

  const { openCount, reunitedCount } = useMemo(() => {
    let open = 0;
    let reunited = 0;
    for (const r of reports) {
      if (r.flagged && !r.isMine) continue;
      if (r.status === "reunited") reunited += 1;
      else open += 1;
    }
    return { openCount: open, reunitedCount: reunited };
  }, [reports]);

  if (pathname === "/match") return null;

  const year = new Date().getFullYear();

  return (
    <footer className="hidden border-t border-[#E4E1D8] bg-[#FBFBF9] text-[#18181B] md:block dark:border-[#272F2F] dark:bg-[#111616] dark:text-zinc-100">
      <div className="mx-auto max-w-7xl px-6 pb-8 pt-12">
        <div className="grid grid-cols-12 gap-8 lg:gap-12">
          {/* Brand & primary report actions */}
          <div className="col-span-5 space-y-5 pr-4">
            <Link
              to="/"
              className="inline-flex items-center gap-2.5 whitespace-nowrap"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#E6F4F1] text-[#0F766E] dark:bg-[#0B2E2B] dark:text-teal-400">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="h-5 w-5"
                  aria-hidden="true"
                >
                  <path d="M12 21s-6.2-5.4-6.2-10.2a6.2 6.2 0 1 1 12.4 0C18.2 15.6 12 21 12 21Z" />
                  <circle cx="12" cy="10.5" r="2.3" />
                </svg>
              </span>
              <span className="text-[19px] font-bold tracking-tight text-[#18181B] dark:text-white">
                ReFind
              </span>
            </Link>

            <p className="max-w-sm text-sm leading-relaxed text-[#52525B] dark:text-zinc-400">
              Community lost &amp; found designed to reunite belongings faster
              through visual photo matching, transit route filters, and private
              ownership checks.
            </p>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => openReportModal("lost")}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#0D5E57] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] dark:bg-teal-600 dark:hover:bg-teal-500"
              >
                <Plus className="h-3.5 w-3.5 shrink-0" />
                <span>Report Lost Item</span>
              </button>
              <button
                type="button"
                onClick={() => openReportModal("found")}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#E4E1D8] bg-white px-4 py-2 text-xs font-semibold text-[#18181B] transition hover:border-[#D4D0C5] hover:bg-[#F8F7F4] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-zinc-200 dark:hover:bg-[#1D2424]"
              >
                <span>Post Found Item</span>
              </button>
            </div>
          </div>

          {/* Navigation column */}
          <div className="col-span-2 space-y-3.5">
            <h2 className="text-sm font-semibold text-[#18181B] dark:text-white">
              Explore
            </h2>
            <nav aria-label="Footer navigation" className="flex flex-col gap-2.5">
              <Link
                to="/"
                className="w-fit text-sm text-[#52525B] transition hover:text-[#0F766E] dark:text-zinc-400 dark:hover:text-teal-400"
              >
                Discover
              </Link>
              <Link
                to="/match"
                className="w-fit text-sm text-[#52525B] transition hover:text-[#0F766E] dark:text-zinc-400 dark:hover:text-teal-400"
              >
                AI Match
              </Link>
              <Link
                to="/map"
                className="w-fit text-sm text-[#52525B] transition hover:text-[#0F766E] dark:text-zinc-400 dark:hover:text-teal-400"
              >
                Map &amp; Routes
              </Link>
              <Link
                to="/messages"
                className="w-fit text-sm text-[#52525B] transition hover:text-[#0F766E] dark:text-zinc-400 dark:hover:text-teal-400"
              >
                Messages
              </Link>
              <Link
                to="/my-cases"
                className="w-fit text-sm text-[#52525B] transition hover:text-[#0F766E] dark:text-zinc-400 dark:hover:text-teal-400"
              >
                My Cases
              </Link>
            </nav>
          </div>

          {/* Account & preferences column */}
          <div className="col-span-2 space-y-3.5">
            <h2 className="text-sm font-semibold text-[#18181B] dark:text-white">
              Account
            </h2>
            <div className="flex flex-col gap-2.5">
              {user.isGuest ? (
                <button
                  type="button"
                  onClick={() => setAuthModalOpen(true)}
                  className="w-fit text-left text-sm text-[#52525B] transition hover:text-[#0F766E] dark:text-zinc-400 dark:hover:text-teal-400"
                >
                  Sign in or register
                </button>
              ) : (
                <Link
                  to="/my-cases"
                  className="w-fit text-sm text-[#52525B] transition hover:text-[#0F766E] dark:text-zinc-400 dark:hover:text-teal-400"
                >
                  Signed in as {user.name}
                </Link>
              )}
              <Link
                to="/messages"
                className="w-fit text-sm text-[#52525B] transition hover:text-[#0F766E] dark:text-zinc-400 dark:hover:text-teal-400"
              >
                Handover inbox
              </Link>
              <button
                type="button"
                onClick={toggleDarkMode}
                className="inline-flex w-fit items-center gap-1.5 text-left text-sm text-[#52525B] transition hover:text-[#0F766E] dark:text-zinc-400 dark:hover:text-teal-400"
              >
                {darkMode ? (
                  <>
                    <Sun className="h-3.5 w-3.5 text-amber-400" />
                    <span>Light appearance</span>
                  </>
                ) : (
                  <>
                    <Moon className="h-3.5 w-3.5" />
                    <span>Dark appearance</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Safe handover guidelines column */}
          <div className="col-span-3 space-y-3.5">
            <h2 className="text-sm font-semibold text-[#18181B] dark:text-white">
              Safe Handovers
            </h2>
            <ul className="space-y-2.5 text-sm leading-relaxed text-[#52525B] dark:text-zinc-400">
              <li>Meet at staffed campus desks or well-lit transit hubs.</li>
              <li>Verify a private detail before sharing your handover code.</li>
              <li>Mark returned items as reunited to keep listings fresh.</li>
            </ul>
          </div>
        </div>

        {/* Quiet bottom utility bar */}
        <div className="mt-10 flex items-center justify-between gap-4 border-t border-[#E4E1D8] pt-6 text-xs text-[#71717A] dark:border-[#272F2F] dark:text-zinc-400">
          <div className="flex items-center gap-2.5">
            <span>&copy; {year} ReFind</span>
            <span aria-hidden="true">&middot;</span>
            <span>Community Lost &amp; Found Registry</span>
          </div>

          <div className="flex items-center gap-6">
            <div className="flex items-center gap-2 tabular-nums">
              <span>{openCount} active listings</span>
              <span aria-hidden="true">&middot;</span>
              <span>{reunitedCount} reunited</span>
            </div>

            <button
              type="button"
              onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
              className="inline-flex items-center gap-1 whitespace-nowrap font-medium text-[#52525B] transition hover:text-[#0F766E] dark:text-zinc-300 dark:hover:text-teal-400"
            >
              <span>Back to top</span>
              <ArrowUp className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </footer>
  );
}
