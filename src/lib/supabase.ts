import {
  createClient,
  type SupabaseClient,
  type User,
} from "@supabase/supabase-js";
import type {
  AccountStatePayload,
  AiMatchVerdict,
  ClaimStatus,
  HandoverMessage,
  ItemCategory,
  ItemPhoto,
  ItemReport,
  UserProfile,
  VisitedRouteStop,
  VisualSearchResult,
} from "@/types/refind";
import { findItemColor } from "@/types/refind";

const SUPABASE_URL = String(import.meta.env.VITE_SUPABASE_URL ?? "").trim();
const SUPABASE_ANON_KEY = String(
  import.meta.env.VITE_SUPABASE_ANON_KEY ?? "",
).trim();

function isPlaceholderValue(value: string): boolean {
  const lower = value.toLowerCase();
  return (
    !value ||
    lower.includes("your-project") ||
    lower.includes("your-public-anon-key") ||
    lower.includes("your-anon-key") ||
    lower.includes("your_supabase") ||
    lower.includes("placeholder") ||
    lower.includes("example.com") ||
    (value.includes("<") && value.includes(">"))
  );
}

function isValidSupabaseConfig(url: string, key: string): boolean {
  if (isPlaceholderValue(url) || isPlaceholderValue(key)) return false;
  if (key.length < 24) return false;
  try {
    const parsed = new URL(url);
    return (
      (parsed.protocol === "https:" || parsed.protocol === "http:") &&
      Boolean(parsed.hostname) &&
      !isPlaceholderValue(parsed.hostname)
    );
  } catch {
    return false;
  }
}

export const isSupabaseConfigured = isValidSupabaseConfig(
  SUPABASE_URL,
  SUPABASE_ANON_KEY,
);

let cachedClient: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured) return null;
  if (!cachedClient) {
    cachedClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return cachedClient;
}

export function profileFromSupabaseUser(user: User): UserProfile {
  const email = user.email ?? "";
  const fullName = user.user_metadata?.full_name;
  const name =
    typeof fullName === "string" && fullName.trim().length > 0
      ? fullName.trim()
      : email.split("@")[0] || "Member";
  const suffix = user.id.replace(/-/g, "").slice(0, 6).toUpperCase();
  return {
    id: user.id,
    name,
    memberCode: `RF-${suffix}`,
    email,
    isGuest: false,
    matchAlerts: true,
  };
}

function normalizeReporterName(name: unknown, isMine: boolean): string {
  if (isMine) return "You";
  if (typeof name === "string" && name.trim() && name !== "Campus User") {
    return name.trim();
  }
  return "Community Member";
}

function normalizeLocationNote(note: unknown): string {
  if (typeof note !== "string") return "";
  return note.trim();
}

