export interface VisualProfile {
  category: string;
  product_type: string;
  brand: string;
  model: string;
  color: string;
  material: string;
  shape: string;
  distinctive_marks: string[];
  visible_text: string[];
  tags: string[];
  summary: string;
  source?: "report";
}

export interface MatchVerdict {
  is_same_item: boolean;
  confidence: number;
  verdict: string;
  matching_features: string[];
  differences: string[];
  reasoning: string;
}

export function parseVisualProfile(value: unknown): VisualProfile | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  const profile = value as Record<string, unknown>;
  const strings = [
    "category",
    "product_type",
    "brand",
    "model",
    "color",
    "material",
    "shape",
    "summary",
  ];
  if (strings.some((key) =>
    typeof profile[key] !== "string" ||
    (profile[key] as string).length > 500
  )) {
    return null;
  }
  const arrays = ["distinctive_marks", "visible_text", "tags"];
  if (arrays.some((key) =>
    !Array.isArray(profile[key]) ||
    (profile[key] as unknown[]).length > 12 ||
    (profile[key] as unknown[]).some((entry) =>
      typeof entry !== "string" || entry.length > 120
    )
  )) {
    return null;
  }
  return {
    category: profile.category as string,
    product_type: profile.product_type as string,
    brand: profile.brand as string,
    model: profile.model as string,
    color: profile.color as string,
    material: profile.material as string,
    shape: profile.shape as string,
    distinctive_marks: profile.distinctive_marks as string[],
    visible_text: profile.visible_text as string[],
    tags: profile.tags as string[],
    summary: profile.summary as string,
  };
}

const apiUrl = "https://open.bigmodel.cn/api/paas/v4/chat/completions";

function base64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(
      ...bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length)),
    );
  }
  return btoa(binary);
}

function parseJsonContent(content: unknown): Record<string, unknown> {
  if (typeof content !== "string") {
    throw new Error("BigModel returned a non-text response.");
  }
  const text = content.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) {
    throw new Error("BigModel response did not contain JSON.");
  }
  const parsed: unknown = JSON.parse(text.slice(start, end + 1));
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("BigModel response JSON has an invalid shape.");
  }
  return parsed as Record<string, unknown>;
}

async function complete(
  content: unknown[],
  maxTokens = 1024,
): Promise<Record<string, unknown>> {
  const apiKey = Deno.env.get("ZHIPU_API_KEY");
  if (!apiKey) throw new Error("ZHIPU_API_KEY is not configured in Supabase.");
  const configuredModel = Deno.env.get("ZHIPU_VISION_MODEL")?.trim() ?? "";
  const allowedModels = new Set([
    "glm-4.6v-flash",
    "glm-4.1v-thinking-flash",
    "glm-4v-flash",
    "glm-4v-plus",
  ]);
  const primary = allowedModels.has(configuredModel) ? configuredModel : "glm-4.6v-flash";
  const models = [...new Set([primary, "glm-4.6v-flash", "glm-4.1v-thinking-flash"])];
  let lastError = new Error("BigModel photo analysis failed.");
  for (const model of models) {
    const response = await fetch(apiUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        temperature: 0.1,
        max_tokens: maxTokens,
        messages: [{ role: "user", content }],
        ...(model.startsWith("glm-4.6v") || model.startsWith("glm-4.1v")
          ? { thinking: { type: "disabled" } }
          : {}),
      }),
      signal: AbortSignal.timeout(25_000),
    });
    if (response.ok) {
      try {
        const payload = await response.json();
        return parseJsonContent(payload?.choices?.[0]?.message?.content);
      } catch {
        lastError = new Error("BigModel returned an unreadable photo analysis.");
        continue;
      }
    }
    lastError = new Error(`BigModel request failed (${response.status}).`);
    await response.body?.cancel();
    if (![400, 404, 429, 500, 502, 503, 504].includes(response.status)) break;
  }
  throw lastError;
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((entry): entry is string => typeof entry === "string")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .slice(0, 12);
}

export async function describePhoto(
  bytes: Uint8Array,
  mimeType: string,
): Promise<VisualProfile> {
  const data = await complete([
    {
      type: "image_url",
      image_url: { url: `data:${mimeType};base64,${base64(bytes)}` },
    },
    {
      type: "text",
      text: `Create a visual search profile for the physical object in this photo. Ignore background and text that is not part of the object. Be conservative: use "unknown" when uncertain and do not infer hidden identity. Return only JSON with exactly these keys:
{"category":"short item category","product_type":"specific visible item type","brand":"visible brand or unknown","model":"visible model or unknown","color":"dominant object color","material":"visible material or unknown","shape":"short shape description","distinctive_marks":["specific logo, pattern, damage, sticker, or hardware"],"visible_text":["legible text on the object"],"tags":["short visual terms"],"summary":"one concise visual description"}
Do not treat generic properties such as "object" or "item" as distinctive marks.`,
    },
  ]);
  return {
    category: readString(data.category),
    product_type: readString(data.product_type),
    brand: readString(data.brand),
    model: readString(data.model),
    color: readString(data.color),
    material: readString(data.material),
    shape: readString(data.shape),
    distinctive_marks: stringList(data.distinctive_marks),
    visible_text: stringList(data.visible_text),
    tags: stringList(data.tags),
    summary: readString(data.summary),
  };
}

export async function verifyComposite(
  bytes: Uint8Array,
  mimeType: string,
): Promise<MatchVerdict> {
  const data = await complete([
    {
      type: "image_url",
      image_url: { url: `data:${mimeType};base64,${base64(bytes)}` },
    },
    {
      type: "text",
      text: `This image is a side-by-side comparison: the LEFT object is the user's lost-item photo and the RIGHT object is a found-item report. Decide whether both photos show the same physical item, not merely the same product type. Compare distinctive marks, exact logos/text, damage, stickers, hardware, and other visible details. Do not mark generic objects as a match. If the photos do not provide enough evidence, return false. Return only JSON:
{"is_same_item":true,"confidence":0,"verdict":"Exact Match | Likely Match | Uncertain | Different Item","matching_features":["specific shared detail"],"differences":["specific mismatch"],"reasoning":"one concise explanation"}`,
    },
  ]);
  if (typeof data.is_same_item !== "boolean") {
    throw new Error("BigModel match response omitted is_same_item.");
  }
  const confidence = Number(data.confidence);
  return {
    is_same_item: data.is_same_item,
    confidence: Number.isFinite(confidence)
      ? Math.max(0, Math.min(100, Math.round(confidence)))
      : 0,
    verdict: readString(data.verdict),
    matching_features: stringList(data.matching_features),
    differences: stringList(data.differences),
    reasoning: readString(data.reasoning),
  };
}

function readString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("");
}
