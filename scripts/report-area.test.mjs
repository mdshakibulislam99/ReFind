import assert from "node:assert/strict";
import test from "node:test";
import { reportOverlapsArea, geoDistanceMeters } from "../src/lib/geo.ts";
import { redactLostReport } from "../supabase/functions/_shared/public_report.ts";

const center = { lat: 31.2348, lng: 121.4548 };
const original = { ...center, isMine: true, type: "lost", locationNote: "Desk" };
const publicCopy = redactLostReport({ ...original, isMine: false });

test("the same 200 m search includes both the owner's pin and the public area", () => {
  assert.ok(geoDistanceMeters(center.lat, center.lng, publicCopy.lat, publicCopy.lng) > 500);
  assert.equal(reportOverlapsArea(original, center, 200), true);
  assert.equal(reportOverlapsArea(publicCopy, center, 200), true);
  assert.equal(reportOverlapsArea(publicCopy, { ...center, lat: 31.236 }, 200), true);
  assert.equal(reportOverlapsArea(publicCopy, { ...center, lat: 31.24 }, 200), false);
});

test("precise locations keep the selected radius and invalid coordinates are excluded", () => {
  assert.equal(reportOverlapsArea({ ...publicCopy, isMine: true }, center, 200), false);
  assert.equal(reportOverlapsArea({ ...publicCopy, locationNote: "Desk" }, center, 200), false);
  assert.equal(reportOverlapsArea({ ...publicCopy, lat: NaN }, center, 200), false);
});
