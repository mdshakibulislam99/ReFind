import { authenticate, isUnauthorizedError } from "../_shared/auth.ts";
import {
  corsHeaders,
  HttpError,
  jsonResponse,
} from "../_shared/http.ts";

const bucket = "report-photos";
const pageSize = 250;

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return jsonResponse(405, { error: "Use POST to browse public reports." });
  }

  try {
    const { admin, userId } = await authenticate(request);
    const body: unknown = await request.json();
    const cursor = isRecord(body) && typeof body.before === "string"
      ? body.before
      : null;
    let query = admin
      .from("public_report_listings")
      .select("owner_id, public_id, report_payload, created_at")
      .eq("report_type", "found")
      .eq("report_status", "open")
      .eq("flagged", false)
      .neq("owner_id", userId)
      .order("created_at", { ascending: false })
      .limit(pageSize);
    if (cursor != null) query = query.lt("created_at", cursor);

    const { data: rows, error } = await query;
    if (error) throw new Error("Could not load public reports.");

    const reports = await Promise.all((rows ?? []).map(async (row) => {
      const report = asRecord(row.report_payload, "public report");
      const rawPhotos = Array.isArray(report.photos) ? report.photos : [];
      const photos = await Promise.all(rawPhotos.map(async (rawPhoto) => {
        const photo = asRecord(rawPhoto, "public report photo");
        const path = readStoragePath(photo.storagePath);
        const { data: signed, error: signedError } = await admin.storage
          .from(bucket)
          .createSignedUrl(path, 3600);
        if (signedError || !signed?.signedUrl) {
          throw new Error("Could not create a public report photo link.");
        }
        return { ...photo, remoteUrl: signed.signedUrl };
      }));
      return {
        ...report,
        id: row.public_id,
        photos,
        isMine: false,
      };
    }));

    return jsonResponse(200, {
      reports,
      nextCursor: rows != null && rows.length === pageSize
        ? rows[rows.length - 1].created_at
        : null,
    });
  } catch (error) {
    if (isUnauthorizedError(error)) {
      return jsonResponse(401, { error: error.message });
    }
    if (error instanceof HttpError) {
      return jsonResponse(error.statusCode, { error: error.message });
    }
    return jsonResponse(500, {
      error: error instanceof Error ? error.message : "Report browsing failed.",
    });
  }
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asRecord(value: unknown, name: string): Record<string, unknown> {
  if (!isRecord(value)) throw new HttpError(500, `Invalid ${name}.`);
  return value;
}

function readStoragePath(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/^[0-9a-f-]{36}\/[A-Za-z0-9_-]+\/photo-[0-3]\.img$/i.test(value)
  ) {
    throw new HttpError(500, "Invalid public report photo path.");
  }
  return value;
}
