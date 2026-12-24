import { isAndroidApp } from "@/lib/runtime";
import type { GeoPlaceResult, ItemReport } from "@/types/refind";

export const DEFAULT_CENTER = { lat: 40.7359, lng: -73.9911 };

const EARTH_RADIUS_M = 6371000;
const PI = Math.PI;
const A = 6378245.0;
const EE = 0.006693421622965943;

export function geoDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const toRad = (deg: number) => (deg * PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(EARTH_RADIUS_M * c);
}

export function reportOverlapsArea(
  report: Pick<ItemReport, "lat" | "lng" | "isMine" | "locationNote">,
  center: { lat: number; lng: number },
  radiusMeters: number,
): boolean {
  if (!Number.isFinite(report.lat) || !Number.isFinite(report.lng)) return false;
  if (report.isMine || report.locationNote !== "Approximate area") {
    return geoDistanceMeters(report.lat, report.lng, center.lat, center.lng) <= radiusMeters;
  }

  // public_report.ts rounds each coordinate to 0.01°. Test the nearest
  // point in that cell so a small radius can still find a nearby lost item.
  const clamp = (delta: number) => Math.max(-0.005, Math.min(0.005, delta));
  const deltaLng = ((center.lng - report.lng + 540) % 360) - 180;
  return geoDistanceMeters(
    report.lat + clamp(center.lat - report.lat),
    report.lng + clamp(deltaLng),
    center.lat,
    center.lng,
  ) <= radiusMeters;
}

export function formatDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters < 0) return "Nearby";
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

export function isOutOfChina(lat: number, lng: number): boolean {
  return lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271;
}

const CHINA_MAINLAND_POLYGON: ReadonlyArray<readonly [number, number]> = [
  [53.56, 123.27],
  [48.45, 134.8],
  [45.05, 133.1],
  [42.45, 130.65],
  [41.4, 128.2],
  [39.8, 124.2],
  [38.7, 121.1],
  [37.5, 122.7],
  [35.0, 119.5],
  [31.2, 122.2],
  [29.9, 122.45],
  [25.3, 119.8],
  [22.15, 114.45],
  [22.1, 113.5],
  [20.2, 110.5],
  [21.5, 108.0],
  [22.8, 106.5],
  [21.15, 101.6],
  [24.0, 97.6],
  [28.2, 97.3],
  [27.7, 91.8],
  [27.3, 88.8],
  [28.3, 85.2],
  [30.8, 79.0],
  [35.5, 76.0],
  [39.5, 73.5],
  [45.1, 79.9],
  [49.2, 87.3],
  [44.8, 96.0],
  [42.0, 106.0],
  [45.2, 112.0],
  [49.9, 117.5],
  [53.3, 120.5],
];

