import { geoDistanceMeters } from "@/lib/geo";
import type {
  ItemPhoto,
  ItemReport,
  MatchCandidate,
  MatchScoreBreakdown,
  VisitedRouteStop,
} from "@/types/refind";

export interface MatchQueryInput {
  reportId?: string;
  targetType?: "lost" | "found" | "all";
  category?: string;
  colorName?: string;
  brand?: string;
  keywords?: string;
  lat: number;
  lng: number;
  occurredAt?: string;
  visitedStops?: VisitedRouteStop[];
}

function tokenize(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2),
  );
}

export function rankCandidates(
  query: MatchQueryInput,
  allReports: ItemReport[],
  visualScores?: ReadonlyMap<string, number>,
): MatchCandidate[] {
  const queryTime = query.occurredAt
    ? Date.parse(query.occurredAt)
    : visualScores
      ? Number.NaN
      : Date.now();
  const queryTokens = tokenize(
    `${query.brand ?? ""} ${query.keywords ?? ""}`,
  );
  const stops = query.visitedStops ?? [];

  const eligible = allReports.filter((r) => {
    if (r.status !== "open" || r.flagged) return false;
    if (query.reportId && r.id === query.reportId) return false;
    if (query.targetType && query.targetType !== "all") {
      return r.type === query.targetType;
    }
    return true;
  });

  const preliminary = eligible.map((report) => {
    const categoryPoints =
      query.category && report.category === query.category ? 30 : 0;
    const colorPoints =
      query.colorName &&
      report.colorName.toLowerCase() === query.colorName.toLowerCase()
        ? 18
        : 0;

    const candTokens = tokenize(
      `${report.title} ${report.brand} ${report.description} ${report.visualTags.join(" ")}`,
    );
    let overlap = 0;
    for (const tok of queryTokens) {
      if (candTokens.has(tok)) overlap++;
    }
    const brandKeywordPoints = Math.min(18, overlap * 6);

    const directDistance = geoDistanceMeters(
      query.lat,
      query.lng,
      report.lat,
      report.lng,
    );

    let bestRouteDist: number | null = null;
    let bestStopLabel: string | null = null;
    for (const stop of stops) {
      const d = geoDistanceMeters(stop.lat, stop.lng, report.lat, report.lng);
      if (bestRouteDist === null || d < bestRouteDist) {
        bestRouteDist = d;
        bestStopLabel = stop.label;
      }
    }

    const effectiveDistance =
      bestRouteDist !== null
        ? Math.min(directDistance, bestRouteDist)
        : directDistance;

    let proximityPoints = 0;
    if (effectiveDistance <= 250) proximityPoints = 22;
    else if (effectiveDistance <= 800) proximityPoints = 18;
    else if (effectiveDistance <= 2000) proximityPoints = 13;
    else if (effectiveDistance <= 5000) proximityPoints = 8;
    else if (effectiveDistance <= 12000) proximityPoints = 4;

    const candTime = Date.parse(report.occurredAt);
    const timeDeltaHours = Number.isNaN(candTime)
      ? visualScores ? Infinity : 24
      : Math.abs(queryTime - candTime) / 3600000;

    let timePoints = 0;
    if (timeDeltaHours <= 3) timePoints = 12;
    else if (timeDeltaHours <= 12) timePoints = 9;
    else if (timeDeltaHours <= 48) timePoints = 6;
    else if (timeDeltaHours <= 168) timePoints = 3;

    const baselineScore = Math.min(
      100,
      categoryPoints + colorPoints + brandKeywordPoints,
    );
    const contextScore = Math.min(
      100,
      proximityPoints +
        timePoints +
        (bestRouteDist !== null && bestRouteDist < directDistance ? 8 : 0),
    );
    const detailsScore = Math.min(100, baselineScore + proximityPoints + timePoints);
    const confidence = visualScores?.get(report.id);
    const visualScore = confidence != null && Number.isFinite(confidence)
      ? Math.max(0, Math.min(100, confidence))
      : null;
    const combinedScore = visualScore === null
      ? detailsScore
      : 0.75 * visualScore + 0.25 * detailsScore;

    const parts: string[] = [];
    if (categoryPoints > 0) parts.push("matching category");
    if (colorPoints > 0) parts.push("matching color");
    if (bestRouteDist !== null && bestRouteDist <= 600 && bestStopLabel) {
      parts.push(`near route stop "${bestStopLabel}"`);
    } else if (directDistance <= 1000) {
      parts.push("close to search area");
    }

    const breakdown: MatchScoreBreakdown = {
      combinedScore,
      contextScore,
      visualScore,
      categoryPoints,
      colorPoints,
      brandKeywordPoints,
      proximityPoints,
      timePoints,
      distanceMeters: directDistance,
      routeDistanceMeters: bestRouteDist,
      matchedRouteStopLabel: bestStopLabel,
      timeDeltaHours,
      baselineRank: 0,
      combinedRank: 0,
      summary:
        parts.length > 0
          ? `Matched on ${parts.join(", ")}`
          : "Ranked by category, area, and timing",
    };

    return {
      report,
      baselineScore,
      breakdown,
    };
  });

  const byBaseline = [...preliminary].sort(
    (a, b) => b.baselineScore - a.baselineScore,
  );
  const baselineRankMap = new Map<string, number>();
  byBaseline.forEach((item, idx) =>
    baselineRankMap.set(item.report.id, idx + 1),
  );

  const byCombined = [...preliminary].sort(
    (a, b) => b.breakdown.combinedScore - a.breakdown.combinedScore,
  );

  return byCombined.map((item, idx) => ({
    report: item.report,
    breakdown: {
      ...item.breakdown,
      baselineRank: baselineRankMap.get(item.report.id) ?? idx + 1,
      combinedRank: idx + 1,
    },
  }));
}