export function normalizeItemReport(
  raw: Record<string, unknown>,
  overrides?: Partial<ItemReport>,
): ItemReport {
  const colorName = typeof raw.colorName === "string" ? raw.colorName : "Black";
  const colorMeta = findItemColor(colorName);
  const isMine = overrides?.isMine ?? raw.isMine === true;
  const photosRaw = Array.isArray(raw.photos) ? raw.photos : [];
  const photos: ItemPhoto[] = photosRaw
    .filter(
      (p): p is Record<string, unknown> => typeof p === "object" && p !== null,
    )
    .map((p) => ({
      label: typeof p.label === "string" ? p.label : "Item photo",
      remoteUrl: typeof p.remoteUrl === "string" ? p.remoteUrl : undefined,
      thumbnailUrl:
        typeof p.thumbnailUrl === "string" ? p.thumbnailUrl : undefined,
      storagePath:
        typeof p.storagePath === "string" ? p.storagePath : undefined,
      bytesBase64:
        typeof p.bytesBase64 === "string" ? p.bytesBase64 : undefined,
    }));

  const messagesRaw = Array.isArray(raw.messages) ? raw.messages : [];
  const messages: HandoverMessage[] = messagesRaw
    .filter(
      (m): m is Record<string, unknown> => typeof m === "object" && m !== null,
    )
    .map((m) => ({
      id: typeof m.id === "string" ? m.id : `msg-${Date.now()}`,
      senderName:
        typeof m.senderName === "string" && m.senderName !== "Campus User"
          ? m.senderName
          : "Community Member",
      senderId: typeof m.senderId === "string" ? m.senderId : "MEMBER",
      text: typeof m.text === "string" ? m.text : "",
      timestamp:
        typeof m.timestamp === "string"
          ? m.timestamp
          : new Date().toISOString(),
      isVerificationAnswer: m.isVerificationAnswer === true,
      suggestedMeetup:
        typeof m.suggestedMeetup === "string" ? m.suggestedMeetup : null,
    }));

  return {
    id: typeof raw.id === "string" ? raw.id : `rep-${Date.now()}`,
    caseCode: typeof raw.caseCode === "string" ? raw.caseCode : "RF-0000",
    type: raw.type === "found" ? "found" : "lost",
    status: raw.status === "reunited" ? "reunited" : "open",
    title: typeof raw.title === "string" ? raw.title : "Untitled item",
    category: (typeof raw.category === "string"
      ? raw.category
      : "accessories") as ItemCategory,
    colorName,
    colorValue:
      typeof raw.colorValue === "number" ? raw.colorValue : colorMeta.argb,
    brand: typeof raw.brand === "string" ? raw.brand : "Unbranded",
    description: typeof raw.description === "string" ? raw.description : "",
    photos,
    visualTags: Array.isArray(raw.visualTags)
      ? raw.visualTags.map(String)
      : [],
    buildingId: typeof raw.buildingId === "string" ? raw.buildingId : "",
    locationNote: normalizeLocationNote(raw.locationNote),
    x: typeof raw.x === "number" ? raw.x : 175,
    y: typeof raw.y === "number" ? raw.y : 120,
    lat: typeof raw.lat === "number" ? raw.lat : 31.2304,
    lng: typeof raw.lng === "number" ? raw.lng : 121.4737,
    occurredAt:
      typeof raw.occurredAt === "string"
        ? raw.occurredAt
        : new Date().toISOString(),
    createdAt:
      typeof raw.createdAt === "string"
        ? raw.createdAt
        : new Date().toISOString(),
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : undefined,
    routeZoneIds: Array.isArray(raw.routeZoneIds)
      ? raw.routeZoneIds.map(String)
      : [],
    reporterName: normalizeReporterName(raw.reporterName, isMine),
    reporterId: typeof raw.reporterId === "string" ? raw.reporterId : "CLOUD",
    isMine,
    verificationQuestion:
      typeof raw.verificationQuestion === "string"
        ? raw.verificationQuestion
        : "",
    verifiedByCurrentUser: raw.verifiedByCurrentUser === true,
    claimStatus: (typeof raw.claimStatus === "string"
      ? raw.claimStatus
      : "none") as ClaimStatus,
    handoverCode:
      typeof raw.handoverCode === "string" ? raw.handoverCode : null,
    flagged: raw.flagged === true,
    flagReason: typeof raw.flagReason === "string" ? raw.flagReason : null,
    messages,
    resolvedAt: typeof raw.resolvedAt === "string" ? raw.resolvedAt : null,
    resolutionNote:
      typeof raw.resolutionNote === "string" ? raw.resolutionNote : null,
    ...overrides,
  };
}

const claimIdsByReport = new Map<string, string>();

