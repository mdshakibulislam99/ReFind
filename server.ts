import "dotenv/config";
import { GoogleGenAI } from "@google/genai";
import express from "express";
import type { Request, Response } from "express";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import jsQR from "jsqr";
import sharp, { type OverlayOptions } from "sharp";
import { WebSocket, WebSocketServer } from "ws";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEFAULT_BIGMODEL_URL =
  "https://open.bigmodel.cn/api/paas/v4/chat/completions";
const ALLOWED_VISION_MODELS = [
  "glm-4.6v",
  "glm-4.6v-flashx",
  "glm-4.6v-flash",
  "glm-4.5v",
  "glm-4.1v-thinking-flash",
  "glm-4v-plus",
  "glm-4v-flash",
];
const GEMINI_VISION_MODEL = "gemini-4-hydrogen";
const GEMINI_IMAGE_EDIT_MODEL = "gemini-3.1-flash-lite-image";
const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

const PRODUCT_MATCH_SYSTEM_INSTRUCTION = `You are a strict forensic visual product matcher for a Lost & Found recovery registry.

CRITICAL RULES — MATCH ONLY THE EXACT PHYSICAL PRODUCT, NEVER THE BACKGROUND OR MERE THEME:
1. Isolate ONLY the primary foreground object/product in IMAGE 1 (user's query product) and IMAGE 2 (candidate reported product).
2. COMPLETELY IGNORE all backgrounds, surfaces, environments, tables, desks, floors, grass, benches, walls, hands holding the item, retail boxes/accessories next to the item, promotional text overlays, watermarks, badges, shadows, ambient lighting, color temperature, camera angle, distance, and photo framing.
   - Two DIFFERENT products photographed on the same wooden desk, floor, bench, or white studio background MUST be rejected (is_same_item: false, verdict: "Different Item", confidence <= 25).
   - The SAME exact physical product/model photographed in two completely different environments, lighting conditions, or angles SHOULD be matched (is_same_item: true, confidence >= 90, verdict: "Exact Match").
3. SAME CHARACTER / THEME / CATEGORY IS NOT THE SAME PRODUCT:
   - Two different red Spider-Man masks, two different black headphones, or two different white mugs are SIMILAR variants, NOT an Exact Match.
   - Carefully compare product construction and intrinsic physical details:
     * Exact surface material & texture (e.g. smooth spandex/fabric vs ribbed/woven/3D-knit mesh vs glossy plastic vs leather).
     * Exact pattern construction (e.g. flat printed thin web lines vs thick raised glossy/rubberized 3D webbing).
     * Exact hardware, eyes, lenses, electronics & attachments (e.g. glowing LED/motorized eyes or remote vs static white mesh eyes; buttons, ports, zippers, hinges, straps, buckles, handles, caps).
     * Exact silhouette, form factor, structural geometry, proportions, primary/secondary colors, brand logos, engravings, stickers, charms, and distinctive wear.
   - If ANY construction, texture, webbing, eye/lens, hardware, or model detail differs between the two items, you MUST list that difference in "differences", set is_same_item: false, verdict: "Uncertain", and score confidence between 35 and 64 (so it appears as a similar product, NOT an exact match).
4. Strict calibration — DO NOT GUESS:
   - "Exact Match" (is_same_item: true, confidence 90-100): Clearly the exact same physical product/model with consistent surface texture, construction, pattern, hardware, eyes/lenses/buttons, and colors.
   - "Likely Match" (is_same_item: false, confidence 65-89): Same item type and strong visual resemblance, but at least one key construction detail is obscured or slightly unconfirmed.
   - "Uncertain" (is_same_item: false, confidence 35-64): Same general category, character, or theme, but visibly different variant/model, texture, pattern, or hardware.
   - "Different Item" (is_same_item: false, confidence 0-34): Different product category/type altogether (e.g. mug vs umbrella, headphones vs keys).
5. IDENTITY CARDS, STUDENT IDs, BADGES & DOCUMENTS:
   - Blurred rectangles over QR codes, ID numbers, signatures, MRZ lines, or addresses are expected privacy redactions — do NOT reject a matching card just because sensitive regions are blurred.
   - HOWEVER, two different ID cards or student IDs are NOT the same item just because both are "student ID cards" or have blue/white colors!
   - Strictly compare: (a) the cardholder's face photo (different person = NEVER a match), (b) the cardholder's visible printed name, (c) the institution/university/issuer name and logo, and (d) the exact card graphic layout, wave/band shapes, colors, and typography.
   - If the face photo, printed name, issuer/university, OR card layout differs, set is_same_item: false, verdict: "Different Item" (or "Uncertain" if heavily obscured), and confidence <= 35.
6. Never cite background details (table, bench, lighting, floor, wall, overlay text) as matching features. Keep reasoning concise (1-2 sentences) and strictly about the physical product or card itself.`;

const PRODUCT_MATCH_RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    is_same_item: {
      type: "boolean",
      description:
        "True ONLY when both photos show the same physical product/model based strictly on foreground object traits (ignoring background/lighting).",
    },
    confidence: {
      type: "integer",
      description: "Confidence score from 0 to 100.",
    },
    verdict: {
      type: "string",
      enum: ["Exact Match", "Likely Match", "Uncertain", "Different Item"],
    },
    detected_query_item: {
      type: "string",
      description:
        "Short plain-English name of the main foreground product detected in the query image (e.g. 'Matte black over-ear wireless headphones').",
    },
    matching_features: {
      type: "array",
      items: { type: "string" },
      description:
        "Specific shared product-only visual details (shape, material, color, brand, hardware, stickers, wear). Never mention background.",
    },
    differences: {
      type: "array",
      items: { type: "string" },
      description:
        "Specific product-only visual differences between the two items.",
    },
    reasoning: {
      type: "string",
      description:
        "One concise product-focused explanation of why the foreground objects do or do not match.",
    },
  },
  required: [
    "is_same_item",
    "confidence",
    "verdict",
    "detected_query_item",
    "matching_features",
    "differences",
    "reasoning",
  ],
};

interface RawVerdictResponse {
  is_same_item: boolean;
  confidence: number;
  verdict: string;
  detected_query_item: string;
  matching_features: string[];
  differences: string[];
  reasoning: string;
  model: string;
}

interface ServerChatMessage {
  id: string;
  claimId?: string;
  senderName: string;
  senderId: string;
  senderRole?: "owner" | "finder" | "member";
  text: string;
  timestamp: string;
  isVerificationAnswer: boolean;
  suggestedMeetup?: string | null;
  proofPhotoFile?: string | null;
  proofPhotoUrl?: string | null;
}

interface ServerReportClaim {
  id: string;
  reportId: string;
  reportOwnerId: string;
  claimantId: string;
  claimantName: string;
  status: "pending" | "approved" | "rejected" | "resolved";
  verifiedByClaimant: boolean;
  verificationAnswer?: string | null;
  proofPhotoFile?: string | null;
  handoverPhotoFile?: string | null;
  handoverNote?: string | null;
  handoverCode?: string | null;
  createdAt: string;
  updatedAt: string;
  messages: ServerChatMessage[];
}

interface SocketClientMeta {
  userId: string;
  userName: string;
  activeReportId: string | null;
}

interface ServerCaseComment {
  id: string;
  authorId: string;
  authorName: string;
  isPoster: boolean;
  text: string;
  locationTip?: string | null;
  timestamp: string;
}

// ============================================================================
// Server-Authoritative Real-Time Chat, Claims & Private Proofs Store
// ============================================================================

const CHAT_DATA_DIR = path.resolve(__dirname, ".data");
const CHAT_DATA_FILE = path.join(CHAT_DATA_DIR, "chat-messages.json");
const COMMENTS_DATA_FILE = path.join(CHAT_DATA_DIR, "case-comments.json");
const CLAIMS_DATA_FILE = path.join(CHAT_DATA_DIR, "claims.json");
const PRIVATE_PROOFS_DIR = path.join(CHAT_DATA_DIR, "private-proofs");

function loadJsonRecord<T>(filePath: string): Record<string, T[]> {
  try {
    if (!fs.existsSync(filePath)) return {};
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, T[]>;
    }
  } catch {
    // ignore corrupt/unreadable cache file
  }
  return {};
}

function loadClaimsRecord(filePath: string): Record<string, ServerReportClaim> {
  try {
    if (!fs.existsSync(filePath)) return {};
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, ServerReportClaim>;
    }
  } catch {
    // ignore corrupt/unreadable cache file
  }
  return {};
}

const chatThreads: Record<string, ServerChatMessage[]> =
  loadJsonRecord<ServerChatMessage>(CHAT_DATA_FILE);
const caseComments: Record<string, ServerCaseComment[]> =
  loadJsonRecord<ServerCaseComment>(COMMENTS_DATA_FILE);
const claimsStore: Record<string, ServerReportClaim> =
  loadClaimsRecord(CLAIMS_DATA_FILE);
const wsClients = new Map<WebSocket, SocketClientMeta>();

function persistChatStore() {
  try {
    fs.mkdirSync(CHAT_DATA_DIR, { recursive: true });
    fs.writeFileSync(CHAT_DATA_FILE, JSON.stringify(chatThreads, null, 2));
  } catch {
    // non-fatal disk write error
  }
}

function persistCommentsStore() {
  try {
    fs.mkdirSync(CHAT_DATA_DIR, { recursive: true });
    fs.writeFileSync(COMMENTS_DATA_FILE, JSON.stringify(caseComments, null, 2));
  } catch {
    // non-fatal disk write error
  }
}

function persistClaimsStore() {
  try {
    fs.mkdirSync(CHAT_DATA_DIR, { recursive: true });
    fs.writeFileSync(CLAIMS_DATA_FILE, JSON.stringify(claimsStore, null, 2));
  } catch {
    // non-fatal disk write error
  }
}

function savePrivateProofFile(
  claimId: string,
  base64Data: string,
  mimeType: "image/jpeg" | "image/png" | "image/webp",
): string {
  const ext =
    mimeType === "image/png" ? "png" : mimeType === "image/webp" ? "webp" : "jpg";
  const safeClaim = claimId.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 64);
  const fileName = `${safeClaim}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  fs.mkdirSync(PRIVATE_PROOFS_DIR, { recursive: true });
  fs.writeFileSync(
    path.join(PRIVATE_PROOFS_DIR, fileName),
    Buffer.from(base64Data, "base64"),
  );
  return fileName;
}

function serializeClaimForParticipant(claim: ServerReportClaim) {
  const toPhotoUrl = (fileName?: string | null) =>
    fileName
      ? `/api/claims/${encodeURIComponent(claim.id)}/proof-photo/${encodeURIComponent(fileName)}`
      : null;

  return {
    id: claim.id,
    reportId: claim.reportId,
    reportOwnerId: claim.reportOwnerId,
    claimantId: claim.claimantId,
    claimantName: claim.claimantName,
    status: claim.status,
    verifiedByClaimant: claim.verifiedByClaimant,
    verificationAnswer: claim.verificationAnswer ?? null,
    proofPhotoUrl: toPhotoUrl(claim.proofPhotoFile),
    handoverPhotoUrl: toPhotoUrl(claim.handoverPhotoFile),
    handoverNote: claim.handoverNote ?? null,
    handoverCode: claim.handoverCode ?? null,
    createdAt: claim.createdAt,
    updatedAt: claim.updatedAt,
    messages: claim.messages.map((m) => ({
      id: m.id,
      claimId: claim.id,
      senderName: m.senderName,
      senderId: m.senderId,
      ...(m.senderRole ? { senderRole: m.senderRole } : {}),
      text: m.text,
      timestamp: m.timestamp,
      isVerificationAnswer: m.isVerificationAnswer,
      suggestedMeetup: m.suggestedMeetup ?? null,
      proofPhotoUrl: toPhotoUrl(m.proofPhotoFile),
    })),
  };
}

function broadcastToParticipants(
  participantIds: string[],
  payload: Record<string, unknown>,
) {
  const allowed = new Set(participantIds.filter(Boolean));
  if (allowed.size === 0) return;
  const frame = JSON.stringify(payload);
  for (const [socket, meta] of wsClients.entries()) {
    if (socket.readyState === WebSocket.OPEN && allowed.has(meta.userId)) {
      socket.send(frame);
    }
  }
}

function sanitizeCaseComment(raw: unknown): ServerCaseComment | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const text = typeof obj.text === "string" ? obj.text.trim() : "";
  if (!text || text.length > 1000) return null;

  const authorId =
    typeof obj.authorId === "string" && obj.authorId.trim()
      ? obj.authorId.trim().slice(0, 80)
      : "";
  if (!authorId || authorId.startsWith("guest")) return null;

  const id =
    typeof obj.id === "string" && obj.id.trim()
      ? obj.id.trim().slice(0, 80)
      : `cmt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const authorName =
    typeof obj.authorName === "string" && obj.authorName.trim()
      ? obj.authorName.trim().slice(0, 80)
      : "Community Member";
  const timestamp =
    typeof obj.timestamp === "string" && !Number.isNaN(Date.parse(obj.timestamp))
      ? obj.timestamp
      : new Date().toISOString();
  const locationTip =
    typeof obj.locationTip === "string" && obj.locationTip.trim()
      ? obj.locationTip.trim().slice(0, 160)
      : null;

  return {
    id,
    authorId,
    authorName,
    isPoster: obj.isPoster === true,
    text,
    locationTip,
    timestamp,
  };
}

function appendCaseComment(
  reportId: string,
  comment: ServerCaseComment,
): { comment: ServerCaseComment; created: boolean } {
  const existing = caseComments[reportId] ?? [];
  const dup = existing.find((c) => c.id === comment.id);
  if (dup) {
    return { comment: dup, created: false };
  }
  const next = [...existing, comment].slice(-200);
  caseComments[reportId] = next;
  persistCommentsStore();
  return { comment, created: true };
}

function broadcastCommentAdded(reportId: string, comment: ServerCaseComment) {
  const frame = JSON.stringify({
    type: "comment:added",
    reportId,
    comment,
  });
  for (const [socket] of wsClients.entries()) {
    if (socket.readyState === WebSocket.OPEN) {
      socket.send(frame);
    }
  }
}

function broadcastCommentDeleted(reportId: string, commentId: string) {
  const frame = JSON.stringify({
    type: "comment:deleted",
    reportId,
    commentId,
  });
  for (const [socket] of wsClients.entries()) {
    if (socket.readyState === WebSocket.OPEN) {
      socket.send(frame);
    }
  }
}

function sanitizeReportId(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.trim().slice(0, 140);
}

