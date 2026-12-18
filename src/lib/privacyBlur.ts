export interface RedactionRegion {
  id: string;
  label: string;
  category: string;
  ymin: number;
  xmin: number;
  ymax: number;
  xmax: number;
  source: "ai" | "manual";
  enabled: boolean;
}

export interface DocumentPrivacyScan {
  isIdentityDocument: boolean;
  documentType: string;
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
    img.onerror = () => reject(new Error("Could not load image for privacy blur."));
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

export async function scanDocumentPrivacy(
  dataUrl: string,
): Promise<DocumentPrivacyScan> {
  const { base64, mimeType } = splitDataUrl(dataUrl);
  if (!base64) {
    throw new Error("Photo data is missing.");
  }

  const res = await fetch("/api/vision/redact-document", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ imageBase64: base64, mimeType }),
  });

  const payload = (await res.json()) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(
      typeof payload.error === "string"
        ? payload.error
        : `Privacy scan failed (${res.status}).`,
    );
  }

  const rawRegions = Array.isArray(payload.sensitive_regions)
    ? payload.sensitive_regions
    : [];

  const regions: RedactionRegion[] = rawRegions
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

  return {
    isIdentityDocument: payload.is_identity_document === true,
    documentType:
      typeof payload.document_type === "string"
        ? payload.document_type
        : "Document",
    keptVisible: Array.isArray(payload.kept_visible)
      ? payload.kept_visible.map(String).filter(Boolean)
      : [],
    summary:
      typeof payload.summary === "string"
        ? payload.summary
        : regions.length > 0
          ? `Blurred ${regions.length} sensitive fields.`
          : "No sensitive document fields detected.",
    regions,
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
    // Reusable scratch canvas for downsampled mosaic pass (guaranteed irreversible across all browsers)
    const mosaicCanvas = document.createElement("canvas");
    const mosaicCtx = mosaicCanvas.getContext("2d");

    const blurRadius = Math.max(10, Math.round(Math.max(width, height) * 0.018));

    for (const box of activeRegions) {
      const padX = box.source === "ai" ? 6 : 0;
      const padY = box.source === "ai" ? 6 : 0;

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

      // Pass 1: Heavy pixelation downscale -> upscale (prevents text recovery & works on iOS Safari)
      if (mosaicCtx) {
        const mw = Math.max(2, Math.min(18, Math.round(rw / 12)));
        const mh = Math.max(2, Math.min(12, Math.round(rh / 9)));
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
      ctx.fillStyle = "rgba(18, 22, 22, 0.16)";
      ctx.fillRect(x1, y1, rw, rh);
      ctx.restore();
    }
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Could not render blurred photo."))),
      "image/jpeg",
      quality,
    );
  });
  const dataUrl = canvas.toDataURL("image/jpeg", quality);
  return { blob, dataUrl };
}
