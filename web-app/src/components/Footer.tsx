"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

export function Footer() {
  const pathname = usePathname();
  if (pathname === "/match") return null;

  return (
    <footer className="border-t border-zinc-200 bg-white dark:border-[#272F2F] dark:bg-[#0E1111]">
      <div className="mx-auto flex max-w-7xl flex-col justify-between gap-6 px-4 py-8 sm:flex-row sm:items-center sm:px-6">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[#0F766E] text-white">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-3.5 w-3.5"
                aria-hidden="true"
              >
                <path d="M12 21s-6-5.2-6-10a6 6 0 1 1 12 0c0 4.8-6 10-6 10Z" />
                <circle cx="12" cy="11" r="2.2" />
              </svg>
            </span>
            <span className="text-sm font-bold tracking-tight text-[#18181B] dark:text-zinc-100">
              ReFind
            </span>
          </div>
          <p className="text-xs text-[#71717A] dark:text-zinc-400">
            Community lost &amp; found powered by AI visual matching and private
            ownership checks.
          </p>
        </div>

        <nav
          aria-label="Footer navigation"
          className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs font-medium text-[#52525B] dark:text-zinc-400"
        >
          <Link
            href="/"
            className="transition hover:text-[#0F766E] dark:hover:text-teal-400"
          >
            Discover
          </Link>
          <Link
            href="/match"
            className="transition hover:text-[#0F766E] dark:hover:text-teal-400"
          >
            AI Match
          </Link>
          <Link
            href="/map"
            className="transition hover:text-[#0F766E] dark:hover:text-teal-400"
          >
            Map &amp; Routes
          </Link>
          <Link
            href="/my-cases"
            className="transition hover:text-[#0F766E] dark:hover:text-teal-400"
          >
            My Cases
          </Link>
        </nav>
      </div>
    </footer>
  );
}
