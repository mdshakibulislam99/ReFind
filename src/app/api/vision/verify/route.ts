import { NextRequest, NextResponse } from "next/server";

const BIGMODEL_URL = "https://open.bigmodel.cn/api/paas/v4/chat/completions";

export async function POST(request: NextRequest) {
  const apiKey = (process.env.ZHIPU_API_KEY ?? "").trim();
  if (!apiKey) {
    return NextResponse.json(
      { error: "ZHIPU_API_KEY is not configured on the server." },
      { status: 503 },
    );
  }

  let body: { compositeImageBase64?: string };
  try {
    body = (await request.json()) as { compositeImageBase64?: string };
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body." },
      { status: 400 },
    );
  }

  const encoded = (body.compositeImageBase64 ?? "").trim();
  if (!encoded || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) {
    return NextResponse.json(
      { error: "compositeImageBase64 must be a valid base64 image string." },
      { status: 400 },
    );
  }
  if (encoded.length > 4 * 1024 * 1024) {
    return NextResponse.json(
      { error: "Comparison image exceeds the 3 MB limit." },
      { status: 400 },
    );
  }

  const configuredModel = (process.env.ZHIPU_VISION_MODEL ?? "glm-4v-flash").trim();
  const model = ["glm-4v-flash", "glm-4.1v-thinking-flash", "glm-4v-plus"].includes(
    configuredModel,
  )
    ? configuredModel
    : "glm-4v-flash";

  try {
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
        messages: [
          {
            role: "user",
            content: [
              {
                type: "image_url",
                image_url: { url: `data:image/png;base64,${encoded}` },
              },
              {
                type: "text",
                text: `This image is a side-by-side comparison: the LEFT object is the user's query item and the RIGHT object is a candidate report. Decide whether both photos show the same physical item, not merely the same product type. Compare distinctive marks, exact logos/text, damage, stickers, hardware, and other visible details. Do not mark generic objects as a match. If the photos do not provide enough evidence, return false. Return only JSON:
{"is_same_item":true,"confidence":0,"verdict":"Exact Match | Likely Match | Uncertain | Different Item","matching_features":["specific shared detail"],"differences":["specific mismatch"],"reasoning":"one concise explanation"}`,
              },
            ],
          },
        ],
      }),
      signal: AbortSignal.timeout(35_000),
    });

    if (!response.ok) {
      return NextResponse.json(
        { error: `BigModel API failed (${response.status}).` },
        { status: 502 },
      );
    }

    const payload = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = payload.choices?.[0]?.message?.content ?? "";
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start < 0 || end <= start) {
      return NextResponse.json(
        { error: "BigModel response did not contain JSON." },
        { status: 502 },
      );
    }

    const parsed = JSON.parse(text.slice(start, end + 1)) as Record<
      string,
      unknown
    >;
    if (typeof parsed.is_same_item !== "boolean") {
      return NextResponse.json(
        { error: "BigModel response omitted is_same_item." },
        { status: 502 },
      );
    }

    return NextResponse.json({
      is_same_item: parsed.is_same_item,
      confidence: Math.max(
        0,
        Math.min(100, Math.round(Number(parsed.confidence ?? 0))),
      ),
      verdict: String(parsed.verdict ?? "Uncertain"),
      matching_features: Array.isArray(parsed.matching_features)
        ? parsed.matching_features.map(String).slice(0, 12)
        : [],
      differences: Array.isArray(parsed.differences)
        ? parsed.differences.map(String).slice(0, 12)
        : [],
      reasoning: String(parsed.reasoning ?? ""),
      model,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Vision verification failed.",
      },
      { status: 500 },
    );
  }
}
