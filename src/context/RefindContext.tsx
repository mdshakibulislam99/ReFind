import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { DEMO_FALLBACK_REPORTS } from "@/lib/demo-data";
import {
  getLocationPermissionState,
  getRememberedMapLocation,
  requestBrowserGeolocation,
  reverseGeocodeNominatim,
  saveCachedUserLocation,
  saveRememberedMapLocation,
  wgs84ToGcj02,
  type RememberedLocation,
} from "@/lib/geo";
import { rankCandidates } from "@/lib/matching";
import { deletePrivateMatchDoc } from "@/lib/privacyBlur";
import {
  browsePublicReportsPage,
  deleteCloudReport,
  getSupabaseClient,
  isSupabaseConfigured,
  loadAccountWorkspace,
  profileFromSupabaseUser,
  saveAndIndexCloudReport,
  syncAccountStateToCloud,
  syncClaimMutation,
} from "@/lib/supabase";
import {
  chatSocket,
  fetchAllChatThreads,
  fetchMyServerClaims,
  postChatMessage,
  postServerClaimMessage,
  submitServerClaim,
  updateServerClaimStatus,
  type ChatParticipant,
} from "@/lib/chatClient";
import type {
  AccountStatePayload,
  AutoMatchAlert,
  ClaimStatus,
  HandoverMessage,
  ItemReport,
  ReportClaim,
  UserProfile,
  VisitedRouteStop,
} from "@/types/refind";

const LOCAL_STORAGE_KEY = "refind_web_state_v1";
const LOCAL_ACCOUNTS_KEY = "refind_local_accounts_v1";
const GUEST_CLIENT_ID_KEY = "refind_guest_client_id_v1";

interface LocalAccountRecord {
  id: string;
  name: string;
  email: string;
  salt?: string;
  passwordHash?: string;
  password?: string;
  memberCode: string;
}

async function hashLocalPassword(
  password: string,
  salt: string,
): Promise<string> {
  if (typeof window !== "undefined" && window.crypto?.subtle) {
    const encoded = new TextEncoder().encode(`${salt}:${password}`);
    const digest = await window.crypto.subtle.digest("SHA-256", encoded);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  return `${salt}:${password}`;
}

function createRandomSalt(): string {
  if (typeof window !== "undefined" && window.crypto?.getRandomValues) {
    const bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);
    return Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  return Math.random().toString(36).slice(2);
}

function formatSupabaseAuthError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes("invalid login credentials")) {
    return "Incorrect email or password.";
  }
  if (lower.includes("email not confirmed")) {
    return "Please confirm your email address before signing in.";
  }
  if (lower.includes("user already registered")) {
    return "An account with this email already exists. Please sign in or reset your password.";
  }
  if (lower.includes("password should be at least")) {
    return "Password must be at least 6 characters.";
  }
  if (lower.includes("rate limit") || lower.includes("too many requests")) {
    return "Too many attempts. Please wait a moment and try again.";
  }
  return message;
}

function createGuestUser(): UserProfile {
  if (typeof window === "undefined") {
    return {
      id: "guest",
      name: "Guest",
      memberCode: "GUEST",
      email: "",
      isGuest: true,
      matchAlerts: false,
    };
  }
  try {
    let clientId = window.localStorage.getItem(GUEST_CLIENT_ID_KEY);
    if (!clientId) {
      const code = Math.random().toString(36).slice(2, 6).toUpperCase();
      clientId = `guest-${code}`;
      window.localStorage.setItem(GUEST_CLIENT_ID_KEY, clientId);
    }
    const suffix = clientId.replace(/^guest-/i, "").toUpperCase() || "0001";
    return {
      id: clientId,
      name: "Guest",
      memberCode: `GUEST-${suffix}`,
      email: "",
      isGuest: true,
      matchAlerts: false,
    };
  } catch {
    return {
      id: "guest",
      name: "Guest",
      memberCode: "GUEST",
      email: "",
      isGuest: true,
      matchAlerts: false,
    };
  }
}

const GUEST_USER: UserProfile = createGuestUser();

function mergeMessages(
  existing: HandoverMessage[],
  incoming: HandoverMessage[],
): HandoverMessage[] {
  if (incoming.length === 0) return existing;
  const map = new Map<string, HandoverMessage>();
  for (const m of existing) {
    map.set(m.id, m);
  }
  for (const m of incoming) {
    map.set(m.id, m);
  }
  return Array.from(map.values()).sort((a, b) =>
    a.timestamp.localeCompare(b.timestamp),
  );
}

function applyServerThreads(
  list: ItemReport[],
  threads: Record<string, HandoverMessage[]>,
): ItemReport[] {
  if (!threads || Object.keys(threads).length === 0) return list;
  return list.map((report) => {
    const serverMsgs = threads[report.id];
    if (!serverMsgs || serverMsgs.length === 0) return report;
    return {
      ...report,
      messages: mergeMessages(report.messages, serverMsgs),
    };
  });
}

function sortClaims(claims: ReportClaim[]): ReportClaim[] {
  const rank = (s: ReportClaim["status"]) =>
    s === "approved" ? 0 : s === "pending" ? 1 : s === "resolved" ? 2 : 3;
  return [...claims].sort((a, b) => {
    const d = rank(a.status) - rank(b.status);
    if (d !== 0) return d;
    return b.updatedAt.localeCompare(a.updatedAt);
  });
}

function applyClaimStateToReport(
  report: ItemReport,
  nextClaims: ReportClaim[],
): ItemReport {
  const sorted = sortClaims(nextClaims);
  if (report.isMine) {
    const approved = sorted.find((c) => c.status === "approved");
    const pending = sorted.find((c) => c.status === "pending");
    const summaryStatus: ClaimStatus = approved
      ? "approved"
      : pending
        ? "pending"
        : (sorted[0]?.status ?? "none");
    return {
      ...report,
      claims: sorted,
      claimStatus: summaryStatus,
      handoverCode: approved?.handoverCode ?? null,
    };
  }
  const myClaim = sorted[0];
  return {
    ...report,
    claims: sorted,
    claimStatus: myClaim?.status ?? "none",
    verifiedByCurrentUser: myClaim?.verifiedByClaimant === true,
    handoverCode: myClaim?.handoverCode ?? null,
    messages: myClaim ? mergeMessages(report.messages, myClaim.messages) : report.messages,
  };
}

function applyServerClaims(
  list: ItemReport[],
  claims: ReportClaim[],
): ItemReport[] {
  if (!claims || claims.length === 0) return list;
  const byReport = new Map<string, ReportClaim[]>();
  for (const c of claims) {
    const arr = byReport.get(c.reportId) ?? [];
    arr.push(c);
    byReport.set(c.reportId, arr);
  }
  return list.map((r) => {
    const matching = byReport.get(r.id);
    if (!matching || matching.length === 0) return r;
    const existingById = new Map((r.claims ?? []).map((c) => [c.id, c]));
    for (const c of matching) {
      existingById.set(c.id, c);
    }
    return applyClaimStateToReport(r, Array.from(existingById.values()));
  });
}

async function blobToBase64(blob: Blob): Promise<{
  base64: string;
  mimeType: string;
}> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      const comma = result.indexOf(",");
      resolve({
        base64: comma >= 0 ? result.slice(comma + 1) : result,
        mimeType: blob.type || "image/jpeg",
      });
    };
    reader.onerror = () => reject(new Error("Could not read image file."));
    reader.readAsDataURL(blob);
  });
}

