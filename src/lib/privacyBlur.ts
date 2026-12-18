import jsQR from "jsqr";
import { detectUserInChina } from "@/lib/geo";
import { getSupabaseClient } from "@/lib/supabase";

export interface RedactionRegion {
  id: string;
  label: string;
  category: string;
  ymin: number;
  xmin: number;
  ymax: number;
  xmax: number;
  source: "ai" | "detector" | "manual";
  enabled: boolean;
}

export interface ProtectedRegion {
  kind: "profile_photo" | "holder_name" | "issuer_header" | "logo";
  label: string;
  ymin: number;
  xmin: number;
  ymax: number;
  xmax: number;
}

export interface DocumentPrivacyScan {
  isIdentityDocument: boolean;
  documentType: string;
  protectedRegions?: ProtectedRegion[];
  keptVisible: string[];
  summary: string;
  regions: RedactionRegion[];
  model?: string;
}

export const PRIVACY_BLUR_CATEGORIES = new Set<string>([
  "documents",
  "keysAndIds",
]);

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () =>
      reject(new Error("Could not load image for privacy blur."));
    img.src = src;
  });
}

function splitDataUrl(dataUrl: string): {
  base64: string;
  mimeType: "image/jpeg" | "image/png" | "image/webp";
} {
  const match = /^data:(image\/(?:jpeg|jpg|png|webp));base64,(.+)$/i.exec(
    dataUrl.trim(),
  );
  if (!match) {
    return {
      base64: dataUrl.split(",")[1] ?? "",
      mimeType: "image/jpeg",
    };
  }
  const rawMime = match[1].toLowerCase();
  const mimeType =
    rawMime === "image/png"
      ? "image/png"
      : rawMime === "image/webp"
        ? "image/webp"
        : "image/jpeg";
  return { base64: match[2], mimeType };
}

function boxArea(b: {
  ymin: number;
  xmin: number;
  ymax: number;
  xmax: number;
}): number {
  return Math.max(0, b.ymax - b.ymin) * Math.max(0, b.xmax - b.xmin);
}

function overlapArea(
  a: { ymin: number; xmin: number; ymax: number; xmax: number },
  b: { ymin: number; xmin: number; ymax: number; xmax: number },
): number {
  const xOverlap = Math.max(
    0,
    Math.min(a.xmax, b.xmax) - Math.max(a.xmin, b.xmin),
  );
  const yOverlap = Math.max(
    0,
    Math.min(a.ymax, b.ymax) - Math.max(a.ymin, b.ymin),
  );
  return xOverlap * yOverlap;
}

function cropAwayFromProtected(
  region: RedactionRegion,
  prot: ProtectedRegion,
  margin: number,
): RedactionRegion | null {
  if (overlapArea(region, prot) <= 0) return region;
  const origArea = Math.max(1, boxArea(region));
  const candidates: RedactionRegion[] = [
    { ...region, xmax: Math.min(region.xmax, prot.xmin - margin) },
    { ...region, xmin: Math.max(region.xmin, prot.xmax + margin) },
    { ...region, ymax: Math.min(region.ymax, prot.ymin - margin) },
    { ...region, ymin: Math.max(region.ymin, prot.ymax + margin) },
  ].filter((c) => c.xmax - c.xmin >= 24 && c.ymax - c.ymin >= 14);

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => boxArea(b) - boxArea(a));
  const best = candidates[0];
  if (boxArea(best) < origArea * 0.25) return null;
  return best;
}

function sanitizeAiRegionsAgainstProtected(
  regions: RedactionRegion[],
  protectedRegions: ProtectedRegion[],
): RedactionRegion[] {
  const out: RedactionRegion[] = [];
  for (const raw of regions) {
    if (raw.source !== "ai") {
      out.push(raw);
      continue;
    }
    let current: RedactionRegion | null = { ...raw };
    for (const prot of protectedRegions) {
      if (!current) break;
      if (prot.kind === "profile_photo") {
        current = cropAwayFromProtected(current, prot, 6);
      } else if (
        prot.kind === "holder_name" &&
        current.category !== "code_mrz" &&
        current.category !== "contact_address"
      ) {
        current = cropAwayFromProtected(current, prot, 3);
      }
    }
    if (current && current.xmax - current.xmin >= 16 && current.ymax - current.ymin >= 10) {
      out.push(current);
    }
  }
  return out;
}

