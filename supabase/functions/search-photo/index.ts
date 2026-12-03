import { authenticate, isUnauthorizedError } from "../_shared/auth.ts";
import {
  corsHeaders,
  HttpError,
  isCoordinate,
  jsonResponse,
  readRequiredString,
} from "../_shared/http.ts";
import { enforceRateLimit } from "../_shared/rate_limit.ts";
import { redactLostReport } from "../_shared/public_report.ts";
import {
  describePhoto,
  parseVisualProfile,
  type VisualProfile,
} from "../_shared/vision.ts";

const bucket = "report-photos";
const maxRouteStops = 100;
const primaryLimit = 4;
const globalLimit = 4;

interface CandidateRow {
  result_group: "nearby" | "outside_area";
  report_id: string;
  photo_path: string;
  report_payload: Record<string, unknown>;
  visual_profile: Record<string, unknown>;
  retrieval_score: number;
  distance_meters: number;
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return jsonResponse(405, { error: "Use POST for photo search." });
  }

  let admin: Awaited<ReturnType<typeof authenticate>>["admin"] | undefined;
  let queryPath: string | undefined;
  let userId: string | undefined;
  try {
    const authenticated = await authenticate(request);
    admin = authenticated.admin;
    userId = authenticated.userId;
    const rateLimitResponse = await enforceRateLimit(
      admin,
      userId,
      "search-photo",
    );
    if (rateLimitResponse) return rateLimitResponse;

    const body: unknown = await request.json();
    if (!isRecord(body)) {
      return jsonResponse(400, { error: "Invalid photo search payload." });
    }
    if (
      body.reportType !== "lost" &&
      body.reportType !== "found" &&
      body.reportType !== "all"
    ) {
      return jsonResponse(400, { error: "reportType must be all, lost, or found." });
    }

    const lat = Number(body.lat);
    const lng = Number(body.lng);
    if (!isCoordinate(lat, lng)) {
      return jsonResponse(400, { error: "Search location is invalid." });
    }
    const radius = Number(body.areaRadiusMeters ?? 800);
    if (!Number.isInteger(radius) || radius < 100 || radius > 10000) {
      return jsonResponse(400, { error: "Search area radius must be 100–10000m." });
    }
    const routeStops = validateRouteStops(body.routeStops);

    let queryProfile: VisualProfile;
    if (body.queryProfile !== undefined) {
      const cachedProfile = parseVisualProfile(body.queryProfile);
      if (!cachedProfile) {
        return jsonResponse(400, { error: "Cached visual profile is invalid." });
      }
      queryProfile = cachedProfile;
    } else {
      const requestedQueryPath = readRequiredString(
        body.queryPath,
        "queryPath",
        500,
      );
      if (!requestedQueryPath.startsWith(`${userId}/queries/`)) {
        return jsonResponse(400, { error: "Search photo path is invalid." });
      }
      queryPath = requestedQueryPath;
      const { data: queryFile, error: queryDownloadError } = await admin.storage
        .from(bucket)
        .download(queryPath);
      if (queryDownloadError || !queryFile) {
        throw new Error("Could not read uploaded search photo.");
      }
      const queryBytes = new Uint8Array(await queryFile.arrayBuffer());
      queryProfile = await describePhoto(
        queryBytes,
        queryFile.type || "image/jpeg",
      );
    }

    const { data: rows, error: searchError } = await admin.rpc(
      "search_report_photo_index",
      {
        p_profile: queryProfile,
        p_lat: lat,
        p_lng: lng,
        p_area_radius_meters: radius,
        p_route_stops: routeStops,
        p_primary_limit: primaryLimit,
        p_global_limit: globalLimit,
        p_report_type: body.reportType,
      },
    );
    if (searchError) throw new Error("Could not retrieve indexed reports.");

    const candidates = (rows ?? []) as CandidateRow[];
    const nearby = candidates.filter((candidate) =>
      candidate.result_group === "nearby"
    );
    const outsideArea = candidates.filter((candidate) =>
      candidate.result_group === "outside_area"
    );
    const [nearbyReports, outsideAreaSuggestions] = await Promise.all([
      hydrateResults(admin, nearby),
      hydrateResults(admin, outsideArea),
    ]);

    return jsonResponse(200, {
      nearby: nearbyReports,
      outsideAreaSuggestions,
      checkedReports: candidates.length,
      indexedSearchIsExhaustive: false,
      queryProfile,
    });
  } catch (error) {
    if (isUnauthorizedError(error)) {
      return jsonResponse(401, { error: error.message });
    }
    if (error instanceof HttpError) {
      return jsonResponse(error.statusCode, { error: error.message });
    }
    return jsonResponse(500, {
      error: error instanceof Error ? error.message : "Photo search failed.",
    });
  } finally {
    if (admin && queryPath && userId) {
      const { error } = await admin.storage.from(bucket).remove([queryPath]);
      if (error) {
        throw new Error("Could not remove temporary search photo.");
      }
    }
  }
});

async function hydrateResults(
  admin: Awaited<ReturnType<typeof authenticate>>["admin"],
  candidates: CandidateRow[],
): Promise<Record<string, unknown>[]> {
  return await Promise.all(candidates.map(async (candidate) => {
    if (!isValidCandidate(candidate)) {
      throw new Error("The visual search index returned an invalid candidate.");
    }
    const { data: signed, error } = await admin.storage
      .from(bucket)
      .createSignedUrl(candidate.photo_path, 3600);
    if (error || !signed?.signedUrl) {
      throw new Error(`Could not create photo link for ${candidate.report_id}.`);
    }
    const report = redactLostReport({
      ...candidate.report_payload,
      photos: [{
        label: candidate.report_payload.type === "lost"
          ? "Lost item photo"
          : "Found item photo",
        remoteUrl: signed.signedUrl,
      }],
    });
    return {
      report,
      resultGroup: candidate.result_group,
      retrievalScore: Number(candidate.retrieval_score),
      distanceMeters: Number(candidate.distance_meters),
    };
  }));
}

function validateRouteStops(value: unknown): { lat: number; lng: number }[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > maxRouteStops) {
    throw new HttpError(
      400,
      `routeStops must contain at most ${maxRouteStops} points.`,
    );
  }
  return value.map((entry) => {
    if (!isRecord(entry)) throw new HttpError(400, "A route stop is invalid.");
    const lat = Number(entry.lat);
    const lng = Number(entry.lng);
    if (!isCoordinate(lat, lng)) {
      throw new HttpError(400, "A route stop is invalid.");
    }
    return { lat, lng };
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidCandidate(candidate: CandidateRow): boolean {
  return (
    (candidate.result_group === "nearby" ||
      candidate.result_group === "outside_area") &&
    typeof candidate.report_id === "string" &&
    typeof candidate.photo_path === "string" &&
    typeof candidate.report_payload === "object" &&
    candidate.report_payload !== null &&
    typeof candidate.visual_profile === "object" &&
    candidate.visual_profile !== null
  );
}