interface RefindContextValue {
  user: UserProfile;
  reports: ItemReport[];
  savedIds: string[];
  visitedStops: VisitedRouteStop[];
  alerts: AutoMatchAlert[];
  darkMode: boolean;
  loading: boolean;
  loadingMore: boolean;
  hasMoreReports: boolean;
  usingDemoFallback: boolean;
  cloudError: string | null;
  pendingRecoveryModal: boolean;
  authModalOpen: boolean;
  authModalMode: "signin" | "signup" | "forgot";
  authRedirectError: string | null;
  reportModalOpen: boolean;
  reportModalInitialType: "lost" | "found";
  editingReport: ItemReport | null;
  unreadNotificationsCount: number;
  unreadMessagesCount: number;
  unreadByReport: Record<string, number>;
  roomPresence: Record<string, ChatParticipant[]>;
  userLocation: RememberedLocation | null;
  locationStatus: "idle" | "locating" | "ready" | "denied" | "unavailable";
  locationPermission: "granted" | "prompt" | "denied" | "unknown";
  refreshUserLocation: (options?: {
    interactive?: boolean;
  }) => Promise<RememberedLocation | null>;
  rememberUserLocation: (
    loc: { lat: number; lng: number; label?: string },
    source?: "gps" | "picked",
  ) => RememberedLocation;
  setAuthModalOpen: (open: boolean) => void;
  openAuthModal: (mode?: "signin" | "signup" | "forgot") => void;
  clearAuthRedirectError: () => void;
  setPendingRecoveryModal: (open: boolean) => void;
  openReportModal: (
    type?: "lost" | "found",
    editing?: ItemReport | null,
  ) => void;
  closeReportModal: () => void;
  toggleDarkMode: () => void;
  toggleMatchAlerts: () => void;
  toggleSaved: (reportId: string) => void;
  isSaved: (reportId: string) => boolean;
  refreshData: () => Promise<void>;
  loadMoreReports: () => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (
    name: string,
    email: string,
    password: string,
  ) => Promise<{ needsEmailConfirmation: boolean }>;
  resendConfirmationEmail: (email: string) => Promise<void>;
  signOut: () => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  resetLocalPassword: (email: string, newPassword: string) => Promise<void>;
  updatePassword: (password: string) => Promise<void>;
  updateProfileName: (name: string) => Promise<void>;
  createOrUpdateReport: (
    report: ItemReport,
    photoBlobs: Map<number, Blob>,
  ) => Promise<ItemReport>;
  deleteReport: (reportId: string) => Promise<void>;
  resolveReport: (reportId: string, note: string) => Promise<void>;
  submitVerificationAnswer: (
    reportId: string,
    answer: string,
    proofPhotoBlob?: Blob | null,
  ) => Promise<void>;
  sendHandoverMessage: (
    reportId: string,
    text: string,
    suggestedMeetup?: string | null,
    claimId?: string,
    proofPhotoBlob?: Blob | null,
  ) => Promise<void>;
  approveClaim: (reportId: string, claimId?: string) => Promise<string | null>;
  rejectClaim: (reportId: string, claimId?: string) => Promise<void>;
  resolveClaim: (
    reportId: string,
    note: string,
    claimId?: string,
    handoverPhotoBlob?: Blob | null,
  ) => Promise<void>;
  joinChatRoom: (reportId: string) => void;
  leaveChatRoom: (reportId: string) => void;
  markThreadRead: (reportId: string) => void;
  addVisitedStop: (stop: Omit<VisitedRouteStop, "id">) => VisitedRouteStop;
  removeVisitedStop: (stopId: string) => void;
  clearVisitedStops: (dayKey?: string) => void;
  stopsForDay: (dayKey: string) => VisitedRouteStop[];
  markAlertRead: (alertId: string) => void;
  markAllAlertsRead: () => void;
}

const RefindContext = createContext<RefindContextValue | null>(null);

export function formatDayKey(isoOrDate: string | Date): string {
  const d = typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) return new Date().toISOString().slice(0, 10);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function readLocalAccounts(): LocalAccountRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_ACCOUNTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as LocalAccountRecord[]) : [];
  } catch {
    return [];
  }
}

function writeLocalAccounts(accounts: LocalAccountRecord[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LOCAL_ACCOUNTS_KEY, JSON.stringify(accounts));
  } catch {
    // ignore storage quota errors
  }
}