export function getPhotoSrc(photo?: ItemPhoto | null): string | null {
  if (!photo) return null;
  if (photo.previewDataUrl) return photo.previewDataUrl;
  if (photo.thumbnailUrl) return photo.thumbnailUrl;
  if (photo.remoteUrl) return photo.remoteUrl;
  if (photo.bytesBase64) return `data:image/jpeg;base64,${photo.bytesBase64}`;
  return null;
}

export function getFullPhotoSrc(photo?: ItemPhoto | null): string | null {
  if (!photo) return null;
  if (photo.previewDataUrl) return photo.previewDataUrl;
  if (photo.remoteUrl) return photo.remoteUrl;
  if (photo.thumbnailUrl) return photo.thumbnailUrl;
  if (photo.bytesBase64) return `data:image/jpeg;base64,${photo.bytesBase64}`;
  return null;
}

export interface PendingMatchPhotoPayload {
  dataUrl: string;
  name?: string;
  format?: string;
  sizeBytes?: number;
}

export function serializePendingMatchPhoto(
  payload: PendingMatchPhotoPayload,
): string {
  return JSON.stringify(payload);
}

export function parsePendingMatchPhoto(
  raw: string | null,
): PendingMatchPhotoPayload | null {
  if (!raw) return null;
  if (raw.startsWith("data:")) {
    return { dataUrl: raw };
  }
  try {
    const parsed = JSON.parse(raw) as Partial<PendingMatchPhotoPayload>;
    if (typeof parsed.dataUrl === "string" && parsed.dataUrl.startsWith("data:")) {
      return {
        dataUrl: parsed.dataUrl,
        name: typeof parsed.name === "string" ? parsed.name : undefined,
        format: typeof parsed.format === "string" ? parsed.format : undefined,
        sizeBytes:
          typeof parsed.sizeBytes === "number" ? parsed.sizeBytes : undefined,
      };
    }
  } catch {
    return null;
  }
  return null;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("Could not encode compressed image."));
    reader.readAsDataURL(blob);
  });
}