export function isInChinaLocation(lat: number, lng: number): boolean {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (isOutOfChina(lat, lng)) return false;

  // Hainan Island
  if (lat >= 18.1 && lat <= 20.2 && lng >= 108.5 && lng <= 111.3) {
    return true;
  }

  let inside = false;
  for (
    let i = 0, j = CHINA_MAINLAND_POLYGON.length - 1;
    i < CHINA_MAINLAND_POLYGON.length;
    j = i++
  ) {
    const [yi, xi] = CHINA_MAINLAND_POLYGON[i];
    const [yj, xj] = CHINA_MAINLAND_POLYGON[j];
    const intersects =
      yi > lat !== yj > lat &&
      lng < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

const USER_COORDS_STORAGE_KEY = "refind_user_coords_v1";
const CHINA_TIMEZONES = new Set([
  "Asia/Shanghai",
  "Asia/Chongqing",
  "Asia/Harbin",
  "Asia/Urumqi",
  "Asia/Kashgar",
]);

export function isChinaTimezone(): boolean {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return CHINA_TIMEZONES.has(tz);
  } catch {
    return false;
  }
}

export interface CachedUserLocation {
  lat: number;
  lng: number;
  label?: string;
  source?: "gps" | "picked";
  ts?: number;
}

export interface RememberedLocation {
  lat: number;
  lng: number;
  label: string;
  source: "gps" | "picked";
}

export function getCachedUserLocation(): CachedUserLocation | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(USER_COORDS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedUserLocation;
    if (
      typeof parsed.lat === "number" &&
      typeof parsed.lng === "number" &&
      Number.isFinite(parsed.lat) &&
      Number.isFinite(parsed.lng)
    ) {
      return {
        lat: parsed.lat,
        lng: parsed.lng,
        label:
          typeof parsed.label === "string" && parsed.label.trim()
            ? parsed.label.trim()
            : undefined,
        source: parsed.source === "picked" ? "picked" : "gps",
        ts: typeof parsed.ts === "number" ? parsed.ts : undefined,
      };
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

export function saveCachedUserLocation(
  lat: number,
  lng: number,
  label?: string,
  source: "gps" | "picked" = "gps",
): void {
  if (typeof window === "undefined") return;
  try {
    const prev = getCachedUserLocation();
    const resolvedLabel =
      typeof label === "string" && label.trim()
        ? label.trim()
        : prev?.label;
    window.localStorage.setItem(
      USER_COORDS_STORAGE_KEY,
      JSON.stringify({
        lat,
        lng,
        ...(resolvedLabel ? { label: resolvedLabel } : {}),
        source,
        ts: Date.now(),
      }),
    );
    window.dispatchEvent(new CustomEvent("refind:location-updated"));
  } catch {
    // ignore storage errors
  }
}

export function getRememberedMapLocation(): RememberedLocation | null {
  const cached = getCachedUserLocation();
  if (!cached) return null;
  const mapCoords = wgs84ToGcj02(cached.lat, cached.lng);
  return {
    lat: mapCoords.lat,
    lng: mapCoords.lng,
    label: cached.label || "Saved location",
    source: cached.source === "picked" ? "picked" : "gps",
  };
}

export function isCoordinateLabel(label?: string | null): boolean {
  if (!label) return false;
  return /^-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?$/.test(label.trim());
}

export function saveRememberedMapLocation(
  lat: number,
  lng: number,
  label?: string,
  source: "gps" | "picked" = "picked",
): RememberedLocation {
  const wgs = gcj02ToWgs84(lat, lng);
  const rawLabel = typeof label === "string" ? label.trim() : "";
  const cleanLabel =
    rawLabel && !isCoordinateLabel(rawLabel) ? rawLabel : "Selected location";
  saveCachedUserLocation(wgs.lat, wgs.lng, cleanLabel, source);
  return { lat, lng, label: cleanLabel, source };
}

export async function getLocationPermissionState(): Promise<
  "granted" | "prompt" | "denied" | "unknown"
> {
  if (typeof navigator === "undefined" || !navigator.permissions?.query) {
    return "unknown";
  }
  try {
    const perm = await navigator.permissions.query({ name: "geolocation" });
    if (
      perm.state === "granted" ||
      perm.state === "prompt" ||
      perm.state === "denied"
    ) {
      return perm.state;
    }
  } catch {
    // Safari / restricted iframes may throw on permissions.query
  }
  return "unknown";
}

export function getInitialInChinaHint(): boolean {
  const cached = getCachedUserLocation();
  if (cached) return isInChinaLocation(cached.lat, cached.lng);
  return isChinaTimezone();
}

let cachedRegionPromise: Promise<boolean> | null = null;

export function detectUserInChina(): Promise<boolean> {
  const cached = getCachedUserLocation();
  if (cached) return Promise.resolve(isInChinaLocation(cached.lat, cached.lng));
  if (cachedRegionPromise) return cachedRegionPromise;

  cachedRegionPromise = (async () => {
    // 1. Check silent browser geolocation if permission was already granted
    if (
      typeof navigator !== "undefined" &&
      navigator.permissions?.query &&
      navigator.geolocation
    ) {
      try {
        const perm = await navigator.permissions.query({
          name: "geolocation",
        });
        if (perm.state === "granted") {
          const coords = await new Promise<{ lat: number; lng: number }>(
            (resolve, reject) => {
              navigator.geolocation.getCurrentPosition(
                (pos) =>
                  resolve({
                    lat: pos.coords.latitude,
                    lng: pos.coords.longitude,
                  }),
                (err) => reject(err),
                { enableHighAccuracy: false, timeout: 4000, maximumAge: 300000 },
              );
            },
          );
          saveCachedUserLocation(coords.lat, coords.lng);
          return isInChinaLocation(coords.lat, coords.lng);
        }
      } catch {
        // continue to IP/timezone checks
      }
    }

    if (isAndroidApp) return isChinaTimezone();

    // 2. Check server request proxy country headers (when deployed behind proxy/CDN)
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1200);
      const res = await fetch("/api/geo/region", { signal: controller.signal });
      clearTimeout(timer);
      if (res.ok) {
        const data = (await res.json()) as { inChina?: boolean | null };
        if (typeof data.inChina === "boolean") {
          return data.inChina;
        }
      }
    } catch {
      // ignore network timeout and fall back to timezone
    }

    // 3. Fallback to browser timezone
    return isChinaTimezone();
  })();

  return cachedRegionPromise;
}

function transformLat(x: number, y: number): number {
  let ret =
    -100.0 +
    2.0 * x +
    3.0 * y +
    0.2 * y * y +
    0.1 * x * y +
    0.2 * Math.sqrt(Math.abs(x));
  ret +=
    ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) /
    3.0;
  ret +=
    ((20.0 * Math.sin(y * PI) + 40.0 * Math.sin((y / 3.0) * PI)) * 2.0) / 3.0;
  ret +=
    ((160.0 * Math.sin((y / 12.0) * PI) + 320 * Math.sin((y * PI) / 30.0)) *
      2.0) /
    3.0;
  return ret;
}