export async function browsePublicReports(
  firstPageOnly = false,
): Promise<ItemReport[]> {
  const client = getSupabaseClient();
  if (!client) return [];

  const all: ItemReport[] = [];
  let cursor: string | null = null;

  while (true) {
    let payload: {
      reports?: Array<Record<string, unknown>>;
      nextCursor?: string | null;
    } | null = null;

    const { data, error } = await client.functions.invoke("browse-reports", {
      body: cursor ? { before: cursor } : {},
    });

    if (!error && data) {
      payload = data as {
        reports?: Array<Record<string, unknown>>;
        nextCursor?: string | null;
      };
    } else {
      // Fallback via same-origin Express proxy to avoid browser CORS / preflight blocks
      const { data: sessionData } = await client.auth
        .getSession()
        .catch(() => ({ data: { session: null } }));
      const accessToken = sessionData.session?.access_token;
      const proxyRes = await fetch("/api/supabase/browse-reports", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify(cursor ? { before: cursor } : {}),
      }).catch(() => null);

      if (proxyRes?.ok) {
        payload = (await proxyRes.json()) as {
          reports?: Array<Record<string, unknown>>;
          nextCursor?: string | null;
        };
      } else {
        throw new Error(error?.message || "Could not load public listings.");
      }
    }

    const rows = Array.isArray(payload?.reports) ? payload.reports : [];
    for (const r of rows) {
      all.push(normalizeItemReport(r));
    }
    const nextCursor = payload?.nextCursor ?? null;
    if (firstPageOnly || !nextCursor || rows.length === 0) break;
    cursor = nextCursor;
  }

  return all;
}

export async function loadMyCloudReports(
  userId: string,
): Promise<ItemReport[]> {
  const client = getSupabaseClient();
  if (!client) return [];

  const { data: rows, error } = await client
    .from("user_reports")
    .select("report_payload, created_at")
    .eq("owner_id", userId)
    .order("updated_at", { ascending: false });

  if (error) throw new Error(error.message);

  const payloads: Array<Record<string, unknown>> = [];
  const allPaths = new Set<string>();
  const thumbPaths = new Set<string>();

  for (const row of rows ?? []) {
    const payload = { ...(row.report_payload as Record<string, unknown>) };
    payload.isMine = true;
    payload.createdAt = row.created_at;
    const rawPhotos = Array.isArray(payload.photos) ? payload.photos : [];
    let first = true;
    for (const p of rawPhotos) {
      if (typeof p === "object" && p !== null) {
        const sp = (p as Record<string, unknown>).storagePath;
        if (typeof sp === "string" && sp.startsWith(`${userId}/`)) {
          allPaths.add(sp);
          if (first) {
            thumbPaths.add(sp);
            first = false;
          }
        }
      }
    }
    payloads.push(payload);
  }

  const signedUrls = new Map<string, string>();
  if (allPaths.size > 0) {
    const { data: signedList, error: signErr } = await client.storage
      .from("report-photos")
      .createSignedUrls(Array.from(allPaths), 3600);
    if (!signErr && signedList) {
      for (const item of signedList) {
        if (item.path && item.signedUrl) {
          signedUrls.set(item.path, item.signedUrl);
        }
      }
    }
  }

  const thumbUrls = new Map<string, string>();
  await Promise.all(
    Array.from(thumbPaths).map(async (path) => {
      try {
        const { data } = await client.storage
          .from("report-photos")
          .createSignedUrl(path, 3600, {
            transform: {
              width: 720,
              height: 720,
              resize: "contain",
              quality: 75,
            },
          });
        if (data?.signedUrl) thumbUrls.set(path, data.signedUrl);
      } catch {
        // ignore thumbnail optimization fallback
      }
    }),
  );

  return payloads.map((payload) => {
    const rawPhotos = Array.isArray(payload.photos) ? payload.photos : [];
    let first = true;
    payload.photos = rawPhotos.map((p) => {
      if (typeof p !== "object" || p === null) return p;
      const copy = { ...(p as Record<string, unknown>) };
      const sp = copy.storagePath;
      if (typeof sp === "string" && signedUrls.has(sp)) {
        copy.remoteUrl = signedUrls.get(sp);
        if (first && thumbUrls.has(sp)) {
          copy.thumbnailUrl = thumbUrls.get(sp);
        }
        first = false;
      }
      return copy;
    });
    return normalizeItemReport(payload, { isMine: true });
  });
}