type NativeBarcodeDetector = {
  detect: (
    image: CanvasImageSource,
  ) => Promise<
    Array<{
      format?: string;
      boundingBox?: { x: number; y: number; width: number; height: number };
    }>
  >;
};

type NativeBarcodeDetectorCtor = new (options?: {
  formats?: string[];
}) => NativeBarcodeDetector;

function formatCodeLabel(rawFormat?: string): string {
  const fmt = (rawFormat ?? "").toLowerCase();
  if (fmt.includes("qr")) return "QR Code";
  if (fmt.includes("pdf417")) return "PDF417 Barcode";
  if (fmt.includes("aztec")) return "Aztec Code";
  if (fmt.includes("data_matrix")) return "DataMatrix Code";
  return "Barcode";
}

function pushUniqueDetectorRegion(
  target: RedactionRegion[],
  candidate: RedactionRegion,
) {
  const candArea = Math.max(1, boxArea(candidate));
  for (let i = 0; i < target.length; i++) {
    const existing = target[i];
    const ov = overlapArea(existing, candidate);
    const minArea = Math.max(1, Math.min(boxArea(existing), candArea));
    if (ov / minArea >= 0.45) {
      // Keep the union so the full code quiet zone stays covered
      target[i] = {
        ...existing,
        ymin: Math.min(existing.ymin, candidate.ymin),
        xmin: Math.min(existing.xmin, candidate.xmin),
        ymax: Math.max(existing.ymax, candidate.ymax),
        xmax: Math.max(existing.xmax, candidate.xmax),
      };
      return;
    }
  }
  target.push(candidate);
}

/**
 * Deterministic pixel-accurate QR & barcode detection in the browser.
 * Guarantees QR codes and barcodes are blurred cleanly at exact coordinates
 * even if the vision AI shifts or misses them.
 */