function transformLng(x: number, y: number): number {
  let ret =
    300.0 +
    x +
    2.0 * y +
    0.1 * x * x +
    0.1 * x * y +
    0.1 * Math.sqrt(Math.abs(x));
  ret +=
    ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) /
    3.0;
  ret +=
    ((20.0 * Math.sin(x * PI) + 40.0 * Math.sin((x / 3.0) * PI)) * 2.0) / 3.0;
  ret +=
    ((150.0 * Math.sin((x / 12.0) * PI) + 300.0 * Math.sin((x / 30.0) * PI)) *
      2.0) /
    3.0;
  return ret;
}

export function wgs84ToGcj02(
  lat: number,
  lng: number,
): { lat: number; lng: number } {
  if (isOutOfChina(lat, lng)) return { lat, lng };
  let dLat = transformLat(lng - 105.0, lat - 35.0);
  let dLng = transformLng(lng - 105.0, lat - 35.0);
  const radLat = (lat / 180.0) * PI;
  let magic = Math.sin(radLat);
  magic = 1 - EE * magic * magic;
  const sqrtMagic = Math.sqrt(magic);
  dLat = (dLat * 180.0) / (((A * (1 - EE)) / (magic * sqrtMagic)) * PI);
  dLng = (dLng * 180.0) / ((A / sqrtMagic) * Math.cos(radLat) * PI);
  return { lat: lat + dLat, lng: lng + dLng };
}

export function gcj02ToWgs84(
  lat: number,
  lng: number,
): { lat: number; lng: number } {
  if (isOutOfChina(lat, lng)) return { lat, lng };
  const gcj = wgs84ToGcj02(lat, lng);
  return { lat: lat * 2 - gcj.lat, lng: lng * 2 - gcj.lng };
}

export function formatReportLocation(report: ItemReport): string {
  const note = report.locationNote?.trim();
  if (note && note !== "Approximate area" && !isCoordinateLabel(note)) {
    return note;
  }
  if (note === "Approximate area") {
    return "Approximate area";
  }
  return "Marked location";
}

