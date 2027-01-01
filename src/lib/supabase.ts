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
  ReportClaim,
  UserProfile,
  VisitedRouteStop,
  VisualSearchResult,
} from "@/types/refind";
import { findItemColor } from "@/types/refind";
import { detectUserInChina, isInChinaLocation } from "@/lib/geo";
import { stitchComparisonPairBase64 } from "@/lib/matching";
import { isAndroidApp } from "@/lib/runtime";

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
        ...(isAndroidApp ? { flowType: "pkce" as const } : {}),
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
    lat: typeof raw.lat === "number" ? raw.lat : 40.7359,
    lng: typeof raw.lng === "number" ? raw.lng : -73.9911,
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
    custodyStatus:
      raw.custodyStatus === "with_finder" ||
      raw.custodyStatus === "handed_to_desk"
        ? raw.custodyStatus
        : undefined,
    custodyLocation:
      typeof raw.custodyLocation === "string" && raw.custodyLocation.trim()
        ? raw.custodyLocation.trim()
        : undefined,
    contactPreference:
      raw.contactPreference === "in_app_chat" ||
      raw.contactPreference === "public_meetup" ||
      raw.contactPreference === "desk_dropoff"
        ? raw.contactPreference
        : undefined,
    rewardOffered: raw.rewardOffered === true,
    rewardLabel:
      typeof raw.rewardLabel === "string" && raw.rewardLabel.trim()
        ? raw.rewardLabel.trim()
        : undefined,
    privateProofNote:
      typeof raw.privateProofNote === "string" && raw.privateProofNote.trim()
        ? raw.privateProofNote.trim()
        : undefined,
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

export async function browsePublicReportsPage(
  cursor?: string | null,
): Promise<{
  reports: ItemReport[];
  nextCursor: string | null;
}> {
  const client = getSupabaseClient();
  if (!client) return { reports: [], nextCursor: null };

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
    if (isAndroidApp) {
      throw new Error(await extractFunctionErrorMessage(error));
    }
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
  return {
    reports: rows.map((r) => normalizeItemReport(r)),
    nextCursor: payload?.nextCursor ?? null,
  };
}

