import "dotenv/config";
import { GoogleGenAI } from "@google/genai";
import express from "express";
import type { Request, Response } from "express";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocket, WebSocketServer } from "ws";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const BIGMODEL_URL = "https://open.bigmodel.cn/api/paas/v4/chat/completions";
const ALLOWED_VISION_MODELS = [
  "glm-4v-flash",
  "glm-4.1v-thinking-flash",
  "glm-4v-plus",
];
const GEMINI_VISION_MODEL = "gemini-4-hydrogen";
const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

const PRODUCT_MATCH_SYSTEM_INSTRUCTION = `You are a strict forensic visual product matcher for a Lost & Found recovery registry.

CRITICAL RULES — MATCH ONLY THE PHYSICAL PRODUCT, NEVER THE BACKGROUND:
1. Isolate ONLY the primary foreground object/product in IMAGE 1 (user's query product) and IMAGE 2 (candidate reported product).
2. COMPLETELY IGNORE all backgrounds, surfaces, environments, tables, desks, floors, grass, benches, walls, hands holding the item, shadows, ambient lighting, color temperature, camera angle, distance, and photo framing.
   - Two DIFFERENT products photographed on the same wooden desk, floor, bench, or white studio background MUST be rejected (is_same_item: false, verdict: "Different Item", confidence <= 25).
   - The SAME physical product photographed in two completely different environments, lighting conditions, or angles SHOULD be matched (is_same_item: true, high confidence).
3. Compare ONLY product-intrinsic attributes:
   - Exact item type & product category (e.g. over-ear headphones vs wireless earbuds case = DIFFERENT ITEM; leather wallet vs backpack = DIFFERENT ITEM; eyeglasses vs umbrella = DIFFERENT ITEM).
   - Exact silhouette, form factor, structural geometry, proportions, straps, buckles, hinges, handles, buttons, caps, and hardware.
   - Primary and secondary colors and surface material/finish of the product itself (matte, glossy, leather, canvas, acetate, brushed metal).
   - Brand logos, text, engravings, stickers, charms, scuffs, or distinctive wear on the product.
4. Strict calibration — DO NOT GUESS:
   - "Exact Match" (is_same_item: true, confidence 85-100): Clearly the same specific product/model with consistent distinctive product details.
   - "Likely Match" (is_same_item: true, confidence 68-84): Strongly consistent product type, shape, material, color, and key hardware; minor angle or lighting differences only.
   - "Uncertain" (is_same_item: false, confidence 35-64): Same general category, but key details are obscured, generic, or inconclusive.
   - "Different Item" (is_same_item: false, confidence 0-34): Different category, different model/design, or conflicting product colors/materials.
5. Never cite background details (table, bench, lighting, floor, wall) as matching features. Keep reasoning concise (1-2 sentences) and strictly about the product itself.`;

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
  const rawVerdict = String(parsed.verdict ?? "Uncertain").trim();
  const verdict = [
    "Exact Match",
    "Likely Match",
    "Uncertain",
    "Different Item",
  ].includes(rawVerdict)
    ? rawVerdict
    : confidence >= 85
      ? "Exact Match"
      : confidence >= 68
        ? "Likely Match"
        : confidence >= 40
          ? "Uncertain"
          : "Different Item";

  const isSameItem =
    parsed.is_same_item === true &&
    confidence >= 65 &&
    (verdict === "Exact Match" || verdict === "Likely Match");

  const finalVerdict = isSameItem
    ? verdict
    : verdict === "Exact Match" || verdict === "Likely Match"
      ? "Uncertain"
      : verdict;

  const normalizedConfidence = isSameItem
    ? confidence
    : finalVerdict === "Different Item"
      ? Math.min(25, confidence >= 65 ? 100 - confidence : confidence)
      : Math.min(64, confidence);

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
    differences: Array.isArray(parsed.differences)
      ? parsed.differences.map(String).filter(Boolean).slice(0, 8)
      : [],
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

  const interaction = await ai.interactions.create({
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
  });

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