export async function loadAccountWorkspace(user: User): Promise<{
  reports: ItemReport[];
  accountState: Partial<AccountStatePayload>;
}> {
  const client = getSupabaseClient();
  if (!client) return { reports: [], accountState: {} };

  const [stateRes, myReports, publicReports, claimsRes] = await Promise.all([
    client
      .from("user_account_state")
      .select("state")
      .eq("owner_id", user.id)
      .maybeSingle(),
    loadMyCloudReports(user.id),
    browsePublicReports(false).catch(() => [] as ItemReport[]),
    client
      .from("report_claims")
      .select(
        "id, report_id, report_owner_id, claimant_id, status, verified_by_claimant, handover_code",
      )
      .or(`report_owner_id.eq.${user.id},claimant_id.eq.${user.id}`)
      .order("updated_at", { ascending: false }),
  ]);

  const claims = claimsRes.data ?? [];
  const claimIds = claims.map((c) => c.id as string);
  const messagesByClaim = new Map<string, HandoverMessage[]>();

  if (claimIds.length > 0) {
    const { data: msgRows } = await client
      .from("report_claim_messages")
      .select(
        "id, claim_id, sender_name, sender_id, body, is_verification_answer, suggested_meetup, created_at",
      )
      .in("claim_id", claimIds)
      .order("created_at");

    for (const m of msgRows ?? []) {
      const cid = m.claim_id as string;
      const list = messagesByClaim.get(cid) ?? [];
      list.push({
        id: m.id as string,
        senderName:
          m.sender_id === user.id
            ? "You"
            : normalizeReporterName(m.sender_name, false),
        senderId: m.sender_id as string,
        text: m.body as string,
        timestamp: m.created_at as string,
        isVerificationAnswer: m.is_verification_answer === true,
        suggestedMeetup: (m.suggested_meetup as string | null) ?? null,
      });
      messagesByClaim.set(cid, list);
    }
  }

  const byId = new Map<string, ItemReport>();
  for (const r of [...myReports, ...publicReports]) {
    byId.set(r.id, r);
  }

  for (const c of claims) {
    const ownerId = c.report_owner_id as string;
    const reportId = c.report_id as string;
    const isOwner = ownerId === user.id;
    const targetId = isOwner ? reportId : `cloud-${ownerId}-${reportId}`;
    const existing = byId.get(targetId);
    if (!existing) continue;

    const claimId = c.id as string;
    const claimStatus = c.status as ClaimStatus;
    if (claimStatus === "rejected" || claimStatus === "resolved") {
      claimIdsByReport.delete(targetId);
    } else {
      claimIdsByReport.set(targetId, claimId);
    }

    byId.set(targetId, {
      ...existing,
      claimStatus,
      verifiedByCurrentUser: c.verified_by_claimant === true,
      handoverCode: (c.handover_code as string | null) ?? null,
      messages: messagesByClaim.get(claimId) ?? [],
    });
  }

  return {
    reports: Array.from(byId.values()),
    accountState:
      (stateRes.data?.state as Partial<AccountStatePayload> | undefined) ?? {},
  };
}

export async function syncAccountStateToCloud(
  userId: string,
  state: AccountStatePayload,
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  await client.from("user_account_state").upsert(
    {
      owner_id: userId,
      state,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "owner_id" },
  );
}