async function detectCodesInImage(
  img: HTMLImageElement,
): Promise<RedactionRegion[]> {
  const width = Math.max(1, img.naturalWidth || img.width);
  const height = Math.max(1, img.naturalHeight || img.height);
  const detected: RedactionRegion[] = [];

  const toNorm = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    padNorm: number,
  ) => ({
    xmin: Math.max(0, Math.min(1000, Math.floor((x1 / width) * 1000 - padNorm))),
    ymin: Math.max(0, Math.min(1000, Math.floor((y1 / height) * 1000 - padNorm))),
    xmax: Math.max(0, Math.min(1000, Math.ceil((x2 / width) * 1000 + padNorm))),
    ymax: Math.max(0, Math.min(1000, Math.ceil((y2 / height) * 1000 + padNorm))),
  });

  // 1) Native BarcodeDetector (Chromium / Android — handles 1D barcodes, PDF417, QR)
  const BarcodeCtor = (
    window as unknown as { BarcodeDetector?: NativeBarcodeDetectorCtor }
  ).BarcodeDetector;
  if (typeof BarcodeCtor === "function") {
    try {
      const detector = new BarcodeCtor({
        formats: [
          "qr_code",
          "pdf417",
          "aztec",
          "data_matrix",
          "code_128",
          "code_39",
          "code_93",
          "ean_13",
          "ean_8",
          "upc_a",
          "upc_e",
          "itf",
          "codabar",
        ],
      });
      const hits = await detector.detect(img);
      hits.forEach((hit, idx) => {
        const bb = hit.boundingBox;
        if (!bb || bb.width < 8 || bb.height < 8) return;
        const norm = toNorm(
          bb.x,
          bb.y,
          bb.x + bb.width,
          bb.y + bb.height,
          14,
        );
        if (norm.ymax > norm.ymin && norm.xmax > norm.xmin) {
          pushUniqueDetectorRegion(detected, {
            id: `det-native-${Date.now()}-${idx}`,
            label: formatCodeLabel(hit.format),
            category: "code_mrz",
            ...norm,
            source: "detector",
            enabled: true,
          });
        }
      });
    } catch {
      // Ignore unsupported formats/errors and continue with jsQR
    }
  }

  // 2) Pure-JS jsQR pass (all browsers — multi-pass for multiple QR codes)
  const maxDim = Math.max(width, height);
  const scale = maxDim > 1100 ? 1100 / maxDim : 1;
  const cw = Math.max(1, Math.round(width * scale));
  const ch = Math.max(1, Math.round(height * scale));
  const scratch = document.createElement("canvas");
  scratch.width = cw;
  scratch.height = ch;
  const sctx = scratch.getContext("2d", { willReadFrequently: true });
  if (sctx) {
    sctx.drawImage(img, 0, 0, cw, ch);
    for (let pass = 0; pass < 4; pass++) {
      try {
        const imageData = sctx.getImageData(0, 0, cw, ch);
        const qr = jsQR(imageData.data, cw, ch, {
          inversionAttempts: "attemptBoth",
        });
        if (!qr) break;
        const loc = qr.location;
        const xs = [
          loc.topLeftCorner.x,
          loc.topRightCorner.x,
          loc.bottomRightCorner.x,
          loc.bottomLeftCorner.x,
        ];
        const ys = [
          loc.topLeftCorner.y,
          loc.topRightCorner.y,
          loc.bottomRightCorner.y,
          loc.bottomLeftCorner.y,
        ];
        const minX = Math.max(0, Math.min(...xs));
        const maxX = Math.min(cw, Math.max(...xs));
        const minY = Math.max(0, Math.min(...ys));
        const maxY = Math.min(ch, Math.max(...ys));
        if (maxX - minX < 10 || maxY - minY < 10) break;

        const norm = toNorm(
          minX / scale,
          minY / scale,
          maxX / scale,
          maxY / scale,
          16,
        );
        pushUniqueDetectorRegion(detected, {
          id: `det-qr-${Date.now()}-${pass}`,
          label: "QR Code",
          category: "code_mrz",
          ...norm,
          source: "detector",
          enabled: true,
        });

        // Mask out found QR on scratch canvas to search for any additional QR codes
        sctx.fillStyle = "#ffffff";
        sctx.fillRect(
          Math.max(0, minX - 4),
          Math.max(0, minY - 4),
          Math.min(cw, maxX - minX + 8),
          Math.min(ch, maxY - minY + 8),
        );
      } catch {
        break;
      }
    }
  }

  return detected;
}

function mergeAiAndDetectedRegions(
  aiRegions: RedactionRegion[],
  detectedCodes: RedactionRegion[],
): RedactionRegion[] {
  const hasDetectedQr = detectedCodes.some((d) =>
    /\bqr\b/i.test(d.label),
  );
  const filteredAi = aiRegions.filter((ai) => {
    const isAiQr = /\bqr\b|2d\s*code|matrix/i.test(ai.label);
    // When pixel-exact jsQR / BarcodeDetector found the QR code(s), trust those
    // exact coordinates instead of potentially shifted AI QR estimates.
    if (isAiQr && hasDetectedQr) return false;
    // Also drop any AI box heavily overlapped by an exact detector box
    for (const det of detectedCodes) {
      const ov = overlapArea(ai, det);
      if (ov / Math.max(1, boxArea(ai)) >= 0.45) return false;
    }
    return true;
  });

  return [...detectedCodes, ...filteredAi];
}