export function RefindProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile>(GUEST_USER);
  const [reports, setReports] = useState<ItemReport[]>([]);
  const [savedIds, setSavedIds] = useState<string[]>([]);
  const [visitedStops, setVisitedStops] = useState<VisitedRouteStop[]>([]);
  const [alerts, setAlerts] = useState<AutoMatchAlert[]>([]);
  const [darkMode, setDarkMode] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [publicCursor, setPublicCursor] = useState<string | null>(null);
  const [usingDemoFallback, setUsingDemoFallback] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<
    "signin" | "signup" | "forgot"
  >("signin");
  const [authRedirectError, setAuthRedirectError] = useState<string | null>(
    null,
  );
  const [pendingRecoveryModal, setPendingRecoveryModal] = useState(false);
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [reportModalInitialType, setReportModalInitialType] = useState<
    "lost" | "found"
  >("lost");
  const [editingReport, setEditingReport] = useState<ItemReport | null>(null);
  const [unreadByReport, setUnreadByReport] = useState<Record<string, number>>(
    {},
  );
  const [roomPresence, setRoomPresence] = useState<
    Record<string, ChatParticipant[]>
  >({});
  const [userLocation, setUserLocation] = useState<RememberedLocation | null>(
    () => getRememberedMapLocation(),
  );
  const [locationStatus, setLocationStatus] = useState<
    "idle" | "locating" | "ready" | "denied" | "unavailable"
  >(() => (getRememberedMapLocation() ? "ready" : "idle"));
  const [locationPermission, setLocationPermission] = useState<
    "granted" | "prompt" | "denied" | "unknown"
  >("unknown");

  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeChatReportIdRef = useRef<string | null>(null);
  const userRef = useRef<UserProfile>(user);
  const locatingPromiseRef = useRef<Promise<RememberedLocation | null> | null>(
    null,
  );

  useEffect(() => {
    userRef.current = user;
    chatSocket.registerUser(
      user.id,
      user.isGuest ? `Member ${user.memberCode.slice(-4)}` : user.name,
    );
  }, [user]);

  const rememberUserLocation = useCallback(
    (
      loc: { lat: number; lng: number; label?: string },
      source: "gps" | "picked" = "picked",
    ): RememberedLocation => {
      const saved = saveRememberedMapLocation(
        loc.lat,
        loc.lng,
        loc.label,
        source,
      );
      setUserLocation(saved);
      setLocationStatus("ready");
      return saved;
    },
    [],
  );

  const refreshUserLocation = useCallback(
    async (options?: {
      interactive?: boolean;
    }): Promise<RememberedLocation | null> => {
      if (locatingPromiseRef.current) {
        return locatingPromiseRef.current;
      }

      const task = (async (): Promise<RememberedLocation | null> => {
        const perm = await getLocationPermissionState();
        setLocationPermission(perm);

        if (perm === "denied" && !options?.interactive) {
          if (!getRememberedMapLocation()) {
            setLocationStatus("denied");
          }
          return null;
        }

        if (
          typeof navigator === "undefined" ||
          !navigator.geolocation
        ) {
          if (!getRememberedMapLocation()) {
            setLocationStatus("unavailable");
          }
          return null;
        }

        setLocationStatus((prev) => (prev === "ready" ? "ready" : "locating"));
        try {
          const wgs = await requestBrowserGeolocation({
            highAccuracy: true,
            timeout: options?.interactive ? 12000 : 8000,
            maximumAge: options?.interactive ? 0 : 180000,
          });
          setLocationPermission("granted");
          const mapPt = wgs84ToGcj02(wgs.lat, wgs.lng);
          const initialLabel =
            getRememberedMapLocation()?.label &&
            getRememberedMapLocation()?.source === "gps"
              ? getRememberedMapLocation()!.label
              : "My current location";
          const immediate: RememberedLocation = {
            lat: mapPt.lat,
            lng: mapPt.lng,
            label: initialLabel,
            source: "gps",
          };
          saveCachedUserLocation(wgs.lat, wgs.lng, initialLabel, "gps");
          setUserLocation(immediate);
          setLocationStatus("ready");

          void reverseGeocodeNominatim(wgs.lat, wgs.lng)
            .then((resolvedLabel) => {
              if (!resolvedLabel) return;
              saveCachedUserLocation(wgs.lat, wgs.lng, resolvedLabel, "gps");
              setUserLocation((cur) =>
                cur &&
                Math.abs(cur.lat - mapPt.lat) < 0.0002 &&
                Math.abs(cur.lng - mapPt.lng) < 0.0002
                  ? { ...cur, label: resolvedLabel }
                  : cur,
              );
            })
            .catch(() => {});

          return immediate;
        } catch {
          const postPerm = await getLocationPermissionState();
          setLocationPermission(postPerm);
          const cached = getRememberedMapLocation();
          if (cached) {
            setUserLocation(cached);
            setLocationStatus("ready");
            return cached;
          }
          setLocationStatus(postPerm === "denied" ? "denied" : "unavailable");
          return null;
        }
      })().finally(() => {
        locatingPromiseRef.current = null;
      });

      locatingPromiseRef.current = task;
      return task;
    },
    [],
  );

  // Auto-detect user location on app open & keep synced if browser permission changes
  useEffect(() => {
    void refreshUserLocation({ interactive: false });

    const onUpdated = () => {
      const remembered = getRememberedMapLocation();
      if (remembered) {
        setUserLocation(remembered);
        setLocationStatus("ready");
      }
    };
    window.addEventListener("refind:location-updated", onUpdated);

    let permObj: PermissionStatus | null = null;
    const onPermChange = () => {
      if (!permObj) return;
      if (
        permObj.state === "granted" ||
        permObj.state === "prompt" ||
        permObj.state === "denied"
      ) {
        setLocationPermission(permObj.state);
      }
      if (permObj.state === "granted") {
        void refreshUserLocation({ interactive: false });
      }
    };

    if (typeof navigator !== "undefined" && navigator.permissions?.query) {
      void navigator.permissions
        .query({ name: "geolocation" })
        .then((status) => {
          permObj = status;
          if (
            status.state === "granted" ||
            status.state === "prompt" ||
            status.state === "denied"
          ) {
            setLocationPermission(status.state);
          }
          status.addEventListener?.("change", onPermChange);
        })
        .catch(() => {});
    }

    return () => {
      window.removeEventListener("refind:location-updated", onUpdated);
      permObj?.removeEventListener?.("change", onPermChange);
    };
  }, [refreshUserLocation]);

  useEffect(() => {
    if (typeof document === "undefined") return;
    document.documentElement.classList.toggle("dark", darkMode);
  }, [darkMode]);

  const persistLocal = useCallback(
    (
      nextSaved: string[],
      nextStops: VisitedRouteStop[],
      nextAlerts: AutoMatchAlert[],
      nextDark: boolean,
      nextMatchAlerts: boolean,
      nextReports?: ItemReport[],
      nextLocalUser?: UserProfile | null,
    ) => {
      if (typeof window === "undefined") return;
      try {
        const existingRaw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
        const existing = existingRaw
          ? (JSON.parse(existingRaw) as Record<string, unknown>)
          : {};
        window.localStorage.setItem(
          LOCAL_STORAGE_KEY,
          JSON.stringify({
            ...existing,
            savedReportIds: nextSaved,
            visitedStops: nextStops,
            autoMatchAlerts: nextAlerts,
            darkMode: nextDark,
            matchAlerts: nextMatchAlerts,
            ...(!isSupabaseConfigured && nextReports
              ? { localReports: nextReports }
              : {}),
            ...(!isSupabaseConfigured && nextLocalUser !== undefined
              ? { localUser: nextLocalUser }
              : {}),
          }),
        );
      } catch {
        // ignore quota errors
      }
    },
    [],
  );

  const scheduleCloudSync = useCallback(
    (
      nextUser: UserProfile,
      nextSaved: string[],
      nextStops: VisitedRouteStop[],
      nextAlerts: AutoMatchAlert[],
      nextDark: boolean,
    ) => {
      if (nextUser.isGuest || !isSupabaseConfigured) return;
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
      syncTimerRef.current = setTimeout(() => {
        void syncAccountStateToCloud(nextUser.id, {
          savedReportIds: nextSaved,
          visitedStops: nextStops,
          autoMatchAlerts: nextAlerts,
          darkMode: nextDark,
          matchAlerts: nextUser.matchAlerts,
        }).catch(() => {});
      }, 600);
    },
    [],
  );

  const computeAutoMatchAlerts = useCallback(
    (
      allReports: ItemReport[],
      stops: VisitedRouteStop[],
      existing: AutoMatchAlert[],
    ) => {
      const myLost = allReports.filter(
        (r) => r.isMine && r.type === "lost" && r.status === "open" && !r.flagged,
      );
      const next = [...existing];
      const existingKeys = new Set(
        existing.map((a) => `${a.lostReportId}::${a.foundReportId}`),
      );

      for (const lost of myLost) {
        const candidates = rankCandidates(
          {
            reportId: lost.id,
            targetType: "found",
            category: lost.category,
            colorName: lost.colorName,
            brand: lost.brand,
            keywords: `${lost.title} ${lost.description}`,
            lat: lost.lat,
            lng: lost.lng,
            occurredAt: lost.occurredAt,
            visitedStops: stops,
          },
          allReports,
        );
        const top = candidates[0];
        if (!top || top.breakdown.combinedScore < 65) continue;
        const key = `${lost.id}::${top.report.id}`;
        if (existingKeys.has(key)) continue;
        existingKeys.add(key);
        next.unshift({
          id: `alert-${lost.id}-${top.report.id}`,
          lostReportId: lost.id,
          foundReportId: top.report.id,
          title: `Possible match (${top.breakdown.combinedScore}%) for "${lost.title}"`,
          subtitle: `${top.report.title} — ${top.breakdown.summary}`,
          score: top.breakdown.combinedScore,
          createdAt: new Date().toISOString(),
          isRead: false,
        });
      }
      return next.slice(0, 30);
    },
    [],
  );

  const refreshData = useCallback(
    async (showSpinner = true) => {
      if (showSpinner) {
        setLoading(true);
      }
      setCloudError(null);
      let restoredLocalUser: UserProfile | null = null;
      let restoredLocalMatchAlerts: boolean | null = null;
      if (typeof window !== "undefined") {
        try {
          const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
          if (raw) {
            const parsed = JSON.parse(raw) as Partial<AccountStatePayload> & {
              localReports?: ItemReport[];
              localUser?: UserProfile | null;
            };
            if (Array.isArray(parsed.savedReportIds)) {
              setSavedIds(parsed.savedReportIds);
            }
            if (Array.isArray(parsed.visitedStops)) {
              setVisitedStops(parsed.visitedStops);
            }
            if (Array.isArray(parsed.autoMatchAlerts)) {
              setAlerts(parsed.autoMatchAlerts);
            }
            if (typeof parsed.darkMode === "boolean") {
              setDarkMode(parsed.darkMode);
            }
            if (typeof parsed.matchAlerts === "boolean") {
              restoredLocalMatchAlerts = parsed.matchAlerts;
            }
            if (!isSupabaseConfigured && Array.isArray(parsed.localReports)) {
              setReports(parsed.localReports);
            }
            if (!isSupabaseConfigured && parsed.localUser) {
              restoredLocalUser = parsed.localUser;
            }
          }
        } catch {
          // ignore localStorage parse error
        }
      }
      const client = getSupabaseClient();

      const serverThreads = await fetchAllChatThreads().catch(
        () => ({}) as Record<string, HandoverMessage[]>,
      );

      if (!client) {
        const baseUser = restoredLocalUser ?? GUEST_USER;
        const activeUser: UserProfile =
          !restoredLocalUser && typeof restoredLocalMatchAlerts === "boolean"
            ? { ...baseUser, matchAlerts: restoredLocalMatchAlerts }
            : baseUser;
        const serverClaims = await fetchMyServerClaims(activeUser.id).catch(
          () => [] as ReportClaim[],
        );
        setUser(activeUser);
        setReports((prev) => {
          const base = (prev.length > 0 ? prev : DEMO_FALLBACK_REPORTS).map(
            (r) => ({
              ...r,
              isMine: r.reporterId === activeUser.id,
            }),
          );
          return applyServerClaims(
            applyServerThreads(base, serverThreads),
            serverClaims,
          );
        });
        setPublicCursor(null);
        setUsingDemoFallback(true);
        setLoading(false);
        return;
      }

      try {
        const { data: sessionData } = await client.auth.getSession();
        const authUser = sessionData.session?.user ?? null;

        if (authUser && !authUser.is_anonymous) {
          const profile = profileFromSupabaseUser(authUser);
          const workspace = await loadAccountWorkspace(authUser);
          const cloudSaved = Array.isArray(workspace.accountState.savedReportIds)
            ? workspace.accountState.savedReportIds
            : [];
          const cloudStops = Array.isArray(workspace.accountState.visitedStops)
            ? workspace.accountState.visitedStops
            : [];
          const cloudAlerts = Array.isArray(
            workspace.accountState.autoMatchAlerts,
          )
            ? workspace.accountState.autoMatchAlerts
            : [];
          const nextMatchAlerts =
            typeof workspace.accountState.matchAlerts === "boolean"
              ? workspace.accountState.matchAlerts
              : true;
          const nextProfile = { ...profile, matchAlerts: nextMatchAlerts };

          const mergedReports = applyServerThreads(
            workspace.reports.length > 0 ? workspace.reports : [],
            serverThreads,
          );
          const updatedAlerts = nextMatchAlerts
            ? computeAutoMatchAlerts(mergedReports, cloudStops, cloudAlerts)
            : cloudAlerts;

          setUser(nextProfile);
          setReports(mergedReports);
          if (Array.isArray(workspace.accountState.savedReportIds)) {
            setSavedIds(cloudSaved);
          }
          if (Array.isArray(workspace.accountState.visitedStops)) {
            setVisitedStops(cloudStops);
          }
          setAlerts(updatedAlerts);
          if (typeof workspace.accountState.darkMode === "boolean") {
            setDarkMode(workspace.accountState.darkMode);
          }
          setPublicCursor(workspace.nextPublicCursor);
          setUsingDemoFallback(false);
        } else {
          setUser(GUEST_USER);
          const page = await browsePublicReportsPage(null);
          setPublicCursor(page.nextCursor);
          if (page.reports.length > 0) {
            setReports(applyServerThreads(page.reports, serverThreads));
            setUsingDemoFallback(false);
          } else {
            setReports([]);
            setUsingDemoFallback(false);
          }
        }
      } catch (err) {
        setCloudError(
          err instanceof Error
            ? err.message
            : "Could not reach cloud service.",
        );
        setPublicCursor(null);
        setReports((prev) =>
          applyServerThreads(
            prev.length > 0 ? prev : DEMO_FALLBACK_REPORTS,
            serverThreads,
          ),
        );
        setUsingDemoFallback(true);
      } finally {
        setLoading(false);
      }
    },
    [computeAutoMatchAlerts],
  );

  const loadMoreReports = useCallback(async () => {
    if (!publicCursor || loadingMore || !isSupabaseConfigured) return;
    setLoadingMore(true);
    try {
      const [page, serverThreads] = await Promise.all([
        browsePublicReportsPage(publicCursor),
        fetchAllChatThreads().catch(
          () => ({}) as Record<string, HandoverMessage[]>,
        ),
      ]);
      setPublicCursor(page.nextCursor);
      if (page.reports.length > 0) {
        setReports((prev) => {
          const existingIds = new Set(prev.map((r) => r.id));
          const fresh = page.reports.filter((r) => !existingIds.has(r.id));
          if (fresh.length === 0) return prev;
          return [...prev, ...applyServerThreads(fresh, serverThreads)];
        });
      }
    } catch (err) {
      setCloudError(
        err instanceof Error ? err.message : "Could not load more reports.",
      );
    } finally {
      setLoadingMore(false);
    }
  }, [loadingMore, publicCursor]);

  useEffect(() => {
    const unsubscribe = chatSocket.subscribe((event) => {
      if (event.type === "chat:message") {
        let wasNew = false;
        setReports((prev) =>
          prev.map((r) => {
            if (r.id !== event.reportId) return r;
            const alreadyExists = r.messages.some(
              (m) => m.id === event.message.id,
            );
            if (!alreadyExists) wasNew = true;
            return {
              ...r,
              messages: mergeMessages(r.messages, [event.message]),
            };
          }),
        );
        if (
          wasNew &&
          event.message.senderId !== userRef.current.id &&
          activeChatReportIdRef.current !== event.reportId
        ) {
          setUnreadByReport((prev) => ({
            ...prev,
            [event.reportId]: (prev[event.reportId] ?? 0) + 1,
          }));
        }
        return;
      }

      if (event.type === "chat:history") {
        if (event.messages.length === 0) return;
        setReports((prev) =>
          prev.map((r) =>
            r.id === event.reportId
              ? { ...r, messages: mergeMessages(r.messages, event.messages) }
              : r,
          ),
        );
        return;
      }

      if (event.type === "chat:presence") {
        setRoomPresence((prev) => ({
          ...prev,
          [event.reportId]: event.participants,
        }));
        return;
      }

      if (event.type === "claim:updated") {
        const incomingClaim = event.claim;
        const currentUid = userRef.current.id;
        if (
          incomingClaim.claimantId !== currentUid &&
          incomingClaim.reportOwnerId !== currentUid
        ) {
          return;
        }
        const normalizedClaim: ReportClaim = {
          ...incomingClaim,
          claimantName:
            incomingClaim.claimantId === currentUid
              ? "You"
              : incomingClaim.claimantName,
          proofPhotoUrl: incomingClaim.proofPhotoUrl
            ? `${incomingClaim.proofPhotoUrl}${incomingClaim.proofPhotoUrl.includes("?") ? "&" : "?"}viewerId=${encodeURIComponent(currentUid)}`
            : null,
          handoverPhotoUrl: incomingClaim.handoverPhotoUrl
            ? `${incomingClaim.handoverPhotoUrl}${incomingClaim.handoverPhotoUrl.includes("?") ? "&" : "?"}viewerId=${encodeURIComponent(currentUid)}`
            : null,
          messages: (incomingClaim.messages ?? []).map((m) => ({
            ...m,
            proofPhotoUrl: m.proofPhotoUrl
              ? `${m.proofPhotoUrl}${m.proofPhotoUrl.includes("?") ? "&" : "?"}viewerId=${encodeURIComponent(currentUid)}`
              : null,
          })),
        };
        setReports((prev) =>
          prev.map((r) => {
            if (r.id !== normalizedClaim.reportId) return r;
            const map = new Map((r.claims ?? []).map((c) => [c.id, c]));
            map.set(normalizedClaim.id, normalizedClaim);
            return applyClaimStateToReport(r, Array.from(map.values()));
          }),
        );
      }
    });

    return () => {
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const searchParams = new URLSearchParams(window.location.search);
      const hashRaw = window.location.hash.startsWith("#")
        ? window.location.hash.slice(1)
        : window.location.hash;
      const hashParams = new URLSearchParams(hashRaw);
      const errDesc =
        searchParams.get("error_description") ||
        hashParams.get("error_description");
      if (errDesc && errDesc.trim()) {
        setAuthRedirectError(errDesc.trim());
        setAuthModalMode("signin");
        setAuthModalOpen(true);
        const cleanUrl = window.location.pathname;
        window.history.replaceState({}, document.title, cleanUrl);
      }
    }

    const timer = setTimeout(() => {
      void refreshData(false);
    }, 0);
    const client = getSupabaseClient();
    if (!client) return () => clearTimeout(timer);

    const { data: sub } = client.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") {
        setPendingRecoveryModal(true);
        setAuthModalOpen(false);
        return;
      }
      if (event === "SIGNED_IN") {
        setAuthModalOpen(false);
        setAuthRedirectError(null);
        void refreshData(true);
        return;
      }
      if (event === "SIGNED_OUT" || event === "USER_UPDATED") {
        void refreshData(true);
      }
    });

    return () => {
      clearTimeout(timer);
      sub.subscription.unsubscribe();
    };
  }, [refreshData]);

  const openAuthModal = useCallback(
    (mode: "signin" | "signup" | "forgot" = "signin") => {
      setAuthModalMode(mode);
      setAuthModalOpen(true);
    },
    [],
  );

  const clearAuthRedirectError = useCallback(() => {
    setAuthRedirectError(null);
  }, []);

  const openReportModal = useCallback(
    (type: "lost" | "found" = "lost", editing: ItemReport | null = null) => {
      setReportModalInitialType(editing?.type ?? type);
      setEditingReport(editing);
      setReportModalOpen(true);
    },
    [],
  );

  const closeReportModal = useCallback(() => {
    setReportModalOpen(false);
    setEditingReport(null);
  }, []);

  const toggleDarkMode = useCallback(() => {
    const next = !darkMode;
    setDarkMode(next);
    persistLocal(savedIds, visitedStops, alerts, next, user.matchAlerts);
    scheduleCloudSync(user, savedIds, visitedStops, alerts, next);
  }, [alerts, darkMode, persistLocal, savedIds, scheduleCloudSync, user, visitedStops]);

  const toggleMatchAlerts = useCallback(() => {
    const nextMatchAlerts = !user.matchAlerts;
    const nextUser: UserProfile = { ...user, matchAlerts: nextMatchAlerts };
    setUser(nextUser);
    const nextAlerts = nextMatchAlerts
      ? computeAutoMatchAlerts(reports, visitedStops, alerts)
      : alerts;
    if (nextMatchAlerts && nextAlerts !== alerts) {
      setAlerts(nextAlerts);
    }
    persistLocal(
      savedIds,
      visitedStops,
      nextAlerts,
      darkMode,
      nextMatchAlerts,
      undefined,
      !isSupabaseConfigured ? nextUser : undefined,
    );
    scheduleCloudSync(nextUser, savedIds, visitedStops, nextAlerts, darkMode);
  }, [
    alerts,
    computeAutoMatchAlerts,
    darkMode,
    persistLocal,
    reports,
    savedIds,
    scheduleCloudSync,
    user,
    visitedStops,
  ]);

  const toggleSaved = useCallback(
    (reportId: string) => {
      setSavedIds((prev) => {
        const next = prev.includes(reportId)
          ? prev.filter((id) => id !== reportId)
          : [...prev, reportId];
        persistLocal(next, visitedStops, alerts, darkMode, user.matchAlerts);
        scheduleCloudSync(user, next, visitedStops, alerts, darkMode);
        return next;
      });
    },
    [alerts, darkMode, persistLocal, scheduleCloudSync, user, visitedStops],
  );

  const isSaved = useCallback(
    (reportId: string) => savedIds.includes(reportId),
    [savedIds],
  );

  const signIn = useCallback(
    async (email: string, password: string) => {
      const normalizedEmail = email.trim().toLowerCase();
      if (!normalizedEmail) {
        throw new Error("Please enter your email address.");
      }
      const client = getSupabaseClient();
      if (!client) {
        const accounts = readLocalAccounts();
        const found = accounts.find((a) => a.email === normalizedEmail);
        if (!found) {
          throw new Error(
            "No local account found for that email. Create an account to sign in.",
          );
        }
        let matches = false;
        if (found.passwordHash && found.salt) {
          const candidateHash = await hashLocalPassword(password, found.salt);
          matches = candidateHash === found.passwordHash;
        } else if (typeof found.password === "string") {
          matches = found.password === password;
          if (matches) {
            const salt = createRandomSalt();
            const passwordHash = await hashLocalPassword(password, salt);
            writeLocalAccounts(
              accounts.map((a) =>
                a.id === found.id
                  ? {
                      id: a.id,
                      name: a.name,
                      email: a.email,
                      memberCode: a.memberCode,
                      salt,
                      passwordHash,
                    }
                  : a,
              ),
            );
          }
        }
        if (!matches) {
          throw new Error("Incorrect email or password.");
        }
        const localProfile: UserProfile = {
          id: found.id,
          name: found.name,
          memberCode: found.memberCode,
          email: found.email,
          isGuest: false,
          matchAlerts: true,
        };
        setUser(localProfile);
        persistLocal(
          savedIds,
          visitedStops,
          alerts,
          darkMode,
          true,
          undefined,
          localProfile,
        );
        setAuthModalOpen(false);
        return;
      }
      const { error } = await client.auth.signInWithPassword({
        email: normalizedEmail,
        password,
      });
      if (error) throw new Error(formatSupabaseAuthError(error.message));
      setAuthRedirectError(null);
      setAuthModalOpen(false);
    },
    [alerts, darkMode, persistLocal, savedIds, visitedStops],
  );

  const signUp = useCallback(
    async (name: string, email: string, password: string) => {
      const normalizedEmail = email.trim().toLowerCase();
      const trimmedName = name.trim();
      if (!trimmedName) {
        throw new Error("Please enter your full name.");
      }
      if (!normalizedEmail) {
        throw new Error("Please enter your email address.");
      }
      if (password.length < 6) {
        throw new Error("Password must be at least 6 characters.");
      }
      const client = getSupabaseClient();
      if (!client) {
        const accounts = readLocalAccounts();
        if (accounts.some((a) => a.email === normalizedEmail)) {
          throw new Error(
            "An account with this email already exists. Please sign in instead.",
          );
        }
        const id = `local-${Date.now()}`;
        const memberCode = `RF-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
        const salt = createRandomSalt();
        const passwordHash = await hashLocalPassword(password, salt);
        const created: LocalAccountRecord = {
          id,
          name: trimmedName,
          email: normalizedEmail,
          salt,
          passwordHash,
          memberCode,
        };
        writeLocalAccounts([...accounts, created]);
        const localProfile: UserProfile = {
          id: created.id,
          name: created.name,
          memberCode: created.memberCode,
          email: created.email,
          isGuest: false,
          matchAlerts: true,
        };
        setUser(localProfile);
        persistLocal(
          savedIds,
          visitedStops,
          alerts,
          darkMode,
          true,
          undefined,
          localProfile,
        );
        setAuthModalOpen(false);
        return { needsEmailConfirmation: false };
      }
      const { data, error } = await client.auth.signUp({
        email: normalizedEmail,
        password,
        options: {
          data: { full_name: trimmedName },
          emailRedirectTo:
            typeof window !== "undefined" ? window.location.origin : undefined,
        },
      });
      if (error) throw new Error(formatSupabaseAuthError(error.message));
      if (
        data.user &&
        Array.isArray(data.user.identities) &&
        data.user.identities.length === 0
      ) {
        throw new Error(
          "An account with this email already exists. Please sign in or reset your password.",
        );
      }
      const needsEmailConfirmation = !data.session;
      if (!needsEmailConfirmation) {
        setAuthRedirectError(null);
        setAuthModalOpen(false);
      }
      return { needsEmailConfirmation };
    },
    [alerts, darkMode, persistLocal, savedIds, visitedStops],
  );

  const resendConfirmationEmail = useCallback(async (email: string) => {
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) {
      throw new Error("Enter your email address first.");
    }
    const client = getSupabaseClient();
    if (!client) {
      throw new Error(
        "Confirmation emails require Supabase cloud configuration.",
      );
    }
    const { error } = await client.auth.resend({
      type: "signup",
      email: normalizedEmail,
      options: {
        emailRedirectTo:
          typeof window !== "undefined" ? window.location.origin : undefined,
      },
    });
    if (error) throw new Error(formatSupabaseAuthError(error.message));
  }, []);

  const signOut = useCallback(async () => {
    const client = getSupabaseClient();
    if (client) {
      await client.auth.signOut();
    } else {
      persistLocal(savedIds, visitedStops, alerts, darkMode, false, undefined, null);
    }
    setUser(GUEST_USER);
    await refreshData();
  }, [alerts, darkMode, persistLocal, refreshData, savedIds, visitedStops]);

  const sendPasswordReset = useCallback(async (email: string) => {
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) {
      throw new Error("Please enter your email address.");
    }
    const client = getSupabaseClient();
    if (!client) {
      throw new Error(
        "Password recovery emails require Supabase cloud configuration.",
      );
    }
    const { error } = await client.auth.resetPasswordForEmail(normalizedEmail, {
      redirectTo:
        typeof window !== "undefined" ? window.location.origin : undefined,
    });
    if (error) throw new Error(formatSupabaseAuthError(error.message));
  }, []);

  const resetLocalPassword = useCallback(
    async (email: string, newPassword: string) => {
      const normalizedEmail = email.trim().toLowerCase();
      if (!normalizedEmail) {
        throw new Error("Please enter your email address.");
      }
      if (newPassword.length < 6) {
        throw new Error("Password must be at least 6 characters.");
      }
      const client = getSupabaseClient();
      if (client) {
        await sendPasswordReset(normalizedEmail);
        return;
      }
      const accounts = readLocalAccounts();
      const target = accounts.find((a) => a.email === normalizedEmail);
      if (!target) {
        throw new Error(
          "No local account found for that email address in this browser.",
        );
      }
      const salt = createRandomSalt();
      const passwordHash = await hashLocalPassword(newPassword, salt);
      writeLocalAccounts(
        accounts.map((a) =>
          a.id === target.id
            ? {
                id: a.id,
                name: a.name,
                email: a.email,
                memberCode: a.memberCode,
                salt,
                passwordHash,
              }
            : a,
        ),
      );
    },
    [sendPasswordReset],
  );

  const updatePassword = useCallback(
    async (password: string) => {
      if (password.length < 6) {
        throw new Error("Password must be at least 6 characters.");
      }
      const client = getSupabaseClient();
      if (!client) {
        if (user.isGuest) {
          throw new Error("Sign in to update your password.");
        }
        const accounts = readLocalAccounts();
        const found = accounts.some((a) => a.id === user.id);
        if (!found) {
          throw new Error("Local account record not found.");
        }
        const salt = createRandomSalt();
        const passwordHash = await hashLocalPassword(password, salt);
        writeLocalAccounts(
          accounts.map((a) =>
            a.id === user.id
              ? {
                  id: a.id,
                  name: a.name,
                  email: a.email,
                  memberCode: a.memberCode,
                  salt,
                  passwordHash,
                }
              : a,
          ),
        );
        return;
      }
      const { error } = await client.auth.updateUser({ password });
      if (error) throw new Error(formatSupabaseAuthError(error.message));
      setPendingRecoveryModal(false);
    },
    [user.id, user.isGuest],
  );

  const updateProfileName = useCallback(
    async (name: string) => {
      const trimmed = name.trim();
      if (!trimmed) {
        throw new Error("Display name cannot be empty.");
      }
      if (user.isGuest) {
        throw new Error("Sign in to customize your display name.");
      }
      const client = getSupabaseClient();
      if (!client) {
        const accounts = readLocalAccounts();
        writeLocalAccounts(
          accounts.map((a) => (a.id === user.id ? { ...a, name: trimmed } : a)),
        );
        const nextUser: UserProfile = { ...user, name: trimmed };
        setUser(nextUser);
        persistLocal(
          savedIds,
          visitedStops,
          alerts,
          darkMode,
          nextUser.matchAlerts,
          undefined,
          nextUser,
        );
        return;
      }
      const { error } = await client.auth.updateUser({
        data: { full_name: trimmed },
      });
      if (error) throw new Error(error.message);
      setUser((prev) => ({ ...prev, name: trimmed }));
    },
    [alerts, darkMode, persistLocal, savedIds, user, visitedStops],
  );

  const createOrUpdateReport = useCallback(
    async (report: ItemReport, photoBlobs: Map<number, Blob>) => {
      let finalReport = report;
      if (!user.isGuest && isSupabaseConfigured) {
        finalReport = await saveAndIndexCloudReport(user.id, report, photoBlobs);
        finalReport = {
          ...finalReport,
          photos: report.photos.map((orig, i) => ({
            ...orig,
            storagePath: finalReport.photos[i]?.storagePath ?? orig.storagePath,
          })),
        };
      }

      setReports((prev) => {
        const exists = prev.some((r) => r.id === finalReport.id);
        const next = exists
          ? prev.map((r) => (r.id === finalReport.id ? finalReport : r))
          : [finalReport, ...prev];
        let nextAlerts = alerts;
        if (user.matchAlerts) {
          nextAlerts = computeAutoMatchAlerts(next, visitedStops, alerts);
          setAlerts(nextAlerts);
        }
        if (!isSupabaseConfigured) {
          persistLocal(
            savedIds,
            visitedStops,
            nextAlerts,
            darkMode,
            user.matchAlerts,
            next,
          );
        }
        return next;
      });

      return finalReport;
    },
    [
      alerts,
      computeAutoMatchAlerts,
      darkMode,
      persistLocal,
      savedIds,
      user,
      visitedStops,
    ],
  );

  const deleteReport = useCallback(
    async (reportId: string) => {
      if (!user.isGuest && isSupabaseConfigured) {
        await deleteCloudReport(reportId);
      }
      void deletePrivateMatchDoc(reportId);
      setReports((prev) => {
        const next = prev.filter((r) => r.id !== reportId);
        if (!isSupabaseConfigured) {
          persistLocal(
            savedIds.filter((id) => id !== reportId),
            visitedStops,
            alerts,
            darkMode,
            user.matchAlerts,
            next,
          );
        }
        return next;
      });
      setSavedIds((prev) => prev.filter((id) => id !== reportId));
    },
    [alerts, darkMode, persistLocal, savedIds, user, visitedStops],
  );

  const resolveReport = useCallback(
    async (reportId: string, note: string) => {
      const target = reports.find((r) => r.id === reportId);
      if (!target) return;
      const updated: ItemReport = {
        ...target,
        status: "reunited",
        resolvedAt: new Date().toISOString(),
        resolutionNote: note.trim() || "Marked as reunited",
        updatedAt: new Date().toISOString(),
      };
      await createOrUpdateReport(updated, new Map());
    },
    [createOrUpdateReport, reports],
  );

  const submitVerificationAnswer = useCallback(
    async (reportId: string, answer: string, proofPhotoBlob?: Blob | null) => {
      if (user.isGuest) {
        throw new Error("Please sign in to submit a verification answer.");
      }
      const target = reports.find((r) => r.id === reportId);
      if (!target) throw new Error("Report not found.");
      const trimmed = answer.trim();
      if (trimmed.length < 6) {
        throw new Error(
          "Please write at least 6 characters so the finder can verify.",
        );
      }

      const msgId = `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const nowIso = new Date().toISOString();
      const baseMsg: HandoverMessage = {
        id: msgId,
        senderName: user.name,
        senderId: user.id,
        senderRole: "owner",
        text: trimmed,
        timestamp: nowIso,
        isVerificationAnswer: true,
      };

      let savedClaim: ReportClaim | null = null;

      if (isSupabaseConfigured) {
        const res = await syncClaimMutation({
          userId: user.id,
          report: target,
          action: "verify",
          message: baseMsg,
          proofPhotoBlob,
        });
        const finalMsg: HandoverMessage = {
          ...baseMsg,
          claimId: res.claimId ?? undefined,
          proofPhotoPath: res.proofPhotoPath,
          proofPhotoUrl: res.proofPhotoUrl,
        };
        const cid = res.claimId ?? `clm-${reportId}-${user.id}`;
        const existingClaim = (target.claims ?? []).find(
          (c) => c.id === cid || c.claimantId === user.id,
        );
        savedClaim = {
          id: cid,
          reportId: target.id,
          claimantId: user.id,
          claimantName: "You",
          status:
            existingClaim?.status && existingClaim.status !== "rejected"
              ? existingClaim.status
              : "pending",
          verifiedByClaimant: true,
          verificationAnswer: trimmed,
          proofPhotoPath: res.proofPhotoPath ?? existingClaim?.proofPhotoPath ?? null,
          proofPhotoUrl: res.proofPhotoUrl ?? existingClaim?.proofPhotoUrl ?? null,
          handoverCode: existingClaim?.handoverCode ?? null,
          createdAt: existingClaim?.createdAt ?? nowIso,
          updatedAt: nowIso,
          messages: mergeMessages(existingClaim?.messages ?? [], [finalMsg]),
        };
      } else {
        const encoded = proofPhotoBlob
          ? await blobToBase64(proofPhotoBlob)
          : null;
        savedClaim = await submitServerClaim({
          reportId: target.id,
          reportOwnerId: target.reporterId,
          claimantId: user.id,
          claimantName: user.name,
          answer: trimmed,
          messageId: msgId,
          ...(encoded
            ? {
                proofImageBase64: encoded.base64,
                proofMimeType: encoded.mimeType,
              }
            : {}),
        });
      }

      setReports((prev) => {
        const next = prev.map((r) => {
          if (r.id !== reportId || !savedClaim) return r;
          const map = new Map((r.claims ?? []).map((c) => [c.id, c]));
          map.set(savedClaim.id, savedClaim);
          return applyClaimStateToReport(r, Array.from(map.values()));
        });
        if (!isSupabaseConfigured) {
          persistLocal(
            savedIds,
            visitedStops,
            alerts,
            darkMode,
            user.matchAlerts,
            next,
          );
        }
        return next;
      });
    },
    [alerts, darkMode, persistLocal, reports, savedIds, user, visitedStops],
  );

  const sendHandoverMessage = useCallback(
    async (
      reportId: string,
      text: string,
      suggestedMeetup?: string | null,
      claimId?: string,
      proofPhotoBlob?: Blob | null,
    ) => {
      if (user.isGuest) {
        throw new Error("Please sign in to send messages.");
      }
      const target = reports.find((r) => r.id === reportId);
      if (!target) return;
      const trimmed = text.trim();
      if (!trimmed && !proofPhotoBlob) return;
      const finalBody =
        trimmed || "Shared private ownership proof photo.";

      const resolvedClaim = claimId
        ? target.claims?.find((c) => c.id === claimId)
        : target.claims?.find((c) => c.claimantId === user.id) ??
          (target.claims?.length === 1 ? target.claims[0] : undefined);

      const senderRole: "owner" | "finder" = target.isMine
        ? target.type === "lost"
          ? "owner"
          : "finder"
        : target.type === "found"
          ? "owner"
          : "finder";

      const msgId = `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const msg: HandoverMessage = {
        id: msgId,
        claimId: resolvedClaim?.id,
        senderName: user.name,
        senderId: user.id,
        senderRole,
        text: finalBody,
        timestamp: new Date().toISOString(),
        isVerificationAnswer: false,
        suggestedMeetup: suggestedMeetup?.trim() || null,
      };

      if (resolvedClaim || (target.type === "found" && !target.isMine)) {
        if (isSupabaseConfigured) {
          const res = await syncClaimMutation({
            userId: user.id,
            report: target,
            action: "message",
            claimId: resolvedClaim?.id,
            message: msg,
            proofPhotoBlob,
          });
          const savedMsg: HandoverMessage = {
            ...msg,
            claimId: res.claimId ?? resolvedClaim?.id,
            proofPhotoPath: res.proofPhotoPath,
            proofPhotoUrl: res.proofPhotoUrl,
          };
          setReports((prev) =>
            prev.map((r) => {
              if (r.id !== reportId) return r;
              const cid = res.claimId ?? resolvedClaim?.id;
              if (!cid) return r;
              const map = new Map((r.claims ?? []).map((c) => [c.id, c]));
              const existing = map.get(cid);
              if (existing) {
                map.set(cid, {
                  ...existing,
                  proofPhotoPath:
                    existing.proofPhotoPath ?? res.proofPhotoPath ?? null,
                  proofPhotoUrl:
                    existing.proofPhotoUrl ?? res.proofPhotoUrl ?? null,
                  updatedAt: savedMsg.timestamp,
                  messages: mergeMessages(existing.messages, [savedMsg]),
                });
              } else {
                map.set(cid, {
                  id: cid,
                  reportId: target.id,
                  claimantId: user.id,
                  claimantName: "You",
                  status: "pending",
                  verifiedByClaimant: false,
                  verificationAnswer: null,
                  proofPhotoPath: res.proofPhotoPath ?? null,
                  proofPhotoUrl: res.proofPhotoUrl ?? null,
                  handoverCode: null,
                  createdAt: savedMsg.timestamp,
                  updatedAt: savedMsg.timestamp,
                  messages: [savedMsg],
                });
              }
              return applyClaimStateToReport(r, Array.from(map.values()));
            }),
          );
          return;
        }

        const encoded = proofPhotoBlob
          ? await blobToBase64(proofPhotoBlob)
          : null;
        const updatedClaim = resolvedClaim
          ? (
              await postServerClaimMessage({
                claimId: resolvedClaim.id,
                senderId: user.id,
                senderName: user.name,
                text: finalBody,
                suggestedMeetup: suggestedMeetup?.trim() || null,
                id: msgId,
                ...(encoded
                  ? {
                      proofImageBase64: encoded.base64,
                      proofMimeType: encoded.mimeType,
                    }
                  : {}),
              })
            ).claim
          : await submitServerClaim({
              reportId: target.id,
              reportOwnerId: target.reporterId,
              claimantId: user.id,
              claimantName: user.name,
              answer: finalBody,
              messageId: msgId,
              ...(encoded
                ? {
                    proofImageBase64: encoded.base64,
                    proofMimeType: encoded.mimeType,
                  }
                : {}),
            });
        setReports((prev) => {
          const next = prev.map((r) => {
            if (r.id !== reportId) return r;
            const map = new Map((r.claims ?? []).map((c) => [c.id, c]));
            map.set(updatedClaim.id, updatedClaim);
            return applyClaimStateToReport(r, Array.from(map.values()));
          });
          persistLocal(
            savedIds,
            visitedStops,
            alerts,
            darkMode,
            user.matchAlerts,
            next,
          );
          return next;
        });
        return;
      }

      // General non-claim conversation (e.g. Lost item report chat)
      setReports((prev) =>
        prev.map((r) =>
          r.id === reportId
            ? { ...r, messages: mergeMessages(r.messages, [msg]) }
            : r,
        ),
      );

      try {
        const savedMsg = await postChatMessage(reportId, msg);
        setReports((prev) => {
          const next = prev.map((r) =>
            r.id === reportId
              ? { ...r, messages: mergeMessages(r.messages, [savedMsg]) }
              : r,
          );
          if (!isSupabaseConfigured) {
            persistLocal(
              savedIds,
              visitedStops,
              alerts,
              darkMode,
              user.matchAlerts,
              next,
            );
          }
          return next;
        });
      } catch (err) {
        setReports((prev) =>
          prev.map((r) =>
            r.id === reportId
              ? { ...r, messages: r.messages.filter((m) => m.id !== msg.id) }
              : r,
          ),
        );
        throw err;
      }
    },
    [alerts, darkMode, persistLocal, reports, savedIds, user, visitedStops],
  );

  const approveClaim = useCallback(
    async (reportId: string, claimId?: string) => {
      const target = reports.find((r) => r.id === reportId);
      if (!target) return null;

      const resolvedClaim = claimId
        ? target.claims?.find((c) => c.id === claimId)
        : target.claims?.find((c) => c.status === "pending") ??
          target.claims?.[0];

      let code: string | null = `HND-${Math.random()
        .toString(36)
        .slice(2, 10)
        .toUpperCase()}`;

      const msg: HandoverMessage = {
        id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        claimId: resolvedClaim?.id,
        senderName: user.isGuest
          ? `Member ${user.memberCode.slice(-4)}`
          : user.name,
        senderId: user.id,
        senderRole: target.type === "found" ? "finder" : "owner",
        text: `Ownership verified! Use handover code ${code} when meeting up.`,
        timestamp: new Date().toISOString(),
        isVerificationAnswer: false,
      };

      if (isSupabaseConfigured && !user.isGuest) {
        const res = await syncClaimMutation({
          userId: user.id,
          report: target,
          action: "approve",
          claimId: resolvedClaim?.id,
          message: msg,
        });
        if (res.handoverCode) {
          code = res.handoverCode;
          msg.text = `Ownership verified! Use handover code ${code} when meeting up.`;
        }
        setReports((prev) =>
          prev.map((r) => {
            if (r.id !== reportId) return r;
            const cid = res.claimId ?? resolvedClaim?.id;
            if (!cid) {
              return {
                ...r,
                claimStatus: "approved",
                handoverCode: code,
                messages: mergeMessages(r.messages, [msg]),
              };
            }
            const map = new Map((r.claims ?? []).map((c) => [c.id, c]));
            const existing = map.get(cid);
            if (existing) {
              map.set(cid, {
                ...existing,
                status: "approved",
                handoverCode: code,
                updatedAt: msg.timestamp,
                messages: mergeMessages(existing.messages, [msg]),
              });
            }
            return applyClaimStateToReport(r, Array.from(map.values()));
          }),
        );
        return code;
      }

      if (resolvedClaim) {
        const { claim: updatedClaim, handoverCode } =
          await updateServerClaimStatus({
            claimId: resolvedClaim.id,
            actorId: user.id,
            actorName: user.name,
            status: "approved",
          });
        setReports((prev) => {
          const next = prev.map((r) => {
            if (r.id !== reportId) return r;
            const map = new Map((r.claims ?? []).map((c) => [c.id, c]));
            map.set(updatedClaim.id, updatedClaim);
            return applyClaimStateToReport(r, Array.from(map.values()));
          });
          persistLocal(
            savedIds,
            visitedStops,
            alerts,
            darkMode,
            user.matchAlerts,
            next,
          );
          return next;
        });
        return handoverCode;
      }

      return code;
    },
    [alerts, darkMode, persistLocal, reports, savedIds, user, visitedStops],
  );

  const rejectClaim = useCallback(
    async (reportId: string, claimId?: string) => {
      const target = reports.find((r) => r.id === reportId);
      if (!target) return;
      const resolvedClaim = claimId
        ? target.claims?.find((c) => c.id === claimId)
        : target.claims?.find((c) => c.status === "pending") ??
          target.claims?.[0];

      if (isSupabaseConfigured && !user.isGuest) {
        await syncClaimMutation({
          userId: user.id,
          report: target,
          action: "reject",
          claimId: resolvedClaim?.id,
        });
        setReports((prev) =>
          prev.map((r) => {
            if (r.id !== reportId) return r;
            if (!resolvedClaim) {
              return { ...r, claimStatus: "rejected", handoverCode: null };
            }
            const map = new Map((r.claims ?? []).map((c) => [c.id, c]));
            map.set(resolvedClaim.id, {
              ...resolvedClaim,
              status: "rejected",
              handoverCode: null,
              updatedAt: new Date().toISOString(),
            });
            return applyClaimStateToReport(r, Array.from(map.values()));
          }),
        );
        return;
      }

      if (resolvedClaim) {
        const { claim: updatedClaim } = await updateServerClaimStatus({
          claimId: resolvedClaim.id,
          actorId: user.id,
          actorName: user.name,
          status: "rejected",
        });
        setReports((prev) => {
          const next = prev.map((r) => {
            if (r.id !== reportId) return r;
            const map = new Map((r.claims ?? []).map((c) => [c.id, c]));
            map.set(updatedClaim.id, updatedClaim);
            return applyClaimStateToReport(r, Array.from(map.values()));
          });
          persistLocal(
            savedIds,
            visitedStops,
            alerts,
            darkMode,
            user.matchAlerts,
            next,
          );
          return next;
        });
      }
    },
    [alerts, darkMode, persistLocal, reports, savedIds, user, visitedStops],
  );

  const resolveClaim = useCallback(
    async (
      reportId: string,
      note: string,
      claimId?: string,
      handoverPhotoBlob?: Blob | null,
    ) => {
      const target = reports.find((r) => r.id === reportId);
      if (!target) return;
      const resolvedClaim = claimId
        ? target.claims?.find((c) => c.id === claimId)
        : target.claims?.find((c) => c.status === "approved") ??
          target.claims?.[0];

      const cleanNote =
        note.trim() || "Item marked as claimed & handed over.";
      const nowIso = new Date().toISOString();
      const closureMsg: HandoverMessage = {
        id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        claimId: resolvedClaim?.id,
        senderName: user.isGuest
          ? `Member ${user.memberCode.slice(-4)}`
          : user.name,
        senderId: user.id,
        senderRole: target.type === "found" ? "finder" : "owner",
        text: cleanNote,
        timestamp: nowIso,
        isVerificationAnswer: false,
      };

      let nextReportWithClaims: ItemReport = {
        ...target,
        status: "reunited",
        resolvedAt: nowIso,
        resolutionNote: cleanNote,
        updatedAt: nowIso,
      };

      if (
        !user.isGuest &&
        isSupabaseConfigured &&
        (resolvedClaim?.status === "approved" ||
          resolvedClaim?.status === "pending" ||
          target.claimStatus === "approved")
      ) {
        const res = await syncClaimMutation({
          userId: user.id,
          report: target,
          action: "resolve",
          claimId: resolvedClaim?.id,
          message: closureMsg,
          handoverPhotoBlob,
          handoverNote: cleanNote,
        });
        const cid = res.claimId ?? resolvedClaim?.id;
        if (cid) {
          const map = new Map((target.claims ?? []).map((c) => [c.id, c]));
          const existing = map.get(cid);
          const msgWithPhoto: HandoverMessage = {
            ...closureMsg,
            claimId: cid,
            proofPhotoPath: res.handoverPhotoPath,
            proofPhotoUrl: res.handoverPhotoUrl,
          };
          if (existing) {
            map.set(cid, {
              ...existing,
              status: "resolved",
              handoverPhotoPath:
                res.handoverPhotoPath ?? existing.handoverPhotoPath ?? null,
              handoverPhotoUrl:
                res.handoverPhotoUrl ?? existing.handoverPhotoUrl ?? null,
              handoverNote: cleanNote,
              updatedAt: nowIso,
              messages: mergeMessages(existing.messages, [msgWithPhoto]),
            });
          }
          nextReportWithClaims = applyClaimStateToReport(
            nextReportWithClaims,
            Array.from(map.values()),
          );
        }
        await createOrUpdateReport(nextReportWithClaims, new Map());
        return;
      }

      if (!isSupabaseConfigured && resolvedClaim) {
        const encoded = handoverPhotoBlob
          ? await blobToBase64(handoverPhotoBlob)
          : null;
        const { claim: updatedClaim } = await updateServerClaimStatus({
          claimId: resolvedClaim.id,
          actorId: user.id,
          actorName: user.name,
          status: "resolved",
          handoverNote: cleanNote,
          ...(encoded
            ? {
                handoverImageBase64: encoded.base64,
                handoverMimeType: encoded.mimeType,
              }
            : {}),
        });
        const map = new Map((target.claims ?? []).map((c) => [c.id, c]));
        map.set(updatedClaim.id, updatedClaim);
        nextReportWithClaims = applyClaimStateToReport(
          nextReportWithClaims,
          Array.from(map.values()),
        );
      }

      setReports((prev) => {
        const next = prev.map((r) =>
          r.id === reportId ? nextReportWithClaims : r,
        );
        if (!isSupabaseConfigured) {
          persistLocal(
            savedIds,
            visitedStops,
            alerts,
            darkMode,
            user.matchAlerts,
            next,
          );
        }
        return next;
      });
    },
    [
      alerts,
      createOrUpdateReport,
      darkMode,
      persistLocal,
      reports,
      savedIds,
      user,
      visitedStops,
    ],
  );

  const addVisitedStop = useCallback(
    (stop: Omit<VisitedRouteStop, "id">) => {
      const created: VisitedRouteStop = {
        ...stop,
        id: `stop-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      };
      setVisitedStops((prev) => {
        const next = [...prev, created];
        persistLocal(savedIds, next, alerts, darkMode, user.matchAlerts);
        scheduleCloudSync(user, savedIds, next, alerts, darkMode);
        return next;
      });
      return created;
    },
    [alerts, darkMode, persistLocal, savedIds, scheduleCloudSync, user],
  );

  const removeVisitedStop = useCallback(
    (stopId: string) => {
      setVisitedStops((prev) => {
        const next = prev.filter((s) => s.id !== stopId);
        persistLocal(savedIds, next, alerts, darkMode, user.matchAlerts);
        scheduleCloudSync(user, savedIds, next, alerts, darkMode);
        return next;
      });
    },
    [alerts, darkMode, persistLocal, savedIds, scheduleCloudSync, user],
  );

  const clearVisitedStops = useCallback(
    (dayKey?: string) => {
      setVisitedStops((prev) => {
        const next = dayKey
          ? prev.filter((s) => formatDayKey(s.visitedAt) !== dayKey)
          : [];
        persistLocal(savedIds, next, alerts, darkMode, user.matchAlerts);
        scheduleCloudSync(user, savedIds, next, alerts, darkMode);
        return next;
      });
    },
    [alerts, darkMode, persistLocal, savedIds, scheduleCloudSync, user],
  );

  const stopsForDay = useCallback(
    (dayKey: string) =>
      visitedStops
        .filter((s) => formatDayKey(s.visitedAt) === dayKey)
        .sort((a, b) => a.visitedAt.localeCompare(b.visitedAt)),
    [visitedStops],
  );

  const markAlertRead = useCallback(
    (alertId: string) => {
      setAlerts((prev) => {
        const next = prev.map((a) =>
          a.id === alertId ? { ...a, isRead: true } : a,
        );
        persistLocal(savedIds, visitedStops, next, darkMode, user.matchAlerts);
        scheduleCloudSync(user, savedIds, visitedStops, next, darkMode);
        return next;
      });
    },
    [darkMode, persistLocal, savedIds, scheduleCloudSync, user, visitedStops],
  );

  const markAllAlertsRead = useCallback(() => {
    setAlerts((prev) => {
      const next = prev.map((a) => ({ ...a, isRead: true }));
      persistLocal(savedIds, visitedStops, next, darkMode, user.matchAlerts);
      scheduleCloudSync(user, savedIds, visitedStops, next, darkMode);
      return next;
    });
  }, [darkMode, persistLocal, savedIds, scheduleCloudSync, user, visitedStops]);

  const markThreadRead = useCallback((reportId: string) => {
    setUnreadByReport((prev) => {
      if (!prev[reportId]) return prev;
      const next = { ...prev };
      delete next[reportId];
      return next;
    });
  }, []);

  const joinChatRoom = useCallback(
    (reportId: string) => {
      activeChatReportIdRef.current = reportId;
      markThreadRead(reportId);
      const displayName = user.isGuest
        ? `Member ${user.memberCode.slice(-4)}`
        : user.name;
      chatSocket.joinRoom(reportId, user.id, displayName);
    },
    [markThreadRead, user.id, user.isGuest, user.memberCode, user.name],
  );

  const leaveChatRoom = useCallback((reportId: string) => {
    if (activeChatReportIdRef.current === reportId) {
      activeChatReportIdRef.current = null;
    }
    chatSocket.leaveRoom(reportId);
  }, []);

  const unreadNotificationsCount = useMemo(() => {
    const pendingClaimTotal = reports.reduce((sum, r) => {
      if (!r.isMine) return sum;
      if (r.claims && r.claims.length > 0) {
        return sum + r.claims.filter((c) => c.status === "pending").length;
      }
      return sum + (r.claimStatus === "pending" ? 1 : 0);
    }, 0);
    return alerts.filter((a) => !a.isRead).length + pendingClaimTotal;
  }, [alerts, reports]);

  const unreadMessagesCount = useMemo(
    () => Object.values(unreadByReport).reduce((sum, count) => sum + count, 0),
    [unreadByReport],
  );

  const value: RefindContextValue = {
    user,
    reports,
    savedIds,
    visitedStops,
    alerts,
    darkMode,
    loading,
    loadingMore,
    hasMoreReports: Boolean(publicCursor) && isSupabaseConfigured,
    usingDemoFallback,
    cloudError,
    pendingRecoveryModal,
    authModalOpen,
    authModalMode,
    authRedirectError,
    reportModalOpen,
    reportModalInitialType,
    editingReport,
    unreadNotificationsCount,
    unreadMessagesCount,
    unreadByReport,
    roomPresence,
    userLocation,
    locationStatus,
    locationPermission,
    refreshUserLocation,
    rememberUserLocation,
    setAuthModalOpen,
    openAuthModal,
    clearAuthRedirectError,
    setPendingRecoveryModal,
    openReportModal,
    closeReportModal,
    toggleDarkMode,
    toggleMatchAlerts,
    toggleSaved,
    isSaved,
    refreshData,
    loadMoreReports,
    signIn,
    signUp,
    resendConfirmationEmail,
    signOut,
    sendPasswordReset,
    resetLocalPassword,
    updatePassword,
    updateProfileName,
    createOrUpdateReport,
    deleteReport,
    resolveReport,
    submitVerificationAnswer,
    sendHandoverMessage,
    approveClaim,
    rejectClaim,
    resolveClaim,
    joinChatRoom,
    leaveChatRoom,
    markThreadRead,
    addVisitedStop,
    removeVisitedStop,
    clearVisitedStops,
    stopsForDay,
    markAlertRead,
    markAllAlertsRead,
  };

  return (
    <RefindContext.Provider value={value}>{children}</RefindContext.Provider>
  );
}

export function useRefind() {
  const ctx = useContext(RefindContext);
  if (!ctx) {
    throw new Error("useRefind must be used within RefindProvider");
  }
  return ctx;
}