export async function browsePublicReports(
  firstPageOnly = false,
): Promise<ItemReport[]> {
  const client = getSupabaseClient();
  if (!client) return [];

  const all: ItemReport[] = [];
  let cursor: string | null = null;

  while (true) {
    const page = await browsePublicReportsPage(cursor);
    all.push(...page.reports);
    if (firstPageOnly || !page.nextCursor || page.reports.length === 0) break;
    cursor = page.nextCursor;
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

function sortClaimsForView(claims: ReportClaim[]): ReportClaim[] {
  const rank = (status: ReportClaim["status"]) =>
    status === "approved"
      ? 0
      : status === "pending"
        ? 1
        : status === "resolved"
          ? 2
          : 3;
  return [...claims].sort((a, b) => {
    const diff = rank(a.status) - rank(b.status);
    if (diff !== 0) return diff;
    return b.updatedAt.localeCompare(a.updatedAt);
  });
}

export async function loadAccountWorkspace(user: User): Promise<{
  reports: ItemReport[];
  accountState: Partial<AccountStatePayload>;
  nextPublicCursor: string | null;
  publicFeedError?: string;
}> {
  const client = getSupabaseClient();
  if (!client) return { reports: [], accountState: {}, nextPublicCursor: null };

  const claimsQueryPrimary = client
    .from("report_claims")
    .select(
      "id, report_id, report_owner_id, claimant_id, claimant_name, status, verified_by_claimant, proof_photo_path, handover_photo_path, handover_note, handover_code, created_at, updated_at",
    )
    .or(`report_owner_id.eq.${user.id},claimant_id.eq.${user.id}`)
    .order("updated_at", { ascending: false });

  const [stateRes, myReports, publicPage, initialClaimsRes, claimedSummariesRes] =
    await Promise.all([
      client
        .from("user_account_state")
        .select("state")
        .eq("owner_id", user.id)
        .maybeSingle(),
      loadMyCloudReports(user.id),
      browsePublicReportsPage(null).catch(() => null),
      claimsQueryPrimary,
      client.rpc("get_claimed_report_summaries").then(
        (res) => res,
        () => ({ data: null, error: null }),
      ),
    ]);
  const publicReports = publicPage?.reports ?? [];

  let claimsRows: Array<Record<string, unknown>> =
    (initialClaimsRes.data as Array<Record<string, unknown>> | null) ?? [];
  if (initialClaimsRes.error) {
    const midClaimsRes = await client
      .from("report_claims")
      .select(
        "id, report_id, report_owner_id, claimant_id, claimant_name, status, verified_by_claimant, proof_photo_path, handover_code, created_at, updated_at",
      )
      .or(`report_owner_id.eq.${user.id},claimant_id.eq.${user.id}`)
      .order("updated_at", { ascending: false });
    if (midClaimsRes.error) {
      const fallbackClaimsRes = await client
        .from("report_claims")
        .select(
          "id, report_id, report_owner_id, claimant_id, status, verified_by_claimant, handover_code, created_at, updated_at",
        )
        .or(`report_owner_id.eq.${user.id},claimant_id.eq.${user.id}`)
        .order("updated_at", { ascending: false });
      claimsRows =
        (fallbackClaimsRes.data as Array<Record<string, unknown>> | null) ?? [];
    } else {
      claimsRows =
        (midClaimsRes.data as Array<Record<string, unknown>> | null) ?? [];
    }
  }

  const claimIds = claimsRows.map((c) => String(c.id));
  let msgRows: Array<Record<string, unknown>> = [];

  if (claimIds.length > 0) {
    const msgRes = await client
      .from("report_claim_messages")
      .select(
        "id, claim_id, sender_name, sender_id, body, is_verification_answer, suggested_meetup, proof_photo_path, created_at",
      )
      .in("claim_id", claimIds)
      .order("created_at");

    if (msgRes.error) {
      const fallbackMsgRes = await client
        .from("report_claim_messages")
        .select(
          "id, claim_id, sender_name, sender_id, body, is_verification_answer, suggested_meetup, created_at",
        )
        .in("claim_id", claimIds)
        .order("created_at");
      msgRows =
        (fallbackMsgRes.data as Array<Record<string, unknown>> | null) ?? [];
    } else {
      msgRows = (msgRes.data as Array<Record<string, unknown>> | null) ?? [];
    }
  }

  // Collect private proof and handover security photo storage paths (only visible to owner/claimant via RLS)
  const proofPaths = new Set<string>();
  for (const c of claimsRows) {
    if (typeof c.proof_photo_path === "string" && c.proof_photo_path) {
      proofPaths.add(c.proof_photo_path);
    }
    if (typeof c.handover_photo_path === "string" && c.handover_photo_path) {
      proofPaths.add(c.handover_photo_path);
    }
  }
  for (const m of msgRows) {
    if (typeof m.proof_photo_path === "string" && m.proof_photo_path) {
      proofPaths.add(m.proof_photo_path);
    }
  }

  const signedProofUrls = new Map<string, string>();
  if (proofPaths.size > 0) {
    const pathList = Array.from(proofPaths);
    const { data: signedList, error: signErr } = await client.storage
      .from("report-photos")
      .createSignedUrls(pathList, 3600);
    if (!signErr && signedList) {
      for (const item of signedList) {
        if (item.path && item.signedUrl) {
          signedProofUrls.set(item.path, item.signedUrl);
        }
      }
    } else {
      await Promise.all(
        pathList.map(async (p) => {
          const { data } = await client.storage
            .from("report-photos")
            .createSignedUrl(p, 3600)
            .catch(() => ({ data: null }));
          if (data?.signedUrl) signedProofUrls.set(p, data.signedUrl);
        }),
      );
    }
  }

  const messagesByClaim = new Map<string, HandoverMessage[]>();
  for (const m of msgRows) {
    const cid = String(m.claim_id ?? "");
    if (!cid) continue;
    const list = messagesByClaim.get(cid) ?? [];
    const proofPath =
      typeof m.proof_photo_path === "string" ? m.proof_photo_path : null;
    list.push({
      id: String(m.id ?? ""),
      claimId: cid,
      senderName:
        m.sender_id === user.id
          ? "You"
          : normalizeReporterName(m.sender_name, false),
      senderId: String(m.sender_id ?? ""),
      text: String(m.body ?? ""),
      timestamp: String(m.created_at ?? new Date().toISOString()),
      isVerificationAnswer: m.is_verification_answer === true,
      suggestedMeetup:
        typeof m.suggested_meetup === "string" ? m.suggested_meetup : null,
      proofPhotoPath: proofPath,
      proofPhotoUrl: proofPath ? (signedProofUrls.get(proofPath) ?? null) : null,
    });
    messagesByClaim.set(cid, list);
  }

  const claimedSummaries = Array.isArray(claimedSummariesRes?.data)
    ? (claimedSummariesRes.data as Array<Record<string, unknown>>)
    : [];
  const claimedPhotosByReport = new Map<
    string,
    Array<{ label: string; storagePath: string }>
  >();
  const claimedPhotoPaths = new Set<string>();

  for (const summary of claimedSummaries) {
    const publicId =
      typeof summary.public_id === "string" ? summary.public_id : "";
    const ownerId =
      typeof summary.report_owner_id === "string"
        ? summary.report_owner_id
        : "";
    const reportId =
      typeof summary.report_id === "string" ? summary.report_id : "";
    if (!publicId || !ownerId || !reportId || !Array.isArray(summary.photos)) {
      continue;
    }

    const pathPrefix = `${ownerId}/${reportId}/`;
    const photos = summary.photos.flatMap((photo) => {
      if (typeof photo !== "object" || photo === null) return [];
      const photoRecord = photo as Record<string, unknown>;
      const path = photoRecord.storagePath;
      if (typeof path !== "string" || !path.startsWith(pathPrefix)) return [];
      claimedPhotoPaths.add(path);
      return [
        {
          label:
            typeof photoRecord.label === "string"
              ? photoRecord.label
              : "Item photo",
          storagePath: path,
        },
      ];
    });
    claimedPhotosByReport.set(publicId, photos);
  }

  const claimedPhotoUrls = new Map<string, string>();
  if (claimedPhotoPaths.size > 0) {
    const paths = Array.from(claimedPhotoPaths);
    const { data: signedPhotos } = await client.storage
      .from("report-photos")
      .createSignedUrls(paths, 3600);

    for (const photo of signedPhotos ?? []) {
      if (photo.path && photo.signedUrl) {
        claimedPhotoUrls.set(photo.path, photo.signedUrl);
      }
    }

    const unsignedPaths = paths.filter((path) => !claimedPhotoUrls.has(path));
    await Promise.all(
      unsignedPaths.map(async (path) => {
        const { data, error } = await client.storage
          .from("report-photos")
          .createSignedUrl(path, 3600);
        if (error) {
          console.error(
            `Could not sign claimed item photo: ${error.message}`,
          );
          return;
        }
        if (data?.signedUrl) claimedPhotoUrls.set(path, data.signedUrl);
      }),
    );
  }

  const byId = new Map<string, ItemReport>();
  for (const r of [...myReports, ...publicReports]) {
    byId.set(r.id, r);
  }

  for (const summary of claimedSummaries) {
    const pubId = typeof summary.public_id === "string" ? summary.public_id : "";
    if (!pubId || byId.has(pubId)) continue;
    byId.set(
      pubId,
      normalizeItemReport(
        {
          id: pubId,
          caseCode: summary.case_code,
          type: "found",
          status: summary.status === "reunited" ? "reunited" : "open",
          title: summary.title,
          category: summary.category,
          colorName: summary.color_name,
          brand: summary.brand,
          description: summary.description,
          photos: (claimedPhotosByReport.get(pubId) ?? []).map((photo) => ({
            ...photo,
            remoteUrl: claimedPhotoUrls.get(photo.storagePath),
          })),
          occurredAt: summary.occurred_at,
          createdAt: summary.created_at,
          locationNote: "Handed over",
          reporterName: "Community Member",
          reporterId: "CLOUD",
        },
        { isMine: false },
      ),
    );
  }

  const claimsByReport = new Map<string, ReportClaim[]>();
  for (const c of claimsRows) {
    const ownerId = String(c.report_owner_id ?? "");
    const reportId = String(c.report_id ?? "");
    const claimantId = String(c.claimant_id ?? "");
    const isOwner = ownerId === user.id;
    const targetId = isOwner ? reportId : `cloud-${ownerId}-${reportId}`;
    if (!byId.has(targetId)) continue;

    const claimId = String(c.id ?? "");
    const claimStatus = String(c.status ?? "pending") as Exclude<
      ClaimStatus,
      "none"
    >;
    if (claimStatus === "rejected" || claimStatus === "resolved") {
      claimIdsByReport.delete(targetId);
    } else if (!isOwner) {
      claimIdsByReport.set(targetId, claimId);
    }

    const msgs = messagesByClaim.get(claimId) ?? [];
    const verificationMsg = msgs.find((m) => m.isVerificationAnswer);
    const claimProofPath =
      typeof c.proof_photo_path === "string"
        ? c.proof_photo_path
        : (msgs.find((m) => m.proofPhotoPath && m.senderId === claimantId)
            ?.proofPhotoPath ?? null);
    const claimProofUrl = claimProofPath
      ? (signedProofUrls.get(claimProofPath) ?? null)
      : (msgs.find((m) => m.proofPhotoUrl && m.senderId === claimantId)
          ?.proofPhotoUrl ?? null);

    const handoverPhotoPath =
      typeof c.handover_photo_path === "string"
        ? c.handover_photo_path
        : (msgs.find(
            (m) =>
              m.proofPhotoPath &&
              m.senderId === ownerId &&
              m.proofPhotoPath.includes("/handover-"),
          )?.proofPhotoPath ?? null);
    const handoverPhotoUrl = handoverPhotoPath
      ? (signedProofUrls.get(handoverPhotoPath) ?? null)
      : null;

    const rawClaimantName =
      typeof c.claimant_name === "string" && c.claimant_name.trim()
        ? c.claimant_name.trim()
        : verificationMsg?.senderName && verificationMsg.senderName !== "You"
          ? verificationMsg.senderName
          : "Claimant";

    const reportClaim: ReportClaim = {
      id: claimId,
      reportId: targetId,
      claimantId,
      claimantName: isOwner ? rawClaimantName : "You",
      status: claimStatus,
      verifiedByClaimant: c.verified_by_claimant === true,
      verificationAnswer: verificationMsg?.text ?? null,
      proofPhotoPath: claimProofPath,
      proofPhotoUrl: claimProofUrl,
      handoverPhotoPath,
      handoverPhotoUrl,
      handoverNote:
        typeof c.handover_note === "string" ? c.handover_note : null,
      handoverCode:
        typeof c.handover_code === "string" ? c.handover_code : null,
      createdAt: String(c.created_at ?? new Date().toISOString()),
      updatedAt: String(c.updated_at ?? new Date().toISOString()),
      messages: msgs,
    };

    const existingList = claimsByReport.get(targetId) ?? [];
    existingList.push(reportClaim);
    claimsByReport.set(targetId, existingList);
  }

  for (const [targetId, rawClaims] of claimsByReport.entries()) {
    const existing = byId.get(targetId);
    if (!existing) continue;
    const sorted = sortClaimsForView(rawClaims);

    if (existing.isMine) {
      const approved = sorted.find((c) => c.status === "approved");
      const pending = sorted.find((c) => c.status === "pending");
      const summaryStatus: ClaimStatus = approved
        ? "approved"
        : pending
          ? "pending"
          : (sorted[0]?.status ?? "none");
      byId.set(targetId, {
        ...existing,
        claims: sorted,
        claimStatus: summaryStatus,
        handoverCode: approved?.handoverCode ?? null,
      });
    } else {
      const myClaim = sorted[0];
      byId.set(targetId, {
        ...existing,
        claims: sorted,
        claimStatus: myClaim?.status ?? "none",
        verifiedByCurrentUser: myClaim?.verifiedByClaimant === true,
        handoverCode: myClaim?.handoverCode ?? null,
        messages: myClaim?.messages ?? [],
      });
    }
  }

  return {
    reports: Array.from(byId.values()),
    accountState:
      (stateRes.data?.state as Partial<AccountStatePayload> | undefined) ?? {},
    nextPublicCursor: publicPage?.nextCursor ?? null,
    publicFeedError: publicPage ? undefined : "Could not load community reports. Some cases may be missing.",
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
      const contentType =
        blob.type && blob.type.startsWith("image/") ? blob.type : "image/jpeg";
      const { error: uploadErr } = await client.storage
        .from("report-photos")
        .upload(path, blob, {
          contentType,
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

  // Keep user_reports clean while staying compatible with deployed index-report
  // versions that still require a non-empty verificationQuestion on lost posts.
  // Public listings redact verificationQuestion to "" before returning to clients.
  const indexReportPayload: ItemReport =
    cleanReport.type === "lost" && !cleanReport.verificationQuestion.trim()
      ? {
          ...cleanReport,
          verificationQuestion:
            "Share where you found it and how to arrange a safe return.",
        }
      : cleanReport;

  const { error: indexErr } = await client.functions.invoke("index-report", {
    body: {
      report: indexReportPayload,
      photos: photoRefs,
    },
  });
  if (indexErr) {
    const detailed = await extractFunctionErrorMessage(indexErr);
    throw new Error(`Report saved, but AI indexing failed: ${detailed}`);
  }

  return {
    ...report,
    photos: updatedPhotos,
  };
}

async function extractFunctionErrorMessage(err: unknown): Promise<string> {
  if (err && typeof err === "object") {
    const maybeErr = err as { message?: unknown; context?: unknown };
    const ctx = maybeErr.context;
    if (ctx instanceof Response) {
      try {
        const cloned = ctx.clone();
        const json = (await cloned.json()) as {
          error?: unknown;
          message?: unknown;
        };
        if (typeof json.error === "string" && json.error.trim()) {
          return json.error.trim();
        }
        if (typeof json.message === "string" && json.message.trim()) {
          return json.message.trim();
        }
      } catch {
        try {
          const text = (await ctx.clone().text()).trim();
          if (text) return text.slice(0, 220);
        } catch {
          // ignore body read failures
        }
      }
    }
    if (typeof maybeErr.message === "string" && maybeErr.message.trim()) {
      return maybeErr.message.trim();
    }
  }
  return "Unknown indexing error.";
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
      throw new Error(await extractFunctionErrorMessage(error));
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
    confidence >= 90 &&
    verdict === "Exact Match";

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

export async function classifyItemCategoryWithAi(params: {
  imageBase64: string;
  mimeType?: string;
  areaCoords?: { lat: number; lng: number };
}): Promise<{ category: ItemCategory; itemLabel: string; model: string }> {
  const inChina = params.areaCoords
    ? isInChinaLocation(params.areaCoords.lat, params.areaCoords.lng)
    : await detectUserInChina();
  const res = await fetch("/api/vision/classify-category", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      imageBase64: params.imageBase64,
      mimeType: params.mimeType ?? "image/jpeg",
      preferBigModel: inChina,
      region: inChina ? "CN" : "GLOBAL",
    }),
  });
  const payload = (await res.json()) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(
      typeof payload.error === "string"
        ? payload.error
        : "AI category detection failed.",
    );
  }
  return {
    category: (typeof payload.category === "string"
      ? payload.category
      : "accessories") as ItemCategory,
    itemLabel:
      typeof payload.item_label === "string" ? payload.item_label.trim() : "",
    model: typeof payload.model === "string" ? payload.model : "AI Vision",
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
  candidateReportId?: string;
  areaCoords?: { lat: number; lng: number };
}): Promise<AiMatchVerdict> {
  const client = getSupabaseClient();
  if (isAndroidApp) {
    if (!client) throw new Error("Online photo verification is unavailable.");
    const composite = params.compositeBase64 ||
      (params.queryImageBase64 && params.candidateImageBase64
        ? await stitchComparisonPairBase64(
            `data:${params.queryMimeType ?? "image/jpeg"};base64,${params.queryImageBase64}`,
            `data:${params.candidateMimeType ?? "image/jpeg"};base64,${params.candidateImageBase64}`,
          )
        : "");
    if (!composite) throw new Error("Two comparison photos are required.");
    const { data, error } = await client.functions.invoke("verify-photo", {
      body: { compositeImageBase64: composite },
    });
    if (error) throw new Error(await extractFunctionErrorMessage(error));
    return parseAiVerdict(data as Record<string, unknown>);
  }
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

  // Location-based AI routing: selected map area takes priority over device/IP hint
  const inChina = params.areaCoords
    ? isInChinaLocation(params.areaCoords.lat, params.areaCoords.lng)
    : await detectUserInChina();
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
      ...(params.candidateReportId
        ? { candidateReportId: params.candidateReportId }
        : {}),
      preferBigModel: inChina,
      region: inChina ? "CN" : "GLOBAL",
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

export interface ReportChatThread {
  publicId: string;
  reportId: string;
  reportOwnerId: string;
  messages: HandoverMessage[];
}

function reportChatPublicId(report: ItemReport, userId: string): string {
  return report.isMine ? `cloud-${userId}-${report.id}` : report.id;
}

async function normalizeReportChatMessages(
  rows: Array<Record<string, unknown>>,
  userId: string,
): Promise<HandoverMessage[]> {
  const photoPaths = Array.from(
    new Set(
      rows.flatMap((row) =>
        typeof row.attachment_photo_path === "string"
          ? [row.attachment_photo_path]
          : [],
      ),
    ),
  );
  const photoUrls = new Map<string, string>();

  if (photoPaths.length > 0) {
    const client = getSupabaseClient();
    if (!client) throw new Error("Online cloud service is not configured.");
    const { data, error } = await client.storage
      .from("report-photos")
      .createSignedUrls(photoPaths, 3600);
    if (error) {
      throw new Error(`Could not load chat photos: ${error.message}`);
    }
    for (const photo of data ?? []) {
      if (photo.path && photo.signedUrl) {
        photoUrls.set(photo.path, photo.signedUrl);
      }
    }
  }

  return rows.map((row) => {
    const photoPath =
      typeof row.attachment_photo_path === "string"
        ? row.attachment_photo_path
        : null;
    return {
      id: typeof row.id === "string" ? row.id : "",
      senderName:
        row.sender_id === userId
          ? "You"
          : typeof row.sender_name === "string"
            ? row.sender_name
            : "Community Member",
      senderId: typeof row.sender_id === "string" ? row.sender_id : "",
      senderRole:
        row.sender_role === "owner" || row.sender_role === "member"
          ? row.sender_role
          : undefined,
      text: typeof row.body === "string" ? row.body : "",
      timestamp:
        typeof row.created_at === "string"
          ? row.created_at
          : new Date().toISOString(),
      isVerificationAnswer: false,
      suggestedMeetup:
        typeof row.suggested_meetup === "string"
          ? row.suggested_meetup
          : null,
      attachmentPhotoPath: photoPath,
      attachmentPhotoUrl: photoPath ? (photoUrls.get(photoPath) ?? null) : null,
    };
  });
}

export async function loadReportChatThreads(
  userId: string,
): Promise<ReportChatThread[]> {
  const client = getSupabaseClient();
  if (!client) return [];
  const { data, error } = await client
    .from("report_chat_messages")
    .select(
      "id, public_id, report_id, report_owner_id, sender_id, sender_name, sender_role, body, suggested_meetup, attachment_photo_path, created_at",
    )
    .order("created_at", { ascending: true })
    .limit(5000);
  if (error) throw new Error(`Could not load chat messages: ${error.message}`);

  const rows = (data ?? []) as Array<Record<string, unknown>>;
  const messages = await normalizeReportChatMessages(rows, userId);
  const threadsByPublicId = new Map<string, ReportChatThread>();

  rows.forEach((row, index) => {
    const publicId = typeof row.public_id === "string" ? row.public_id : "";
    if (!publicId) return;
    let thread = threadsByPublicId.get(publicId);
    if (!thread) {
      thread = {
        publicId,
        reportId: typeof row.report_id === "string" ? row.report_id : "",
        reportOwnerId:
          typeof row.report_owner_id === "string" ? row.report_owner_id : "",
        messages: [],
      };
      threadsByPublicId.set(publicId, thread);
    }
    thread.messages.push(messages[index]);
  });

  return Array.from(threadsByPublicId.values());
}

export async function loadReportChatMessages(
  userId: string,
  report: ItemReport,
): Promise<HandoverMessage[]> {
  const client = getSupabaseClient();
  if (!client) return [];
  const { data, error } = await client
    .from("report_chat_messages")
    .select(
      "id, public_id, report_id, report_owner_id, sender_id, sender_name, sender_role, body, suggested_meetup, attachment_photo_path, created_at",
    )
    .eq("public_id", reportChatPublicId(report, userId))
    .order("created_at", { ascending: true })
    .limit(500);
  if (error) throw new Error(`Could not load chat messages: ${error.message}`);
  return normalizeReportChatMessages(
    (data ?? []) as Array<Record<string, unknown>>,
    userId,
  );
}

export async function postReportChatMessage(
  userId: string,
  report: ItemReport,
  message: HandoverMessage,
  photoBlob?: Blob | null,
): Promise<HandoverMessage> {
  const client = getSupabaseClient();
  if (!client) throw new Error("Online cloud service is not configured.");

  const { data: sessionData, error: sessionError } =
    await client.auth.getSession();
  if (sessionError) throw new Error(sessionError.message);
  const sessionUser = sessionData.session?.user;
  if (!sessionUser || sessionUser.id !== userId || sessionUser.is_anonymous) {
    throw new Error("Sign in to send chat messages.");
  }

  let photoPath: string | null = null;
  if (photoBlob) {
    if (photoBlob.size > 6 * 1024 * 1024) {
      throw new Error("Chat photo exceeds the 6 MB storage limit.");
    }
    const extension =
      photoBlob.type === "image/png"
        ? "png"
        : photoBlob.type === "image/webp"
          ? "webp"
          : photoBlob.type === "image/jpeg"
            ? "jpg"
            : null;
    if (!extension) {
      throw new Error("Chat photos must be JPEG, PNG, or WebP.");
    }
    photoPath = `${userId}/chat/${message.id}.${extension}`;
    const { error: uploadError } = await client.storage
      .from("report-photos")
      .upload(photoPath, photoBlob, {
        contentType: photoBlob.type,
        upsert: false,
      });
    if (uploadError) {
      throw new Error(`Chat photo upload failed: ${uploadError.message}`);
    }
  }

  const { data, error } = await client.rpc("post_report_chat_message", {
    p_public_id: reportChatPublicId(report, userId),
    p_message_id: message.id,
    p_body: message.text,
    p_suggested_meetup: message.suggestedMeetup ?? null,
    p_attachment_photo_path: photoPath,
  });
  if (error) {
    if (photoPath) {
      const { error: cleanupError } = await client.storage
        .from("report-photos")
        .remove([photoPath]);
      if (cleanupError) {
        throw new Error(
          `${error.message} The uploaded photo could not be cleaned up: ${cleanupError.message}`,
        );
      }
    }
    throw new Error(error.message);
  }

  const savedRow = Array.isArray(data)
    ? (data[0] as Record<string, unknown> | undefined)
    : (data as Record<string, unknown> | null);
  if (!savedRow) {
    if (photoPath) {
      const { error: cleanupError } = await client.storage
        .from("report-photos")
        .remove([photoPath]);
      if (cleanupError) {
        throw new Error(
          `Chat message was not returned and the uploaded photo could not be cleaned up: ${cleanupError.message}`,
        );
      }
    }
    throw new Error("Chat message was not saved.");
  }

  const [savedMessage] = await normalizeReportChatMessages([savedRow], userId);
  return savedMessage;
}

export async function syncClaimMutation(params: {
  userId: string;
  report: ItemReport;
  action: "verify" | "message" | "approve" | "reject" | "resolve";
  claimId?: string;
  message?: HandoverMessage;
  proofPhotoBlob?: Blob | null;
  handoverPhotoBlob?: Blob | null;
  handoverNote?: string | null;
}): Promise<{
  claimId: string | null;
  handoverCode: string | null;
  proofPhotoPath: string | null;
  proofPhotoUrl: string | null;
  handoverPhotoPath: string | null;
  handoverPhotoUrl: string | null;
}> {
  const client = getSupabaseClient();
  if (!client) {
    return {
      claimId: params.claimId ?? null,
      handoverCode: null,
      proofPhotoPath: null,
      proofPhotoUrl: null,
      handoverPhotoPath: null,
      handoverPhotoUrl: null,
    };
  }

  const {
    userId,
    report,
    action,
    message,
    proofPhotoBlob,
    handoverPhotoBlob,
    handoverNote,
  } = params;
  let claimId = params.claimId || claimIdsByReport.get(report.id);

  if ((!claimId || action === "verify") && !report.isMine) {
    const { data, error } = await client.rpc("create_report_claim", {
      p_public_id: report.id,
    });
    if (error || typeof data !== "string" || !data) {
      throw new Error(error?.message || "Could not start claim on this item.");
    }
    claimId = data;
    claimIdsByReport.set(report.id, claimId);
  } else if (!claimId && report.isMine) {
    const matched =
      report.claims?.find((c) => c.status === "pending") ??
      report.claims?.find((c) => c.status === "approved") ??
      report.claims?.[0];
    if (matched?.id) {
      claimId = matched.id;
    } else {
      const { data: row } = await client
        .from("report_claims")
        .select("id")
        .eq("report_owner_id", userId)
        .eq("report_id", report.id)
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!row?.id) {
        return {
          claimId: null,
          handoverCode: null,
          proofPhotoPath: null,
          proofPhotoUrl: null,
          handoverPhotoPath: null,
          handoverPhotoUrl: null,
        };
      }
      claimId = row.id as string;
    }
  }

  if (!claimId) {
    return {
      claimId: null,
      handoverCode: null,
      proofPhotoPath: null,
      proofPhotoUrl: null,
      handoverPhotoPath: null,
      handoverPhotoUrl: null,
    };
  }

  if (action === "resolve") {
    const { data: claim, error } = await client
      .from("report_claims")
      .select("status,verified_by_claimant,handover_code,handover_photo_path")
      .eq("id", claimId)
      .eq("report_owner_id", userId)
      .eq("report_id", report.id)
      .single();
    if (error) throw new Error(error.message);
    if (!claim.verified_by_claimant || !claim.handover_code ||
        (claim.status !== "approved" && claim.status !== "resolved")) {
      throw new Error("Approve a verified ownership claim before completing the handover.");
    }
    if (claim.status === "resolved") {
      return {
        claimId,
        handoverCode: claim.handover_code,
        proofPhotoPath: null,
        proofPhotoUrl: null,
        handoverPhotoPath: claim.handover_photo_path ?? null,
        handoverPhotoUrl: null,
      };
    }
  }

  let proofPhotoPath: string | null = null;
  let proofPhotoUrl: string | null = null;
  if (proofPhotoBlob) {
    if (proofPhotoBlob.size > 6 * 1024 * 1024) {
      throw new Error("Proof photo exceeds the 6 MB storage limit.");
    }
    const ext = proofPhotoBlob.type === "image/png" ? "png" : "jpg";
    proofPhotoPath = `${userId}/claims/${claimId}/proof-${Date.now()}.${ext}`;
    const { error: uploadErr } = await client.storage
      .from("report-photos")
      .upload(proofPhotoPath, proofPhotoBlob, {
        contentType: proofPhotoBlob.type || "image/jpeg",
        upsert: true,
      });
    if (uploadErr) {
      throw new Error(`Private proof photo upload failed: ${uploadErr.message}`);
    }
    const { data: signed } = await client.storage
      .from("report-photos")
      .createSignedUrl(proofPhotoPath, 3600)
      .catch(() => ({ data: null }));
    proofPhotoUrl = signed?.signedUrl ?? null;
  }

  let handoverPhotoPath: string | null = null;
  let handoverPhotoUrl: string | null = null;
  if (handoverPhotoBlob) {
    if (handoverPhotoBlob.size > 6 * 1024 * 1024) {
      throw new Error("Handover security photo exceeds the 6 MB storage limit.");
    }
    const ext = handoverPhotoBlob.type === "image/png" ? "png" : "jpg";
    handoverPhotoPath = `${userId}/claims/${claimId}/handover-${Date.now()}.${ext}`;
    const { error: uploadErr } = await client.storage
      .from("report-photos")
      .upload(handoverPhotoPath, handoverPhotoBlob, {
        contentType: handoverPhotoBlob.type || "image/jpeg",
        upsert: true,
      });
    if (uploadErr) {
      throw new Error(
        `Handover security photo upload failed: ${uploadErr.message}`,
      );
    }
    const { data: signed } = await client.storage
      .from("report-photos")
      .createSignedUrl(handoverPhotoPath, 3600)
      .catch(() => ({ data: null }));
    handoverPhotoUrl = signed?.signedUrl ?? null;
  }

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
    const msgPhotoPath = proofPhotoPath ?? handoverPhotoPath ?? null;

    const rpcPayload: Record<string, unknown> = {
      p_claim_id: claimId,
      p_message_id: message.id,
      p_body: syncedText,
      p_is_verification_answer: message.isVerificationAnswer,
      p_suggested_meetup: message.suggestedMeetup ?? null,
      p_proof_photo_path: msgPhotoPath,
    };

    const { error } = await client.rpc("post_report_claim_message", rpcPayload);
    if (error) {
      if (!msgPhotoPath) {
        const { error: legacyErr } = await client.rpc(
          "post_report_claim_message",
          {
            p_claim_id: claimId,
            p_message_id: message.id,
            p_body: syncedText,
            p_is_verification_answer: message.isVerificationAnswer,
            p_suggested_meetup: message.suggestedMeetup ?? null,
          },
        );
        if (legacyErr) {
          throw new Error(legacyErr.message || "Could not send message.");
        }
      } else {
        throw new Error(error.message || "Could not attach photo.");
      }
    }
  }

  if (action === "reject" || action === "resolve") {
    const status = action === "reject" ? "rejected" : "resolved";
    const { error } = await client.rpc("set_report_claim_status", {
      p_claim_id: claimId,
      p_status: status,
      ...(status === "resolved"
        ? {
            p_handover_photo_path: handoverPhotoPath,
            p_handover_note: handoverNote ?? null,
          }
        : {}),
    });
    if (error) {
      const { error: fallbackErr } = await client.rpc(
        "set_report_claim_status",
        {
          p_claim_id: claimId,
          p_status: status,
        },
      );
      if (fallbackErr) {
        throw new Error(
          fallbackErr.message || "Could not update claim status.",
        );
      }
    }
    if (!report.isMine) {
      claimIdsByReport.delete(report.id);
    }
  }

  return {
    claimId,
    handoverCode,
    proofPhotoPath,
    proofPhotoUrl,
    handoverPhotoPath,
    handoverPhotoUrl,
  };
}
