import { authenticate, isUnauthorizedError } from "../_shared/auth.ts";
import {
  corsHeaders,
  HttpError,
  jsonResponse,
  readRequiredString,
} from "../_shared/http.ts";

const bucket = "report-photos";

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return jsonResponse(405, { error: "Use POST to remove a report index." });
  }

  try {
    const { admin, userId } = await authenticate(request);
    const body: unknown = await request.json();
    if (!isRecord(body)) {
      return jsonResponse(400, { error: "Invalid report deletion payload." });
    }
    const reportId = readRequiredString(body.reportId, "reportId", 128);
    const { data: rows, error: readError } = await admin
      .from("report_photo_index")
      .select("photo_path")
      .eq("owner_id", userId)
      .eq("report_id", reportId);
    if (readError) throw new Error("Could not read report photo references.");

    const { error: deleteError } = await admin
      .from("report_photo_index")
      .delete()
      .eq("owner_id", userId)
      .eq("report_id", reportId);
    if (deleteError) throw new Error("Could not remove report photo index.");

    const { error: reportError } = await admin
      .from("user_reports")
      .delete()
      .eq("owner_id", userId)
      .eq("report_id", reportId);
    if (reportError) throw new Error("Could not remove saved report.");

    const { error: listingError } = await admin
      .from("public_report_listings")
      .delete()
      .eq("owner_id", userId)
      .eq("report_id", reportId);
    if (listingError) throw new Error("Could not remove public report listing.");

    const paths = (rows ?? []).map((row) => row.photo_path);
    if (paths.length > 0) {
      const { error: storageError } = await admin.storage.from(bucket).remove(paths);
      if (storageError) throw new Error("Could not remove report photos.");
    }
    return jsonResponse(200, { deletedPhotos: paths.length });
  } catch (error) {
    if (isUnauthorizedError(error)) {
      return jsonResponse(401, { error: error.message });
    }
    if (error instanceof HttpError) {
      return jsonResponse(error.statusCode, { error: error.message });
    }
    return jsonResponse(500, {
      error: error instanceof Error ? error.message : "Report deletion failed.",
    });
  }
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