export async function scanDocumentPrivacy(
  dataUrl: string,
): Promise<DocumentPrivacyScan> {
  const { base64, mimeType } = splitDataUrl(dataUrl);
  if (!base64) {
    throw new Error("Photo data is missing.");
  }

  const img = await loadImage(dataUrl);
  const imageWidth = Math.max(1, img.naturalWidth || img.width);
  const imageHeight = Math.max(1, img.naturalHeight || img.height);

  // Run deterministic pixel-accurate QR/barcode detection in parallel with AI analysis
  const inChina = await detectUserInChina().catch(() => false);
  const [detectedCodes, aiResult] = await Promise.all([
    detectCodesInImage(img).catch(() => [] as RedactionRegion[]),
    fetch("/api/vision/redact-document", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        imageBase64: base64,
        mimeType,
        imageWidth,
        imageHeight,
        preferBigModel: inChina,
        region: inChina ? "CN" : "GLOBAL",
      }),
    })
      .then(async (res) => {
        const payload = (await res.json()) as Record<string, unknown>;
        return { ok: res.ok, status: res.status, payload };
      })
      .catch((err) => ({
        ok: false,
        status: 0,
        payload: {
          error:
            err instanceof Error ? err.message : "Network error during AI scan.",
        } as Record<string, unknown>,
      })),
  ]);

  if (!aiResult.ok) {
    // Still protect exact detected QR/barcodes even if AI service is unavailable
    if (detectedCodes.length > 0) {
      return {
        isIdentityDocument: true,
        documentType: "ID Card / Document",
        protectedRegions: [],
        keptVisible: ["Profile Photo", "Cardholder Name"],
        summary: `Automatically blurred ${detectedCodes.length} detected code${detectedCodes.length === 1 ? "" : "s"}. Tap "Adjust Blur" to hide any extra numbers manually.`,
        regions: detectedCodes,
        model: "local-code-detector",
      };
    }
    throw new Error(
      typeof aiResult.payload.error === "string"
        ? aiResult.payload.error
        : `Privacy scan failed (${aiResult.status}).`,
    );
  }

  const payload = aiResult.payload;
  const rawProtected = Array.isArray(payload.protected_regions)
    ? payload.protected_regions
    : [];
  const protectedRegions: ProtectedRegion[] = rawProtected
    .filter(
      (p): p is Record<string, unknown> => typeof p === "object" && p !== null,
    )
    .map((p) => {
      const kind: ProtectedRegion["kind"] =
        p.kind === "holder_name" ||
        p.kind === "issuer_header" ||
        p.kind === "logo"
          ? p.kind
          : "profile_photo";
      return {
        kind,
        label:
          typeof p.label === "string" && p.label.trim()
            ? p.label.trim()
            : kind === "profile_photo"
              ? "Profile Photo"
              : "Cardholder Name",
        ymin: Math.max(0, Math.min(1000, Math.round(Number(p.ymin ?? 0)))),
        xmin: Math.max(0, Math.min(1000, Math.round(Number(p.xmin ?? 0)))),
        ymax: Math.max(0, Math.min(1000, Math.round(Number(p.ymax ?? 0)))),
        xmax: Math.max(0, Math.min(1000, Math.round(Number(p.xmax ?? 0)))),
      };
    })
    .filter((p) => p.ymax > p.ymin && p.xmax > p.xmin);

  const rawRegions = Array.isArray(payload.sensitive_regions)
    ? payload.sensitive_regions
    : [];

  const parsedAiRegions: RedactionRegion[] = rawRegions
    .filter(
      (r): r is Record<string, unknown> => typeof r === "object" && r !== null,
    )
    .map((r, idx) => ({
      id: `ai-${Date.now()}-${idx}`,
      label:
        typeof r.label === "string" && r.label.trim()
          ? r.label.trim()
          : "Sensitive info",
      category:
        typeof r.category === "string" && r.category.trim()
          ? r.category.trim()
          : "other",
      ymin: Math.max(0, Math.min(1000, Math.round(Number(r.ymin ?? 0)))),
      xmin: Math.max(0, Math.min(1000, Math.round(Number(r.xmin ?? 0)))),
      ymax: Math.max(0, Math.min(1000, Math.round(Number(r.ymax ?? 0)))),
      xmax: Math.max(0, Math.min(1000, Math.round(Number(r.xmax ?? 0)))),
      source: "ai" as const,
      enabled: true,
    }))
    .filter((r) => r.ymax > r.ymin && r.xmax > r.xmin);

  const safeAiRegions = sanitizeAiRegionsAgainstProtected(
    parsedAiRegions,
    protectedRegions,
  );
  const mergedRegions = mergeAiAndDetectedRegions(safeAiRegions, detectedCodes);

  const isIdentityDocument =
    payload.is_identity_document === true || detectedCodes.length > 0;
  const keptVisible = Array.isArray(payload.kept_visible)
    ? payload.kept_visible.map(String).filter(Boolean)
    : protectedRegions.map((p) => p.label);

  return {
    isIdentityDocument,
    documentType:
      typeof payload.document_type === "string"
        ? payload.document_type
        : detectedCodes.length > 0
          ? "ID Card / Document"
          : "Document",
    protectedRegions,
    keptVisible,
    summary:
      mergedRegions.length > 0
        ? `Blurred ${mergedRegions.length} sensitive field${mergedRegions.length === 1 ? "" : "s"} while keeping face photo and name clear.`
        : typeof payload.summary === "string"
          ? payload.summary
          : "No sensitive document fields detected.",
    regions: mergedRegions,
    model: typeof payload.model === "string" ? payload.model : undefined,
  };
}