function sanitizeChatMessage(raw: unknown): ServerChatMessage | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const text = typeof obj.text === "string" ? obj.text.trim() : "";
  if (!text || text.length > 2000) return null;

  const id =
    typeof obj.id === "string" && obj.id.trim()
      ? obj.id.trim().slice(0, 80)
      : `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const senderName =
    typeof obj.senderName === "string" && obj.senderName.trim()
      ? obj.senderName.trim().slice(0, 80)
      : "Community Member";
  const senderId =
    typeof obj.senderId === "string" && obj.senderId.trim()
      ? obj.senderId.trim().slice(0, 80)
      : "GUEST";
  const senderRole =
    obj.senderRole === "owner" ||
    obj.senderRole === "finder" ||
    obj.senderRole === "member"
      ? obj.senderRole
      : undefined;
  const timestamp =
    typeof obj.timestamp === "string" && !Number.isNaN(Date.parse(obj.timestamp))
      ? obj.timestamp
      : new Date().toISOString();
  const suggestedMeetup =
    typeof obj.suggestedMeetup === "string" && obj.suggestedMeetup.trim()
      ? obj.suggestedMeetup.trim().slice(0, 180)
      : null;

  return {
    id,
    senderName,
    senderId,
    ...(senderRole ? { senderRole } : {}),
    text,
    timestamp,
    isVerificationAnswer: obj.isVerificationAnswer === true,
    suggestedMeetup,
  };
}

function appendChatMessage(
  reportId: string,
  msg: ServerChatMessage,
): { message: ServerChatMessage; created: boolean } {
  const list = chatThreads[reportId] ?? [];
  const existing = list.find((m) => m.id === msg.id);
  if (existing) {
    return { message: existing, created: false };
  }
  const next = [...list, msg].slice(-250);
  chatThreads[reportId] = next;
  persistChatStore();
  return { message: msg, created: true };
}

function broadcastChatMessage(reportId: string, message: ServerChatMessage) {
  const payload = JSON.stringify({
    type: "chat:message",
    reportId,
    message,
  });
  for (const client of wsClients.keys()) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  }
}

function broadcastRoomPresence(reportId: string) {
  const seen = new Map<string, { userId: string; userName: string }>();
  for (const meta of wsClients.values()) {
    if (meta.activeReportId === reportId && meta.userId) {
      seen.set(meta.userId, {
        userId: meta.userId,
        userName: meta.userName,
      });
    }
  }
  const payload = JSON.stringify({
    type: "chat:presence",
    reportId,
    participants: Array.from(seen.values()),
  });
  for (const [client, meta] of wsClients.entries()) {
    if (client.readyState === WebSocket.OPEN && meta.activeReportId === reportId) {
      client.send(payload);
    }
  }
}

// ============================================================================
// Vision Matching (Gemini primary, Zhipu BigModel fallback)
// ============================================================================

let cachedGeminiClient: GoogleGenAI | null = null;
let cachedGeminiKey = "";

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY ?? "").trim();
  if (!apiKey) return null;
  if (!cachedGeminiClient || cachedGeminiKey !== apiKey) {
    cachedGeminiKey = apiKey;
    cachedGeminiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } },
    });
  }
  return cachedGeminiClient;
}

async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`${label} timed out after ${Math.round(timeoutMs / 1000)}s.`)),
          timeoutMs,
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function isValidBase64Image(encoded: string, maxBytes = 4 * 1024 * 1024): boolean {
  return (
    encoded.length > 0 &&
    encoded.length <= maxBytes &&
    /^[A-Za-z0-9+/]+={0,2}$/.test(encoded)
  );
}

function normalizeMimeType(raw: unknown): "image/jpeg" | "image/png" | "image/webp" {
  const mime = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (ALLOWED_MIME_TYPES.has(mime)) {
    return mime as "image/jpeg" | "image/png" | "image/webp";
  }
  return "image/jpeg";
}

function normalizeVerdict(
  parsed: Record<string, unknown>,
  model: string,
): RawVerdictResponse {
  const confidence = Math.max(
    0,
    Math.min(100, Math.round(Number(parsed.confidence ?? 0))),
  );
  const differences = Array.isArray(parsed.differences)
    ? parsed.differences.map(String).filter(Boolean).slice(0, 8)
    : [];
  const diffJoined = differences.join(" ").toLowerCase();
  const hasIntrinsicMismatch =
    /\b(different (texture|fabric|material|pattern|webbing|eye|eyes|lens|lenses|model|version|variant|edition|design|construction|hardware|shape|color|colour|brand|logo|finish|style|handle|strap|button|zipper|frame|earcup|case|lid|cap)|led\b.*\bmesh|mesh\b.*\bled|smooth\b.*\b(textured|woven|ribbed|knit|raised)|(textured|woven|ribbed|knit|raised)\b.*\bsmooth|remote\b.*\b(no|without|missing|non)|raised\b.*\b(flat|printed)|(flat|printed)\b.*\braised|non-electronic|electronic\b.*\b(non|no|without))\b/.test(
      diffJoined,
    );

  const rawVerdict = String(parsed.verdict ?? "Uncertain").trim();
  const verdict = [
    "Exact Match",
    "Likely Match",
    "Uncertain",
    "Different Item",
  ].includes(rawVerdict)
    ? rawVerdict
    : confidence >= 90
      ? "Exact Match"
      : confidence >= 65
        ? "Likely Match"
        : confidence >= 35
          ? "Uncertain"
          : "Different Item";

  const isSameItem =
    parsed.is_same_item === true &&
    confidence >= 90 &&
    verdict === "Exact Match" &&
    !hasIntrinsicMismatch;

  const finalVerdict = isSameItem
    ? "Exact Match"
    : hasIntrinsicMismatch &&
        (verdict === "Exact Match" || verdict === "Likely Match")
      ? "Uncertain"
      : verdict === "Exact Match"
        ? "Likely Match"
        : verdict;

  const normalizedConfidence = isSameItem
    ? confidence
    : finalVerdict === "Different Item"
      ? Math.min(25, confidence >= 65 ? 100 - confidence : confidence)
      : hasIntrinsicMismatch
        ? Math.min(58, confidence >= 65 ? 55 : confidence)
        : Math.min(89, confidence);

  return {
    is_same_item: isSameItem,
    confidence: normalizedConfidence,
    verdict: finalVerdict,
    detected_query_item:
      typeof parsed.detected_query_item === "string"
        ? parsed.detected_query_item.trim().slice(0, 120)
        : "",
    matching_features: Array.isArray(parsed.matching_features)
      ? parsed.matching_features.map(String).filter(Boolean).slice(0, 8)
      : [],
    differences,
    reasoning: String(parsed.reasoning ?? "").trim(),
    model,
  };
}

async function verifyPairWithGemini(params: {
  queryImageBase64?: string;
  queryMimeType?: "image/jpeg" | "image/png" | "image/webp";
  candidateImageBase64?: string;
  candidateMimeType?: "image/jpeg" | "image/png" | "image/webp";
  compositeImageBase64?: string;
  queryTitle?: string;
  candidateTitle?: string;
}): Promise<RawVerdictResponse> {
  const ai = getGeminiClient();
  if (!ai) {
    throw new Error("GEMINI_API_KEY is not configured on the server.");
  }

  const input =
    params.queryImageBase64 && params.candidateImageBase64
      ? [
          {
            type: "text" as const,
            text: `IMAGE 1 — QUERY PRODUCT${params.queryTitle ? ` (${params.queryTitle})` : ""}. Focus ONLY on the foreground product itself; ignore background, surface, hands, shadows, and lighting:`,
          },
          {
            type: "image" as const,
            mime_type: params.queryMimeType ?? "image/jpeg",
            data: params.queryImageBase64,
          },
          {
            type: "text" as const,
            text: `IMAGE 2 — CANDIDATE PRODUCT${params.candidateTitle ? ` (${params.candidateTitle})` : ""}. Focus ONLY on the foreground product itself; ignore background, surface, hands, shadows, and lighting:`,
          },
          {
            type: "image" as const,
            mime_type: params.candidateMimeType ?? "image/jpeg",
            data: params.candidateImageBase64,
          },
          {
            type: "text" as const,
            text: "Determine strictly whether the foreground product in IMAGE 1 and the foreground product in IMAGE 2 are the same physical product/model. Ignore all background and scene similarity.",
          },
        ]
      : [
          {
            type: "image" as const,
            mime_type: "image/png" as const,
            data: params.compositeImageBase64 ?? "",
          },
          {
            type: "text" as const,
            text: "This is a side-by-side comparison: LEFT is the query item and RIGHT is the candidate report. Isolate ONLY the foreground product on each side (completely ignore backgrounds, tables, floors, lighting, and hands) and decide strictly whether both show the same physical product/model.",
          },
        ];

  const interaction = await withTimeout(
    ai.interactions.create({
      model: GEMINI_VISION_MODEL,
      system_instruction: PRODUCT_MATCH_SYSTEM_INSTRUCTION,
      input,
      generation_config: {
        thinking_level: "low",
      },
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: PRODUCT_MATCH_RESPONSE_SCHEMA,
      },
      store: false,
    }),
    15_000,
    "Gemini vision match",
  );

  const text = interaction.output_text?.trim() ?? "";
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) {
    throw new Error("Gemini vision response did not contain JSON.");
  }

  const parsed = JSON.parse(text.slice(start, end + 1)) as Record<
    string,
    unknown
  >;
  if (typeof parsed.is_same_item !== "boolean") {
    throw new Error("Gemini vision response omitted is_same_item.");
  }

  return normalizeVerdict(parsed, GEMINI_VISION_MODEL);
}

function getBigModelEndpoint(): string {
  const custom = (process.env.ZHIPU_BASE_URL ?? "").trim();
  if (!custom) return DEFAULT_BIGMODEL_URL;
  const cleaned = custom.replace(/\/+$/, "");
  if (cleaned.endsWith("/chat/completions")) return cleaned;
  return `${cleaned}/chat/completions`;
}

function extractJsonObjectText(rawText: string): string {
  const stripped = rawText
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/```(?:json)?\s*/gi, "")
    .replace(/```/g, "")
    .replace(/<\|begin_of_box\|>/g, "")
    .replace(/<\|end_of_box\|>/g, "")
    .trim();
  const start = stripped.indexOf("{");
  const end = stripped.lastIndexOf("}");
  if (start < 0 || end <= start) return "";
  return stripped.slice(start, end + 1);
}

function getBigModelFallbackModels(primary: string): string[] {
  const candidates = [
    primary,
    "glm-4.1v-thinking-flash",
    "glm-4v-flash",
    "glm-4.6v-flash",
  ];
  return Array.from(new Set(candidates.filter((m) => ALLOWED_VISION_MODELS.includes(m))));
}

function isNonRetriableBigModelError(err: unknown): boolean {
  return Boolean(err && typeof err === "object" && "nonRetriable" in err);
}

async function callBigModelJsonWithRetry(params: {
  model: string;
  content: unknown[];
  maxTokens?: number;
  label: string;
  jsonMode?: boolean;
  disableThinking?: boolean;
  onModelUsed?: (model: string) => void;
}): Promise<Record<string, unknown>> {
  const apiKey = (process.env.ZHIPU_API_KEY ?? "").trim();
  if (!apiKey) {
    throw new Error("No vision API key is configured on the server.");
  }

  const endpoint = getBigModelEndpoint();
  const models = getBigModelFallbackModels(params.model);
  let lastError: Error = new Error(`${params.label} failed.`);

  for (let modelIdx = 0; modelIdx < models.length; modelIdx++) {
    const activeModel = models[modelIdx];
    const supportsThinkingToggle =
      activeModel.startsWith("glm-4.6v") ||
      activeModel.startsWith("glm-4.5v") ||
      activeModel.startsWith("glm-4.1v");
    const delays = [0, 700];
    let useJsonFormat = Boolean(params.jsonMode);
    let useThinkingParam = Boolean(params.disableThinking && supportsThinkingToggle);

    for (let attempt = 0; attempt < delays.length; attempt++) {
      if (delays[attempt] > 0) {
        await new Promise((r) => setTimeout(r, delays[attempt]));
      }
      try {
        const requestBody: Record<string, unknown> = {
          model: activeModel,
          temperature: 0.1,
          max_tokens: params.maxTokens ?? 1024,
          messages: [{ role: "user", content: params.content }],
        };
        if (useJsonFormat) {
          requestBody.response_format = { type: "json_object" };
        }
        if (useThinkingParam) {
          requestBody.thinking = { type: "disabled" };
        }

        const response = await fetch(endpoint, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(requestBody),
          signal: AbortSignal.timeout(22_000),
        });

        if (!response.ok) {
          const errBody = await response.text().catch(() => "");
          // Some model versions reject response_format or thinking params with 400; retry cleanly without them.
          if (
            response.status === 400 &&
            attempt < delays.length - 1 &&
            (useJsonFormat || useThinkingParam)
          ) {
            useJsonFormat = false;
            useThinkingParam = false;
            continue;
          }

          const isOverloaded =
            response.status === 429 ||
            errBody.includes('"1305"') ||
            errBody.includes('"1302"');
          const isServerErr = response.status >= 500;
          lastError = new Error(
            `BigModel ${activeModel} failed (${response.status})${errBody ? `: ${errBody.slice(0, 180)}` : "."}`,
          );

          // On model overload/rate limit (429 / 1305 / 1302), switch straight to the next fallback model.
          if (isOverloaded && modelIdx < models.length - 1) {
            console.warn(
              `[bigmodel] ${activeModel} overloaded (${response.status}), switching to ${models[modelIdx + 1]}.`,
            );
            break;
          }
          if ((isOverloaded || isServerErr) && attempt < delays.length - 1) {
            continue;
          }
          if (!isOverloaded && !isServerErr) {
            const fatal = Object.assign(lastError, { nonRetriable: true });
            throw fatal;
          }
          break;
        }

        const payload = (await response.json()) as {
          choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }>;
        };
        const rawContent = payload.choices?.[0]?.message?.content;
        const text =
          typeof rawContent === "string"
            ? rawContent
            : Array.isArray(rawContent)
              ? rawContent.map((part) => part?.text ?? "").join("\n")
              : "";
        const jsonText = extractJsonObjectText(text);
        if (!jsonText) {
          lastError = new Error(`${params.label} (${activeModel}) did not contain JSON.`);
          if (attempt < delays.length - 1) {
            continue;
          }
          break;
        }

        const parsed = JSON.parse(jsonText) as Record<string, unknown>;
        params.onModelUsed?.(activeModel);
        return parsed;
      } catch (err) {
        if (isNonRetriableBigModelError(err)) {
          throw err;
        }
        lastError =
          err instanceof Error ? err : new Error(`${params.label} failed.`);
        if (attempt === delays.length - 1) {
          break;
        }
      }
    }
  }

  throw lastError;
}

function getConfiguredBigModel(): string {
  const configuredModel = (
    process.env.ZHIPU_VISION_MODEL ?? "glm-4.6v-flash"
  ).trim();
  return ALLOWED_VISION_MODELS.includes(configuredModel)
    ? configuredModel
    : "glm-4.6v-flash";
}

function getBigModelForCategory(): string {
  return "glm-4v-flash";
}

function getBigModelForMatching(): string {
  const configured = (process.env.ZHIPU_VISION_MODEL ?? "").trim();
  if (configured && ALLOWED_VISION_MODELS.includes(configured)) {
    return configured;
  }
  return "glm-4.1v-thinking-flash";
}

async function buildSideBySideCompositeBase64(
  leftBase64: string,
  rightBase64: string,
): Promise<string> {
  const panelSize = 512;
  const dividerWidth = 8;
  const totalWidth = panelSize * 2 + dividerWidth;

  const leftBuf = Buffer.from(leftBase64, "base64");
  const rightBuf = Buffer.from(rightBase64, "base64");

  const [leftPng, rightPng] = await Promise.all([
    sharp(leftBuf)
      .rotate()
      .resize(panelSize, panelSize, {
        fit: "contain",
        background: { r: 244, g: 244, b: 245, alpha: 1 },
      })
      .toBuffer(),
    sharp(rightBuf)
      .rotate()
      .resize(panelSize, panelSize, {
        fit: "contain",
        background: { r: 244, g: 244, b: 245, alpha: 1 },
      })
      .toBuffer(),
  ]);

  const divider = await sharp({
    create: {
      width: dividerWidth,
      height: panelSize,
      channels: 4,
      background: { r: 15, g: 118, b: 110, alpha: 1 },
    },
  })
    .png()
    .toBuffer();

  const composite = await sharp({
    create: {
      width: totalWidth,
      height: panelSize,
      channels: 4,
      background: { r: 244, g: 244, b: 245, alpha: 1 },
    },
  })
    .composite([
      { input: leftPng, left: 0, top: 0 },
      { input: divider, left: panelSize, top: 0 },
      { input: rightPng, left: panelSize + dividerWidth, top: 0 },
    ])
    .jpeg({ quality: 86 })
    .toBuffer();

  return composite.toString("base64");
}

async function verifyPairWithBigModel(params: {
  compositeImageBase64?: string;
  queryImageBase64?: string;
  queryMimeType?: string;
  candidateImageBase64?: string;
  candidateMimeType?: string;
  queryDescription?: string;
  candidateTitle?: string;
}): Promise<RawVerdictResponse> {
  const model = getBigModelForMatching();

  // Always compare BOTH actual images visually side-by-side (never reduce the query photo to text,
  // which falsely matches different items in the same category such as two different student ID cards).
  let compositeBase64 = params.compositeImageBase64;
  if (!compositeBase64 && params.queryImageBase64 && params.candidateImageBase64) {
    compositeBase64 = await buildSideBySideCompositeBase64(
      params.queryImageBase64,
      params.candidateImageBase64,
    );
  }

  if (compositeBase64) {
    const compMime = compositeBase64.startsWith("iVBORw")
      ? "image/png"
      : "image/jpeg";
    const titleNote = params.candidateTitle
      ? ` Candidate reported title: "${params.candidateTitle}".`
      : "";
    let usedModel = model;
    const parsed = await callBigModelJsonWithRetry({
      model,
      maxTokens: 1024,
      label: "BigModel response",
      onModelUsed: (m) => {
        usedModel = m;
      },
      content: [
        {
          type: "image_url",
          image_url: {
            url: `data:${compMime};base64,${compositeBase64}`,
          },
        },
        {
          type: "text",
          text: `${PRODUCT_MATCH_SYSTEM_INSTRUCTION}\nThis single image is split down the middle by a teal vertical bar:\n- LEFT panel = the user's QUERY photo.\n- RIGHT panel = the CANDIDATE reported item photo.${titleNote}\nDirectly compare the actual pixels of the foreground item on the LEFT against the foreground item on the RIGHT. Ignore backgrounds, tables, hands, lighting, and blurred privacy rectangles over QR codes/numbers/signatures.\n- For regular products: compare exact model, silhouette, material, texture, pattern, hardware, logo, and colors.\n- For ID cards / student IDs / documents: compare the FACE PHOTO, PRINTED NAME, UNIVERSITY/ISSUER HEADER & LOGO, and CARD DESIGN/COLORS/LAYOUT. If the face, name, issuer/university, or layout differs between LEFT and RIGHT, they are DIFFERENT cards (is_same_item: false, verdict: "Different Item", confidence <= 25). Only return is_same_item: true, verdict: "Exact Match", and confidence >= 90 when LEFT and RIGHT are clearly the exact same physical item or the exact same person's card.\nReturn ONLY valid JSON: {"is_same_item":false,"confidence":0,"verdict":"Exact Match | Likely Match | Uncertain | Different Item","detected_query_item":"concise name of LEFT item","matching_features":["shared visual detail"],"differences":["specific difference between LEFT and RIGHT"],"reasoning":"concise 1-2 sentence visual comparison of LEFT vs RIGHT"}`,
        },
      ],
    });
    if (typeof parsed.is_same_item !== "boolean") {
      throw new Error("BigModel response omitted is_same_item.");
    }
    return normalizeVerdict(parsed, usedModel);
  }

  throw new Error("No image supplied for BigModel verification.");
}

async function runVisionComparison(params: {
  queryImageBase64?: string;
  queryMimeType?: "image/jpeg" | "image/png" | "image/webp";
  candidateImageBase64?: string;
  candidateMimeType?: "image/jpeg" | "image/png" | "image/webp";
  compositeImageBase64?: string;
  queryTitle?: string;
  candidateTitle?: string;
  queryDescription?: string;
  preferBigModel?: boolean;
}): Promise<RawVerdictResponse> {
  const hasGemini = Boolean(getGeminiClient());
  const hasBigModel = Boolean((process.env.ZHIPU_API_KEY ?? "").trim());

  if (!hasGemini && !hasBigModel) {
    throw new Error(
      "AI vision verification is not configured. Check your API key in Settings > Secrets.",
    );
  }

  const providers: Array<"gemini" | "bigmodel"> = params.preferBigModel
    ? [
        ...(hasBigModel ? (["bigmodel"] as const) : []),
        ...(hasGemini ? (["gemini"] as const) : []),
      ]
    : [
        ...(hasGemini ? (["gemini"] as const) : []),
        ...(hasBigModel ? (["bigmodel"] as const) : []),
      ];

  const providerErrors: string[] = [];
  for (const provider of providers) {
    try {
      return provider === "bigmodel"
        ? await verifyPairWithBigModel(params)
        : await verifyPairWithGemini(params);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : `${provider} verification failed.`;
      providerErrors.push(msg);
      console.warn(
        `[vision-compare] Provider ${provider} failed, trying fallback:`,
        msg,
      );
    }
  }

  if (providerErrors.length > 1) {
    throw new Error(
      `${providerErrors[0]} Fallback also failed: ${providerErrors[1]}`,
    );
  }
  throw new Error(providerErrors[0] ?? "AI vision verification failed.");
}

const ALLOWED_ITEM_CATEGORIES = [
  "documents",
  "electronics",
  "wallets",
  "bags",
  "keysAndIds",
  "eyewear",
  "clothing",
  "jewelry",
  "drinkware",
  "umbrellas",
  "books",
  "sports",
  "pets",
  "medical",
  "accessories",
] as const;

const CATEGORY_CLASSIFY_PROMPT = `Classify the primary foreground item in this photo into EXACTLY ONE category ID from this list:
- documents: ID cards, student IDs, passports, driver's licenses, bank cards, visas, official papers/certificates
- electronics: phones, laptops, tablets, headphones, earbuds, chargers, cameras, smartwatches, cables, speakers
- wallets: wallets, card holders, coin purses, billfolds
- bags: backpacks, handbags, purses, tote bags, suitcases, luggage, laptop sleeves
- keysAndIds: house/car keys, keychains, key fobs, lanyard access tags/badges (non-photo-ID)
- eyewear: glasses, sunglasses, frames, eyewear cases
- clothing: jackets, shirts, pants, hats, scarves, gloves, shoes, sneakers
- jewelry: rings, necklaces, bracelets, earrings, analog/luxury watches
- drinkware: water bottles, mugs, thermoses, tumblers, flasks
- umbrellas: umbrellas, parasols
- books: books, notebooks, journals, textbooks, pens, stationery
- sports: sports balls, rackets, helmets, skateboards, gym gear, yoga mats
- pets: pets, collars, leashes, pet carriers, tags
- medical: prescriptions, inhalers, pill boxes, hearing aids, medical devices, mobility aids
- accessories: anything else that does not fit the categories above

Return ONLY valid JSON:
{"category":"one_id_from_list","item_label":"short 2-5 word description of the item (e.g. 'Blue student ID card')"}`;

const CATEGORY_CLASSIFY_SCHEMA = {
  type: "object",
  properties: {
    category: {
      type: "string",
      enum: [...ALLOWED_ITEM_CATEGORIES],
    },
    item_label: {
      type: "string",
      description: "Short plain-English name of the foreground item.",
    },
  },
  required: ["category", "item_label"],
};

function normalizeItemCategory(raw: unknown): (typeof ALLOWED_ITEM_CATEGORIES)[number] {
  const val = String(raw ?? "").trim();
  return (ALLOWED_ITEM_CATEGORIES as readonly string[]).includes(val)
    ? (val as (typeof ALLOWED_ITEM_CATEGORIES)[number])
    : "accessories";
}

async function classifyCategoryWithGemini(params: {
  imageBase64: string;
  mimeType: "image/jpeg" | "image/png" | "image/webp";
}): Promise<{ category: (typeof ALLOWED_ITEM_CATEGORIES)[number]; item_label: string; model: string }> {
  const ai = getGeminiClient();
  if (!ai) {
    throw new Error("GEMINI_API_KEY is not configured on the server.");
  }

  const interaction = await withTimeout(
    ai.interactions.create({
      model: GEMINI_VISION_MODEL,
      input: [
        {
          type: "image" as const,
          mime_type: params.mimeType,
          data: params.imageBase64,
        },
        {
          type: "text" as const,
          text: CATEGORY_CLASSIFY_PROMPT,
        },
      ],
      generation_config: {
        thinking_level: "low",
      },
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: CATEGORY_CLASSIFY_SCHEMA,
      },
      store: false,
    }),
    15_000,
    "Gemini category classification",
  );

  const text = interaction.output_text?.trim() ?? "";
  const jsonText = extractJsonObjectText(text);
  if (!jsonText) {
    throw new Error("Gemini category response did not contain JSON.");
  }
  const parsed = JSON.parse(jsonText) as Record<string, unknown>;
  return {
    category: normalizeItemCategory(parsed.category),
    item_label: String(parsed.item_label ?? "").trim().slice(0, 100),
    model: GEMINI_VISION_MODEL,
  };
}

async function classifyCategoryWithBigModel(params: {
  imageBase64: string;
  mimeType: "image/jpeg" | "image/png" | "image/webp";
}): Promise<{ category: (typeof ALLOWED_ITEM_CATEGORIES)[number]; item_label: string; model: string }> {
  const model = getBigModelForCategory();
  let usedModel = model;
  const parsed = await callBigModelJsonWithRetry({
    model,
    maxTokens: 160,
    label: "BigModel category classification",
    disableThinking: true,
    onModelUsed: (m) => {
      usedModel = m;
    },
    content: [
      {
        type: "image_url",
        image_url: {
          url: `data:${params.mimeType};base64,${params.imageBase64}`,
        },
      },
      {
        type: "text",
        text: CATEGORY_CLASSIFY_PROMPT,
      },
    ],
  });
  return {
    category: normalizeItemCategory(parsed.category),
    item_label: String(parsed.item_label ?? "").trim().slice(0, 100),
    model: usedModel,
  };
}

async function handleVisionClassifyCategory(req: Request, res: Response) {
  const body = (req.body ?? {}) as {
    imageBase64?: unknown;
    mimeType?: unknown;
    preferBigModel?: unknown;
    region?: unknown;
  };

  const imageBase64 =
    typeof body.imageBase64 === "string" ? body.imageBase64.trim() : "";
  if (!isValidBase64Image(imageBase64)) {
    res.status(400).json({
      error: "imageBase64 must be a valid base64 image under 3 MB.",
    });
    return;
  }

  const hasGemini = Boolean(getGeminiClient());
  const hasBigModel = Boolean((process.env.ZHIPU_API_KEY ?? "").trim());
  if (!hasGemini && !hasBigModel) {
    res.status(503).json({
      error:
        "AI category detection is not configured. Check your API key in Settings > Secrets.",
    });
    return;
  }

  const mimeType = normalizeMimeType(body.mimeType);
  const preferBigModel = isChinaRequest(req, body);
  const providers: Array<"gemini" | "bigmodel"> = preferBigModel
    ? [
        ...(hasBigModel ? (["bigmodel"] as const) : []),
        ...(hasGemini ? (["gemini"] as const) : []),
      ]
    : [
        ...(hasGemini ? (["gemini"] as const) : []),
        ...(hasBigModel ? (["bigmodel"] as const) : []),
      ];

  const providerErrors: string[] = [];
  for (const provider of providers) {
    try {
      const result =
        provider === "bigmodel"
          ? await classifyCategoryWithBigModel({ imageBase64, mimeType })
          : await classifyCategoryWithGemini({ imageBase64, mimeType });
      res.json(result);
      return;
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : `${provider} classification failed.`;
      providerErrors.push(msg);
      console.warn(
        `[vision-classify] Provider ${provider} failed, trying fallback:`,
        msg,
      );
    }
  }

  res.status(502).json({
    error:
      providerErrors.length > 1
        ? `${providerErrors[0]} Fallback also failed: ${providerErrors[1]}`
        : providerErrors[0] ?? "AI category classification failed.",
  });
}

async function handleVisionVerify(req: Request, res: Response) {
  const body = (req.body ?? {}) as {
    compositeImageBase64?: unknown;
    queryImageBase64?: unknown;
    queryMimeType?: unknown;
    candidateImageBase64?: unknown;
    candidateMimeType?: unknown;
    queryTitle?: unknown;
    candidateTitle?: unknown;
    preferBigModel?: unknown;
    region?: unknown;
  };

  const queryImg =
    typeof body.queryImageBase64 === "string"
      ? body.queryImageBase64.trim()
      : "";
  const candImg =
    typeof body.candidateImageBase64 === "string"
      ? body.candidateImageBase64.trim()
      : "";
  const compositeImg =
    typeof body.compositeImageBase64 === "string"
      ? body.compositeImageBase64.trim()
      : "";

  const hasSeparatePair = queryImg.length > 0 && candImg.length > 0;
  if (hasSeparatePair) {
    if (!isValidBase64Image(queryImg) || !isValidBase64Image(candImg)) {
      res.status(400).json({
        error:
          "queryImageBase64 and candidateImageBase64 must be valid base64 images under 3 MB.",
      });
      return;
    }
  } else if (!isValidBase64Image(compositeImg)) {
    res.status(400).json({
      error: "Provide valid base64 image data for comparison.",
    });
    return;
  }

  const preferBigModel = isChinaRequest(req, body);

  // If the candidate report is a privacy-blurred ID/document, use its private unblurred original
  // strictly inside the server for AI comparison (never returned to any client).
  const candidateReportId =
    typeof (body as { candidateReportId?: unknown }).candidateReportId === "string"
      ? String((body as { candidateReportId?: unknown }).candidateReportId).trim()
      : "";
  const privateOrig = candidateReportId
    ? loadPrivateMatchDocForReport(candidateReportId)
    : null;
  const effectiveCandImg = privateOrig?.base64 ?? candImg;
  const effectiveCandMime = privateOrig
    ? normalizeMimeType(privateOrig.mimeType)
    : normalizeMimeType(body.candidateMimeType);

  try {
    const verdict = await runVisionComparison({
      queryImageBase64: hasSeparatePair ? queryImg : undefined,
      queryMimeType: normalizeMimeType(body.queryMimeType),
      candidateImageBase64: hasSeparatePair ? effectiveCandImg : undefined,
      candidateMimeType: effectiveCandMime,
      compositeImageBase64: !hasSeparatePair ? compositeImg : undefined,
      queryTitle:
        typeof body.queryTitle === "string"
          ? body.queryTitle.slice(0, 120)
          : undefined,
      candidateTitle:
        typeof body.candidateTitle === "string"
          ? body.candidateTitle.slice(0, 120)
          : undefined,
      preferBigModel,
    });
    res.json(verdict);
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "Vision verification failed.";
    const status = msg.includes("not configured") ? 503 : 502;
    res.status(status).json({ error: msg });
  }
}

async function handleVisionBatchMatch(req: Request, res: Response) {
  const hasGemini = Boolean(getGeminiClient());
  const hasBigModel = Boolean((process.env.ZHIPU_API_KEY ?? "").trim());
  if (!hasGemini && !hasBigModel) {
    res.status(503).json({
      error:
        "AI vision matching is not configured. Check your API key in Settings > Secrets.",
    });
    return;
  }

  const body = (req.body ?? {}) as {
    queryImageBase64?: unknown;
    queryMimeType?: unknown;
    candidates?: unknown;
    preferBigModel?: unknown;
    region?: unknown;
  };

  const queryImg =
    typeof body.queryImageBase64 === "string"
      ? body.queryImageBase64.trim()
      : "";
  if (!isValidBase64Image(queryImg)) {
    res.status(400).json({
      error: "queryImageBase64 must be a valid base64 image under 3 MB.",
    });
    return;
  }

  if (!Array.isArray(body.candidates) || body.candidates.length === 0) {
    res.json({ results: [], failedCount: 0 });
    return;
  }

  const queryMimeType = normalizeMimeType(body.queryMimeType);
  const sanitized = body.candidates
    .slice(0, 16)
    .filter(
      (c): c is Record<string, unknown> => typeof c === "object" && c !== null,
    )
    .map((c) => ({
      id: typeof c.id === "string" ? c.id.trim() : "",
      title: typeof c.title === "string" ? c.title.trim().slice(0, 120) : "",
      imageBase64:
        typeof c.imageBase64 === "string" ? c.imageBase64.trim() : "",
      mimeType: normalizeMimeType(c.mimeType),
      compositeImageBase64:
        typeof c.compositeImageBase64 === "string" &&
        isValidBase64Image(c.compositeImageBase64.trim())
          ? c.compositeImageBase64.trim()
          : undefined,
    }))
    .filter((c) => c.id.length > 0 && isValidBase64Image(c.imageBase64));

  if (sanitized.length === 0) {
    res.status(400).json({
      error: "No valid candidate images were supplied.",
    });
    return;
  }

  const preferBigModel = isChinaRequest(req, body);
  const primaryBigModel = hasBigModel && (preferBigModel || !hasGemini);

  const results: Array<{ id: string; verdict: RawVerdictResponse }> = [];
  let failedCount = 0;
  let lastError = "";
  const concurrency = primaryBigModel ? 1 : 3;

  for (let i = 0; i < sanitized.length; i += concurrency) {
    const batch = sanitized.slice(i, i + concurrency);
    const settled = await Promise.allSettled(
      batch.map(async (cand) => {
        const privateOrig = loadPrivateMatchDocForReport(cand.id);
        const verdict = await runVisionComparison({
          queryImageBase64: queryImg,
          queryMimeType,
          candidateImageBase64: privateOrig?.base64 ?? cand.imageBase64,
          candidateMimeType: privateOrig
            ? normalizeMimeType(privateOrig.mimeType)
            : cand.mimeType,
          compositeImageBase64: privateOrig ? undefined : cand.compositeImageBase64,
          candidateTitle: cand.title,
          preferBigModel,
        });
        return { id: cand.id, verdict };
      }),
    );

    for (const outcome of settled) {
      if (outcome.status === "fulfilled") {
        results.push(outcome.value);
      } else {
        failedCount++;
        lastError =
          outcome.reason instanceof Error
            ? outcome.reason.message
            : "Candidate verification failed.";
      }
    }
  }

  if (results.length === 0 && failedCount > 0) {
    res.status(502).json({
      error: lastError || "AI product matching failed for all candidates.",
    });
    return;
  }

  res.json({
    results,
    failedCount,
    ...(failedCount > 0 && lastError ? { error: lastError } : {}),
  });
}

const DOCUMENT_REDACTION_SYSTEM_INSTRUCTION = `You are a precision privacy-protection vision system for a Lost & Found app.
Your job is to protect sensitive data on lost/found ID cards and documents WITHOUT EVER blurring the cardholder's face photo or main printed name.

CRITICAL WORKFLOW (FOLLOW IN ORDER):
1. First decide whether the photo shows an identity document, badge, card, passport, license, bank card, or official paper.
   - Non-documents (keys without personal info, phones, bags, wallets exterior, mugs, clothes, pets) MUST return is_identity_document: false and empty arrays.
2. Coordinate system: normalized integers from 0 to 1000, where:
   - ymin = top edge (0 = very top of image, 1000 = very bottom of image)
   - xmin = left edge (0 = very left of image, 1000 = very right of image)
   - ymax = bottom edge (must be > ymin)
   - xmax = right edge (must be > xmin)
   - Measure edges TIGHTLY against the actual visible content inside the photo (do NOT add extra padding; the renderer applies padding automatically).
3. FIRST locate all "protected_regions" that MUST STAY COMPLETELY CLEAR for owner recognition:
   - kind "profile_photo": The main portrait / headshot face photo of the cardholder. Measure the full rectangle containing the person's head and face. NEVER place any sensitive_region over this rectangle!
   - kind "holder_name": The cardholder's main printed display name (e.g. "Samantha JENKINS"). Keep this clear so the owner recognizes their card. (DO blur names only inside MRZ lines or full mailing address blocks.)
   - kind "issuer_header": Institution/company/university header text, card title ("Student ID", "Passport"), or issuer logo.
4. NEXT locate every "sensitive_regions" box that MUST BE BLURRED (strictly separate from the profile_photo):
   - "code_mrz": QR codes, 1D/2D barcodes, PDF417/Aztec/DataMatrix codes, chip/magstripe text, and bottom MRZ "<<<" lines. Measure the FULL square/rectangle from corner to corner.
   - "id_number": Student ID, employee ID, national ID, passport number, driver's license number, SSN/tax ID, badge/access/RFID/library number, document serial numbers.
   - "date": Date of birth (DOB), issue date, expiration/valid-thru date, enrollment/validity period.
   - "contact_address": Home/street address, postal/ZIP code, email address, phone number, emergency contact info.
   - "signature": Handwritten signature, biometric notes, blood group, organ donor/medical notes.
   - "financial": Bank/credit card number, expiry, CVV/CVC, routing/account/IBAN number, PIN.
5. STRICT ACCURACY RULES:
   - NEVER blur the main portrait/profile face photo or main printed holder name. Double-check every sensitive_region's xmin/xmax/ymin/ymax to verify it does NOT overlap the profile_photo or holder_name.
   - NEVER guess a wide horizontal strip across the middle of the card. Each sensitive item must get its OWN tight bounding box around that exact text or code.
   - List each kept-visible recognition feature in kept_visible (e.g. "Profile Photo", "Cardholder Name", "Issuer Header").`;

const DOCUMENT_REDACTION_SCHEMA = {
  type: "object",
  properties: {
    is_identity_document: {
      type: "boolean",
      description:
        "True if the image shows an ID card, passport, license, employee/student badge, bank card, or official document.",
    },
    document_type: {
      type: "string",
      description:
        "Short plain-English type (e.g. 'ID Card', 'Student ID Card', 'Passport', 'Driver License', 'Bank Card').",
    },
    protected_regions: {
      type: "array",
      description:
        "Recognition areas that MUST STAY CLEAR and NEVER be blurred (especially the main portrait face photo and printed holder name).",
      items: {
        type: "object",
        properties: {
          kind: {
            type: "string",
            enum: ["profile_photo", "holder_name", "issuer_header", "logo"],
          },
          label: {
            type: "string",
            description: "e.g. 'Profile Photo', 'Cardholder Name', 'Header'.",
          },
          ymin: {
            type: "integer",
            description: "Top edge (0=top of image, 1000=bottom of image).",
          },
          xmin: {
            type: "integer",
            description: "Left edge (0=left of image, 1000=right of image).",
          },
          ymax: {
            type: "integer",
            description: "Bottom edge (0=top of image, 1000=bottom of image).",
          },
          xmax: {
            type: "integer",
            description: "Right edge (0=left of image, 1000=right of image).",
          },
        },
        required: ["kind", "label", "ymin", "xmin", "ymax", "xmax"],
      },
    },
    sensitive_regions: {
      type: "array",
      description:
        "Tight bounding boxes for sensitive data ONLY (QR codes, barcodes, MRZ lines, ID numbers, DOB/dates, addresses, phone/email, signatures, card numbers). Must NOT overlap profile_photo.",
      items: {
        type: "object",
        properties: {
          label: {
            type: "string",
            description:
              "Short human label (e.g. 'QR Code', 'ID Number', 'Date of Birth', 'Barcode', 'Home Address', 'MRZ Code', 'Signature').",
          },
          category: {
            type: "string",
            enum: [
              "id_number",
              "date",
              "code_mrz",
              "contact_address",
              "signature",
              "financial",
              "other",
            ],
          },
          ymin: {
            type: "integer",
            description: "Top edge (0=top of image, 1000=bottom of image).",
          },
          xmin: {
            type: "integer",
            description: "Left edge (0=left of image, 1000=right of image).",
          },
          ymax: {
            type: "integer",
            description: "Bottom edge (0=top of image, 1000=bottom of image).",
          },
          xmax: {
            type: "integer",
            description: "Right edge (0=left of image, 1000=right of image).",
          },
        },
        required: ["label", "category", "ymin", "xmin", "ymax", "xmax"],
      },
    },
    kept_visible: {
      type: "array",
      items: { type: "string" },
      description:
        "Recognition elements intentionally left clear (e.g. 'Profile Photo', 'Cardholder Name', 'Issuer Header').",
    },
    summary: {
      type: "string",
      description:
        "One short sentence summarizing what was hidden vs kept visible.",
    },
  },
  required: [
    "is_identity_document",
    "document_type",
    "protected_regions",
    "sensitive_regions",
    "kept_visible",
    "summary",
  ],
};

interface NormalizedRedactionBox {
  label: string;
  category: string;
  ymin: number;
  xmin: number;
  ymax: number;
  xmax: number;
}

interface NormalizedProtectedBox {
  kind: "profile_photo" | "holder_name" | "issuer_header" | "logo";
  label: string;
  ymin: number;
  xmin: number;
  ymax: number;
  xmax: number;
}

interface RawRedactionResponse {
  is_identity_document: boolean;
  document_type: string;
  protected_regions: NormalizedProtectedBox[];
  sensitive_regions: NormalizedRedactionBox[];
  kept_visible: string[];
  summary: string;
  model: string;
}

function clampCoord(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, Math.min(1000, Math.round(num)));
}

function boxArea(b: {
  ymin: number;
  xmin: number;
  ymax: number;
  xmax: number;
}): number {
  return Math.max(0, b.ymax - b.ymin) * Math.max(0, b.xmax - b.xmin);
}

function overlapArea(
  a: { ymin: number; xmin: number; ymax: number; xmax: number },
  b: { ymin: number; xmin: number; ymax: number; xmax: number },
): number {
  const xOverlap = Math.max(0, Math.min(a.xmax, b.xmax) - Math.max(a.xmin, b.xmin));
  const yOverlap = Math.max(0, Math.min(a.ymax, b.ymax) - Math.max(a.ymin, b.ymin));
  return xOverlap * yOverlap;
}

function cropBoxAwayFromProtected(
  box: NormalizedRedactionBox,
  prot: NormalizedProtectedBox,
  margin: number,
): NormalizedRedactionBox | null {
  const ov = overlapArea(box, prot);
  if (ov <= 0) return box;

  const origArea = Math.max(1, boxArea(box));
  const candidates: NormalizedRedactionBox[] = [
    { ...box, xmax: Math.min(box.xmax, prot.xmin - margin) },
    { ...box, xmin: Math.max(box.xmin, prot.xmax + margin) },
    { ...box, ymax: Math.min(box.ymax, prot.ymin - margin) },
    { ...box, ymin: Math.max(box.ymin, prot.ymax + margin) },
  ].filter((c) => c.xmax - c.xmin >= 24 && c.ymax - c.ymin >= 14);

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => boxArea(b) - boxArea(a));
  const best = candidates[0];
  if (boxArea(best) < origArea * 0.25) return null;
  return best;
}

function sanitizeSensitiveAgainstProtected(
  sensitive: NormalizedRedactionBox[],
  protectedRegions: NormalizedProtectedBox[],
): NormalizedRedactionBox[] {
  const result: NormalizedRedactionBox[] = [];
  for (const raw of sensitive) {
    let current: NormalizedRedactionBox | null = { ...raw };
    for (const prot of protectedRegions) {
      if (!current) break;
      if (prot.kind === "profile_photo") {
        current = cropBoxAwayFromProtected(current, prot, 6);
      } else if (
        prot.kind === "holder_name" &&
        current.category !== "code_mrz" &&
        current.category !== "contact_address"
      ) {
        current = cropBoxAwayFromProtected(current, prot, 3);
      }
    }
    if (
      current &&
      current.xmax - current.xmin >= 16 &&
      current.ymax - current.ymin >= 10
    ) {
      result.push(current);
    }
  }
  return result;
}

function extractBoxCoords(obj: Record<string, unknown>): {
  ymin: number;
  xmin: number;
  ymax: number;
  xmax: number;
} | null {
  let rawX1: number | undefined;
  let rawY1: number | undefined;
  let rawX2: number | undefined;
  let rawY2: number | undefined;

  // Prefer Zhipu/Z.ai native box_2d / bbox_2d format: [xmin, ymin, xmax, ymax]
  const arr = Array.isArray(obj.box_2d)
    ? obj.box_2d
    : Array.isArray(obj.bbox_2d)
      ? obj.bbox_2d
      : Array.isArray(obj.bbox)
        ? obj.bbox
        : Array.isArray(obj.box)
          ? obj.box
          : null;

  if (arr && arr.length === 4) {
    const nums = arr.map(Number);
    if (nums.every((n) => Number.isFinite(n))) {
      [rawX1, rawY1, rawX2, rawY2] = nums;
    }
  } else {
    const xmin = Number(obj.xmin ?? obj.x1 ?? obj.left);
    const ymin = Number(obj.ymin ?? obj.y1 ?? obj.top);
    const xmax = Number(obj.xmax ?? obj.x2 ?? obj.right);
    const ymax = Number(obj.ymax ?? obj.y2 ?? obj.bottom);
    if ([xmin, ymin, xmax, ymax].every((n) => Number.isFinite(n))) {
      rawX1 = xmin;
      rawY1 = ymin;
      rawX2 = xmax;
      rawY2 = ymax;
    }
  }

  if (
    rawX1 === undefined ||
    rawY1 === undefined ||
    rawX2 === undefined ||
    rawY2 === undefined
  ) {
    return null;
  }

  // Handle models returning normalized 0..1 floats instead of 0..1000 ints
  const maxVal = Math.max(
    Math.abs(rawX1),
    Math.abs(rawY1),
    Math.abs(rawX2),
    Math.abs(rawY2),
  );
  const scale = maxVal > 0 && maxVal <= 1.01 ? 1000 : 1;

  const xA = clampCoord(rawX1 * scale);
  const xB = clampCoord(rawX2 * scale);
  const yA = clampCoord(rawY1 * scale);
  const yB = clampCoord(rawY2 * scale);

  return {
    xmin: Math.min(xA, xB),
    xmax: Math.max(xA, xB),
    ymin: Math.min(yA, yB),
    ymax: Math.max(yA, yB),
  };
}

function normalizeRedactionPayload(
  parsed: Record<string, unknown>,
  model: string,
  assumeDocument = false,
): RawRedactionResponse {
  const rawProtected = Array.isArray(parsed.protected_regions)
    ? parsed.protected_regions
    : [];
  const allowedKinds = new Set([
    "profile_photo",
    "holder_name",
    "issuer_header",
    "logo",
  ]);
  const protectedRegions: NormalizedProtectedBox[] = [];
  for (const item of rawProtected.slice(0, 12)) {
    if (!item || typeof item !== "object") continue;
    const p = item as Record<string, unknown>;
    const coords = extractBoxCoords(p);
    if (!coords) continue;
    const { ymin, xmin, ymax, xmax } = coords;
    if (ymax - ymin < 12 || xmax - xmin < 12) continue;
    const rawKind = typeof p.kind === "string" ? p.kind.trim() : "";
    const kind = (
      allowedKinds.has(rawKind) ? rawKind : "profile_photo"
    ) as NormalizedProtectedBox["kind"];
    protectedRegions.push({
      kind,
      label:
        typeof p.label === "string" && p.label.trim()
          ? p.label.trim().slice(0, 50)
          : kind === "profile_photo"
            ? "Profile Photo"
            : kind === "holder_name"
              ? "Cardholder Name"
              : "Issuer Header",
      ymin,
      xmin,
      ymax,
      xmax,
    });
  }

  const rawRegions = Array.isArray(parsed.sensitive_regions)
    ? parsed.sensitive_regions
    : [];
  const rawSensitive: NormalizedRedactionBox[] = [];
  for (const item of rawRegions.slice(0, 32)) {
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    const coords = extractBoxCoords(r);
    if (!coords) continue;
    const { ymin, xmin, ymax, xmax } = coords;
    if (ymax - ymin < 8 || xmax - xmin < 10) continue;
    if ((ymax - ymin) * (xmax - xmin) > 600_000) continue;
    const label =
      typeof r.label === "string" && r.label.trim()
        ? r.label.trim().slice(0, 60)
        : "Sensitive info";
    if (
      /\b(face|portrait|headshot|profile\s*photo|selfie|person\s*photo)\b/i.test(
        label,
      ) ||
      /头像|证件照|人像|肖像/.test(label)
    ) {
      continue;
    }
    rawSensitive.push({
      label,
      category:
        typeof r.category === "string" && r.category.trim()
          ? r.category.trim().slice(0, 32)
          : "other",
      ymin,
      xmin,
      ymax,
      xmax,
    });
  }

  const isDoc =
    parsed.is_identity_document === true ||
    (assumeDocument && rawSensitive.length > 0);

  const safeRegions = isDoc
    ? sanitizeSensitiveAgainstProtected(rawSensitive, protectedRegions)
    : [];

  return {
    is_identity_document: isDoc,
    document_type:
      typeof parsed.document_type === "string" && parsed.document_type.trim()
        ? parsed.document_type.trim().slice(0, 80)
        : isDoc
          ? "Identity Document"
          : "Non-document Item",
    protected_regions: isDoc ? protectedRegions : [],
    sensitive_regions: safeRegions,
    kept_visible: Array.isArray(parsed.kept_visible)
      ? parsed.kept_visible.map(String).filter(Boolean).slice(0, 8)
      : protectedRegions.map((p) => p.label).slice(0, 8),
    summary:
      typeof parsed.summary === "string" && parsed.summary.trim()
        ? parsed.summary.trim().slice(0, 240)
        : isDoc && safeRegions.length > 0
          ? `Blurred ${safeRegions.length} sensitive field${safeRegions.length === 1 ? "" : "s"} while keeping face photo and name clear.`
          : "No sensitive personal document fields detected.",
    model,
  };
}

function formatImageDimHint(imageWidth?: number, imageHeight?: number): string {
  if (
    imageWidth &&
    imageHeight &&
    Number.isFinite(imageWidth) &&
    Number.isFinite(imageHeight) &&
    imageWidth > 0 &&
    imageHeight > 0
  ) {
    const orient =
      imageWidth > imageHeight
        ? "landscape"
        : imageHeight > imageWidth
          ? "portrait"
          : "square";
    return ` Image dimensions: ${Math.round(imageWidth)}x${Math.round(imageHeight)} px (${orient}). Use exact 0..1000 coordinates relative to the full image frame.`;
  }
  return " Use exact 0..1000 coordinates relative to the full image frame.";
}

async function detectSensitiveDocumentWithGemini(
  imageBase64: string,
  mimeType: "image/jpeg" | "image/png" | "image/webp",
  imageWidth?: number,
  imageHeight?: number,
): Promise<RawRedactionResponse> {
  const ai = getGeminiClient();
  if (!ai) {
    throw new Error("GEMINI_API_KEY is not configured on the server.");
  }

  const dimHint = formatImageDimHint(imageWidth, imageHeight);
  const interaction = await withTimeout(
    ai.interactions.create({
      model: GEMINI_VISION_MODEL,
      system_instruction: DOCUMENT_REDACTION_SYSTEM_INSTRUCTION,
      input: [
        {
          type: "image",
          mime_type: mimeType,
          data: imageBase64,
        },
        {
          type: "text",
          text: `Analyze this found item photo carefully.${dimHint}
Step 1: Locate all protected_regions first (main portrait face photo, cardholder printed name, issuer header/logo) so they stay completely unblurred.
Step 2: Locate tight, exact bounding boxes for EVERY sensitive_region (QR codes, barcodes, PDF417, MRZ lines, ID/student/passport/license/bank card numbers, DOB, issue/expiry dates, addresses, phone/emails, signatures).
Double-check that NO sensitive_region overlaps the profile_photo.`,
        },
      ],
      generation_config: {
        thinking_level: "medium",
      },
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: DOCUMENT_REDACTION_SCHEMA,
      },
      store: false,
    }),
    18_000,
    "Gemini privacy scan",
  );

  const text = interaction.output_text?.trim() ?? "";
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) {
    throw new Error("Gemini privacy scan did not return valid JSON.");
  }

  const parsed = JSON.parse(text.slice(start, end + 1)) as Record<
    string,
    unknown
  >;
  return normalizeRedactionPayload(parsed, GEMINI_VISION_MODEL);
}

async function detectSensitiveDocumentWithBigModel(
  imageBase64: string,
  mimeType: string,
  imageWidth?: number,
  imageHeight?: number,
  assumeDocument = false,
): Promise<RawRedactionResponse> {
  const model = getConfiguredBigModel();
  const dimHint = formatImageDimHint(imageWidth, imageHeight);
  const parsed = await callBigModelJsonWithRetry({
    model,
    maxTokens: 2560,
    jsonMode: true,
    label: "BigModel privacy scan",
    content: [
      {
        type: "image_url",
        image_url: {
          url: `data:${mimeType};base64,${imageBase64}`,
        },
      },
      {
        type: "text",
        text: `${DOCUMENT_REDACTION_SYSTEM_INSTRUCTION}
${dimHint}

GROUNDING COORDINATE FORMAT (CRITICAL):
- Use normalized integer coordinates from 0 to 1000 in [xmin, ymin, xmax, ymax] order (left, top, right, bottom).
- Measure each box tightly around the exact visible text, number, QR code, barcode, MRZ line, portrait photo, or signature inside this image.
- Support both English and Chinese ID / student cards:
  * KEEP CLEAR (protected_regions): main portrait/headshot face photo (证件照/头像), main printed cardholder name (姓名), university/company/issuer header and logo.
  * BLUR (sensitive_regions): QR codes (二维码), 1D/2D barcodes (条形码), PDF417/Aztec/DataMatrix, chip/magstripe text, MRZ "<<<" lines, ID/citizen/passport/student/employee/badge/access/RFID/library/serial numbers (身份证号/学号/证件号/卡号), DOB/birth date (出生), issue/expiry/validity/enrollment dates (有效期/签发), home/street address/postal code (住址/邮编), phone/email/emergency contact (电话/邮箱/紧急联系人), handwritten signature (签名), blood group/organ donor/medical notes (血型/医疗信息), bank/card numbers, CVV/CVC, account/IBAN/routing numbers.
- Do NOT put any sensitive_region over the portrait face photo or main printed holder name.

Return ONLY a single valid JSON object (no markdown fences, no commentary) with:
{
  "is_identity_document": true,
  "document_type": "Student ID / National ID / Passport / Driver License / etc.",
  "protected_regions": [
    {"kind": "profile_photo" | "holder_name" | "issuer_header" | "logo", "label": "Profile Photo", "box_2d": [xmin, ymin, xmax, ymax]}
  ],
  "sensitive_regions": [
    {"label": "Student ID Number", "category": "id_number" | "date" | "code_mrz" | "contact_address" | "signature" | "financial" | "other", "box_2d": [xmin, ymin, xmax, ymax]}
  ],
  "kept_visible": ["Profile Photo", "Cardholder Name"],
  "summary": "Short summary of hidden vs kept-visible fields."
}`,
      },
    ],
  });
  return normalizeRedactionPayload(parsed, model, assumeDocument);
}

function isChinaRequest(
  req: Request,
  body?: { preferBigModel?: unknown; region?: unknown },
): boolean {
  const aiProvider = String(process.env.AI_PROVIDER ?? "")
    .trim()
    .toLowerCase();
  if (aiProvider === "bigmodel" || aiProvider === "zhipu" || aiProvider === "zai") {
    return true;
  }
  if (aiProvider === "gemini") {
    return false;
  }
  if (String(process.env.PREFER_BIGMODEL ?? "").trim().toLowerCase() === "true") {
    return true;
  }

  if (body?.preferBigModel === true) return true;
  if (body?.preferBigModel === false) return false;
  if (typeof body?.region === "string") {
    const region = body.region.trim().toUpperCase();
    if (region === "CN") return true;
    if (region === "GLOBAL") return false;
  }

  const countryHeaders = [
    "cf-ipcountry",
    "x-appengine-country",
    "x-vercel-ip-country",
    "cloudfront-viewer-country",
    "x-country-code",
  ];
  for (const name of countryHeaders) {
    const value = req.headers[name];
    const code = (Array.isArray(value) ? value[0] : value ?? "")
      .trim()
      .toUpperCase();
    if (code === "CN") return true;
  }
  return false;
}

async function handleDocumentRedaction(req: Request, res: Response) {
  const body = (req.body ?? {}) as {
    imageBase64?: unknown;
    mimeType?: unknown;
    imageWidth?: unknown;
    imageHeight?: unknown;
    preferBigModel?: unknown;
    region?: unknown;
  };
  const imageBase64 =
    typeof body.imageBase64 === "string" ? body.imageBase64.trim() : "";
  if (!isValidBase64Image(imageBase64, 8 * 1024 * 1024)) {
    res.status(400).json({
      error: "Provide a valid base64 image under 6 MB.",
    });
    return;
  }

  const mimeType = normalizeMimeType(body.mimeType);
  const imageWidth =
    typeof body.imageWidth === "number" && body.imageWidth > 0
      ? body.imageWidth
      : undefined;
  const imageHeight =
    typeof body.imageHeight === "number" && body.imageHeight > 0
      ? body.imageHeight
      : undefined;
  const hasBigModel = Boolean((process.env.ZHIPU_API_KEY ?? "").trim());
  const hasGemini = Boolean(getGeminiClient());

  if (!hasGemini && !hasBigModel) {
    res.status(503).json({
      error:
        "AI privacy blur is not configured. Check your API key in Settings > Secrets.",
    });
    return;
  }

  // Location-based routing with automatic failover:
  // Mainland China -> Z.ai / BigModel first, Gemini fallback
  // Outside China  -> Gemini first, Z.ai / BigModel fallback
  const preferBigModel = isChinaRequest(req, body);
  const providers: Array<"gemini" | "bigmodel"> = preferBigModel
    ? [
        ...(hasBigModel ? (["bigmodel"] as const) : []),
        ...(hasGemini ? (["gemini"] as const) : []),
      ]
    : [
        ...(hasGemini ? (["gemini"] as const) : []),
        ...(hasBigModel ? (["bigmodel"] as const) : []),
      ];

  let lastErr: unknown = null;
  for (const provider of providers) {
    try {
      const result =
        provider === "bigmodel"
          ? await detectSensitiveDocumentWithBigModel(
              imageBase64,
              mimeType,
              imageWidth,
              imageHeight,
              true,
            )
          : await detectSensitiveDocumentWithGemini(
              imageBase64,
              mimeType,
              imageWidth,
              imageHeight,
            );
      res.json(result);
      return;
    } catch (err) {
      lastErr = err;
      console.warn(
        `[redact-document] Provider ${provider} failed:`,
        err instanceof Error ? err.message : err,
      );
    }
  }

  const msg =
    lastErr instanceof Error ? lastErr.message : "Document privacy scan failed.";
  const status = msg.includes("not configured") ? 503 : 502;
  res.status(status).json({ error: msg });
}

interface StoredImageEntry {
  buffer: Buffer;
  mimeType: string;
  createdAt: number;
  ownerId?: string | null;
}

interface PrivateMatchDocEntry {
  buffer: Buffer;
  mimeType: string;
  ownerId: string | null;
}

const PRIVATE_ORIGINAL_TTL_MS = 10 * 60 * 1000;
const STAGED_MATCH_DOC_TTL_MS = 60 * 60 * 1000;
const REDACTED_IMAGE_TTL_MS = 15 * 60 * 1000;
const MAX_STORED_IMAGES = 50;

// Private backend-only store for originals during AI redaction (NEVER served via GET).
const privateOriginalDocs = new Map<string, StoredImageEntry>();
// Staged unblurred ID/document originals awaiting report publication binding (server-only, NEVER served via GET).
const stagedMatchDocs = new Map<string, StoredImageEntry>();
// In-memory cache of bound reportId -> unblurred document image for server-side AI matching only.
const privateMatchDocCache = new Map<string, PrivateMatchDocEntry>();
// Short-lived store for AI-blurred output images ready for automatic frontend download.
const redactedDocImages = new Map<string, StoredImageEntry>();

const PRIVATE_MATCH_DOCS_DIR = path.resolve(
  (process.env.PRIVATE_DOCS_DIR ?? "").trim() ||
    path.join(__dirname, ".refind-private-match-docs"),
);

function getSupabaseServerConfig(): {
  origin: string;
  anonKey: string;
} | null {
  const rawUrl = (
    process.env.VITE_SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.SUPABASE_URL ||
    ""
  ).trim();
  const rawKey = (
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    ""
  ).trim();

  const looksPlaceholder = (val: string) => {
    const lower = val.toLowerCase();
    return (
      !val ||
      lower.includes("your-project") ||
      lower.includes("your-public-anon-key") ||
      lower.includes("your-anon-key") ||
      lower.includes("placeholder") ||
      lower.includes("example.com")
    );
  };

  if (looksPlaceholder(rawUrl) || looksPlaceholder(rawKey) || rawKey.length < 24) {
    return null;
  }

  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    return { origin: parsed.origin, anonKey: rawKey };
  } catch {
    return null;
  }
}

async function verifySupabaseUserFromRequest(req: Request): Promise<{
  configured: boolean;
  userId: string | null;
}> {
  const cfg = getSupabaseServerConfig();
  if (!cfg) {
    return { configured: false, userId: null };
  }
  const authHeader =
    typeof req.headers.authorization === "string"
      ? req.headers.authorization.trim()
      : "";
  if (!authHeader.startsWith("Bearer ")) {
    return { configured: true, userId: null };
  }
  const token = authHeader.slice(7).trim();
  if (!token || token === cfg.anonKey) {
    return { configured: true, userId: null };
  }
  try {
    const res = await fetch(`${cfg.origin}/auth/v1/user`, {
      method: "GET",
      headers: {
        apikey: cfg.anonKey,
        Authorization: `Bearer ${token}`,
      },
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) {
      return { configured: true, userId: null };
    }
    const payload = (await res.json().catch(() => null)) as {
      id?: unknown;
    } | null;
    const userId =
      typeof payload?.id === "string" && payload.id.trim()
        ? payload.id.trim()
        : null;
    return { configured: true, userId };
  } catch {
    return { configured: true, userId: null };
  }
}

function ensurePrivateMatchDocsDir() {
  if (!fs.existsSync(PRIVATE_MATCH_DOCS_DIR)) {
    fs.mkdirSync(PRIVATE_MATCH_DOCS_DIR, { recursive: true, mode: 0o700 });
  }
}

function hashReportIdForFile(reportId: string): string {
  return crypto.createHash("sha256").update(reportId).digest("hex").slice(0, 32);
}

function resolvePrivateDocPath(
  key: string,
  ext: ".bin" | ".json",
): string | null {
  if (!/^[0-9a-f]{32}$/.test(key)) return null;
  const resolved = path.resolve(PRIVATE_MATCH_DOCS_DIR, `${key}${ext}`);
  if (!resolved.startsWith(PRIVATE_MATCH_DOCS_DIR + path.sep)) return null;
  return resolved;
}

function stagePrivateMatchDocBuffer(
  buffer: Buffer,
  mimeType: string,
  ownerId: string | null = null,
): string {
  pruneImageStore(stagedMatchDocs, STAGED_MATCH_DOC_TTL_MS);
  const ref = crypto.randomUUID();
  stagedMatchDocs.set(ref, {
    buffer,
    mimeType,
    createdAt: Date.now(),
    ownerId,
  });
  return ref;
}

function getPrivateMatchDocRecordInfo(reportId: string): {
  exists: boolean;
  ownerId: string | null;
} {
  const cleanId = reportId.trim();
  if (!cleanId || cleanId.length > 160) {
    return { exists: false, ownerId: null };
  }
  const cached = privateMatchDocCache.get(cleanId);
  if (cached) {
    return { exists: true, ownerId: cached.ownerId ?? null };
  }
  try {
    const key = hashReportIdForFile(cleanId);
    const binPath = resolvePrivateDocPath(key, ".bin");
    const metaPath = resolvePrivateDocPath(key, ".json");
    if (!binPath || !fs.existsSync(binPath)) {
      return { exists: false, ownerId: null };
    }
    let ownerId: string | null = null;
    if (metaPath && fs.existsSync(metaPath)) {
      const meta = JSON.parse(fs.readFileSync(metaPath, "utf8")) as {
        ownerId?: unknown;
      };
      if (typeof meta.ownerId === "string" && meta.ownerId.trim()) {
        ownerId = meta.ownerId.trim();
      }
    }
    return { exists: true, ownerId };
  } catch {
    return { exists: false, ownerId: null };
  }
}

function savePrivateMatchDocForReport(
  reportId: string,
  buffer: Buffer,
  mimeType: string,
  ownerId: string | null = null,
) {
  const cleanId = reportId.trim();
  if (!cleanId || cleanId.length > 160) return;
  privateMatchDocCache.set(cleanId, { buffer, mimeType, ownerId });
  try {
    ensurePrivateMatchDocsDir();
    const key = hashReportIdForFile(cleanId);
    const binPath = resolvePrivateDocPath(key, ".bin");
    const metaPath = resolvePrivateDocPath(key, ".json");
    if (!binPath || !metaPath) return;
    fs.writeFileSync(binPath, buffer, { mode: 0o600 });
    fs.writeFileSync(
      metaPath,
      JSON.stringify({ mimeType, savedAt: Date.now(), ownerId }),
      { mode: 0o600 },
    );
  } catch (err) {
    console.warn(
      "[private-docs] Could not persist match original to disk:",
      err instanceof Error ? err.message : err,
    );
  }
}

function loadPrivateMatchDocForReport(
  reportId: string,
): { base64: string; mimeType: string } | null {
  const cleanId = reportId.trim();
  if (!cleanId || cleanId.length > 160) return null;
  const cached = privateMatchDocCache.get(cleanId);
  if (cached) {
    return {
      base64: cached.buffer.toString("base64"),
      mimeType: cached.mimeType,
    };
  }
  try {
    const key = hashReportIdForFile(cleanId);
    const binPath = resolvePrivateDocPath(key, ".bin");
    const metaPath = resolvePrivateDocPath(key, ".json");
    if (!binPath || !fs.existsSync(binPath)) return null;
    const buffer = fs.readFileSync(binPath);
    let mimeType = "image/jpeg";
    let ownerId: string | null = null;
    if (metaPath && fs.existsSync(metaPath)) {
      const meta = JSON.parse(fs.readFileSync(metaPath, "utf8")) as {
        mimeType?: string;
        ownerId?: unknown;
      };
      if (typeof meta.mimeType === "string") mimeType = meta.mimeType;
      if (typeof meta.ownerId === "string" && meta.ownerId.trim()) {
        ownerId = meta.ownerId.trim();
      }
    }
    privateMatchDocCache.set(cleanId, { buffer, mimeType, ownerId });
    return { base64: buffer.toString("base64"), mimeType };
  } catch {
    return null;
  }
}

function deletePrivateMatchDocForReport(reportId: string) {
  const cleanId = reportId.trim();
  if (!cleanId) return;
  privateMatchDocCache.delete(cleanId);
  try {
    const key = hashReportIdForFile(cleanId);
    const binPath = resolvePrivateDocPath(key, ".bin");
    const metaPath = resolvePrivateDocPath(key, ".json");
    if (binPath && fs.existsSync(binPath)) fs.unlinkSync(binPath);
    if (metaPath && fs.existsSync(metaPath)) fs.unlinkSync(metaPath);
  } catch {
    // ignore cleanup failures
  }
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function pruneImageStore(store: Map<string, StoredImageEntry>, ttlMs: number) {
  const now = Date.now();
  for (const [key, entry] of store.entries()) {
    if (now - entry.createdAt > ttlMs) {
      store.delete(key);
    }
  }
  while (store.size > MAX_STORED_IMAGES) {
    const oldestKey = store.keys().next().value;
    if (!oldestKey) break;
    store.delete(oldestKey);
  }
}

const DOCUMENT_IMAGE_BLUR_PROMPT = `Edit this identity card / document photo for a public Lost & Found listing.

STRICT PRIVACY RULES:
1. HEAVILY BLUR / PIXELATE every sensitive piece of data so it is 100% unreadable and unscannable:
   - ALL QR codes (cover the ENTIRE square QR code completely with heavy mosaic/Gaussian blur so zero finder patterns or data squares remain scannable).
   - ALL 1D/2D barcodes, PDF417, Aztec, DataMatrix codes, and chip/magstripe text.
   - ALL machine-readable zone (MRZ) lines containing "<<<".
   - ALL ID numbers: student ID, employee ID, national ID, passport number, driver's license number, SSN/tax ID, badge/access/RFID/library number, and document serial numbers.
   - ALL financial details: bank/credit card number, expiry date, CVV/CVC, routing/account/IBAN number, and PINs.
   - ALL personal dates: date of birth (DOB), issue date, expiration/valid-thru date, and enrollment/validity period.
   - ALL contact & address info: home/street address, postal/ZIP code, email address, phone number, and emergency contact details.
   - ALL handwritten signatures and biometric/personal notes (blood group, organ donor, medical notes).
2. KEEP THESE RECOGNITION ELEMENTS COMPLETELY SHARP, CLEAR, AND UNALTERED:
   - The cardholder's main portrait / headshot face photo MUST stay 100% sharp, natural, and unblurred — do NOT blur, alter, crop, or distort the face or head at all.
   - The cardholder's main printed full name (display name) MUST stay clear and readable so the real owner can recognize their card.
   - The institution/company/university header, card title, colors, borders, and issuer logo MUST stay clear.
3. PRESERVE the exact framing, aspect ratio, orientation, background, lighting, and non-sensitive pixels of the original image. Do NOT add watermarks, labels, icons, or new text.`;

async function blurDocumentImageWithGemini(
  imageBase64: string,
  mimeType: "image/jpeg" | "image/png" | "image/webp",
): Promise<{ data: string; mimeType: string }> {
  const ai = getGeminiClient();
  if (!ai) {
    throw new Error("GEMINI_API_KEY is not configured on the server.");
  }

  const interaction = await withTimeout(
    ai.interactions.create({
      model: GEMINI_IMAGE_EDIT_MODEL,
      input: [
        {
          type: "image",
          data: imageBase64,
          mime_type: mimeType,
        },
        {
          type: "text",
          text: DOCUMENT_IMAGE_BLUR_PROMPT,
        },
      ],
      response_format: {
        type: "image",
      },
      store: false,
    }),
    22_000,
    "Gemini image blur",
  );

  const edited = interaction.output_image;
  if (edited?.data) {
    return {
      data: edited.data,
      mimeType: edited.mime_type || "image/png",
    };
  }

  for (const step of interaction.steps ?? []) {
    if (step.type === "model_output") {
      for (const block of step.content ?? []) {
        if (block.type === "image" && block.data) {
          return {
            data: block.data,
            mimeType: block.mime_type || "image/png",
          };
        }
      }
    }
  }

  throw new Error("AI image editor did not return a blurred image.");
}

async function detectQrCodesServerSide(
  inputBuffer: Buffer,
): Promise<NormalizedRedactionBox[]> {
  try {
    const { data, info } = await sharp(inputBuffer)
      .rotate()
      .resize({ width: 1100, height: 1100, fit: "inside", withoutEnlargement: true })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const width = info.width;
    const height = info.height;
    const rgba = new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength);
    const detected: NormalizedRedactionBox[] = [];

    for (let pass = 0; pass < 4; pass++) {
      const qr = jsQR(rgba, width, height, { inversionAttempts: "attemptBoth" });
      if (!qr) break;
      const loc = qr.location;
      const xs = [
        loc.topLeftCorner.x,
        loc.topRightCorner.x,
        loc.bottomRightCorner.x,
        loc.bottomLeftCorner.x,
      ];
      const ys = [
        loc.topLeftCorner.y,
        loc.topRightCorner.y,
        loc.bottomRightCorner.y,
        loc.bottomLeftCorner.y,
      ];
      const minX = Math.max(0, Math.min(...xs));
      const maxX = Math.min(width, Math.max(...xs));
      const minY = Math.max(0, Math.min(...ys));
      const maxY = Math.min(height, Math.max(...ys));
      if (maxX - minX < 10 || maxY - minY < 10) break;

      const padNorm = 16;
      detected.push({
        label: "QR Code",
        category: "code_mrz",
        xmin: Math.max(0, Math.min(1000, Math.floor((minX / width) * 1000 - padNorm))),
        ymin: Math.max(0, Math.min(1000, Math.floor((minY / height) * 1000 - padNorm))),
        xmax: Math.max(0, Math.min(1000, Math.ceil((maxX / width) * 1000 + padNorm))),
        ymax: Math.max(0, Math.min(1000, Math.ceil((maxY / height) * 1000 + padNorm))),
      });

      // Mask found QR out of working RGBA buffer so additional QR codes can be detected
      const xStart = Math.max(0, Math.floor(minX - 4));
      const yStart = Math.max(0, Math.floor(minY - 4));
      const xEnd = Math.min(width, Math.ceil(maxX + 4));
      const yEnd = Math.min(height, Math.ceil(maxY + 4));
      for (let y = yStart; y < yEnd; y++) {
        for (let x = xStart; x < xEnd; x++) {
          const offset = (y * width + x) * 4;
          rgba[offset] = 255;
          rgba[offset + 1] = 255;
          rgba[offset + 2] = 255;
          rgba[offset + 3] = 255;
        }
      }
    }

    return detected;
  } catch {
    return [];
  }
}

function mergeServerAiAndQrBoxes(
  aiBoxes: NormalizedRedactionBox[],
  qrBoxes: NormalizedRedactionBox[],
): NormalizedRedactionBox[] {
  if (qrBoxes.length === 0) return aiBoxes;
  const filteredAi = aiBoxes.filter((ai) => {
    if (/\bqr\b|2d\s*code|matrix/i.test(ai.label)) return false;
    for (const qr of qrBoxes) {
      const ov = overlapArea(ai, qr);
      if (ov / Math.max(1, boxArea(ai)) >= 0.45) return false;
    }
    return true;
  });
  return [...qrBoxes, ...filteredAi];
}

async function applyRedactionBlurServerSide(
  inputBuffer: Buffer,
  regions: NormalizedRedactionBox[],
  protectedRegions: NormalizedProtectedBox[] = [],
): Promise<{ buffer: Buffer; mimeType: string }> {
  const base = sharp(inputBuffer).rotate();
  const meta = await base.metadata();
  const width = Math.max(1, meta.width ?? 1);
  const height = Math.max(1, meta.height ?? 1);
  const normalizedBase = await base.jpeg({ quality: 92 }).toBuffer();

  const valid = regions.filter((r) => r.ymax > r.ymin && r.xmax > r.xmin);
  if (valid.length === 0) {
    return { buffer: normalizedBase, mimeType: "image/jpeg" };
  }

  const keepClear = protectedRegions.filter(
    (p) =>
      (p.kind === "profile_photo" || p.kind === "holder_name") &&
      p.ymax > p.ymin &&
      p.xmax > p.xmin,
  );

  const composites: OverlayOptions[] = [];
  for (const box of valid) {
    const padX = box.category === "code_mrz" ? 12 : 16;
    const padY = box.category === "code_mrz" ? 12 : 5;
    let ymin = Math.max(0, box.ymin - padY);
    let ymax = Math.min(1000, box.ymax + padY);
    const xmin = Math.max(0, box.xmin - padX);
    const xmax = Math.min(1000, box.xmax + padX);

    // Prevent vertical blur padding from clipping neighboring protected text/photo (e.g. holder name above ID number)
    if (box.category !== "code_mrz") {
      for (const prot of keepClear) {
        const overlapsX = Math.min(xmax, prot.xmax) > Math.max(xmin, prot.xmin);
        if (!overlapsX) continue;
        if (prot.ymax <= box.ymin + 6 && ymin < prot.ymax + 2) {
          ymin = Math.min(box.ymin, prot.ymax + 2);
        }
        if (prot.ymin >= box.ymax - 6 && ymax > prot.ymin - 2) {
          ymax = Math.max(box.ymax, prot.ymin - 2);
        }
      }
    }

    const left = Math.max(0, Math.floor((xmin / 1000) * width));
    const top = Math.max(0, Math.floor((ymin / 1000) * height));
    const right = Math.min(width, Math.ceil((xmax / 1000) * width));
    const bottom = Math.min(height, Math.ceil((ymax / 1000) * height));
    const rw = Math.max(2, right - left);
    const rh = Math.max(2, bottom - top);

    const isCode = box.category === "code_mrz";
    const mw = isCode
      ? Math.max(2, Math.min(8, Math.round(rw / 24)))
      : Math.max(2, Math.min(16, Math.round(rw / 13)));
    const mh = isCode
      ? Math.max(2, Math.min(8, Math.round(rh / 24)))
      : Math.max(2, Math.min(10, Math.round(rh / 10)));
    const sigma = Math.max(4, Math.min(20, Math.round(Math.max(rw, rh) * 0.06)));

    const mosaicPatch = await sharp(normalizedBase)
      .extract({ left, top, width: rw, height: rh })
      .resize(mw, mh, { fit: "fill" })
      .resize(rw, rh, { fit: "fill", kernel: sharp.kernel.nearest })
      .blur(sigma)
      .ensureAlpha()
      .toBuffer();

    const radius = Math.min(8, Math.round(rw * 0.2), Math.round(rh * 0.2));
    const roundedMask = Buffer.from(
      `<svg width="${rw}" height="${rh}"><rect x="0" y="0" width="${rw}" height="${rh}" rx="${radius}" ry="${radius}" fill="white"/></svg>`,
    );
    const tintOverlay = Buffer.from(
      `<svg width="${rw}" height="${rh}"><rect x="0" y="0" width="${rw}" height="${rh}" rx="${radius}" ry="${radius}" fill="rgba(18,22,22,0.14)"/></svg>`,
    );

    const maskedPatch = await sharp(mosaicPatch)
      .composite([
        { input: tintOverlay, blend: "over" },
        { input: roundedMask, blend: "dest-in" },
      ])
      .png()
      .toBuffer();

    composites.push({ input: maskedPatch, left, top });
  }

  const outBuffer = await sharp(normalizedBase)
    .composite(composites)
    .jpeg({ quality: 88 })
    .toBuffer();

  return { buffer: outBuffer, mimeType: "image/jpeg" };
}

function saveRedactedAndRespond(
  res: Response,
  payload: {
    buffer: Buffer;
    mimeType: string;
    method: string;
    model: string;
    documentType: string;
    keptVisible: string[];
    summary: string;
    provider: "gemini" | "bigmodel" | "local";
    blurredRegionCount?: number;
    privateMatchRef?: string;
  },
) {
  const redactedId = crypto.randomUUID();
  redactedDocImages.set(redactedId, {
    buffer: payload.buffer,
    mimeType: payload.mimeType,
    createdAt: Date.now(),
  });
  res.json({
    id: redactedId,
    method: payload.method,
    provider: payload.provider,
    model: payload.model,
    mimeType: payload.mimeType,
    downloadUrl: `/api/vision/redacted/${redactedId}`,
    documentType: payload.documentType,
    keptVisible: payload.keptVisible,
    summary: payload.summary,
    blurredRegionCount: payload.blurredRegionCount ?? 0,
    ...(payload.privateMatchRef ? { privateMatchRef: payload.privateMatchRef } : {}),
  });
}

async function handleDocumentImageRedaction(req: Request, res: Response) {
  const body = (req.body ?? {}) as {
    imageBase64?: unknown;
    mimeType?: unknown;
    preferBigModel?: unknown;
    region?: unknown;
  };
  const imageBase64 =
    typeof body.imageBase64 === "string" ? body.imageBase64.trim() : "";
  if (!isValidBase64Image(imageBase64, 8 * 1024 * 1024)) {
    res.status(400).json({
      error: "Provide a valid base64 image under 6 MB.",
    });
    return;
  }

  const mimeType = normalizeMimeType(body.mimeType);
  const hasGemini = Boolean(getGeminiClient());
  const hasBigModel = Boolean((process.env.ZHIPU_API_KEY ?? "").trim());
  const jobId = crypto.randomUUID();
  pruneImageStore(privateOriginalDocs, PRIVATE_ORIGINAL_TTL_MS);
  pruneImageStore(redactedDocImages, REDACTED_IMAGE_TTL_MS);

  // Step 1: Save original strictly in private backend memory for AI processing only
  privateOriginalDocs.set(jobId, {
    buffer: Buffer.from(imageBase64, "base64"),
    mimeType,
    createdAt: Date.now(),
  });

  try {
    const storedOriginal = privateOriginalDocs.get(jobId);
    if (!storedOriginal) {
      throw new Error("Could not store uploaded document for processing.");
    }

    const originalBuffer = storedOriginal.buffer;
    const origBase64 = originalBuffer.toString("base64");
    // Stage a private server-only copy for accurate AI visual matching (never returned publicly)
    const authInfo = await verifySupabaseUserFromRequest(req);
    const privateMatchRef = stagePrivateMatchDocBuffer(
      originalBuffer,
      mimeType,
      authInfo.userId,
    );
    const meta = await sharp(originalBuffer).rotate().metadata().catch(() => null);
    const imgW = meta?.width;
    const imgH = meta?.height;

    // Run deterministic server-side QR detection once so both China (BigModel) & global (Gemini) are guaranteed protected
    const serverQrPromise = detectQrCodesServerSide(originalBuffer);

    // Helper for box-based provider (BigModel or Gemini vision) + backend sharp blur
    const runBoxScanAndBackendBlur = async (
      provider: "bigmodel" | "gemini",
    ) => {
      const [scan, qrBoxes] = await Promise.all([
        provider === "bigmodel"
          ? detectSensitiveDocumentWithBigModel(
              origBase64,
              mimeType,
              imgW,
              imgH,
              true,
            )
          : detectSensitiveDocumentWithGemini(origBase64, mimeType, imgW, imgH),
        serverQrPromise,
      ]);
      const mergedBoxes = mergeServerAiAndQrBoxes(
        scan.sensitive_regions,
        qrBoxes,
      );
      const rendered = await applyRedactionBlurServerSide(
        originalBuffer,
        mergedBoxes,
        scan.protected_regions,
      );
      saveRedactedAndRespond(res, {
        buffer: rendered.buffer,
        mimeType: rendered.mimeType,
        method:
          provider === "bigmodel"
            ? "bigmodel_backend_blur"
            : "gemini_box_backend_blur",
        provider,
        model: scan.model,
        documentType: scan.document_type,
        keptVisible:
          scan.kept_visible.length > 0
            ? scan.kept_visible
            : ["Profile Photo", "Cardholder Name"],
        summary:
          mergedBoxes.length > 0
            ? `AI (${scan.model}) blurred ${mergedBoxes.length} sensitive field${mergedBoxes.length === 1 ? "" : "s"} while keeping the face photo and name clear.`
            : "No sensitive fields were auto-detected. Tap \"Blur\" to inspect and hide private numbers manually before publishing.",
        blurredRegionCount: mergedBoxes.length,
        privateMatchRef,
      });
    };

    // Helper for Gemini direct image-editing blur + residual QR guard
    const runGeminiImageEdit = async () => {
      const blurred = await blurDocumentImageWithGemini(origBase64, mimeType);
      let outBuffer: Buffer = Buffer.from(blurred.data, "base64");
      let outMime = blurred.mimeType;

      // Safety check: if any QR code is somehow still readable on the AI-blurred image, pixelate it server-side
      const residualQr = await detectQrCodesServerSide(outBuffer);
      if (residualQr.length > 0) {
        const patched = await applyRedactionBlurServerSide(
          outBuffer,
          residualQr,
        );
        outBuffer = patched.buffer;
        outMime = patched.mimeType;
      }

      saveRedactedAndRespond(res, {
        buffer: outBuffer,
        mimeType: outMime,
        method: "ai_image_edit",
        provider: "gemini",
        model: GEMINI_IMAGE_EDIT_MODEL,
        documentType: "ID Card / Document",
        keptVisible: ["Profile Photo", "Cardholder Name", "Issuer Header"],
        summary:
          "AI blurred sensitive QR codes, numbers, and private fields while keeping the face photo and name clear.",
        blurredRegionCount: residualQr.length,
        privateMatchRef,
      });
    };

    // Location-based routing with automatic failover:
    // Mainland China -> BigModel box scan + sharp -> Gemini image edit -> Gemini box scan + sharp -> local jsQR
    // Outside China  -> Gemini image edit -> Gemini box scan + sharp -> BigModel box scan + sharp -> local jsQR
    const preferBigModel = isChinaRequest(req, body);

    if (preferBigModel && hasBigModel) {
      try {
        await runBoxScanAndBackendBlur("bigmodel");
        return;
      } catch (err) {
        console.warn(
          "[redact-document-image] BigModel failed, falling back to Gemini:",
          err instanceof Error ? err.message : err,
        );
      }
    }

    if (hasGemini) {
      try {
        await runGeminiImageEdit();
        return;
      } catch (err) {
        console.warn(
          "[redact-document-image] Gemini image edit failed, trying Gemini box scan:",
          err instanceof Error ? err.message : err,
        );
      }
      try {
        await runBoxScanAndBackendBlur("gemini");
        return;
      } catch (err) {
        console.warn(
          "[redact-document-image] Gemini box scan failed:",
          err instanceof Error ? err.message : err,
        );
      }
    }

    if (!preferBigModel && hasBigModel) {
      try {
        await runBoxScanAndBackendBlur("bigmodel");
        return;
      } catch (err) {
        console.warn(
          "[redact-document-image] BigModel fallback failed:",
          err instanceof Error ? err.message : err,
        );
      }
    }

    // Last-resort backend safety net: if a QR code was detected on the original, blur it right on the backend
    const qrOnly = await serverQrPromise;
    if (qrOnly.length > 0) {
      const rendered = await applyRedactionBlurServerSide(originalBuffer, qrOnly);
      saveRedactedAndRespond(res, {
        buffer: rendered.buffer,
        mimeType: rendered.mimeType,
        method: "backend_qr_safety_blur",
        provider: "local",
        model: "jsqr-sharp",
        documentType: "ID Card / Document",
        keptVisible: ["Profile Photo", "Cardholder Name"],
        summary: `Blurred ${qrOnly.length} detected QR code${qrOnly.length === 1 ? "" : "s"}. Tap "Blur" to hide any extra numbers manually.`,
        blurredRegionCount: qrOnly.length,
        privateMatchRef,
      });
      return;
    }

    res.json({
      fallbackToBoxScan: true,
      privateMatchRef,
      reason: "AI privacy blur service is currently unavailable.",
    });
  } catch (err) {
    const reason =
      err instanceof Error ? err.message : "AI image blur was unavailable.";
    console.warn("[redact-document-image] Falling back to box scan:", reason);
    res.json({
      fallbackToBoxScan: true,
      reason,
    });
  } finally {
    // Always purge the unblurred original from backend memory as soon as processing finishes
    privateOriginalDocs.delete(jobId);
  }
}

function handleDownloadRedactedImage(req: Request, res: Response) {
  pruneImageStore(redactedDocImages, REDACTED_IMAGE_TTL_MS);
  const id = typeof req.params.id === "string" ? req.params.id : "";
  if (!UUID_REGEX.test(id)) {
    res.status(400).json({ error: "Invalid image ID." });
    return;
  }
  const entry = redactedDocImages.get(id);
  if (!entry) {
    res.status(404).json({ error: "Blurred image expired or not found." });
    return;
  }
  res.setHeader("Content-Type", entry.mimeType);
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.send(entry.buffer);
}

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT ?? 3000);
  const isProd = process.env.NODE_ENV === "production";

  app.use(express.json({ limit: "24mb" }));

  // Vision AI routes
  app.post("/api/vision/classify-category", (req, res) => {
    void handleVisionClassifyCategory(req, res);
  });

  app.post("/api/vision/verify", (req, res) => {
    void handleVisionVerify(req, res);
  });

  app.post("/api/vision/match", (req, res) => {
    void handleVisionBatchMatch(req, res);
  });

  app.post("/api/vision/redact-document", (req, res) => {
    void handleDocumentRedaction(req, res);
  });

  app.post("/api/vision/redact-document-image", (req, res) => {
    void handleDocumentImageRedaction(req, res);
  });

  app.get("/api/vision/redacted/:id", (req, res) => {
    handleDownloadRedactedImage(req, res);
  });

  // Private server-only unblurred document store for AI matching (never served via GET).
  app.post("/api/private-docs/stage", async (req, res) => {
    const auth = await verifySupabaseUserFromRequest(req);
    if (!auth.configured) {
      res.status(503).json({
        error: "Online authentication service is not configured.",
      });
      return;
    }
    if (!auth.userId) {
      res.status(401).json({ error: "Authentication required." });
      return;
    }
    const body = (req.body ?? {}) as {
      imageBase64?: unknown;
      mimeType?: unknown;
    };
    const imageBase64 =
      typeof body.imageBase64 === "string" ? body.imageBase64.trim() : "";
    if (!isValidBase64Image(imageBase64, 8 * 1024 * 1024)) {
      res.status(400).json({ error: "Invalid image data." });
      return;
    }
    const mimeType = normalizeMimeType(body.mimeType);
    const ref = stagePrivateMatchDocBuffer(
      Buffer.from(imageBase64, "base64"),
      mimeType,
      auth.userId,
    );
    res.json({ privateMatchRef: ref });
  });

  app.post("/api/private-docs/bind", async (req, res) => {
    const auth = await verifySupabaseUserFromRequest(req);
    if (!auth.configured) {
      res.status(503).json({
        error: "Online authentication service is not configured.",
      });
      return;
    }
    if (!auth.userId) {
      res.status(401).json({ error: "Authentication required." });
      return;
    }
    const body = (req.body ?? {}) as {
      reportId?: unknown;
      privateMatchRef?: unknown;
      imageBase64?: unknown;
      mimeType?: unknown;
    };
    const reportId =
      typeof body.reportId === "string" ? body.reportId.trim() : "";
    if (!reportId || reportId.length > 160) {
      res.status(400).json({ error: "Valid reportId is required." });
      return;
    }
    const existing = getPrivateMatchDocRecordInfo(reportId);
    if (
      existing.exists &&
      existing.ownerId &&
      existing.ownerId !== auth.userId
    ) {
      res.status(403).json({ error: "Not authorized to update this report." });
      return;
    }
    const ref =
      typeof body.privateMatchRef === "string" ? body.privateMatchRef.trim() : "";
    if (ref && UUID_REGEX.test(ref)) {
      pruneImageStore(stagedMatchDocs, STAGED_MATCH_DOC_TTL_MS);
      const staged = stagedMatchDocs.get(ref);
      if (staged) {
        if (staged.ownerId && staged.ownerId !== auth.userId) {
          res.status(403).json({ error: "Not authorized to claim this document." });
          return;
        }
        savePrivateMatchDocForReport(
          reportId,
          staged.buffer,
          staged.mimeType,
          auth.userId,
        );
        stagedMatchDocs.delete(ref);
        res.json({ ok: true });
        return;
      }
    }
    const imageBase64 =
      typeof body.imageBase64 === "string" ? body.imageBase64.trim() : "";
    if (imageBase64 && isValidBase64Image(imageBase64, 8 * 1024 * 1024)) {
      savePrivateMatchDocForReport(
        reportId,
        Buffer.from(imageBase64, "base64"),
        normalizeMimeType(body.mimeType),
        auth.userId,
      );
      res.json({ ok: true });
      return;
    }
    res.status(404).json({ error: "Staged private document not found." });
  });

  app.delete("/api/private-docs/:reportId", async (req, res) => {
    const auth = await verifySupabaseUserFromRequest(req);
    if (!auth.configured) {
      res.status(503).json({
        error: "Online authentication service is not configured.",
      });
      return;
    }
    if (!auth.userId) {
      res.status(401).json({ error: "Authentication required." });
      return;
    }
    const reportId =
      typeof req.params.reportId === "string" ? req.params.reportId.trim() : "";
    if (!reportId || reportId.length > 160) {
      res.status(400).json({ error: "Valid reportId is required." });
      return;
    }
    const existing = getPrivateMatchDocRecordInfo(reportId);
    if (!existing.exists) {
      res.json({ ok: true });
      return;
    }
    if (existing.ownerId && existing.ownerId !== auth.userId) {
      res.status(403).json({ error: "Not authorized to delete this document." });
      return;
    }
    deletePrivateMatchDocForReport(reportId);
    res.json({ ok: true });
  });

  app.get("/api/geo/region", (req, res) => {
    const rawHeader =
      req.headers["cf-ipcountry"] ??
      req.headers["x-appengine-country"] ??
      req.headers["x-vercel-ip-country"] ??
      req.headers["cloudfront-viewer-country"] ??
      req.headers["x-country-code"];
    const code =
      typeof rawHeader === "string"
        ? rawHeader.trim().toUpperCase()
        : Array.isArray(rawHeader) && rawHeader[0]
          ? String(rawHeader[0]).trim().toUpperCase()
          : "";
    const valid = /^[A-Z]{2}$/.test(code) && code !== "XX" && code !== "ZZ";
    res.json({
      countryCode: valid ? code : null,
      inChina: valid ? code === "CN" : null,
    });
  });

  // Real-time chat REST routes (server-authoritative source of truth)
  app.get("/api/chat/threads", (_req, res) => {
    res.json({ threads: chatThreads });
  });

  app.get("/api/chat/threads/:reportId", (req, res) => {
    const reportId = sanitizeReportId(req.params.reportId);
    if (!reportId) {
      res.status(400).json({ error: "Invalid reportId." });
      return;
    }
    res.json({ reportId, messages: chatThreads[reportId] ?? [] });
  });

  app.post("/api/chat/threads/:reportId/messages", (req, res) => {
    const reportId = sanitizeReportId(req.params.reportId);
    if (!reportId) {
      res.status(400).json({ error: "Invalid reportId." });
      return;
    }
    const sanitized = sanitizeChatMessage(req.body);
    if (!sanitized) {
      res.status(400).json({
        error: "Message text must be between 1 and 2000 characters.",
      });
      return;
    }
    const { message, created } = appendChatMessage(reportId, sanitized);
    if (created) {
      broadcastChatMessage(reportId, message);
    }
    res.status(created ? 201 : 200).json({ message });
  });

  // Public case comments & sightings routes
  app.get("/api/comments/:reportId", (req, res) => {
    const reportId = sanitizeReportId(req.params.reportId);
    if (!reportId) {
      res.status(400).json({ error: "Invalid reportId." });
      return;
    }
    res.json({ reportId, comments: caseComments[reportId] ?? [] });
  });

  app.post("/api/comments/:reportId", (req, res) => {
    const reportId = sanitizeReportId(req.params.reportId);
    if (!reportId) {
      res.status(400).json({ error: "Invalid reportId." });
      return;
    }
    const sanitized = sanitizeCaseComment(req.body);
    if (!sanitized) {
      res.status(400).json({
        error: "Sign in and enter a comment between 1 and 1000 characters.",
      });
      return;
    }
    const { comment, created } = appendCaseComment(reportId, sanitized);
    if (created) {
      broadcastCommentAdded(reportId, comment);
    }
    res.status(created ? 201 : 200).json({ comment });
  });

  app.delete("/api/comments/:reportId/:commentId", (req, res) => {
    const reportId = sanitizeReportId(req.params.reportId);
    const commentId =
      typeof req.params.commentId === "string"
        ? req.params.commentId.trim()
        : "";
    const authorId =
      typeof req.query.authorId === "string" ? req.query.authorId.trim() : "";

    if (!reportId || !commentId || !authorId) {
      res.status(400).json({ error: "Invalid request." });
      return;
    }

    const list = caseComments[reportId] ?? [];
    const target = list.find((c) => c.id === commentId);
    if (!target) {
      res.status(404).json({ error: "Comment not found." });
      return;
    }
    if (target.authorId !== authorId) {
      res.status(403).json({ error: "You can only delete your own comments." });
      return;
    }

    caseComments[reportId] = list.filter((c) => c.id !== commentId);
    persistCommentsStore();
    broadcastCommentDeleted(reportId, commentId);
    res.json({ deleted: true, commentId });
  });

  // ============================================================================
  // Multi-Claimant & Private Proof Photo Routes (Participant-Only Access)
  // ============================================================================

  app.get("/api/claims", (req, res) => {
    const viewerId =
      typeof req.query.viewerId === "string" ? req.query.viewerId.trim() : "";
    if (!viewerId) {
      res.status(401).json({ error: "viewerId is required." });
      return;
    }
    const visible = Object.values(claimsStore)
      .filter(
        (c) => c.claimantId === viewerId || c.reportOwnerId === viewerId,
      )
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map(serializeClaimForParticipant);
    res.json({ claims: visible });
  });

  app.post("/api/claims/submit", (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const reportId = sanitizeReportId(body.reportId);
    const reportOwnerId =
      typeof body.reportOwnerId === "string"
        ? body.reportOwnerId.trim().slice(0, 80)
        : "";
    const claimantId =
      typeof body.claimantId === "string"
        ? body.claimantId.trim().slice(0, 80)
        : "";
    const claimantName =
      typeof body.claimantName === "string" && body.claimantName.trim()
        ? body.claimantName.trim().slice(0, 80)
        : "Community Member";
    const answer = typeof body.answer === "string" ? body.answer.trim() : "";
    const messageId =
      typeof body.messageId === "string" && body.messageId.trim()
        ? body.messageId.trim().slice(0, 80)
        : `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const proofImageBase64 =
      typeof body.proofImageBase64 === "string"
        ? body.proofImageBase64.trim()
        : "";
    const proofMimeType = normalizeMimeType(body.proofMimeType);

    if (!reportId || !reportOwnerId || !claimantId) {
      res.status(400).json({ error: "Missing claim participant details." });
      return;
    }
    if (claimantId.startsWith("guest")) {
      res.status(401).json({ error: "Please sign in to submit a claim." });
      return;
    }
    if (claimantId === reportOwnerId) {
      res.status(400).json({ error: "You cannot claim your own report." });
      return;
    }
    if (answer.length < 6 || answer.length > 2000) {
      res.status(400).json({
        error: "Verification answer must be between 6 and 2000 characters.",
      });
      return;
    }

    if (proofImageBase64 && !isValidBase64Image(proofImageBase64, 8 * 1024 * 1024)) {
      res.status(400).json({
        error: "Proof photo must be a valid image under 6 MB.",
      });
      return;
    }

    const safeRep = reportId.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 64);
    const safeUser = claimantId.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 48);
    const claimId = `clm-${safeRep}-${safeUser}`;
    const nowIso = new Date().toISOString();

    let proofPhotoFile: string | null = null;
    if (proofImageBase64) {
      proofPhotoFile = savePrivateProofFile(
        claimId,
        proofImageBase64,
        proofMimeType,
      );
    }

    const existing = claimsStore[claimId];
    const msg: ServerChatMessage = {
      id: messageId,
      claimId,
      senderName: claimantName,
      senderId: claimantId,
      senderRole: "owner",
      text: answer,
      timestamp: nowIso,
      isVerificationAnswer: true,
      suggestedMeetup: null,
      proofPhotoFile,
    };

    const nextClaim: ServerReportClaim = existing
      ? {
          ...existing,
          claimantName,
          status: existing.status === "rejected" ? "pending" : existing.status,
          verifiedByClaimant: true,
          verificationAnswer: answer,
          proofPhotoFile: proofPhotoFile ?? existing.proofPhotoFile ?? null,
          handoverCode:
            existing.status === "rejected" ? null : existing.handoverCode,
          updatedAt: nowIso,
          messages: existing.messages.some((m) => m.id === msg.id)
            ? existing.messages
            : [...existing.messages, msg].slice(-250),
        }
      : {
          id: claimId,
          reportId,
          reportOwnerId,
          claimantId,
          claimantName,
          status: "pending",
          verifiedByClaimant: true,
          verificationAnswer: answer,
          proofPhotoFile,
          handoverCode: null,
          createdAt: nowIso,
          updatedAt: nowIso,
          messages: [msg],
        };

    claimsStore[claimId] = nextClaim;
    persistClaimsStore();

    const serialized = serializeClaimForParticipant(nextClaim);
    broadcastToParticipants([claimantId, reportOwnerId], {
      type: "claim:updated",
      claim: serialized,
    });

    res.status(existing ? 200 : 201).json({ claim: serialized });
  });

  app.post("/api/claims/:claimId/messages", (req, res) => {
    const claimId = sanitizeReportId(req.params.claimId);
    const claim = claimsStore[claimId];
    if (!claim) {
      res.status(404).json({ error: "Claim not found." });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const senderId =
      typeof body.senderId === "string" ? body.senderId.trim().slice(0, 80) : "";
    if (senderId !== claim.claimantId && senderId !== claim.reportOwnerId) {
      res.status(403).json({
        error: "Only the claimant and item finder can access this thread.",
      });
      return;
    }
    if (claim.status === "rejected" || claim.status === "resolved") {
      res.status(400).json({
        error: "This claim is closed and no longer accepting messages.",
      });
      return;
    }

    const proofImageBase64 =
      typeof body.proofImageBase64 === "string"
        ? body.proofImageBase64.trim()
        : "";
    const proofMimeType = normalizeMimeType(body.proofMimeType);
    if (proofImageBase64 && !isValidBase64Image(proofImageBase64, 8 * 1024 * 1024)) {
      res.status(400).json({
        error: "Proof photo must be a valid image under 6 MB.",
      });
      return;
    }

    const rawText = typeof body.text === "string" ? body.text.trim() : "";
    const finalText =
      rawText || (proofImageBase64 ? "Shared private ownership proof photo." : "");
    if (!finalText || finalText.length > 2000) {
      res.status(400).json({
        error: "Message text must be between 1 and 2000 characters.",
      });
      return;
    }

    let proofPhotoFile: string | null = null;
    if (proofImageBase64) {
      proofPhotoFile = savePrivateProofFile(
        claim.id,
        proofImageBase64,
        proofMimeType,
      );
    }

    const msgId =
      typeof body.id === "string" && body.id.trim()
        ? body.id.trim().slice(0, 80)
        : `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const senderName =
      typeof body.senderName === "string" && body.senderName.trim()
        ? body.senderName.trim().slice(0, 80)
        : senderId === claim.claimantId
          ? claim.claimantName
          : "Finder";
    const senderRole =
      senderId === claim.claimantId ? ("owner" as const) : ("finder" as const);
    const suggestedMeetup =
      typeof body.suggestedMeetup === "string" && body.suggestedMeetup.trim()
        ? body.suggestedMeetup.trim().slice(0, 180)
        : null;
    const nowIso = new Date().toISOString();

    const existingMsg = claim.messages.find((m) => m.id === msgId);
    if (!existingMsg) {
      claim.messages.push({
        id: msgId,
        claimId: claim.id,
        senderName,
        senderId,
        senderRole,
        text: finalText,
        timestamp: nowIso,
        isVerificationAnswer: false,
        suggestedMeetup,
        proofPhotoFile,
      });
      claim.messages = claim.messages.slice(-250);
      if (proofPhotoFile && senderId === claim.claimantId && !claim.proofPhotoFile) {
        claim.proofPhotoFile = proofPhotoFile;
      }
      claim.updatedAt = nowIso;
      persistClaimsStore();
    }

    const serialized = serializeClaimForParticipant(claim);
    const savedMsg =
      serialized.messages.find((m) => m.id === msgId) ??
      serialized.messages[serialized.messages.length - 1];

    broadcastToParticipants([claim.claimantId, claim.reportOwnerId], {
      type: "claim:updated",
      claim: serialized,
    });

    res.status(existingMsg ? 200 : 201).json({
      claim: serialized,
      message: savedMsg,
    });
  });

  app.post("/api/claims/:claimId/status", (req, res) => {
    const claimId = sanitizeReportId(req.params.claimId);
    const claim = claimsStore[claimId];
    if (!claim) {
      res.status(404).json({ error: "Claim not found." });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const actorId =
      typeof body.actorId === "string" ? body.actorId.trim() : "";
    const status =
      body.status === "approved" ||
      body.status === "rejected" ||
      body.status === "resolved"
        ? body.status
        : null;

    if (!status) {
      res.status(400).json({ error: "Invalid claim status." });
      return;
    }
    if (actorId !== claim.reportOwnerId) {
      res.status(403).json({
        error: "Only the item finder can approve or reject claims.",
      });
      return;
    }
    if (status === "approved") {
      const otherApproved = Object.values(claimsStore).find(
        (other) =>
          other.reportId === claim.reportId &&
          other.id !== claim.id &&
          other.status === "approved",
      );
      if (otherApproved) {
        res.status(409).json({
          error:
            "Another claim is already approved for this item. Reject or resolve it first.",
        });
        return;
      }
    }

    const handoverImageBase64 =
      typeof body.handoverImageBase64 === "string"
        ? body.handoverImageBase64.trim()
        : "";
    const handoverMimeType = normalizeMimeType(body.handoverMimeType);
    if (
      handoverImageBase64 &&
      !isValidBase64Image(handoverImageBase64, 8 * 1024 * 1024)
    ) {
      res.status(400).json({
        error: "Handover security photo must be a valid image under 6 MB.",
      });
      return;
    }

    const handoverNote =
      typeof body.handoverNote === "string" && body.handoverNote.trim()
        ? body.handoverNote.trim().slice(0, 500)
        : null;

    let handoverPhotoFile: string | null = null;
    if (status === "resolved" && handoverImageBase64) {
      handoverPhotoFile = savePrivateProofFile(
        claim.id,
        handoverImageBase64,
        handoverMimeType,
      );
    }

    const nowIso = new Date().toISOString();
    const handoverCode =
      status === "approved"
        ? (claim.handoverCode ??
          `HND-${Math.random().toString(36).slice(2, 10).toUpperCase()}`)
        : status === "resolved"
          ? claim.handoverCode ?? null
          : null;

    claim.status = status;
    claim.handoverCode = handoverCode;
    if (status === "resolved") {
      if (handoverPhotoFile) {
        claim.handoverPhotoFile = handoverPhotoFile;
      }
      if (handoverNote) {
        claim.handoverNote = handoverNote;
      }
    }
    claim.updatedAt = nowIso;

    const actorName =
      typeof body.actorName === "string" && body.actorName.trim()
        ? body.actorName.trim().slice(0, 80)
        : "Finder";

    if (status === "approved" && handoverCode) {
      claim.messages.push({
        id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        claimId: claim.id,
        senderName: actorName,
        senderId: actorId,
        senderRole: "finder",
        text: `Ownership verified! Use handover code ${handoverCode} when meeting up.`,
        timestamp: nowIso,
        isVerificationAnswer: false,
      });
    } else if (status === "resolved") {
      claim.messages.push({
        id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        claimId: claim.id,
        senderName: actorName,
        senderId: actorId,
        senderRole: "finder",
        text:
          handoverNote ||
          "Item marked as claimed & handed over.",
        timestamp: nowIso,
        isVerificationAnswer: false,
        proofPhotoFile: handoverPhotoFile,
      });
    }

    persistClaimsStore();
    const serialized = serializeClaimForParticipant(claim);
    broadcastToParticipants([claim.claimantId, claim.reportOwnerId], {
      type: "claim:updated",
      claim: serialized,
    });

    res.json({ claim: serialized, handoverCode });
  });

  app.get("/api/claims/:claimId/proof-photo/:fileName", (req, res) => {
    const claimId = sanitizeReportId(req.params.claimId);
    const fileName =
      typeof req.params.fileName === "string" ? req.params.fileName.trim() : "";
    const viewerId =
      typeof req.query.viewerId === "string" ? req.query.viewerId.trim() : "";

    const claim = claimsStore[claimId];
    if (!claim) {
      res.status(404).json({ error: "Claim not found." });
      return;
    }

    // STRICT SECURITY CHECK: only the claimant or the finder may view the proof photo
    if (
      !viewerId ||
      (viewerId !== claim.claimantId && viewerId !== claim.reportOwnerId)
    ) {
      res.status(403).json({
        error: "Forbidden: only the claimant and finder can view this photo.",
      });
      return;
    }

    const isReferenced =
      claim.proofPhotoFile === fileName ||
      claim.handoverPhotoFile === fileName ||
      claim.messages.some((m) => m.proofPhotoFile === fileName);
    if (
      !isReferenced ||
      !/^[A-Za-z0-9_.-]+$/.test(fileName) ||
      fileName.includes("..")
    ) {
      res.status(404).json({ error: "Proof photo not found." });
      return;
    }

    const fullPath = path.join(PRIVATE_PROOFS_DIR, fileName);
    if (!fs.existsSync(fullPath)) {
      res.status(404).json({ error: "Proof photo file missing." });
      return;
    }

    const contentType = fileName.endsWith(".png")
      ? "image/png"
      : fileName.endsWith(".webp")
        ? "image/webp"
        : "image/jpeg";
    res.setHeader("Content-Type", contentType);
    res.setHeader("Cache-Control", "private, no-store");
    res.sendFile(fullPath);
  });

  app.post("/api/supabase/browse-reports", async (req, res) => {
    const cfg = getSupabaseServerConfig();
    if (!cfg) {
      res.status(503).json({ error: "Supabase is not configured." });
      return;
    }
    const rawKey = cfg.anonKey;
    const endpoint = `${cfg.origin}/functions/v1/browse-reports`;

    const before =
      typeof req.body?.before === "string" ? req.body.before.slice(0, 64) : undefined;
    const incomingAuth =
      typeof req.headers.authorization === "string" &&
      req.headers.authorization.startsWith("Bearer ")
        ? req.headers.authorization
        : `Bearer ${rawKey}`;

    try {
      const upstream = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: rawKey,
          Authorization: incomingAuth,
        },
        body: JSON.stringify(before ? { before } : {}),
      });
      const data = (await upstream.json().catch(() => null)) as Record<
        string,
        unknown
      > | null;
      if (!upstream.ok || !data) {
        res.status(upstream.status || 502).json({
          error:
            (typeof data?.error === "string" && data.error) ||
            "Could not reach browse-reports function.",
        });
        return;
      }
      res.json(data);
    } catch {
      res.status(502).json({ error: "Could not reach Supabase Edge Function." });
    }
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    const indexPath = path.join(distDir, "index.html");
    app.use(express.static(distDir));
    app.use((req, res, next) => {
      if (req.method !== "GET" || req.path.startsWith("/api/")) {
        next();
        return;
      }
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send("Build artifacts not found. Run npm run build.");
      }
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: "/ws/chat" });

  wss.on("connection", (ws) => {
    wsClients.set(ws, {
      userId: "",
      userName: "",
      activeReportId: null,
    });

    ws.on("message", (raw) => {
      try {
        const event = JSON.parse(raw.toString()) as Record<string, unknown>;
        const meta = wsClients.get(ws);
        if (!meta || typeof event.type !== "string") return;

        if (event.type === "chat:register") {
          meta.userId =
            typeof event.userId === "string"
              ? event.userId.trim().slice(0, 80)
              : "";
          meta.userName =
            typeof event.userName === "string"
              ? event.userName.trim().slice(0, 80)
              : "Member";
        } else if (event.type === "chat:join") {
          const prevRoom = meta.activeReportId;
          const reportId = sanitizeReportId(event.reportId);
          if (!reportId) return;
          meta.activeReportId = reportId;
          meta.userId =
            typeof event.userId === "string"
              ? event.userId.trim().slice(0, 80)
              : "";
          meta.userName =
            typeof event.userName === "string"
              ? event.userName.trim().slice(0, 80)
              : "Member";

          ws.send(
            JSON.stringify({
              type: "chat:history",
              reportId,
              messages: chatThreads[reportId] ?? [],
            }),
          );
          if (prevRoom && prevRoom !== reportId) {
            broadcastRoomPresence(prevRoom);
          }
          broadcastRoomPresence(reportId);
        } else if (event.type === "chat:leave") {
          const prevRoom = meta.activeReportId;
          meta.activeReportId = null;
          if (prevRoom) {
            broadcastRoomPresence(prevRoom);
          }
        } else if (event.type === "chat:send") {
          const reportId = sanitizeReportId(event.reportId);
          const msg = sanitizeChatMessage(event.message);
          if (!reportId || !msg) return;
          const { message, created } = appendChatMessage(reportId, msg);
          if (created) {
            broadcastChatMessage(reportId, message);
          }
        }
      } catch {
        // ignore invalid socket payload
      }
    });

    ws.on("close", () => {
      const meta = wsClients.get(ws);
      wsClients.delete(ws);
      if (meta?.activeReportId) {
        broadcastRoomPresence(meta.activeReportId);
      }
    });
  });

  server.listen(port, "0.0.0.0", () => {
    console.log(`ReFind server listening on http://0.0.0.0:${port}`);
  });
}

void startServer();
