import React from "react";
import { User } from "lucide-react";
import type { ItemReport, ReportClaim } from "@/types/refind";

export interface CounterpartInfo {
  id: string;
  name: string;
  role: string;
}

const AVATAR_PALETTES = [
  "bg-[#0F766E] text-white dark:bg-[#0D9488] dark:text-white",
  "bg-[#1E3A5F] text-white dark:bg-[#2E5B88] dark:text-white",
  "bg-[#9A3412] text-white dark:bg-[#C2410C] dark:text-white",
  "bg-[#3F6212] text-white dark:bg-[#4D7C0F] dark:text-white",
  "bg-[#6B21A8] text-white dark:bg-[#7E22CE] dark:text-white",
  "bg-[#334155] text-white dark:bg-[#475569] dark:text-white",
];

function hashSeed(seed: string): number {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return hash;
}

export function getUserInitials(name: string): string {
  const cleaned = name.trim();
  if (!cleaned || cleaned === "?" || cleaned === "Unknown") return "";
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 1).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function resolveCounterpart(
  report: ItemReport,
  claim: ReportClaim | null,
  currentUserId: string,
): CounterpartInfo {
  const messages = claim ? (claim.messages ?? []) : (report.messages ?? []);
  const otherMsg = [...messages]
    .reverse()
    .find(
      (m) =>
        m.senderId !== currentUserId &&
        Boolean(m.senderName && m.senderName.trim()),
    );

  const isReporter = report.isMine || report.reporterId === currentUserId;

  if (claim) {
    if (isReporter) {
      return {
        id: claim.claimantId || otherMsg?.senderId || `${report.id}-claimant`,
        name:
          claim.claimantName?.trim() ||
          otherMsg?.senderName?.trim() ||
          "Member",
        role: "Claimant",
      };
    }
    return {
      id: report.reporterId || otherMsg?.senderId || `${report.id}-reporter`,
      name:
        report.reporterName?.trim() ||
        otherMsg?.senderName?.trim() ||
        (report.type === "found" ? "Finder" : "Owner"),
      role: report.type === "found" ? "Finder" : "Owner",
    };
  }

  if (isReporter) {
    const inferredRole =
      otherMsg?.senderRole === "owner"
        ? "Owner"
        : otherMsg?.senderRole === "finder"
          ? "Finder"
          : "Member";
    return {
      id: otherMsg?.senderId || `${report.id}-member`,
      name: otherMsg?.senderName?.trim() || "Member",
      role: inferredRole,
    };
  }

  return {
    id: report.reporterId || otherMsg?.senderId || `${report.id}-reporter`,
    name:
      report.reporterName?.trim() ||
      otherMsg?.senderName?.trim() ||
      (report.type === "found" ? "Finder" : "Owner"),
    role: report.type === "found" ? "Finder" : "Owner",
  };
}

interface UserAvatarProps {
  name: string;
  seed?: string;
  size?: "xs" | "sm" | "md" | "lg";
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<UserAvatarProps["size"]>, string> = {
  xs: "h-7 w-7 text-[10px]",
  sm: "h-9 w-9 text-xs",
  md: "h-10 w-10 text-sm",
  lg: "h-12 w-12 text-[15px]",
};

const ICON_CLASSES: Record<NonNullable<UserAvatarProps["size"]>, string> = {
  xs: "h-3.5 w-3.5",
  sm: "h-4 w-4",
  md: "h-5 w-5",
  lg: "h-5 w-5",
};

export function UserAvatar({
  name,
  seed,
  size = "md",
  className = "",
}: UserAvatarProps) {
  const initials = getUserInitials(name);
  const paletteClass =
    AVATAR_PALETTES[hashSeed(seed || name || "user") % AVATAR_PALETTES.length];

  return (
    <div
      aria-label={name || "User profile"}
      className={`flex shrink-0 items-center justify-center rounded-full font-bold select-none ${SIZE_CLASSES[size]} ${paletteClass} ${className}`}
    >
      {initials || <User className={ICON_CLASSES[size]} />}
    </div>
  );
}