/**
 * Renders irreversible mosaic + frosted blur over every enabled sensitive box
 * while preserving the rest of the image (face photo, cardholder name, header) intact.
 */
export async function applyRedactionBlur(
  originalDataUrl: string,
  regions: RedactionRegion[],
  quality = 0.86,
): Promise<{ blob: Blob; dataUrl: string }> {
  const img = await loadImage(originalDataUrl);
  const width = Math.max(1, img.naturalWidth || img.width);
  const height = Math.max(1, img.naturalHeight || img.height);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas context unavailable.");

  ctx.drawImage(img, 0, 0, width, height);

  const activeRegions = regions.filter(
    (r) => r.enabled && r.ymax > r.ymin && r.xmax > r.xmin,
  );

  if (activeRegions.length > 0) {
    const mosaicCanvas = document.createElement("canvas");
    const mosaicCtx = mosaicCanvas.getContext("2d");
    const blurRadius = Math.max(10, Math.round(Math.max(width, height) * 0.018));

    for (const box of activeRegions) {
      const padX = box.source === "ai" ? 4 : box.source === "detector" ? 4 : 0;
      const padY = box.source === "ai" ? 4 : box.source === "detector" ? 4 : 0;

      const x1 = Math.max(0, Math.floor(((box.xmin - padX) / 1000) * width));
      const y1 = Math.max(0, Math.floor(((box.ymin - padY) / 1000) * height));
      const x2 = Math.min(width, Math.ceil(((box.xmax + padX) / 1000) * width));
      const y2 = Math.min(
        height,
        Math.ceil(((box.ymax + padY) / 1000) * height),
      );
      const rw = Math.max(2, x2 - x1);
      const rh = Math.max(2, y2 - y1);
      const radius = Math.min(8, rw * 0.25, rh * 0.25);

      ctx.save();
      ctx.beginPath();
      ctx.roundRect(x1, y1, rw, rh, radius);
      ctx.clip();

      // Pass 1: Heavy pixelation downscale -> upscale (makes QR/barcodes/text permanently unscannable)
      if (mosaicCtx) {
        const isCode = box.category === "code_mrz" || box.source === "detector";
        const mw = isCode
          ? Math.max(2, Math.min(8, Math.round(rw / 24)))
          : Math.max(2, Math.min(16, Math.round(rw / 13)));
        const mh = isCode
          ? Math.max(2, Math.min(8, Math.round(rh / 24)))
          : Math.max(2, Math.min(10, Math.round(rh / 10)));
        mosaicCanvas.width = mw;
        mosaicCanvas.height = mh;
        mosaicCtx.imageSmoothingEnabled = true;
        mosaicCtx.clearRect(0, 0, mw, mh);
        mosaicCtx.drawImage(img, x1, y1, rw, rh, 0, 0, mw, mh);

        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(mosaicCanvas, 0, 0, mw, mh, x1, y1, rw, rh);
        ctx.imageSmoothingEnabled = true;
      }

      // Pass 2: Frosted Gaussian blur smoothed over the mosaic blocks (where supported)
      if ("filter" in ctx) {
        ctx.filter = `blur(${blurRadius}px)`;
        ctx.drawImage(canvas, x1, y1, rw, rh, x1, y1, rw, rh);
        ctx.filter = "none";
      }

      // Pass 3: Subtle privacy frost tint for visual clarity
      ctx.fillStyle = "rgba(18, 22, 22, 0.14)";
      ctx.fillRect(x1, y1, rw, rh);
      ctx.restore();
    }
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) =>
        b ? resolve(b) : reject(new Error("Could not render blurred photo.")),
      "image/jpeg",
      quality,
    );
  });
  const dataUrl = canvas.toDataURL("image/jpeg", quality);
  return { blob, dataUrl };
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === "string"
        ? resolve(reader.result)
        : reject(new Error("Could not read blurred image."));
    reader.onerror = () => reject(new Error("Could not read blurred image."));
    reader.readAsDataURL(blob);
  });
}

