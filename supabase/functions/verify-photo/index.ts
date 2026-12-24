import { authenticate, isUnauthorizedError } from "../_shared/auth.ts";
import {
  corsHeaders,
  HttpError,
  jsonResponse,
  readRequiredString,
} from "../_shared/http.ts";
import { enforceRateLimit } from "../_shared/rate_limit.ts";
import { verifyComposite } from "../_shared/vision.ts";

const maxEncodedImageLength = 4 * 1024 * 1024;

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return jsonResponse(405, { error: "Use POST for photo verification." });
  }

  try {
    const { admin, userId } = await authenticate(request);
    const rateLimitResponse = await enforceRateLimit(
      admin,
      userId,
      "verify-photo",
    );
    if (rateLimitResponse) return rateLimitResponse;

    const body: unknown = await request.json();
    if (!isRecord(body)) {
      return jsonResponse(400, { error: "Invalid photo verification payload." });
    }
    const encoded = readRequiredString(
      body.compositeImageBase64,
      "compositeImageBase64",
      maxEncodedImageLength,
    );
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) {
      return jsonResponse(400, { error: "Comparison image is not valid base64." });
    }
    const bytes = Uint8Array.from(atob(encoded), (character) =>
      character.charCodeAt(0)
    );
    if (bytes.length === 0 || bytes.length > 3 * 1024 * 1024) {
      return jsonResponse(400, { error: "Comparison image exceeds the 3 MB limit." });
    }
    const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    const isPng = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
      .every((value, index) => bytes[index] === value);
    if (!isJpeg && !isPng) {
      return jsonResponse(400, { error: "Use a JPEG or PNG comparison photo." });
    }
    const verdict = await verifyComposite(bytes, isJpeg ? "image/jpeg" : "image/png");
    return jsonResponse(200, verdict);
  } catch (error) {
    if (isUnauthorizedError(error)) {
      return jsonResponse(401, { error: error.message });
    }
    if (error instanceof HttpError) {
      return jsonResponse(error.statusCode, { error: error.message });
    }
    return jsonResponse(500, {
      error: error instanceof Error ? error.message : "Photo verification failed.",
    });
  }
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
