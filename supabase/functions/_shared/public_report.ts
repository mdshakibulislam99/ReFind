export function redactLostReport(
  report: Record<string, unknown>,
): Record<string, unknown> {
  if (report.type !== "lost") return report;

  return redactPublicReport(report);
}

export function redactPublicReport(
  report: Record<string, unknown>,
): Record<string, unknown> {
  if (report.type !== "lost" && report.type !== "found") return report;

  const lat = readCoordinate(report.lat, -90, 90, "latitude");
  const lng = readCoordinate(report.lng, -180, 180, "longitude");
  return {
    ...report,
    buildingId: "",
    locationNote: "Approximate area",
    x: 175,
    y: 120,
    lat: Math.round(lat * 100) / 100,
    lng: Math.round(lng * 100) / 100,
    routeZoneIds: [],
    verificationQuestion: "",
    privateProofNote: "",
    custodyLocation: "",
    verifiedByCurrentUser: false,
    claimStatus: "none",
    handoverCode: null,
    messages: [],
    resolvedAt: null,
    resolutionNote: null,
    flagged: false,
    flagReason: null,
  };
}

function readCoordinate(
  value: unknown,
  minimum: number,
  maximum: number,
  name: string,
): number {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < minimum ||
    value > maximum
  ) {
    throw new Error(`Lost report ${name} is invalid.`);
  }
  return value;
}