export interface BackendRedactionResult {
  blob: Blob;
  dataUrl: string;
  scan: DocumentPrivacyScan;
  method: "ai_image_edit" | "precision_box_fallback" | "local_code_fallback";
  privateMatchRef?: string;
}

async function getPrivateDocsAuthHeaders(
  includeJson = false,
): Promise<Record<string, string>> {
  const headers: Record<string, string> = {};
  if (includeJson) {
    headers["Content-Type"] = "application/json";
  }
  try {
    const client = getSupabaseClient();
    const token = (await client?.auth.getSession())?.data.session?.access_token;
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  } catch {
    // No active Supabase session
  }
  return headers;
}

export async function stagePrivateMatchDoc(
  originalDataUrl: string,
): Promise<string | null> {
  const { base64, mimeType } = splitDataUrl(originalDataUrl);
  if (!base64) return null;
  try {
    const res = await fetch("/api/private-docs/stage", {
      method: "POST",
      headers: await getPrivateDocsAuthHeaders(true),
      body: JSON.stringify({ imageBase64: base64, mimeType }),
    });
    if (!res.ok) return null;
    const payload = (await res.json()) as { privateMatchRef?: unknown };
    return typeof payload.privateMatchRef === "string"
      ? payload.privateMatchRef
      : null;
  } catch {
    return null;
  }
}