export function formatRelativeTime(isoDate: string): string {
  const time = Date.parse(isoDate);
  if (Number.isNaN(time)) return "Recently";
  const diffMs = Date.now() - time;
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(time).toLocaleDateString();
}

export async function searchPlacesNominatim(
  query: string,
): Promise<GeoPlaceResult[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&q=${encodeURIComponent(
    trimmed,
  )}`;
  const res = await fetch(url, {
    headers: { Accept: "application/json" },
  });
  if (!res.ok) return [];
  const rows = (await res.json()) as Array<{
    display_name?: string;
    name?: string;
    lat?: string;
    lon?: string;
  }>;
  return rows
    .map((r): GeoPlaceResult | null => {
      const lat = Number(r.lat);
      const lng = Number(r.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
      const parts = (r.display_name ?? "").split(",").map((s) => s.trim());
      return {
        name: r.name?.trim() || parts[0] || trimmed,
        address: parts.slice(0, 3).join(", ") || trimmed,
        lat,
        lng,
        source: "nominatim",
      };
    })
    .filter((v): v is GeoPlaceResult => v !== null);
}

export async function reverseGeocodeNominatim(
  lat: number,
  lng: number,
): Promise<string> {
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&zoom=18&lat=${lat}&lon=${lng}`;
    const res = await fetch(url, {
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return "";
    const data = (await res.json()) as {
      name?: string;
      display_name?: string;
      address?: {
        amenity?: string;
        building?: string;
        shop?: string;
        tourism?: string;
        leisure?: string;
        university?: string;
        road?: string;
        pedestrian?: string;
        neighbourhood?: string;
        suburb?: string;
        city_district?: string;
        quarter?: string;
        village?: string;
        town?: string;
        city?: string;
      };
    };
    const addr = data.address;
    const primary =
      data.name?.trim() ||
      addr?.amenity?.trim() ||
      addr?.university?.trim() ||
      addr?.building?.trim() ||
      addr?.tourism?.trim() ||
      addr?.leisure?.trim() ||
      addr?.shop?.trim() ||
      addr?.road?.trim() ||
      addr?.pedestrian?.trim() ||
      "";
    const secondary =
      addr?.neighbourhood?.trim() ||
      addr?.quarter?.trim() ||
      addr?.suburb?.trim() ||
      addr?.city_district?.trim() ||
      addr?.village?.trim() ||
      addr?.town?.trim() ||
      addr?.city?.trim() ||
      "";

    if (primary && secondary && primary !== secondary) {
      return `${primary}, ${secondary}`;
    }
    if (primary) return primary;
    if (secondary) return secondary;
    if (data.display_name) {
      const cleaned = data.display_name.split(",").slice(0, 2).join(", ").trim();
      if (cleaned && !isCoordinateLabel(cleaned)) return cleaned;
    }
  } catch {
    // ignore network failure; caller can keep an existing name or placeholder
  }
  return "";
}

export function requestBrowserGeolocation(options?: {
  highAccuracy?: boolean;
  timeout?: number;
  maximumAge?: number;
}): Promise<{
  lat: number;
  lng: number;
}> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      reject(new Error("Browser geolocation is not supported."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        };
        saveCachedUserLocation(coords.lat, coords.lng, undefined, "gps");
        resolve(coords);
      },
      (err) => {
        if (err.code === 1) {
          reject(
            new Error(
              "Location access was denied. Enable location in your browser or pick a spot on the map.",
            ),
          );
          return;
        }
        if (err.code === 2) {
          reject(
            new Error(
              "Current GPS location is unavailable. Please pick an area on the map.",
            ),
          );
          return;
        }
        if (err.code === 3) {
          reject(
            new Error(
              "Location lookup timed out. Tap GPS again or pick an area on the map.",
            ),
          );
          return;
        }
        reject(new Error(err.message || "Location permission denied."));
      },
      {
        enableHighAccuracy: options?.highAccuracy ?? true,
        timeout: options?.timeout ?? 10000,
        maximumAge: options?.maximumAge ?? 60000,
      },
    );
  });
}
