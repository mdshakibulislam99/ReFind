import { authenticate, isUnauthorizedError } from "../_shared/auth.ts";
import {
  corsHeaders,
  HttpError,
  isCoordinate,
  jsonResponse,
  readRequiredString,
} from "../_shared/http.ts";
import { enforceRateLimit } from "../_shared/rate_limit.ts";
import { describePhoto, sha256, type VisualProfile } from "../_shared/vision.ts";

const bucket = "report-photos";
const maxPhotos = 4;

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return jsonResponse(405, { error: "Use POST for report indexing." });
  }

  try {
    const { admin, userId } = await authenticate(request);
    const rateLimitResponse = await enforceRateLimit(
      admin,
      userId,
      "index-report",
    );
    if (rateLimitResponse) return rateLimitResponse;

    const body: unknown = await request.json();
    if (!isRecord(body) || !isRecord(body.report) || !Array.isArray(body.photos)) {
      return jsonResponse(400, { error: "Invalid report indexing payload." });
    }

    const report = body.report;
    const reportId = readRequiredString(report.id, "report.id", 128);
    const reportType = enumValue(report.type, ["lost", "found"], "report.type");
    const reportStatus = enumValue(
      report.status,
      ["open", "reunited"],
      "report.status",
    );
    if (reportStatus === "reunited") {
      const { data: saved, error } = await admin
        .from("user_reports")
        .select("report_payload")
        .eq("owner_id", userId)
        .eq("report_id", reportId)
        .maybeSingle();
      if (error) throw new Error("Could not check the saved report status.");
      if (
        saved?.report_payload?.status !== "reunited" ||
        saved.report_payload.type !== reportType
      ) {
        throw new HttpError(409, "Save the resolved report before updating its listing.");
      }
    }
    const title = readRequiredString(report.title, "report.title", 200);
    const category = readRequiredString(report.category, "report.category", 80);
    const colorName = readRequiredString(report.colorName, "report.colorName", 80);
    const brand = optionalString(report.brand, 120);
    const description = optionalString(report.description, 1000);
    const buildingId = optionalString(report.buildingId, 120);
    const lat = Number(report.lat);
    const lng = Number(report.lng);
    if (!isCoordinate(lat, lng)) {
      return jsonResponse(400, { error: "Report coordinates are invalid." });
    }
    if (body.photos.length > maxPhotos) {
      return jsonResponse(400, { error: `A report can index at most ${maxPhotos} photos.` });
    }

    const photoEntries = body.photos.map((entry: unknown) => {
      if (!isRecord(entry)) throw new Error("Invalid report photo entry.");
      const photoKey = readRequiredString(entry.photoKey, "photo.photoKey", 80);
      const path = readRequiredString(entry.path, "photo.path", 500);
      if (!path.startsWith(`${userId}/${reportId}/`)) {
        throw new HttpError(
          400,
          "Report photo path is outside the authenticated user's folder.",
        );
      }
      return { photoKey, path };
    });
    const uniqueKeys = new Set(photoEntries.map((photo) => photo.photoKey));
    if (uniqueKeys.size !== photoEntries.length) {
      return jsonResponse(400, { error: "Report photo keys must be unique." });
    }

    const { data: existingRows, error: existingError } = await admin
      .from("report_photo_index")
      .select("photo_key, photo_path, photo_sha256, visual_profile")
      .eq("owner_id", userId)
      .eq("report_id", reportId);
    if (existingError) throw new Error("Could not read the existing photo index.");

    const reportPayload = toPublicReportPayload(report, {
      ownerId: userId,
      reportId,
      reportType,
      reportStatus,
      title,
      category,
      colorName,
      brand,
      description,
      buildingId,
      lat,
      lng,
    });
    const publicReportPayload = {
      ...reportPayload,
      photos: photoEntries.map((photo) => ({
        label: "Found item photo",
        storagePath: photo.path,
      })),
    };

    for (const photo of photoEntries) {
      const { data: file, error: downloadError } = await admin.storage
        .from(bucket)
        .download(photo.path);
      if (downloadError || !file) {
        throw new Error(`Could not read uploaded photo ${photo.photoKey}.`);
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      const photoHash = await sha256(bytes);
      const current = (existingRows ?? []).find((row) =>
        row.photo_key === photo.photoKey
      );
      const existingProfile =
        current?.photo_path === photo.path && current.photo_sha256 === photoHash
          ? current.visual_profile as VisualProfile | null
          : null;
      let profile: VisualProfile;
      if (existingProfile && (existingProfile.source !== "report" || reportStatus === "reunited")) {
        profile = existingProfile;
      } else if (reportStatus === "reunited") {
        profile = profileFromReport({ title, category, colorName, brand, description });
      } else {
        try {
          profile = await describePhoto(bytes, file.type || "image/jpeg");
        } catch (error) {
          // Report browsing and contextual retrieval still work if the image provider is busy.
          console.warn("Using report details for photo indexing.", error instanceof Error ? error.message : "");
          profile = profileFromReport({ title, category, colorName, brand, description });
        }
      }

      const { error: upsertError } = await admin
        .from("report_photo_index")
        .upsert({
          owner_id: userId,
          report_id: reportId,
          photo_key: photo.photoKey,
          photo_sha256: photoHash,
          photo_path: photo.path,
          report_type: reportType,
          report_status: reportStatus,
          flagged: report.flagged === true,
          title,
          category,
          color_name: colorName,
          brand,
          description,
          building_id: buildingId,
          location: `SRID=4326;POINT(${lng} ${lat})`,
          occurred_at: validTimestamp(report.occurredAt),
          report_payload: reportPayload,
          visual_profile: profile,
          search_text: profileSearchText(profile),
          indexed_at: new Date().toISOString(),
        }, { onConflict: "owner_id,report_id,photo_key" });
      if (upsertError) {
        throw new Error(`Could not save photo index ${photo.photoKey}.`);
      }
    }

    const removed = (existingRows ?? []).filter((row) =>
      !uniqueKeys.has(row.photo_key)
    );
    for (const stale of removed) {
      const { error: deleteError } = await admin
        .from("report_photo_index")
        .delete()
        .eq("owner_id", userId)
        .eq("report_id", reportId)
        .eq("photo_key", stale.photo_key);
      if (deleteError) throw new Error("Could not remove stale photo index.");
      const { error: storageError } = await admin.storage.from(bucket).remove([
        stale.photo_path,
      ]);
      if (storageError) throw new Error("Could not remove stale report photo.");
    }

    if (reportStatus === "open" && report.flagged !== true) {
      const { error: listingError } = await admin
        .from("public_report_listings")
        .upsert({
          owner_id: userId,
          report_id: reportId,
          public_id: `cloud-${userId}-${reportId}`,
          report_type: reportType,
          report_status: reportStatus,
          flagged: false,
          report_payload: publicReportPayload,
          updated_at: new Date().toISOString(),
        }, { onConflict: "owner_id,report_id" });
      if (listingError) throw new Error("Could not publish the report listing.");
    } else {
      const { error: listingError } = await admin
        .from("public_report_listings")
        .delete()
        .eq("owner_id", userId)
        .eq("report_id", reportId);
      if (listingError) throw new Error("Could not remove the public listing.");
    }

    return jsonResponse(200, {
      indexedPhotos: photoEntries.length,
      indexedAt: new Date().toISOString(),
    });
  } catch (error) {
    if (isUnauthorizedError(error)) {
      return jsonResponse(401, { error: error.message });
    }
    if (error instanceof HttpError) {
      return jsonResponse(error.statusCode, { error: error.message });
    }
    return jsonResponse(500, {
      error: error instanceof Error ? error.message : "Report indexing failed.",
    });
  }
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function optionalString(value: unknown, maxLength: number): string {
  if (typeof value !== "string") return "";
  const result = value.trim();
  if (result.length > maxLength) {
    throw new HttpError(400, "A report field exceeds its maximum length.");
  }
  return result;
}

function enumValue<T extends string>(
  value: unknown,
  options: readonly T[],
  name: string,
): T {
  if (typeof value === "string" && options.includes(value as T)) {
    return value as T;
  }
  throw new HttpError(400, `${name} is invalid.`);
}

function validTimestamp(value: unknown): string {
  if (typeof value !== "string" || Number.isNaN(Date.parse(value))) {
    throw new HttpError(400, "report.occurredAt is invalid.");
  }
  return new Date(value).toISOString();
}

function toPublicReportPayload(
  report: Record<string, unknown>,
  normalized: {
    ownerId: string;
    reportId: string;
    reportType: "lost" | "found";
    reportStatus: "open" | "reunited";
    title: string;
    category: string;
    colorName: string;
    brand: string;
    description: string;
    buildingId: string;
    lat: number;
    lng: number;
  },
): Record<string, unknown> {
  return {
    id: `cloud-${normalized.ownerId}-${normalized.reportId}`,
    caseCode: optionalString(report.caseCode, 40),
    type: normalized.reportType,
    status: normalized.reportStatus,
    title: normalized.title,
    category: normalized.category,
    colorName: normalized.colorName,
    colorValue: Number.isInteger(report.colorValue) ? report.colorValue : 0xFF1E3A5F,
    brand: normalized.brand,
    description: normalized.description,
    photos: [],
    visualTags: stringArray(report.visualTags),
    buildingId: normalized.buildingId,
    locationNote: optionalString(report.locationNote, 300),
    x: finiteNumber(report.x, 175),
    y: finiteNumber(report.y, 120),
    lat: normalized.lat,
    lng: normalized.lng,
    occurredAt: validTimestamp(report.occurredAt),
    createdAt: validTimestamp(report.createdAt),
    routeZoneIds: stringArray(report.routeZoneIds),
    reporterName: "Campus User",
    reporterId: "CLOUD",
    isMine: false,
    verificationQuestion:
      normalized.reportType === "found"
        ? readRequiredString(
            report.verificationQuestion,
            "report.verificationQuestion",
            500,
          )
        : optionalString(report.verificationQuestion, 500),
    custodyStatus:
      report.custodyStatus === "with_finder" ||
      report.custodyStatus === "handed_to_desk"
        ? report.custodyStatus
        : undefined,
    custodyLocation: optionalString(report.custodyLocation, 120) || undefined,
    contactPreference:
      report.contactPreference === "in_app_chat" ||
      report.contactPreference === "public_meetup" ||
      report.contactPreference === "desk_dropoff"
        ? report.contactPreference
        : undefined,
    rewardOffered: report.rewardOffered === true,
    rewardLabel: optionalString(report.rewardLabel, 60) || undefined,
    privateProofNote: optionalString(report.privateProofNote, 500) || undefined,
    verifiedByCurrentUser: false,
    claimStatus: "none",
    messages: [],
    flagged: report.flagged === true,
  };
}

function finiteNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string").slice(0, 30)
    : [];
}

function profileFromReport(details: {
  title: string;
  category: string;
  colorName: string;
  brand: string;
  description: string;
}): VisualProfile {
  return {
    source: "report",
    category: details.category,
    product_type: details.title,
    color: details.colorName,
    brand: details.brand,
    summary: details.description.slice(0, 500),
    model: "",
    material: "",
    shape: "",
    distinctive_marks: [],
    visible_text: [],
    tags: [],
  };
}

function profileSearchText(profile: VisualProfile): string {
  return [
    profile.summary,
    profile.product_type,
    profile.brand,
    profile.model,
    profile.color,
    profile.material,
    profile.shape,
    ...profile.distinctive_marks,
    ...profile.visible_text,
    ...profile.tags,
  ]
    .filter((value) => value && value.toLowerCase() !== "unknown")
    .join(" ")
    .toLowerCase();
}