export async function bindPrivateMatchDoc(params: {
  reportId: string;
  privateMatchRef?: string | null;
  originalDataUrl?: string | null;
}): Promise<boolean> {
  const cleanId = params.reportId.trim();
  if (!cleanId) return false;
  try {
    const payload: Record<string, string> = { reportId: cleanId };
    if (params.privateMatchRef) {
      payload.privateMatchRef = params.privateMatchRef;
    }
    if (params.originalDataUrl) {
      const { base64, mimeType } = splitDataUrl(params.originalDataUrl);
      if (base64) {
        payload.imageBase64 = base64;
        payload.mimeType = mimeType;
      }
    }
    if (!payload.privateMatchRef && !payload.imageBase64) return false;
    const res = await fetch("/api/private-docs/bind", {
      method: "POST",
      headers: await getPrivateDocsAuthHeaders(true),
      body: JSON.stringify(payload),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function deletePrivateMatchDoc(reportId: string): Promise<void> {
  const cleanId = reportId.trim();
  if (!cleanId) return;
  try {
    await fetch(`/api/private-docs/${encodeURIComponent(cleanId)}`, {
      method: "DELETE",
      headers: await getPrivateDocsAuthHeaders(false),
    });
  } catch {
    // best-effort cleanup
  }
}

/**
 * Full ID / Document protection pipeline:
 * 1) Uploads original to private backend storage (never rendered in frontend).
 * 2) Backend runs AI image editing to blur QR codes, barcodes, ID numbers, dates,
 *    addresses, and signatures while keeping face photo & printed name clear.
 * 3) Automatically downloads the AI-blurred image from the backend.
 * 4) Runs a final on-device QR/barcode scan on the blurred output and heavily
 *    pixelates any code that might still be decodable.
 * 5) Falls back cleanly to offscreen AI box-scan + pixel-exact code redaction
 *    if the image-editing endpoint is unavailable.
 */
export async function redactDocumentImageViaBackend(
  originalDataUrl: string,
): Promise<BackendRedactionResult> {
  const { base64, mimeType } = splitDataUrl(originalDataUrl);
  if (!base64) {
    throw new Error("Photo data is missing.");
  }

  // Step 1 & 2: Send original to backend for private AI blurring (BigModel in China, Gemini globally)
  try {
    const inChina = await detectUserInChina().catch(() => false);
    const res = await fetch("/api/vision/redact-document-image", {
      method: "POST",
      headers: await getPrivateDocsAuthHeaders(true),
      body: JSON.stringify({
        imageBase64: base64,
        mimeType,
        preferBigModel: inChina,
        region: inChina ? "CN" : "GLOBAL",
      }),
    });
    const payload = (await res.json()) as Record<string, unknown>;

    if (
      res.ok &&
      !payload.fallbackToBoxScan &&
      typeof payload.downloadUrl === "string" &&
      payload.downloadUrl.startsWith("/api/vision/redacted/")
    ) {
      // Step 3: Automatically download ONLY the blurred image from backend
      const dlRes = await fetch(payload.downloadUrl, { cache: "no-store" });
      if (!dlRes.ok) {
        throw new Error(`Could not download blurred photo (${dlRes.status}).`);
      }
      const downloadedBlob = await dlRes.blob();
      const downloadedDataUrl = await blobToDataUrl(downloadedBlob);

      // Step 4: Belt-and-suspenders check — if any QR/barcode is still readable
      // inside the blurred image (including 1D barcodes via native BarcodeDetector),
      // pixelate that exact box irreversibly.
      let finalBlob = downloadedBlob;
      let finalDataUrl = downloadedDataUrl;
      let extraRegions: RedactionRegion[] = [];
      try {
        const blurredImg = await loadImage(downloadedDataUrl);
        const residualCodes = await detectCodesInImage(blurredImg);
        if (residualCodes.length > 0) {
          const patched = await applyRedactionBlur(
            downloadedDataUrl,
            residualCodes,
          );
          finalBlob = patched.blob;
          finalDataUrl = patched.dataUrl;
          extraRegions = residualCodes;
        }
      } catch {
        // Keep backend-blurred image as-is if residual check fails
      }

      const rawMethod =
        typeof payload.method === "string" ? payload.method : "";
      const method: BackendRedactionResult["method"] =
        rawMethod === "ai_image_edit"
          ? "ai_image_edit"
          : rawMethod === "backend_qr_safety_blur"
            ? "local_code_fallback"
            : "precision_box_fallback";

      const rawBlurredCount = Number(payload.blurredRegionCount ?? 0);
      const effectiveBlurredCount =
        (Number.isFinite(rawBlurredCount) ? rawBlurredCount : 0) +
        extraRegions.length;

      return {
        blob: finalBlob,
        dataUrl: finalDataUrl,
        method,
        privateMatchRef:
          typeof payload.privateMatchRef === "string"
            ? payload.privateMatchRef
            : undefined,
        scan: {
          isIdentityDocument: true,
          documentType:
            typeof payload.documentType === "string"
              ? payload.documentType
              : "ID Card / Document",
          protectedRegions: [],
          keptVisible: Array.isArray(payload.keptVisible)
            ? payload.keptVisible.map(String).filter(Boolean)
            : ["Profile Photo", "Cardholder Name", "Issuer Header"],
          summary:
            typeof payload.summary === "string" && payload.summary.trim()
              ? payload.summary
              : effectiveBlurredCount > 0
                ? "AI blurred sensitive codes and numbers while keeping face photo and name clear."
                : "No sensitive fields were auto-detected. Tap \"Blur\" to hide private details manually.",
          regions: extraRegions,
          model: typeof payload.model === "string" ? payload.model : undefined,
        },
      };
    }
  } catch {
    // Fall through to offscreen precision box-scan fallback
  }

  // Step 5: Fallback — offscreen AI box scan + deterministic QR/barcode mosaic blur
  const [scan, stagedRef] = await Promise.all([
    scanDocumentPrivacy(originalDataUrl),
    stagePrivateMatchDoc(originalDataUrl),
  ]);
  const rendered = await applyRedactionBlur(originalDataUrl, scan.regions);
  return {
    blob: rendered.blob,
    dataUrl: rendered.dataUrl,
    privateMatchRef: stagedRef ?? undefined,
    method:
      scan.model === "local-code-detector"
        ? "local_code_fallback"
        : "precision_box_fallback",
    scan,
  };
}