export async function saveAndIndexCloudReport(
  userId: string,
  report: ItemReport,
  newPhotoBlobs: Map<number, Blob>,
): Promise<ItemReport> {
  const client = getSupabaseClient();
  if (!client) throw new Error("Supabase is not configured.");

  const photoRefs: Array<{ photoKey: string; path: string }> = [];
  const updatedPhotos: ItemPhoto[] = [];

  for (let i = 0; i < report.photos.length; i++) {
    const photo = report.photos[i];
    const photoKey = `photo-${i}`;
    let path = photo.storagePath;

    if (!path || !path.startsWith(`${userId}/${report.id}/`)) {
      const blob = newPhotoBlobs.get(i);
      if (!blob) {
        throw new Error(`Missing image data for photo ${i + 1}.`);
      }
      if (blob.size > 6 * 1024 * 1024) {
        throw new Error("A photo exceeds the 6 MB storage limit.");
      }
      path = `${userId}/${report.id}/${photoKey}.img`;
      const { error: uploadErr } = await client.storage
        .from("report-photos")
        .upload(path, blob, {
          contentType: blob.type || "image/jpeg",
          upsert: true,
        });
      if (uploadErr) {
        throw new Error(`Photo upload failed: ${uploadErr.message}`);
      }
    }

    photoRefs.push({ photoKey, path });
    updatedPhotos.push({
      label: photo.label,
      storagePath: path,
      remoteUrl: photo.remoteUrl,
      thumbnailUrl: photo.thumbnailUrl,
    });
  }

  const cleanReport: ItemReport = {
    ...report,
    photos: updatedPhotos.map(({ label, storagePath }) => ({
      label,
      storagePath,
    })),
  };

  const { error: upsertErr } = await client.from("user_reports").upsert(
    {
      owner_id: userId,
      report_id: cleanReport.id,
      report_payload: cleanReport,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "owner_id,report_id" },
  );
  if (upsertErr) {
    throw new Error(`Could not save report: ${upsertErr.message}`);
  }

  const { error: indexErr } = await client.functions.invoke("index-report", {
    body: {
      report: cleanReport,
      photos: photoRefs,
    },
  });
  if (indexErr) {
    throw new Error(
      `Report saved, but AI indexing failed: ${indexErr.message}`,
    );
  }

  return {
    ...report,
    photos: updatedPhotos,
  };
}

export async function deleteCloudReport(reportId: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  const { error } = await client.functions.invoke("delete-report", {
    body: { reportId },
  });
  if (error) {
    throw new Error(error.message || "Could not delete report.");
  }
}

export async function searchPhotoInCloud(params: {
  userId: string;
  photoBlob?: Blob;
  queryProfile?: Record<string, unknown>;
  lat: number;
  lng: number;
  areaRadiusMeters: number;
  routeStops: VisitedRouteStop[];
  reportType: "lost" | "found" | "all";
}): Promise<VisualSearchResult> {
  const client = getSupabaseClient();
  if (!client) throw new Error("Supabase is not configured.");

  let queryPath: string | undefined;
  if (!params.queryProfile) {
    if (!params.photoBlob) {
      throw new Error("A search photo is required.");
    }
    const ext = params.photoBlob.type === "image/png" ? "png" : "jpg";
    queryPath = `${params.userId}/queries/query-${Date.now()}.${ext}`;
    const { error: uploadErr } = await client.storage
      .from("report-photos")
      .upload(queryPath, params.photoBlob, {
        contentType: params.photoBlob.type || "image/jpeg",
        upsert: false,
      });
    if (uploadErr) {
      throw new Error(`Query photo upload failed: ${uploadErr.message}`);
    }
  }

  try {
    const { data, error } = await client.functions.invoke("search-photo", {
      body: {
        ...(queryPath ? { queryPath } : {}),
        ...(params.queryProfile ? { queryProfile: params.queryProfile } : {}),
        lat: params.lat,
        lng: params.lng,
        areaRadiusMeters: Math.max(
          100,
          Math.min(10000, Math.round(params.areaRadiusMeters)),
        ),
        reportType: params.reportType,
        routeStops: params.routeStops.map((s) => ({ lat: s.lat, lng: s.lng })),
      },
    });
    if (error) {
      throw new Error(error.message || "Photo search failed.");
    }
    const payload = data as {
      nearby?: Array<{
        report: Record<string, unknown>;
        resultGroup: "nearby" | "outside_area";
        retrievalScore: number;
        distanceMeters: number;
      }>;
      outsideAreaSuggestions?: Array<{
        report: Record<string, unknown>;
        resultGroup: "nearby" | "outside_area";
        retrievalScore: number;
        distanceMeters: number;
      }>;
      checkedReports?: number;
      indexedSearchIsExhaustive?: boolean;
      queryProfile?: Record<string, unknown>;
    };

    return {
      nearby: (payload.nearby ?? []).map((item) => ({
        report: normalizeItemReport(item.report),
        resultGroup: item.resultGroup,
        retrievalScore: item.retrievalScore,
        distanceMeters: item.distanceMeters,
      })),
      outsideAreaSuggestions: (payload.outsideAreaSuggestions ?? []).map(
        (item) => ({
          report: normalizeItemReport(item.report),
          resultGroup: item.resultGroup,
          retrievalScore: item.retrievalScore,
          distanceMeters: item.distanceMeters,
        }),
      ),
      checkedReports: payload.checkedReports ?? 0,
      isExhaustive: payload.indexedSearchIsExhaustive === true,
      queryProfile: payload.queryProfile ?? {},
    };
  } catch (err) {
    if (queryPath) {
      await client.storage
        .from("report-photos")
        .remove([queryPath])
        .catch(() => {});
    }
    throw err;
  }
}