async function callBigModelJsonWithRetry(params: {
  model: string;
  content: unknown[];
  maxTokens?: number;
  label: string;
}): Promise<Record<string, unknown>> {
  const apiKey = (process.env.ZHIPU_API_KEY ?? "").trim();
  if (!apiKey) {
    throw new Error("No vision API key is configured on the server.");
  }

  const delays = [0, 450, 1200];
  let lastError: Error = new Error(`${params.label} failed.`);

  for (let attempt = 0; attempt < delays.length; attempt++) {
    if (delays[attempt] > 0) {
      await new Promise((r) => setTimeout(r, delays[attempt]));
    }
    try {
      const response = await fetch(BIGMODEL_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: params.model,
          temperature: 0.1,
          max_tokens: params.maxTokens ?? 512,
          messages: [{ role: "user", content: params.content }],
        }),
        signal: AbortSignal.timeout(35_000),
      });

      if (!response.ok) {
        const errBody = await response.text().catch(() => "");
        const retriable = response.status === 429 || response.status >= 500;
        lastError = new Error(
          `BigModel API failed (${response.status})${errBody ? `: ${errBody.slice(0, 140)}` : "."}`,
        );
        if (retriable && attempt < delays.length - 1) {
          continue;
        }
        throw lastError;
      }

      const payload = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const text = payload.choices?.[0]?.message?.content ?? "";
      const start = text.indexOf("{");
      const end = text.lastIndexOf("}");
      if (start < 0 || end <= start) {
        lastError = new Error(`${params.label} did not contain JSON.`);
        if (attempt < delays.length - 1) {
          continue;
        }
        throw lastError;
      }

      const parsed = JSON.parse(text.slice(start, end + 1)) as Record<
        string,
        unknown
      >;
      return parsed;
    } catch (err) {
      lastError =
        err instanceof Error ? err : new Error(`${params.label} failed.`);
      if (attempt === delays.length - 1) {
        throw lastError;
      }
    }
  }

  throw lastError;
}

function getConfiguredBigModel(): string {
  const configuredModel = (
    process.env.ZHIPU_VISION_MODEL ?? "glm-4v-flash"
  ).trim();
  return ALLOWED_VISION_MODELS.includes(configuredModel)
    ? configuredModel
    : "glm-4v-flash";
}