export async function compressImageFile(
  file: File,
  maxDimension = 1280,
  quality = 0.84,
): Promise<{ blob: Blob; dataUrl: string }> {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas context unavailable.");

  let drawn = false;
  if (typeof createImageBitmap === "function") {
    let bitmap: ImageBitmap | null = null;
    try {
      bitmap = await createImageBitmap(file);
      const scale = Math.min(
        1,
        maxDimension / Math.max(bitmap.width, bitmap.height),
      );
      const width = Math.max(1, Math.round(bitmap.width * scale));
      const height = Math.max(1, Math.round(bitmap.height * scale));
      canvas.width = width;
      canvas.height = height;
      ctx.drawImage(bitmap, 0, 0, width, height);
      drawn = true;
    } catch {
      drawn = false;
    } finally {
      bitmap?.close();
    }
  }

  if (!drawn) {
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await loadHtmlImage(objectUrl);
      const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
      const width = Math.max(1, Math.round(img.width * scale));
      const height = Math.max(1, Math.round(img.height * scale));
      canvas.width = width;
      canvas.height = height;
      ctx.drawImage(img, 0, 0, width, height);
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Image compression failed."))),
      "image/jpeg",
      quality,
    );
  });
  const dataUrl = await blobToDataUrl(blob);
  return { blob, dataUrl };
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () =>
      reject(new Error(`Could not load image: ${src.slice(0, 64)}`));
    img.src = src;
  });
}

function drawContainImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
) {
  ctx.fillStyle = "#181C24";
  ctx.fillRect(dx, dy, dw, dh);
  const scale = Math.min(dw / img.width, dh / img.height);
  const rw = img.width * scale;
  const rh = img.height * scale;
  const rx = dx + (dw - rw) / 2;
  const ry = dy + (dh - rh) / 2;
  ctx.drawImage(img, 0, 0, img.width, img.height, rx, ry, rw, rh);
}

/**
 * Converts an image URL or data URL into a resized uncropped JPEG base64 payload
 * so AI vision inspects the entire product without cropping edges.
 */
export async function imageSrcToBase64(
  src: string,
  maxDimension = 768,
  quality = 0.82,
): Promise<{ base64: string; mimeType: "image/jpeg" }> {
  const img = await loadHtmlImage(src);
  const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas context unavailable.");
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  const dataUrl = canvas.toDataURL("image/jpeg", quality);
  return {
    base64: dataUrl.split(",")[1] ?? "",
    mimeType: "image/jpeg",
  };
}

/**
 * Stitches two item photos side-by-side (`LEFT: QUERY ITEM` | `RIGHT: CANDIDATE ITEM`)
 * using letterboxed containment so the entire product stays visible.
 */
export async function stitchComparisonPairBase64(
  leftSrc: string,
  rightSrc: string,
): Promise<string> {
  const [leftImg, rightImg] = await Promise.all([
    loadHtmlImage(leftSrc),
    loadHtmlImage(rightSrc),
  ]);

  const canvasW = 780;
  const headerH = 32;
  const bodyH = 388;
  const panelW = 384;
  const dividerW = 12;

  const canvas = document.createElement("canvas");
  canvas.width = canvasW;
  canvas.height = headerH + bodyH;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas context unavailable.");

  ctx.fillStyle = "#14181F";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = "#E5E7EB";
  ctx.font = "bold 12px system-ui, sans-serif";
  ctx.fillText("LEFT: QUERY ITEM", 12, 20);
  ctx.fillText("RIGHT: CANDIDATE ITEM", panelW + dividerW + 12, 20);

  drawContainImage(ctx, leftImg, 0, headerH, panelW, bodyH);
  drawContainImage(ctx, rightImg, panelW + dividerW, headerH, panelW, bodyH);

  ctx.fillStyle = "#0B0F17";
  ctx.fillRect(panelW, headerH, dividerW, bodyH);

  const dataUrl = canvas.toDataURL("image/jpeg", 0.84);
  return dataUrl.split(",")[1] ?? "";
}
