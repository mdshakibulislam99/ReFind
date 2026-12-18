import assert from "node:assert/strict";
import test from "node:test";
import { redactLostReport, redactPublicReport } from "./public_report.ts";

test("lost reports share item details but redact precise and private fields", () => {
  const report = redactLostReport({
    type: "lost",
    title: "Blue backpack",
    description: "Contains a red notebook",
    lat: 37.566512,
    lng: 126.978001,
    buildingId: "specific-building",
    locationNote: "Room 204, under the desk",
    x: 512,
    y: 230,
    routeZoneIds: ["private-route"],
    verificationQuestion: "What is inside the side pocket?",
    privateProofNote: "Sticker with initials AB under flap",
    contactPreference: "in_app_chat",
    rewardOffered: true,
    rewardLabel: "$20",
    verifiedByCurrentUser: true,
    claimStatus: "approved",
    handoverCode: "HND-12345678",
    messages: [{ body: "Meet me at my home." }],
    resolutionNote: "Private resolution detail",
    photos: [{ remoteUrl: "https://example.test/photo" }],
  });

  assert.equal(report.title, "Blue backpack");
  assert.equal(report.description, "Contains a red notebook");
  assert.deepEqual(report.photos, [
    { remoteUrl: "https://example.test/photo" },
  ]);
  assert.equal(report.lat, 37.57);
  assert.equal(report.lng, 126.98);
  assert.equal(report.buildingId, "");
  assert.equal(report.locationNote, "Approximate area");
  assert.deepEqual(report.routeZoneIds, []);
  assert.equal(report.verificationQuestion, "");
  assert.equal(report.privateProofNote, "");
  assert.equal(report.contactPreference, "in_app_chat");
  assert.equal(report.rewardOffered, true);
  assert.equal(report.rewardLabel, "$20");
  assert.equal(report.verifiedByCurrentUser, false);
  assert.equal(report.claimStatus, "none");
  assert.equal(report.handoverCode, null);
  assert.deepEqual(report.messages, []);
  assert.equal(report.resolutionNote, null);
});

test("found reports retain their existing public representation", () => {
  const report = {
    type: "found",
    lat: 37.566512,
    lng: 126.978001,
    verificationQuestion: "Describe the item",
  };

  assert.equal(redactLostReport(report), report);
});

test("guest listings redact sensitive location and claim fields for both types", () => {
  const report = redactPublicReport({
    type: "found",
    title: "Wallet",
    lat: 37.566512,
    lng: 126.978001,
    locationNote: "Exact counter location",
    verificationQuestion: "What is inside?",
    messages: [{ body: "Private message" }],
  });

  assert.equal(report.title, "Wallet");
  assert.equal(report.lat, 37.57);
  assert.equal(report.lng, 126.98);
  assert.equal(report.locationNote, "Approximate area");
  assert.equal(report.verificationQuestion, "");
  assert.deepEqual(report.messages, []);
});

test("lost reports with invalid coordinates fail instead of leaking exact data", () => {
  assert.throws(
    () => redactLostReport({ type: "lost", lat: "37.566512", lng: 126.978001 }),
    /latitude is invalid/,
  );
});