async function describeQueryProductWithBigModel(
  imageBase64: string,
  mimeType = "image/jpeg",
): Promise<string> {
  const model = getConfiguredBigModel();
  const parsed = await callBigModelJsonWithRetry({
    model,
    maxTokens: 280,
    label: "BigModel query inspection",
    content: [
      {
        type: "image_url",
        image_url: { url: `data:${mimeType};base64,${imageBase64}` },
      },
      {
        type: "text",
        text: `Identify ONLY the main foreground object/product in this photo (ignore background, desk, floor, lighting). Return ONLY valid JSON: {"item_type":"exact product type (e.g. over-ear wireless headphones, house keys, backpack, wallet, water bottle)","color":"main colors","brand":"visible brand or unknown","material":"visible material","distinctive_features":["2-4 specific visible hardware, strap, logo, or shape details"]}`,
      },
    ],
  });
  const itemType = String(parsed.item_type ?? "").trim();
  const color = String(parsed.color ?? "").trim();
  const brand = String(parsed.brand ?? "").trim();
  const material = String(parsed.material ?? "").trim();
  const features = Array.isArray(parsed.distinctive_features)
    ? parsed.distinctive_features.map(String).filter(Boolean).join(", ")
    : "";
  return [itemType, color, brand && brand !== "unknown" ? brand : "", material, features]
    .filter(Boolean)
    .join(" · ");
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
  const model = getConfiguredBigModel();

  // glm-4v-flash only reliably attends to a single unsplit image per request.
  // Always prefer extracting the query item's product profile separately and comparing
  // it against the single candidate image; only fall back to composite if separate images aren't provided.
  if (params.queryImageBase64 && params.candidateImageBase64) {
    const queryDesc =
      params.queryDescription ||
      (await describeQueryProductWithBigModel(
        params.queryImageBase64,
        params.queryMimeType ?? "image/jpeg",
      ));

    const parsed = await callBigModelJsonWithRetry({
      model,
      maxTokens: 512,
      label: "BigModel response",
      content: [
        {
          type: "image_url",
          image_url: {
            url: `data:${params.candidateMimeType ?? "image/jpeg"};base64,${params.candidateImageBase64}`,
          },
        },
        {
          type: "text",
          text: `${PRODUCT_MATCH_SYSTEM_INSTRUCTION}\nQUERY ITEM (from user's lost-item photo): ${queryDesc}.\nCANDIDATE ITEM is shown in the attached photo${params.candidateTitle ? ` (reported title: "${params.candidateTitle}")` : ""}.\nCompare the attached candidate photo strictly against the QUERY ITEM description above. If they are different item types, colors, or models, set is_same_item: false, verdict: "Different Item", and confidence: 0 (confidence MUST mean match likelihood: 0 = totally different item, 100 = identical item). Return ONLY valid JSON: {"is_same_item":true,"confidence":0,"verdict":"Exact Match | Likely Match | Uncertain | Different Item","detected_query_item":${JSON.stringify(queryDesc.split(" · ")[0] || "query item")},"matching_features":["shared detail"],"differences":["specific difference"],"reasoning":"concise product-only explanation"}`,
        },
      ],
    });
    if (typeof parsed.is_same_item !== "boolean") {
      throw new Error("BigModel response omitted is_same_item.");
    }
    return normalizeVerdict(parsed, model);
  }

  if (params.compositeImageBase64) {
    const compMime = params.compositeImageBase64.startsWith("iVBORw")
      ? "image/png"
      : "image/jpeg";
    const anchorNote = params.queryDescription
      ? `\nVerified LEFT query product profile: ${params.queryDescription}.`
      : "";
    const parsed = await callBigModelJsonWithRetry({
      model,
      maxTokens: 512,
      label: "BigModel response",
      content: [
        {
          type: "image_url",
          image_url: {
            url: `data:${compMime};base64,${params.compositeImageBase64}`,
          },
        },
        {
          type: "text",
          text: `${PRODUCT_MATCH_SYSTEM_INSTRUCTION}${anchorNote}\nThis image is split side-by-side: LEFT panel is the Query Item, RIGHT panel is the Candidate Item. Compare the foreground product on the LEFT against the foreground product on the RIGHT. If they are different item types (for example headphones vs keys, or headphones vs backpack), you MUST set is_same_item: false, verdict: "Different Item", and confidence: 0. Return ONLY valid JSON: {"is_same_item":true,"confidence":0,"verdict":"Exact Match | Likely Match | Uncertain | Different Item","detected_query_item":"left product name","matching_features":["product detail"],"differences":["product mismatch"],"reasoning":"concise product-only explanation comparing left and right"}`,
        },
      ],
    });
    if (typeof parsed.is_same_item !== "boolean") {
      throw new Error("BigModel response omitted is_same_item.");
    }
    return normalizeVerdict(parsed, model);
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
}): Promise<RawVerdictResponse> {
  if (getGeminiClient()) {
    return verifyPairWithGemini(params);
  }
  if ((process.env.ZHIPU_API_KEY ?? "").trim()) {
    return verifyPairWithBigModel(params);
  }
  throw new Error(
    "AI vision verification is not configured. Check your API key in Settings > Secrets.",
  );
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

  try {
    const verdict = await runVisionComparison({
      queryImageBase64: hasSeparatePair ? queryImg : undefined,
      queryMimeType: normalizeMimeType(body.queryMimeType),
      candidateImageBase64: hasSeparatePair ? candImg : undefined,
      candidateMimeType: normalizeMimeType(body.candidateMimeType),
      compositeImageBase64: !hasSeparatePair ? compositeImg : undefined,
      queryTitle:
        typeof body.queryTitle === "string"
          ? body.queryTitle.slice(0, 120)
          : undefined,
      candidateTitle:
        typeof body.candidateTitle === "string"
          ? body.candidateTitle.slice(0, 120)
          : undefined,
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
  if (!getGeminiClient() && !(process.env.ZHIPU_API_KEY ?? "").trim()) {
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

  const usingGemini = Boolean(getGeminiClient());
  let bigModelQueryDescription: string | undefined;
  if (!usingGemini && (process.env.ZHIPU_API_KEY ?? "").trim()) {
    try {
      bigModelQueryDescription = await describeQueryProductWithBigModel(
        queryImg,
        queryMimeType,
      );
    } catch {
      bigModelQueryDescription = undefined;
    }
  }

  const results: Array<{ id: string; verdict: RawVerdictResponse }> = [];
  let failedCount = 0;
  let lastError = "";
  const concurrency = usingGemini ? 4 : 2;

  for (let i = 0; i < sanitized.length; i += concurrency) {
    const batch = sanitized.slice(i, i + concurrency);
    const settled = await Promise.allSettled(
      batch.map(async (cand) => {
        const verdict = await runVisionComparison({
          queryImageBase64: queryImg,
          queryMimeType,
          candidateImageBase64: cand.imageBase64,
          candidateMimeType: cand.mimeType,
          compositeImageBase64: cand.compositeImageBase64,
          candidateTitle: cand.title,
          queryDescription: bigModelQueryDescription,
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

const DOCUMENT_REDACTION_SYSTEM_INSTRUCTION = `You are a privacy protection vision system for a Lost & Found app.
Your job is to inspect a found-item photo of an ID card, student ID, passport, driver's license, employee badge, bank card, or official document, and locate ONLY the sensitive private details to blur while keeping safe recognition details visible.

RULES:
1. Check whether the photo actually shows an ID card, passport, license, badge, bank card, boarding pass, or document containing text/codes. If it does NOT (e.g. a plain key, lanyard without text, phone case, or keychain), return is_identity_document: false and sensitive_regions: [].
2. When it IS an ID/document/card, return normalized 0..1000 bounding boxes (ymin, xmin, ymax, xmax where 0=top/left, 1000=bottom/right) for EVERY sensitive region that must be blurred:
   - ID numbers, student/employee numbers, passport numbers, driver's license numbers, national ID / SSN / tax numbers, card/account numbers, document serials, CVV/PIN
   - Machine-readable zones (MRZ "<<<" lines at bottom of passports/IDs), barcodes, QR codes, 2D PDF417 codes
   - Dates of birth (DOB), issue dates, expiration dates
   - Street/home addresses, postal codes, email addresses, phone numbers
   - Handwritten signatures and emergency contact details
   - Note: Also blur the small ghost/secondary mini-photo ONLY if it overlaps text/number; NEVER blur the main portrait face photo!
3. DO NOT include these safe recognition elements in sensitive_regions (list them in kept_visible instead):
   - Main portrait / profile face photo of the cardholder (keep completely clear)
   - Printed holder full name (keep clear so the real owner recognizes their document; DO blur any name inside MRZ lines or address blocks)
   - Institution/university/issuer name, card title (e.g. "Student ID", "Passport"), and logos
4. Pad sensitive boxes slightly (roughly 6-12 units on the 0..1000 grid) so characters at edges are fully covered, without overlapping the portrait face photo or printed full name whenever separate.`;

const DOCUMENT_REDACTION_SCHEMA = {
  type: "object",
  properties: {
    is_identity_document: {
      type: "boolean",
      description:
        "True if the image shows an ID card, passport, license, badge, bank card, or official document.",
    },
    document_type: {
      type: "string",
      description:
        "Short plain-English type (e.g. 'Student ID Card', 'Passport', 'Driver License', 'Bank Card', 'Physical Key').",
    },
    sensitive_regions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          label: {
            type: "string",
            description:
              "Short human label of what is blurred (e.g. 'Student ID Number', 'Date of Birth', 'Barcode', 'Home Address', 'MRZ Code', 'Signature').",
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
          ymin: { type: "integer" },
          xmin: { type: "integer" },
          ymax: { type: "integer" },
          xmax: { type: "integer" },
        },
        required: ["label", "category", "ymin", "xmin", "ymax", "xmax"],
      },
    },
    kept_visible: {
      type: "array",
      items: { type: "string" },
      description:
        "Recognition elements intentionally left clear (e.g. 'Profile Photo', 'Cardholder Name', 'University Header').",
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

interface RawRedactionResponse {
  is_identity_document: boolean;
  document_type: string;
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

function normalizeRedactionPayload(
  parsed: Record<string, unknown>,
  model: string,
): RawRedactionResponse {
  const isDoc = parsed.is_identity_document === true;
  const rawRegions = Array.isArray(parsed.sensitive_regions)
    ? parsed.sensitive_regions
    : [];

  const regions: NormalizedRedactionBox[] = [];
  for (const item of rawRegions.slice(0, 32)) {
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    const ymin = clampCoord(r.ymin);
    const xmin = clampCoord(r.xmin);
    const ymax = clampCoord(r.ymax);
    const xmax = clampCoord(r.xmax);
    if (ymax - ymin < 6 || xmax - xmin < 8) continue;
    // Safety guard: never allow a single giant box covering >70% of the entire photo
    if ((ymax - ymin) * (xmax - xmin) > 700_000) continue;
    regions.push({
      label:
        typeof r.label === "string" && r.label.trim()
          ? r.label.trim().slice(0, 60)
          : "Sensitive info",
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

  return {
    is_identity_document: isDoc,
    document_type:
      typeof parsed.document_type === "string" && parsed.document_type.trim()
        ? parsed.document_type.trim().slice(0, 80)
        : isDoc
          ? "Identity Document"
          : "Non-document Item",
    sensitive_regions: isDoc ? regions : [],
    kept_visible: Array.isArray(parsed.kept_visible)
      ? parsed.kept_visible.map(String).filter(Boolean).slice(0, 8)
      : [],
    summary:
      typeof parsed.summary === "string" && parsed.summary.trim()
        ? parsed.summary.trim().slice(0, 240)
        : isDoc && regions.length > 0
          ? `Blurred ${regions.length} sensitive field${regions.length === 1 ? "" : "s"} while keeping identity recognition clear.`
          : "No sensitive personal document fields detected.",
    model,
  };
}

async function detectSensitiveDocumentWithGemini(
  imageBase64: string,
  mimeType: "image/jpeg" | "image/png" | "image/webp",
): Promise<RawRedactionResponse> {
  const ai = getGeminiClient();
  if (!ai) {
    throw new Error("GEMINI_API_KEY is not configured on the server.");
  }

  const interaction = await ai.interactions.create({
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
        text: "Analyze this found item photo. Detect all sensitive numbers, dates, barcodes, QR codes, MRZ lines, addresses, phone/emails, and signatures that must be blurred while leaving the portrait face photo, cardholder name, and card/institution header visible.",
      },
    ],
    generation_config: {
      thinking_level: "low",
    },
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: DOCUMENT_REDACTION_SCHEMA,
    },
    store: false,
  });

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
): Promise<RawRedactionResponse> {
  const model = getConfiguredBigModel();
  const parsed = await callBigModelJsonWithRetry({
    model,
    maxTokens: 900,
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
        text: `${DOCUMENT_REDACTION_SYSTEM_INSTRUCTION}\nReturn ONLY valid JSON matching: {"is_identity_document":true,"document_type":"Student ID Card","sensitive_regions":[{"label":"ID Number","category":"id_number","ymin":450,"xmin":220,"ymax":520,"xmax":600}],"kept_visible":["Profile Photo","Cardholder Name"],"summary":"Blurred ID number while keeping photo and name clear."}`,
      },
    ],
  });
  return normalizeRedactionPayload(parsed, model);
}

async function handleDocumentRedaction(req: Request, res: Response) {
  const body = (req.body ?? {}) as {
    imageBase64?: unknown;
    mimeType?: unknown;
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
  try {
    if (getGeminiClient()) {
      const result = await detectSensitiveDocumentWithGemini(
        imageBase64,
        mimeType,
      );
      res.json(result);
      return;
    }
    if ((process.env.ZHIPU_API_KEY ?? "").trim()) {
      const result = await detectSensitiveDocumentWithBigModel(
        imageBase64,
        mimeType,
      );
      res.json(result);
      return;
    }
    res.status(503).json({
      error:
        "AI privacy blur is not configured. Check your API key in Settings > Secrets.",
    });
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "Document privacy scan failed.";
    const status = msg.includes("not configured") ? 503 : 502;
    res.status(status).json({ error: msg });
  }
}

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT ?? 3000);
  const isProd = process.env.NODE_ENV === "production";

  app.use(express.json({ limit: "24mb" }));

  // Vision AI routes
  app.post("/api/vision/verify", (req, res) => {
    void handleVisionVerify(req, res);
  });

  app.post("/api/vision/match", (req, res) => {
    void handleVisionBatchMatch(req, res);
  });

  app.post("/api/vision/redact-document", (req, res) => {
    void handleDocumentRedaction(req, res);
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
      res.status(503).json({ error: "Supabase is not configured." });
      return;
    }

    let endpoint: string;
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        res.status(503).json({ error: "Invalid Supabase URL." });
        return;
      }
      endpoint = `${parsed.origin}/functions/v1/browse-reports`;
    } catch {
      res.status(503).json({ error: "Invalid Supabase URL." });
      return;
    }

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
