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
  senderName: string;
  senderId: string;
  senderRole?: "owner" | "finder" | "member";
  text: string;
  timestamp: string;
  isVerificationAnswer: boolean;
  suggestedMeetup?: string | null;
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
// Server-Authoritative Real-Time Chat & Comments Store (JSON + WebSocket)
// ============================================================================

const CHAT_DATA_DIR = path.resolve(__dirname, ".data");
const CHAT_DATA_FILE = path.join(CHAT_DATA_DIR, "chat-messages.json");
const COMMENTS_DATA_FILE = path.join(CHAT_DATA_DIR, "case-comments.json");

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

const chatThreads: Record<string, ServerChatMessage[]> =
  loadJsonRecord<ServerChatMessage>(CHAT_DATA_FILE);
const caseComments: Record<string, ServerCaseComment[]> =
  loadJsonRecord<ServerCaseComment>(COMMENTS_DATA_FILE);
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

  return {
    is_same_item: isSameItem,
    confidence,
    verdict: isSameItem
      ? verdict
      : verdict === "Exact Match" || verdict === "Likely Match"
        ? "Uncertain"
        : verdict,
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

async function verifyPairWithBigModel(params: {
  compositeImageBase64?: string;
  queryImageBase64?: string;
  queryMimeType?: string;
  candidateImageBase64?: string;
  candidateMimeType?: string;
}): Promise<RawVerdictResponse> {
  const apiKey = (process.env.ZHIPU_API_KEY ?? "").trim();
  if (!apiKey) {
    throw new Error("No vision API key is configured on the server.");
  }

  const configuredModel = (
    process.env.ZHIPU_VISION_MODEL ?? "glm-4v-flash"
  ).trim();
  const model = ALLOWED_VISION_MODELS.includes(configuredModel)
    ? configuredModel
    : "glm-4v-flash";

  const content =
    params.queryImageBase64 && params.candidateImageBase64
      ? [
          {
            type: "image_url",
            image_url: {
              url: `data:${params.queryMimeType ?? "image/jpeg"};base64,${params.queryImageBase64}`,
            },
          },
          {
            type: "image_url",
            image_url: {
              url: `data:${params.candidateMimeType ?? "image/jpeg"};base64,${params.candidateImageBase64}`,
            },
          },
          {
            type: "text",
            text: `${PRODUCT_MATCH_SYSTEM_INSTRUCTION}\nReturn ONLY valid JSON: {"is_same_item":true,"confidence":0,"verdict":"Exact Match | Likely Match | Uncertain | Different Item","detected_query_item":"product name","matching_features":["product detail"],"differences":["product mismatch"],"reasoning":"concise product-only explanation"}`,
          },
        ]
      : [
          {
            type: "image_url",
            image_url: {
              url: `data:image/png;base64,${params.compositeImageBase64 ?? ""}`,
            },
          },
          {
            type: "text",
            text: `${PRODUCT_MATCH_SYSTEM_INSTRUCTION}\nLEFT is query item, RIGHT is candidate item. Return ONLY valid JSON: {"is_same_item":true,"confidence":0,"verdict":"Exact Match | Likely Match | Uncertain | Different Item","detected_query_item":"product name","matching_features":["product detail"],"differences":["product mismatch"],"reasoning":"concise product-only explanation"}`,
          },
        ];

  const response = await fetch(BIGMODEL_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      temperature: 0.1,
      max_tokens: 512,
      messages: [{ role: "user", content }],
    }),
    signal: AbortSignal.timeout(35_000),
  });

  if (!response.ok) {
    throw new Error(`BigModel API failed (${response.status}).`);
  }

  const payload = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = payload.choices?.[0]?.message?.content ?? "";
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) {
    throw new Error("BigModel response did not contain JSON.");
  }

  const parsed = JSON.parse(text.slice(start, end + 1)) as Record<
    string,
    unknown
  >;
  if (typeof parsed.is_same_item !== "boolean") {
    throw new Error("BigModel response omitted is_same_item.");
  }

  return normalizeVerdict(parsed, model);
}

async function runVisionComparison(params: {
  queryImageBase64?: string;
  queryMimeType?: "image/jpeg" | "image/png" | "image/webp";
  candidateImageBase64?: string;
  candidateMimeType?: "image/jpeg" | "image/png" | "image/webp";
  compositeImageBase64?: string;
  queryTitle?: string;
  candidateTitle?: string;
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
    }))
    .filter((c) => c.id.length > 0 && isValidBase64Image(c.imageBase64));

  if (sanitized.length === 0) {
    res.status(400).json({
      error: "No valid candidate images were supplied.",
    });
    return;
  }

  const results: Array<{ id: string; verdict: RawVerdictResponse }> = [];
  let failedCount = 0;
  let lastError = "";
  const concurrency = 4;

  for (let i = 0; i < sanitized.length; i += concurrency) {
    const batch = sanitized.slice(i, i + concurrency);
    const settled = await Promise.allSettled(
      batch.map(async (cand) => {
        const verdict = await runVisionComparison({
          queryImageBase64: queryImg,
          queryMimeType,
          candidateImageBase64: cand.imageBase64,
          candidateMimeType: cand.mimeType,
          candidateTitle: cand.title,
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

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT ?? 3000);
  const isProd = process.env.NODE_ENV === "production";

  app.use(express.json({ limit: "16mb" }));

  // Vision AI routes
  app.post("/api/vision/verify", (req, res) => {
    void handleVisionVerify(req, res);
  });

  app.post("/api/vision/match", (req, res) => {
    void handleVisionBatchMatch(req, res);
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

        if (event.type === "chat:join") {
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
