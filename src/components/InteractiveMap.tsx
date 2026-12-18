import React, { useEffect, useRef, useState } from "react";
import { Info, Loader2, LocateFixed, Minus, Plus, Search, X } from "lucide-react";
import {
  DEFAULT_CENTER,
  detectUserInChina,
  gcj02ToWgs84,
  geoDistanceMeters,
  getInitialInChinaHint,
  getRememberedMapLocation,
  isCoordinateLabel,
  isInChinaLocation,
  requestBrowserGeolocation,
  reverseGeocodeNominatim,
  saveCachedUserLocation,
  searchPlacesNominatim,
  wgs84ToGcj02,
} from "@/lib/geo";
import type { GeoPlaceResult } from "@/types/refind";

export interface MapPin {
  id: string;
  lat: number;
  lng: number;
  label: string;
  variant: "lost" | "found" | "reunited" | "selected" | "route";
}

interface InteractiveMapProps {
  center?: { lat: number; lng: number };
  zoom?: number;
  pins?: MapPin[];
  routePoints?: Array<{ lat: number; lng: number }>;
  radiusMeters?: number;
  privacyRadiusMeters?: number;
  privacyBadgeText?: string;
  selectedPoint?: { lat: number; lng: number } | null;
  onMapClick?: (point: { lat: number; lng: number; label: string }) => void;
  onPinClick?: (pinId: string) => void;
  heightClassName?: string;
  enableSearch?: boolean;
  searchPlaceholder?: string;
}

const AMAP_KEY = String(import.meta.env.VITE_AMAP_WEB_KEY ?? "").trim();
const AMAP_SEC = String(
  import.meta.env.VITE_AMAP_WEB_SECURITY_CODE ?? "",
).trim();

interface AMapWindow extends Window {
  _AMapSecurityConfig?: { securityJsCode: string };
  AMap?: {
    Map: new (
      el: HTMLElement,
      opts: Record<string, unknown>,
    ) => AMapMapInstance;
    Marker: new (opts: Record<string, unknown>) => AMapOverlay;
    Circle: new (opts: Record<string, unknown>) => AMapOverlay;
    Polyline: new (opts: Record<string, unknown>) => AMapOverlay;
    plugin: (plugins: string[], cb: () => void) => void;
    PlaceSearch: new (opts: Record<string, unknown>) => {
      search: (
        q: string,
        cb: (
          status: string,
          result: {
            poiList?: {
              pois?: Array<{
                name?: string;
                address?: string;
                location?: { lat: number; lng: number };
              }>;
            };
          },
        ) => void,
      ) => void;
    };
    Geocoder: new (opts?: Record<string, unknown>) => {
      getAddress: (
        lnglat: [number, number],
        cb: (
          status: string,
          result: { regeocode?: { formattedAddress?: string } },
        ) => void,
      ) => void;
    };
  };
}

interface AMapOverlay {
  setMap: (map: AMapMapInstance | null) => void;
  on: (event: string, cb: () => void) => void;
}

interface AMapMapInstance {
  setCenter: (lnglat: [number, number]) => void;
  setZoom: (zoom: number) => void;
  getZoom?: () => number;
  setZoomAndCenter: (zoom: number, lnglat: [number, number]) => void;
  on: (
    event: string,
    cb: (e: { lnglat?: { lat: number; lng: number } }) => void,
  ) => void;
  destroy: () => void;
}

function loadAmapScript(): Promise<boolean> {
  if (typeof window === "undefined" || !AMAP_KEY) return Promise.resolve(false);
  const w = window as AMapWindow;
  if (w.AMap) return Promise.resolve(true);

  if (AMAP_SEC) {
    w._AMapSecurityConfig = { securityJsCode: AMAP_SEC };
  }

  return new Promise((resolve) => {
    const existing = document.getElementById("amap-js-sdk");
    if (existing) {
      existing.addEventListener("load", () => resolve(Boolean(w.AMap)));
      existing.addEventListener("error", () => resolve(false));
      return;
    }
    const script = document.createElement("script");
    script.id = "amap-js-sdk";
    script.async = true;
    script.src = `https://webapi.amap.com/maps?v=2.0&key=${encodeURIComponent(
      AMAP_KEY,
    )}&plugin=AMap.PlaceSearch,AMap.Geocoder`;
    script.onload = () => resolve(Boolean(w.AMap));
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
  });
}