function parseAiVerdict(payload: Record<string, unknown>): AiMatchVerdict {
  const confidence = Math.max(
    0,
    Math.min(100, Math.round(Number(payload.confidence ?? 0))),
  );
  const verdict = String(payload.verdict ?? "Uncertain");
  const isSameItem =
    payload.is_same_item === true &&
    confidence >= 65 &&
    verdict !== "Different Item" &&
    verdict !== "Uncertain";

  return {
    isSameItem,
    confidence,
    verdict,
    detectedQueryItem:
      typeof payload.detected_query_item === "string" &&
      payload.detected_query_item.trim()
        ? payload.detected_query_item.trim()
        : undefined,
    matchingFeatures: Array.isArray(payload.matching_features)
      ? payload.matching_features.map(String)
      : [],
    differences: Array.isArray(payload.differences)
      ? payload.differences.map(String)
      : [],
    reasoning: String(payload.reasoning ?? ""),
    model: String(payload.model ?? "Gemini Vision"),
  };
}

export async function verifyCompositeWithAi(params: {
  compositeBase64?: string;
  queryImageBase64?: string;
  queryMimeType?: string;
  candidateImageBase64?: string;
  candidateMimeType?: string;
  queryTitle: string;
  candidateTitle: string;
}): Promise<AiMatchVerdict> {
  const client = getSupabaseClient();
  if (client && params.compositeBase64) {
    const { data: sessionData } = await client.auth.getSession();
    if (sessionData.session) {
      const { data, error } = await client.functions.invoke("verify-photo", {
        body: {
          compositeImageBase64: params.compositeBase64,
          queryTitle: params.queryTitle,
          candidateTitle: params.candidateTitle,
        },
      });
      if (!error && data) {
        return parseAiVerdict(data as Record<string, unknown>);
      }
    }
  }

  // Server-side foreground product verification (Gemini Vision primary, Zhipu fallback)
  const res = await fetch("/api/vision/verify", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ...(params.queryImageBase64 && params.candidateImageBase64
        ? {
            queryImageBase64: params.queryImageBase64,
            queryMimeType: params.queryMimeType ?? "image/jpeg",
            candidateImageBase64: params.candidateImageBase64,
            candidateMimeType: params.candidateMimeType ?? "image/jpeg",
          }
        : {}),
      ...(params.compositeBase64
        ? { compositeImageBase64: params.compositeBase64 }
        : {}),
      queryTitle: params.queryTitle,
      candidateTitle: params.candidateTitle,
    }),
  });
  const payload = (await res.json()) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(
      typeof payload.error === "string"
        ? payload.error
        : "AI verification failed.",
    );
  }
  return parseAiVerdict(payload);
}

