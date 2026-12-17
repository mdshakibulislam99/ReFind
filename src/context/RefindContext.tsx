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
import { rankCandidates } from "@/lib/matching";
import {
  browsePublicReports,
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
  postChatMessage,
  type ChatParticipant,
} from "@/lib/chatClient";
import type {
  AccountStatePayload,
  AutoMatchAlert,
  HandoverMessage,
  ItemReport,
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
  password: string;
  memberCode: string;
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

interface RefindContextValue {
  user: UserProfile;
  reports: ItemReport[];
  savedIds: string[];
  visitedStops: VisitedRouteStop[];
  alerts: AutoMatchAlert[];
  darkMode: boolean;
  loading: boolean;
  usingDemoFallback: boolean;
  cloudError: string | null;
  pendingRecoveryModal: boolean;
  authModalOpen: boolean;
  reportModalOpen: boolean;
  reportModalInitialType: "lost" | "found";
  editingReport: ItemReport | null;
  unreadNotificationsCount: number;
  unreadMessagesCount: number;
  unreadByReport: Record<string, number>;
  roomPresence: Record<string, ChatParticipant[]>;
  setAuthModalOpen: (open: boolean) => void;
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
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (
    name: string,
    email: string,
    password: string,
  ) => Promise<{ needsEmailConfirmation: boolean }>;
  signOut: () => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  updatePassword: (password: string) => Promise<void>;
  createOrUpdateReport: (
    report: ItemReport,
    photoBlobs: Map<number, Blob>,
  ) => Promise<ItemReport>;
  deleteReport: (reportId: string) => Promise<void>;
  resolveReport: (reportId: string, note: string) => Promise<void>;
  submitVerificationAnswer: (reportId: string, answer: string) => Promise<void>;
  sendHandoverMessage: (
    reportId: string,
    text: string,
    suggestedMeetup?: string | null,
  ) => Promise<void>;
  approveClaim: (reportId: string) => Promise<string | null>;
  rejectClaim: (reportId: string) => Promise<void>;
  resolveClaim: (reportId: string, note: string) => Promise<void>;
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
  const [usingDemoFallback, setUsingDemoFallback] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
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

  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeChatReportIdRef = useRef<string | null>(null);
  const userRef = useRef<UserProfile>(user);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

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
        setUser(restoredLocalUser ?? GUEST_USER);
        setReports((prev) =>
          applyServerThreads(
            prev.length > 0 ? prev : DEMO_FALLBACK_REPORTS,
            serverThreads,
          ),
        );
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
          if (cloudSaved.length > 0) setSavedIds(cloudSaved);
          if (cloudStops.length > 0) setVisitedStops(cloudStops);
          setAlerts(updatedAlerts);
          if (typeof workspace.accountState.darkMode === "boolean") {
            setDarkMode(workspace.accountState.darkMode);
          }
          setUsingDemoFallback(false);
        } else {
          setUser(GUEST_USER);
          const publicList = await browsePublicReports(true);
          if (publicList.length > 0) {
            setReports(applyServerThreads(publicList, serverThreads));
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
      }
    });

    return () => {
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void refreshData(false);
    }, 0);
    const client = getSupabaseClient();
    if (!client) return () => clearTimeout(timer);

    const { data: sub } = client.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") {
        setPendingRecoveryModal(true);
        return;
      }
      if (
        event === "SIGNED_IN" ||
        event === "SIGNED_OUT" ||
        event === "USER_UPDATED"
      ) {
        void refreshData(true);
      }
    });

    return () => {
      clearTimeout(timer);
      sub.subscription.unsubscribe();
    };
  }, [refreshData]);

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
    setDarkMode((prev) => {
      const next = !prev;
      persistLocal(savedIds, visitedStops, alerts, next, user.matchAlerts);
      scheduleCloudSync(user, savedIds, visitedStops, alerts, next);
      return next;
    });
  }, [alerts, persistLocal, savedIds, scheduleCloudSync, user, visitedStops]);

  const toggleMatchAlerts = useCallback(() => {
    setUser((prev) => {
      const nextUser = { ...prev, matchAlerts: !prev.matchAlerts };
      persistLocal(
        savedIds,
        visitedStops,
        alerts,
        darkMode,
        nextUser.matchAlerts,
        undefined,
        !isSupabaseConfigured ? nextUser : undefined,
      );
      scheduleCloudSync(nextUser, savedIds, visitedStops, alerts, darkMode);
      return nextUser;
    });
  }, [alerts, darkMode, persistLocal, savedIds, scheduleCloudSync, visitedStops]);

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
      const client = getSupabaseClient();
      if (!client) {
        const accounts = readLocalAccounts();
        const found = accounts.find((a) => a.email === normalizedEmail);
        if (!found || found.password !== password) {
          throw new Error(
            found
              ? "Incorrect password for this local account."
              : "No local account found for that email. Sign up to create one.",
          );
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
      if (error) throw new Error(error.message);
      setAuthModalOpen(false);
    },
    [alerts, darkMode, persistLocal, savedIds, visitedStops],
  );

  const signUp = useCallback(
    async (name: string, email: string, password: string) => {
      const normalizedEmail = email.trim().toLowerCase();
      const client = getSupabaseClient();
      if (!client) {
        const accounts = readLocalAccounts();
        if (accounts.some((a) => a.email === normalizedEmail)) {
          throw new Error("A local account with this email already exists.");
        }
        const id = `local-${Date.now()}`;
        const memberCode = `RF-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
        const created: LocalAccountRecord = {
          id,
          name: name.trim(),
          email: normalizedEmail,
          password,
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
          data: { full_name: name.trim() },
          emailRedirectTo:
            typeof window !== "undefined" ? window.location.origin : undefined,
        },
      });
      if (error) throw new Error(error.message);
      const needsEmailConfirmation = !data.session;
      if (!needsEmailConfirmation) {
        setAuthModalOpen(false);
      }
      return { needsEmailConfirmation };
    },
    [alerts, darkMode, persistLocal, savedIds, visitedStops],
  );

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
    const client = getSupabaseClient();
    if (!client) {
      throw new Error(
        "Password recovery emails require Supabase cloud configuration.",
      );
    }
    const { error } = await client.auth.resetPasswordForEmail(
      email.trim().toLowerCase(),
      {
        redirectTo:
          typeof window !== "undefined" ? window.location.origin : undefined,
      },
    );
    if (error) throw new Error(error.message);
  }, []);

  const updatePassword = useCallback(async (password: string) => {
    const client = getSupabaseClient();
    if (!client) {
      throw new Error(
        "Password updates require Supabase cloud configuration.",
      );
    }
    const { error } = await client.auth.updateUser({ password });
    if (error) throw new Error(error.message);
    setPendingRecoveryModal(false);
  }, []);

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
    async (reportId: string, answer: string) => {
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

      const senderLabel = user.name;
      const msg: HandoverMessage = {
        id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        senderName: senderLabel,
        senderId: user.id,
        senderRole: "owner",
        text: trimmed,
        timestamp: new Date().toISOString(),
        isVerificationAnswer: true,
      };

      if (!user.isGuest && isSupabaseConfigured) {
        await syncClaimMutation({
          userId: user.id,
          report: target,
          action: "verify",
          message: msg,
        });
      }

      await postChatMessage(reportId, msg).catch(() => {});

      setReports((prev) => {
        const next = prev.map((r) =>
          r.id === reportId
            ? {
                ...r,
                verifiedByCurrentUser: true,
                claimStatus:
                  r.claimStatus === "none" ? ("pending" as const) : r.claimStatus,
                messages: mergeMessages(r.messages, [msg]),
              }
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
    },
    [alerts, darkMode, persistLocal, reports, savedIds, user, visitedStops],
  );

  const sendHandoverMessage = useCallback(
    async (
      reportId: string,
      text: string,
      suggestedMeetup?: string | null,
    ) => {
      if (user.isGuest) {
        throw new Error("Please sign in to send messages.");
      }
      const target = reports.find((r) => r.id === reportId);
      if (!target) return;
      const trimmed = text.trim();
      if (!trimmed) return;

      const senderRole: "owner" | "finder" = target.isMine
        ? target.type === "lost"
          ? "owner"
          : "finder"
        : target.type === "found"
          ? "owner"
          : "finder";

      const senderLabel = user.name;

      const msg: HandoverMessage = {
        id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        senderName: senderLabel,
        senderId: user.id,
        senderRole,
        text: trimmed,
        timestamp: new Date().toISOString(),
        isVerificationAnswer: false,
        suggestedMeetup: suggestedMeetup?.trim() || null,
      };

      setReports((prev) =>
        prev.map((r) =>
          r.id === reportId
            ? { ...r, messages: mergeMessages(r.messages, [msg]) }
            : r,
        ),
      );

      try {
        const savedMsg = await postChatMessage(reportId, msg);
        if (!user.isGuest && isSupabaseConfigured) {
          await syncClaimMutation({
            userId: user.id,
            report: target,
            action: "message",
            message: savedMsg,
          }).catch(() => {});
        }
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
    async (reportId: string) => {
      const target = reports.find((r) => r.id === reportId);
      if (!target) return null;
      let code: string | null = `HND-${Math.random()
        .toString(36)
        .slice(2, 10)
        .toUpperCase()}`;

      const msg: HandoverMessage = {
        id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        senderName: user.isGuest
          ? `Member ${user.memberCode.slice(-4)}`
          : user.name,
        senderId: user.id,
        senderRole: target.type === "found" ? "finder" : "owner",
        text: `Ownership verified! Use handover code ${code} when meeting up.`,
        timestamp: new Date().toISOString(),
        isVerificationAnswer: false,
      };

      if (!user.isGuest && isSupabaseConfigured) {
        const cloudCode = await syncClaimMutation({
          userId: user.id,
          report: target,
          action: "approve",
          message: msg,
        });
        if (cloudCode) {
          code = cloudCode;
          msg.text = `Ownership verified! Use handover code ${code} when meeting up.`;
        }
      }

      await postChatMessage(reportId, msg).catch(() => {});

      setReports((prev) => {
        const next = prev.map((r) =>
          r.id === reportId
            ? {
                ...r,
                claimStatus: "approved" as const,
                handoverCode: code,
                messages: mergeMessages(r.messages, [msg]),
              }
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
      return code;
    },
    [alerts, darkMode, persistLocal, reports, savedIds, user, visitedStops],
  );

  const rejectClaim = useCallback(
    async (reportId: string) => {
      const target = reports.find((r) => r.id === reportId);
      if (!target) return;
      if (!user.isGuest && isSupabaseConfigured) {
        await syncClaimMutation({
          userId: user.id,
          report: target,
          action: "reject",
        });
      }
      setReports((prev) => {
        const next = prev.map((r) =>
          r.id === reportId
            ? { ...r, claimStatus: "rejected" as const, handoverCode: null }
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
    },
    [alerts, darkMode, persistLocal, reports, savedIds, user, visitedStops],
  );

  const resolveClaim = useCallback(
    async (reportId: string, note: string) => {
      const target = reports.find((r) => r.id === reportId);
      if (!target) return;
      if (
        !user.isGuest &&
        isSupabaseConfigured &&
        target.claimStatus === "approved"
      ) {
        await syncClaimMutation({
          userId: user.id,
          report: target,
          action: "resolve",
        });
      }
      await resolveReport(reportId, note);
    },
    [reports, resolveReport, user],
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

  const unreadNotificationsCount = useMemo(
    () =>
      alerts.filter((a) => !a.isRead).length +
      reports.filter((r) => r.isMine && r.claimStatus === "pending").length,
    [alerts, reports],
  );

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
    usingDemoFallback,
    cloudError,
    pendingRecoveryModal,
    authModalOpen,
    reportModalOpen,
    reportModalInitialType,
    editingReport,
    unreadNotificationsCount,
    unreadMessagesCount,
    unreadByReport,
    roomPresence,
    setAuthModalOpen,
    setPendingRecoveryModal,
    openReportModal,
    closeReportModal,
    toggleDarkMode,
    toggleMatchAlerts,
    toggleSaved,
    isSaved,
    refreshData,
    signIn,
    signUp,
    signOut,
    sendPasswordReset,
    updatePassword,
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