function pinColor(variant: MapPin["variant"]): string {
  switch (variant) {
    case "lost":
      return "#C2410C";
    case "found":
      return "#0F766E";
    case "reunited":
      return "#15803D";
    case "route":
      return "#D97706";
    case "selected":
    default:
      return "#0F766E";
  }
}

export function InteractiveMap({
  center = DEFAULT_CENTER,
  zoom = 13,
  pins = [],
  routePoints = [],
  radiusMeters,
  privacyRadiusMeters,
  privacyBadgeText,
  selectedPoint,
  onMapClick,
  onPinClick,
  heightClassName = "h-[400px]",
  enableSearch = true,
  searchPlaceholder = "Search neighborhood, landmark, or address...",
}: InteractiveMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapModeRef = useRef<"amap" | "leaflet-amap" | "leaflet-osm" | null>(
    null,
  );
  const amapInstanceRef = useRef<AMapMapInstance | null>(null);
  const amapOverlaysRef = useRef<AMapOverlay[]>([]);
  const leafletMapRef = useRef<import("leaflet").Map | null>(null);
  const leafletLayerGroupRef = useRef<import("leaflet").LayerGroup | null>(
    null,
  );

  const [engineReady, setEngineReady] = useState(false);
  const [detectedInChina, setDetectedInChina] = useState<boolean>(() =>
    getInitialInChinaHint(),
  );
  const isChinaPoint = isInChinaLocation(center.lat, center.lng);
  const shouldUseAmap = detectedInChina && isChinaPoint;

  const [searchQuery, setSearchQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<GeoPlaceResult[]>([]);
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [currentLocation, setCurrentLocation] = useState<{
    lat: number;
    lng: number;
  } | null>(() => {
    const remembered = getRememberedMapLocation();
    return remembered && remembered.source === "gps"
      ? { lat: remembered.lat, lng: remembered.lng }
      : null;
  });

  const onMapClickRef = useRef(onMapClick);
  const onPinClickRef = useRef(onPinClick);
  const latestCenterRef = useRef(center);
  const latestZoomRef = useRef(zoom);
  const prevCenteredRef = useRef(center);
  const clickSeqRef = useRef(0);

  useEffect(() => {
    onMapClickRef.current = onMapClick;
    onPinClickRef.current = onPinClick;
  }, [onMapClick, onPinClick]);

  useEffect(() => {
    latestCenterRef.current = center;
    latestZoomRef.current = zoom;
  }, [center, zoom]);

  // Detect user's region for AMap SDK if configured & keep blue GPS dot synced
  useEffect(() => {
    let cancelled = false;
    void detectUserInChina().then((inChina) => {
      if (!cancelled) setDetectedInChina(inChina);
    });
    const syncRememberedGps = () => {
      const remembered = getRememberedMapLocation();
      if (remembered && remembered.source === "gps") {
        setCurrentLocation({ lat: remembered.lat, lng: remembered.lng });
      }
    };
    window.addEventListener("refind:location-updated", syncRememberedGps);
    return () => {
      cancelled = true;
      window.removeEventListener("refind:location-updated", syncRememberedGps);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function init() {
      const container = containerRef.current;
      if (!container) return;

      const initCenter = latestCenterRef.current;
      const initZoom = latestZoomRef.current;

      const useAmapSdk = shouldUseAmap ? await loadAmapScript() : false;
      if (cancelled) return;

      const w = window as AMapWindow;
      if (shouldUseAmap && useAmapSdk && w.AMap) {
        mapModeRef.current = "amap";
        const map = new w.AMap.Map(container, {
          zoom: initZoom,
          center: [initCenter.lng, initCenter.lat],
          viewMode: "2D",
        });

        map.on("click", async (e) => {
          if (!e.lnglat || !onMapClickRef.current) return;
          const seq = ++clickSeqRef.current;
          const clicked = { lat: e.lnglat.lat, lng: e.lnglat.lng };
          onMapClickRef.current?.({
            lat: clicked.lat,
            lng: clicked.lng,
            label: "",
          });
          if (w.AMap?.Geocoder) {
            const resolvedLabel = await new Promise<string>((resolve) => {
              const geocoder = new w.AMap!.Geocoder();
              geocoder.getAddress([clicked.lng, clicked.lat], (status, res) => {
                const addr = res?.regeocode?.formattedAddress?.trim() ?? "";
                if (status === "complete" && addr && !isCoordinateLabel(addr)) {
                  resolve(addr);
                } else {
                  resolve("");
                }
              });
            });
            if (
              seq === clickSeqRef.current &&
              resolvedLabel &&
              !isCoordinateLabel(resolvedLabel)
            ) {
              onMapClickRef.current?.({
                lat: clicked.lat,
                lng: clicked.lng,
                label: resolvedLabel,
              });
            }
          } else {
            const wgs = gcj02ToWgs84(clicked.lat, clicked.lng);
            const resolvedLabel = await reverseGeocodeNominatim(wgs.lat, wgs.lng);
            if (
              seq === clickSeqRef.current &&
              resolvedLabel &&
              !isCoordinateLabel(resolvedLabel)
            ) {
              onMapClickRef.current?.({
                lat: clicked.lat,
                lng: clicked.lng,
                label: resolvedLabel,
              });
            }
          }
        });

        amapInstanceRef.current = map;
        setEngineReady(true);
        return;
      }

      const useAmapTiles = shouldUseAmap;
      mapModeRef.current = useAmapTiles ? "leaflet-amap" : "leaflet-osm";
      const L = await import("leaflet");
      if (cancelled) return;

      const displayCenter = useAmapTiles
        ? initCenter
        : gcj02ToWgs84(initCenter.lat, initCenter.lng);

      const lMap = L.map(container, {
        center: [displayCenter.lat, displayCenter.lng],
        zoom: initZoom,
        zoomControl: false,
        attributionControl: false,
      });

      if (useAmapTiles) {
        L.tileLayer(
          "https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}",
          {
            subdomains: ["1", "2", "3", "4"],
            maxZoom: 18,
          },
        ).addTo(lMap);
      } else {
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19,
        }).addTo(lMap);
      }

      const group = L.layerGroup().addTo(lMap);

      lMap.on("click", async (e) => {
        if (!onMapClickRef.current) return;
        const seq = ++clickSeqRef.current;
        const gcjPt = useAmapTiles
          ? { lat: e.latlng.lat, lng: e.latlng.lng }
          : wgs84ToGcj02(e.latlng.lat, e.latlng.lng);
        const wgsForLookup = useAmapTiles
          ? gcj02ToWgs84(e.latlng.lat, e.latlng.lng)
          : { lat: e.latlng.lat, lng: e.latlng.lng };
        onMapClickRef.current?.({
          lat: gcjPt.lat,
          lng: gcjPt.lng,
          label: "",
        });
        const resolvedLabel = await reverseGeocodeNominatim(
          wgsForLookup.lat,
          wgsForLookup.lng,
        );
        if (
          seq === clickSeqRef.current &&
          resolvedLabel &&
          !isCoordinateLabel(resolvedLabel)
        ) {
          onMapClickRef.current?.({
            lat: gcjPt.lat,
            lng: gcjPt.lng,
            label: resolvedLabel,
          });
        }
      });

      leafletMapRef.current = lMap;
      leafletLayerGroupRef.current = group;
      setEngineReady(true);
    }

    void init();

    return () => {
      cancelled = true;
      setEngineReady(false);
      amapInstanceRef.current?.destroy();
      amapInstanceRef.current = null;
      leafletMapRef.current?.remove();
      leafletMapRef.current = null;
      leafletLayerGroupRef.current = null;
      mapModeRef.current = null;
    };
  }, [shouldUseAmap]);

  useEffect(() => {
    if (!engineReady) return;
    const prev = prevCenteredRef.current;
    const dist = geoDistanceMeters(prev.lat, prev.lng, center.lat, center.lng);
    prevCenteredRef.current = center;
    const bigJump = dist > 50_000;

    if (mapModeRef.current === "amap" && amapInstanceRef.current) {
      if (bigJump) {
        amapInstanceRef.current.setZoomAndCenter(zoom, [center.lng, center.lat]);
      } else {
        amapInstanceRef.current.setCenter([center.lng, center.lat]);
      }
    } else if (
      mapModeRef.current === "leaflet-amap" &&
      leafletMapRef.current
    ) {
      if (bigJump) {
        leafletMapRef.current.setView([center.lat, center.lng], zoom, {
          animate: false,
        });
      } else {
        leafletMapRef.current.panTo([center.lat, center.lng]);
      }
    } else if (
      mapModeRef.current === "leaflet-osm" &&
      leafletMapRef.current
    ) {
      const wgs = gcj02ToWgs84(center.lat, center.lng);
      if (bigJump) {
        leafletMapRef.current.setView([wgs.lat, wgs.lng], zoom, {
          animate: false,
        });
      } else {
        leafletMapRef.current.panTo([wgs.lat, wgs.lng]);
      }
    }
  }, [center, center.lat, center.lng, engineReady, zoom]);

  useEffect(() => {
    if (!engineReady) return;

    if (mapModeRef.current === "amap" && amapInstanceRef.current) {
      const w = window as AMapWindow;
      const map = amapInstanceRef.current;
      const AMap = w.AMap;
      if (!AMap) return;

      for (const ov of amapOverlaysRef.current) {
        ov.setMap(null);
      }
      amapOverlaysRef.current = [];

      if (privacyRadiusMeters && privacyRadiusMeters > 0) {
        const haloCenter = pins[0] ?? center;
        const circle = new AMap.Circle({
          center: [haloCenter.lng, haloCenter.lat],
          radius: privacyRadiusMeters,
          strokeColor: "#10B981",
          strokeWeight: 1.25,
          strokeOpacity: 0.45,
          fillColor: "#10B981",
          fillOpacity: 0.16,
        });
        circle.setMap(map);
        amapOverlaysRef.current.push(circle);
      }

      if (selectedPoint && radiusMeters && radiusMeters > 0) {
        const circle = new AMap.Circle({
          center: [selectedPoint.lng, selectedPoint.lat],
          radius: radiusMeters,
          strokeColor: "#0F766E",
          strokeWeight: 1.5,
          fillColor: "#14B8A6",
          fillOpacity: 0.14,
        });
        circle.setMap(map);
        amapOverlaysRef.current.push(circle);
      }

      if (routePoints.length >= 2) {
        const line = new AMap.Polyline({
          path: routePoints.map((p) => [p.lng, p.lat]),
          strokeColor: "#D97706",
          strokeWeight: 4,
          strokeOpacity: 0.85,
          strokeStyle: "dashed",
        });
        line.setMap(map);
        amapOverlaysRef.current.push(line);
      }

      const allPins: MapPin[] = [
        ...pins,
        ...(selectedPoint
          ? [
              {
                id: "__selected__",
                lat: selectedPoint.lat,
                lng: selectedPoint.lng,
                label: "Selected location",
                variant: "selected" as const,
              },
            ]
          : []),
      ];

      for (const pin of allPins) {
        const color = pinColor(pin.variant);
        const marker = new AMap.Marker({
          position: [pin.lng, pin.lat],
          title: pin.label,
          content: `<div style="width:18px;height:18px;border-radius:9999px;background:${color};border:2.5px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.35);cursor:pointer;"></div>`,
          offset: [-9, -9],
        });
        if (pin.id !== "__selected__") {
          marker.on("click", () => onPinClickRef.current?.(pin.id));
        }
        marker.setMap(map);
        amapOverlaysRef.current.push(marker);
      }

      if (currentLocation) {
        const accuracyHalo = new AMap.Circle({
          center: [currentLocation.lng, currentLocation.lat],
          radius: 45,
          strokeColor: "#2563EB",
          strokeWeight: 1,
          strokeOpacity: 0.4,
          fillColor: "#3B82F6",
          fillOpacity: 0.16,
        });
        accuracyHalo.setMap(map);
        amapOverlaysRef.current.push(accuracyHalo);

        const meMarker = new AMap.Marker({
          position: [currentLocation.lng, currentLocation.lat],
          title: "Your current location",
          content: `<div style="position:relative;width:20px;height:20px;display:flex;align-items:center;justify-content:center;"><span style="position:absolute;inset:0;border-radius:9999px;background:rgba(37,99,235,0.28);"></span><span style="width:12px;height:12px;border-radius:9999px;background:#2563EB;border:2.5px solid #fff;box-shadow:0 1px 6px rgba(37,99,235,0.55);"></span></div>`,
          offset: [-10, -10],
        });
        meMarker.setMap(map);
        amapOverlaysRef.current.push(meMarker);
      }
      return;
    }

    if (
      (mapModeRef.current === "leaflet-amap" ||
        mapModeRef.current === "leaflet-osm") &&
      leafletMapRef.current &&
      leafletLayerGroupRef.current
    ) {
      const isAmapTiles = mapModeRef.current === "leaflet-amap";
      const toDisplay = (lat: number, lng: number) =>
        isAmapTiles ? { lat, lng } : gcj02ToWgs84(lat, lng);

      void import("leaflet").then((L) => {
        const group = leafletLayerGroupRef.current;
        if (!group) return;
        group.clearLayers();

        if (privacyRadiusMeters && privacyRadiusMeters > 0) {
          const haloCenter = pins[0] ?? center;
          const pt = toDisplay(haloCenter.lat, haloCenter.lng);
          L.circle([pt.lat, pt.lng], {
            radius: privacyRadiusMeters,
            color: "#10B981",
            weight: 1.25,
            opacity: 0.45,
            fillColor: "#10B981",
            fillOpacity: 0.16,
          }).addTo(group);
        }

        if (selectedPoint && radiusMeters && radiusMeters > 0) {
          const pt = toDisplay(selectedPoint.lat, selectedPoint.lng);
          L.circle([pt.lat, pt.lng], {
            radius: radiusMeters,
            color: "#0F766E",
            weight: 1.5,
            fillColor: "#14B8A6",
            fillOpacity: 0.14,
          }).addTo(group);
        }

        if (routePoints.length >= 2) {
          const latlngs = routePoints.map((p) => {
            const pt = toDisplay(p.lat, p.lng);
            return [pt.lat, pt.lng] as [number, number];
          });
          L.polyline(latlngs, {
            color: "#D97706",
            weight: 3.5,
            dashArray: "6 6",
            opacity: 0.85,
          }).addTo(group);
        }

        const allPins: MapPin[] = [
          ...pins,
          ...(selectedPoint
            ? [
                {
                  id: "__selected__",
                  lat: selectedPoint.lat,
                  lng: selectedPoint.lng,
                  label: "Selected location",
                  variant: "selected" as const,
                },
              ]
            : []),
        ];

        for (const pin of allPins) {
          const pt = toDisplay(pin.lat, pin.lng);
          const color = pinColor(pin.variant);
          if (allPins.length === 1 || pin.variant === "selected") {
            L.circleMarker([pt.lat, pt.lng], {
              radius: 15,
              color: color,
              weight: 1,
              opacity: 0.25,
              fillColor: color,
              fillOpacity: 0.16,
              interactive: false,
            }).addTo(group);
          }
          const marker = L.circleMarker([pt.lat, pt.lng], {
            radius: pin.variant === "selected" ? 8.5 : 7.5,
            color: "#ffffff",
            weight: 2.5,
            fillColor: color,
            fillOpacity: 1,
          });
          marker.bindTooltip(pin.label);
          if (pin.id !== "__selected__") {
            marker.on("click", () => onPinClickRef.current?.(pin.id));
          }
          marker.addTo(group);
        }

        if (currentLocation) {
          const mePt = toDisplay(currentLocation.lat, currentLocation.lng);
          L.circle([mePt.lat, mePt.lng], {
            radius: 45,
            color: "#2563EB",
            weight: 1,
            opacity: 0.4,
            fillColor: "#3B82F6",
            fillOpacity: 0.16,
          }).addTo(group);
          const meDot = L.circleMarker([mePt.lat, mePt.lng], {
            radius: 7,
            color: "#ffffff",
            weight: 2.5,
            fillColor: "#2563EB",
            fillOpacity: 1,
          });
          meDot.bindTooltip("Your current location");
          meDot.addTo(group);
        }
      });
    }
  }, [
    center,
    currentLocation,
    engineReady,
    pins,
    privacyRadiusMeters,
    radiusMeters,
    routePoints,
    selectedPoint,
  ]);

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) return;
    setSearching(true);
    setGeoError(null);
    try {
      const w = window as AMapWindow;
      if (mapModeRef.current === "amap" && w.AMap?.PlaceSearch) {
        const amapResults = await new Promise<GeoPlaceResult[]>((resolve) => {
          const ps = new w.AMap!.PlaceSearch({ pageSize: 6 });
          ps.search(q, (status, res) => {
            if (status === "complete" && res?.poiList?.pois) {
              resolve(
                res.poiList.pois
                  .filter((p) => p.location)
                  .map((p) => ({
                    name: p.name || q,
                    address: p.address || p.name || q,
                    lat: p.location!.lat,
                    lng: p.location!.lng,
                    source: "amap" as const,
                  })),
              );
            } else {
              resolve([]);
            }
          });
        });
        if (amapResults.length > 0) {
          setSearchResults(amapResults);
          setSearching(false);
          return;
        }
      }
      const fallback = await searchPlacesNominatim(q);
      setSearchResults(fallback);
      if (fallback.length === 0) {
        setGeoError(
          "No matching places found. Try a broader street or neighborhood.",
        );
      }
    } catch {
      setGeoError(
        "Place search failed. You can still click directly on the map.",
      );
    } finally {
      setSearching(false);
    }
  }

  function handleSelectPlace(place: GeoPlaceResult) {
    const coords =
      place.source === "nominatim"
        ? wgs84ToGcj02(place.lat, place.lng)
        : { lat: place.lat, lng: place.lng };
    setSearchResults([]);
    setSearchQuery(place.name);
    if (mapModeRef.current === "amap" && amapInstanceRef.current) {
      amapInstanceRef.current.setZoomAndCenter(15.5, [coords.lng, coords.lat]);
    } else if (
      mapModeRef.current === "leaflet-amap" &&
      leafletMapRef.current
    ) {
      leafletMapRef.current.setView([coords.lat, coords.lng], 15.5);
    } else if (
      mapModeRef.current === "leaflet-osm" &&
      leafletMapRef.current
    ) {
      const wgs = gcj02ToWgs84(coords.lat, coords.lng);
      leafletMapRef.current.setView([wgs.lat, wgs.lng], 15.5);
    }
    onMapClick?.({
      lat: coords.lat,
      lng: coords.lng,
      label: place.address ? `${place.name} (${place.address})` : place.name,
    });
  }

  async function handleLocateMe() {
    setLocating(true);
    setGeoError(null);
    try {
      const wgs = await requestBrowserGeolocation();
      saveCachedUserLocation(wgs.lat, wgs.lng);
      const inChina = isInChinaLocation(wgs.lat, wgs.lng);
      setDetectedInChina(inChina);

      const gcj = wgs84ToGcj02(wgs.lat, wgs.lng);
      latestCenterRef.current = { lat: gcj.lat, lng: gcj.lng };
      const seq = ++clickSeqRef.current;
      setCurrentLocation({ lat: gcj.lat, lng: gcj.lng });
      if (mapModeRef.current === "amap" && amapInstanceRef.current) {
        amapInstanceRef.current.setZoomAndCenter(15, [gcj.lng, gcj.lat]);
      } else if (
        mapModeRef.current === "leaflet-amap" &&
        leafletMapRef.current
      ) {
        leafletMapRef.current.setView([gcj.lat, gcj.lng], 15);
      } else if (
        mapModeRef.current === "leaflet-osm" &&
        leafletMapRef.current
      ) {
        leafletMapRef.current.setView([wgs.lat, wgs.lng], 15);
      }
      onMapClick?.({ lat: gcj.lat, lng: gcj.lng, label: "" });
      const resolvedLabel = await reverseGeocodeNominatim(wgs.lat, wgs.lng);
      if (resolvedLabel && !isCoordinateLabel(resolvedLabel)) {
        saveCachedUserLocation(wgs.lat, wgs.lng, resolvedLabel, "gps");
      }
      if (
        seq === clickSeqRef.current &&
        resolvedLabel &&
        !isCoordinateLabel(resolvedLabel)
      ) {
        onMapClick?.({ lat: gcj.lat, lng: gcj.lng, label: resolvedLabel });
      }
    } catch (err) {
      setGeoError(
        err instanceof Error
          ? err.message
          : "Could not access browser location.",
      );
    } finally {
      setLocating(false);
    }
  }

  return (
    <div className="relative flex flex-col gap-2">
      {enableSearch && (
        <div className="relative z-20">
          <form onSubmit={handleSearch} className="flex gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#71717A]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={searchPlaceholder}
                className="w-full rounded-xl border border-[#E4E1D8] bg-white py-2 pl-9 pr-8 text-sm text-[#18181B] outline-none focus:border-[#0F766E] dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-zinc-100"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    setSearchResults([]);
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#71717A] hover:text-[#18181B]"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <button
              type="submit"
              disabled={searching}
              className="rounded-xl bg-[#0F766E] px-3.5 py-2 text-sm font-semibold text-white hover:bg-[#0D5E57] disabled:opacity-60 dark:bg-teal-600 dark:hover:bg-teal-500"
            >
              {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : "Find"}
            </button>
            <button
              type="button"
              onClick={handleLocateMe}
              disabled={locating}
              title="Use my current location"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E4E1D8] bg-white px-3 py-2 text-sm font-medium text-[#18181B] hover:bg-[#F8F7F4] disabled:opacity-60 dark:border-[#272F2F] dark:bg-[#151A1A] dark:text-zinc-200 dark:hover:bg-[#1D2424]"
            >
              {locating ? (
                <Loader2 className="h-4 w-4 animate-spin text-[#0F766E]" />
              ) : (
                <LocateFixed className="h-4 w-4 text-[#0F766E] dark:text-teal-400" />
              )}
              <span className="hidden sm:inline">GPS</span>
            </button>
          </form>

          {searchResults.length > 0 && (
            <div className="absolute left-0 right-0 top-full z-30 mt-1.5 max-h-56 overflow-y-auto rounded-xl border border-[#E4E1D8] bg-white p-1 shadow-lg dark:border-[#272F2F] dark:bg-[#151A1A]">
              {searchResults.map((place, idx) => (
                <button
                  key={`${place.name}-${idx}`}
                  type="button"
                  onClick={() => handleSelectPlace(place)}
                  className="flex w-full flex-col rounded-lg px-3 py-2 text-left hover:bg-[#F8F7F4] dark:hover:bg-[#1D2424]"
                >
                  <span className="text-sm font-medium text-[#18181B] dark:text-zinc-100">
                    {place.name}
                  </span>
                  <span className="text-xs text-[#71717A] dark:text-zinc-400">
                    {place.address}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {geoError && (
        <p className="text-xs text-[#C2410C] dark:text-orange-400">{geoError}</p>
      )}

      <div
        className={`relative isolate z-0 w-full overflow-hidden rounded-xl border border-[#E4E1D8] bg-[#EFEDE8] dark:border-[#272F2F] dark:bg-[#151A1A] dark:[&_.leaflet-tile-pane]:brightness-95 dark:[&_.leaflet-tile-pane]:contrast-90 dark:[&_.leaflet-tile-pane]:hue-rotate-180 dark:[&_.leaflet-tile-pane]:invert ${heightClassName}`}
      >
        <div ref={containerRef} className="h-full w-full" />

        {/* Top-left floating zoom stack */}
        <div className="absolute left-2.5 top-2.5 z-[500] flex flex-col overflow-hidden rounded-xl border border-[#E4E1D8] bg-white/95 shadow-sm backdrop-blur-xs dark:border-[#272F2F] dark:bg-[#151A1A]/95">
          <button
            type="button"
            aria-label="Zoom in"
            title="Zoom in"
            onClick={() => {
              if (mapModeRef.current === "amap" && amapInstanceRef.current) {
                const cur = amapInstanceRef.current.getZoom?.() ?? zoom;
                amapInstanceRef.current.setZoom(cur + 1);
              } else {
                leafletMapRef.current?.zoomIn();
              }
            }}
            className="flex h-8 w-8 items-center justify-center text-[#18181B] transition hover:bg-[#F4F2EC] active:bg-[#EBE8DF] dark:text-zinc-200 dark:hover:bg-[#1D2424]"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <div className="h-px w-full bg-[#E4E1D8] dark:bg-[#272F2F]" />
          <button
            type="button"
            aria-label="Zoom out"
            title="Zoom out"
            onClick={() => {
              if (mapModeRef.current === "amap" && amapInstanceRef.current) {
                const cur = amapInstanceRef.current.getZoom?.() ?? zoom;
                amapInstanceRef.current.setZoom(cur - 1);
              } else {
                leafletMapRef.current?.zoomOut();
              }
            }}
            className="flex h-8 w-8 items-center justify-center text-[#18181B] transition hover:bg-[#F4F2EC] active:bg-[#EBE8DF] dark:text-zinc-200 dark:hover:bg-[#1D2424]"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Optional top-right approximate radius pill */}
        {privacyBadgeText && (
          <div className="pointer-events-none absolute right-2.5 top-2.5 z-[500] inline-flex items-center gap-1.5 rounded-lg border border-[#E4E1D8] bg-white/95 px-2.5 py-1 text-[11px] font-medium text-[#18181B] shadow-sm backdrop-blur-xs dark:border-[#272F2F] dark:bg-[#151A1A]/95 dark:text-zinc-200">
            <span>{privacyBadgeText}</span>
            <Info className="h-3 w-3 shrink-0 text-[#71717A] dark:text-zinc-400" />
          </div>
        )}

        {/* Bottom-right GPS locate button */}
        <button
          type="button"
          onClick={handleLocateMe}
          disabled={locating}
          aria-label="Center on my current location"
          title="My current location"
          className={`absolute bottom-2.5 right-2.5 z-[500] flex h-8 w-8 items-center justify-center rounded-xl border bg-white/95 shadow-sm backdrop-blur-xs transition hover:bg-white disabled:opacity-60 dark:bg-[#151A1A]/95 dark:hover:bg-[#1D2424] ${
            currentLocation
              ? "border-[#2563EB]/40 text-[#2563EB] dark:border-blue-400/40 dark:text-blue-400"
              : "border-[#E4E1D8] text-[#0F766E] dark:border-[#272F2F] dark:text-teal-400"
          }`}
        >
          {locating ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <LocateFixed className="h-3.5 w-3.5" />
          )}
        </button>

        {!engineReady && (
          <div className="absolute inset-0 flex items-center justify-center bg-[#F8F7F4]/85 dark:bg-[#0E1111]/85">
            <Loader2 className="h-6 w-6 animate-spin text-[#0F766E]" />
          </div>
        )}
      </div>
    </div>
  );
}