export async function matchProductsWithAi(params: {
  queryImageBase64: string;
  queryMimeType?: string;
  candidates: Array<{
    id: string;
    title: string;
    imageBase64: string;
    mimeType?: string;
  }>;
}): Promise<{
  verdicts: Record<string, AiMatchVerdict>;
  failedCount: number;
  error?: string;
}> {
  const res = await fetch("/api/vision/match", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      queryImageBase64: params.queryImageBase64,
      queryMimeType: params.queryMimeType ?? "image/jpeg",
      candidates: params.candidates.map((c) => ({
        id: c.id,
        title: c.title,
        imageBase64: c.imageBase64,
        mimeType: c.mimeType ?? "image/jpeg",
      })),
    }),
  });

  const payload = (await res.json()) as {
    results?: Array<{ id: string; verdict: Record<string, unknown> }>;
    failedCount?: number;
    error?: string;
  };

  if (!res.ok) {
    throw new Error(payload.error || "AI product matching failed.");
  }

  const verdicts: Record<string, AiMatchVerdict> = {};
  for (const row of payload.results ?? []) {
    if (row?.id && row.verdict) {
      verdicts[row.id] = parseAiVerdict(row.verdict);
    }
  }

  return {
    verdicts,
    failedCount: Number(payload.failedCount ?? 0),
    error: payload.error,
  };
}

export async function syncClaimMutation(params: {
  userId: string;
  report: ItemReport;
  action: "verify" | "message" | "approve" | "reject" | "resolve";
  message?: HandoverMessage;
}): Promise<string | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  const { userId, report, action, message } = params;
  let claimId = claimIdsByReport.get(report.id);

  if (!claimId && !report.isMine) {
    const { data, error } = await client.rpc("create_report_claim", {
      p_public_id: report.id,
    });
    if (error || typeof data !== "string" || !data) {
      throw new Error(error?.message || "Could not start claim on this item.");
    }
    claimId = data;
    claimIdsByReport.set(report.id, claimId);
  } else if (!claimId && report.isMine) {
    const { data: row } = await client
      .from("report_claims")
      .select("id")
      .eq("report_owner_id", userId)
      .eq("report_id", report.id)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!row?.id) return null;
    claimId = row.id as string;
    claimIdsByReport.set(report.id, claimId);
  }

  if (!claimId) return null;

  let handoverCode: string | null = null;
  if (action === "approve") {
    const { data: code, error } = await client.rpc("set_report_claim_status", {
      p_claim_id: claimId,
      p_status: "approved",
    });
    if (error || typeof code !== "string" || !code) {
      throw new Error(error?.message || "Could not approve claim.");
    }
    handoverCode = code;
  }

  if (message) {
    const syncedText =
      action === "approve" && handoverCode
        ? message.text.replace(/HND-[A-Za-z0-9-]+/g, handoverCode)
        : message.text;
    const { error } = await client.rpc("post_report_claim_message", {
      p_claim_id: claimId,
      p_message_id: message.id,
      p_body: syncedText,
      p_is_verification_answer: message.isVerificationAnswer,
      p_suggested_meetup: message.suggestedMeetup ?? null,
    });
    if (error) {
      throw new Error(error.message || "Could not send message.");
    }
  }

  if (action === "reject" || action === "resolve") {
    const status = action === "reject" ? "rejected" : "resolved";
    const { error } = await client.rpc("set_report_claim_status", {
      p_claim_id: claimId,
      p_status: status,
    });
    if (error) {
      throw new Error(error.message || "Could not update claim status.");
    }
    claimIdsByReport.delete(report.id);
  }

  if (report.isMine) {
    await saveAndIndexCloudReport(
      userId,
      {
        ...report,
        handoverCode: handoverCode ?? report.handoverCode,
      },
      new Map(),
    ).catch(() => {});
  }

  return handoverCode;
}
