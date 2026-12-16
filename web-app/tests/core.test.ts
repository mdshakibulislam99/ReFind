import test from "node:test";
import assert from "node:assert/strict";
import {
  formatDistance,
  gcj02ToWgs84,
  geoDistanceMeters,
  wgs84ToGcj02,
} from "../src/lib/geo";
import { rankCandidates } from "../src/lib/matching";
import { DEMO_FALLBACK_REPORTS } from "../src/lib/demo-data";

test("geoDistanceMeters computes realistic city distances", () => {
  const same = geoDistanceMeters(31.2304, 121.4737, 31.2304, 121.4737);
  assert.equal(same, 0);

  const apart = geoDistanceMeters(31.2304, 121.4737, 31.2394, 121.4737);
  assert.ok(apart > 950 && apart < 1050, `Expected ~1000m, got ${apart}`);
  assert.equal(formatDistance(420), "420 m");
  assert.equal(formatDistance(1550), "1.6 km");
});

test("GCJ-02 and WGS-84 round-trip accurately within ~5m", () => {
  const original = { lat: 31.2304, lng: 121.4737 };
  const gcj = wgs84ToGcj02(original.lat, original.lng);
  const back = gcj02ToWgs84(gcj.lat, gcj.lng);
  const err = geoDistanceMeters(original.lat, original.lng, back.lat, back.lng);
  assert.ok(err < 5, `Expected round-trip error < 5m, got ${err}m`);
});

test("rankCandidates prioritizes matching category, color, and route proximity", () => {
  const nowIso = new Date().toISOString();
  const ranked = rankCandidates(
    {
      targetType: "found",
      category: "electronics",
      colorName: "Black",
      brand: "Sony",
      keywords: "earbuds case",
      lat: 31.2332,
      lng: 121.4712,
      occurredAt: nowIso,
      visitedStops: [
        {
          id: "s1",
          label: "Central Metro North Gate",
          area: "Metro",
          lat: 31.2332,
          lng: 121.4712,
          visitedAt: nowIso,
          source: "map",
        },
      ],
    },
    DEMO_FALLBACK_REPORTS,
  );

  assert.ok(ranked.length >= 2);
  assert.equal(ranked[0].report.id, "demo-rf-101");
  assert.ok(ranked[0].breakdown.combinedScore >= 80);
  assert.equal(ranked[0].breakdown.matchedRouteStopLabel, "Central Metro North Gate");
});
