import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { rankCandidates } from "../src/lib/matching.ts";
import type { ItemReport } from "../src/types/refind.ts";

const photos = [
  {
    id: "silver-trim",
    title: "Black wireless headphones",
    path: "public/images/item_headphones_lost.jpg",
    color: "Black",
  },
  {
    id: "all-black",
    title: "Black wireless headphones",
    path: "src/assets/images/onboarding_headphones_clean_1797620406364.jpg",
    color: "Black",
  },
  {
    id: "earbuds",
    title: "White wireless earbuds",
    path: "public/images/item_earbuds_found.jpg",
    color: "White",
  },
] as const;

const occurredAt = "2026-10-20T11:00:00Z";
const area = { lat: 30.268, lng: 120.122 };

const scenarios = [
  { photo: photos[0], relevant: "silver-trim", farther: "silver-trim", targetType: "found", brightness: 0.84 },
  { photo: photos[1], relevant: "all-black", farther: "silver-trim", targetType: "lost", brightness: 1.16 },
  { photo: photos[2], relevant: "earbuds", farther: "earbuds", targetType: "found", brightness: 0.9 },
] as const;

function reportsFor(scenario: (typeof scenarios)[number]): ItemReport[] {
  return photos.map((photo) => {
    const farther = photo.id === scenario.farther;
    return {
      id: photo.id,
      caseCode: photo.id,
      type: scenario.targetType,
      status: "open",
      title: photo.title,
      category: "electronics",
      colorName: photo.color,
      colorValue: 0,
      brand: "Unbranded",
      description: "Wireless audio accessory",
      photos: [],
      visualTags: [],
      buildingId: "",
      locationNote: "Campus assessment area",
      x: 0,
      y: 0,
      lat: area.lat + (farther ? 0.007 : 0.0008),
      lng: area.lng,
      occurredAt: farther ? "2026-10-19T11:00:00Z" : occurredAt,
      createdAt: occurredAt,
      routeZoneIds: [],
      reporterName: "Staged tester",
      reporterId: "staged-tester",
      isMine: false,
      verificationQuestion: "",
      verifiedByCurrentUser: false,
      claimStatus: "none",
      flagged: false,
      messages: [],
    };
  });
}

function queryFor(scenario: (typeof scenarios)[number]) {
  return {
    ...area,
    category: "electronics",
    colorName: scenario.photo.color,
    keywords: scenario.photo.title,
    occurredAt,
    targetType: scenario.targetType,
  };
}

async function image(path: string, brightness?: number): Promise<string> {
  const input = fileURLToPath(new URL(`../${path}`, import.meta.url));
  if (brightness === undefined) {
    return (await sharp(input).resize({ width: 640 }).jpeg({ quality: 80 }).toBuffer())
      .toString("base64");
  }
  const { width, height } = await sharp(input).metadata();
  const left = Math.floor(width * 0.06);
  const top = Math.floor(height * 0.06);
  return (
    await sharp(input)
      .extract({ left, top, width: width - 2 * left, height: height - 2 * top })
      .resize({ width: 640 })
      .modulate({ brightness })
      .jpeg({ quality: 72 })
      .toBuffer()
  ).toString("base64");
}

type EvaluationResult = {
  relevant: string;
  details: string[];
  combined: string[];
  exact: string[];
  models: string[];
};

async function evaluate(baseUrl: string): Promise<EvaluationResult[]> {
  const endpoint = new URL("/api/vision/verify", baseUrl);
  const candidateImages = new Map<string, string>(await Promise.all(
    photos.map(async (photo) => [photo.id, await image(photo.path)] as const),
  ));
  const results: EvaluationResult[] = [];
  for (const scenario of scenarios) {
    const queryImage = await image(scenario.photo.path, scenario.brightness);
    const reports = reportsFor(scenario);
    const verdicts = await Promise.all(reports.map(async (report) => {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          queryImageBase64: queryImage,
          queryMimeType: "image/jpeg",
          candidateImageBase64: candidateImages.get(report.id),
          candidateMimeType: "image/jpeg",
          queryTitle: scenario.photo.title,
          candidateTitle: report.title,
          region: "CN",
          preferBigModel: true,
        }),
        signal: AbortSignal.timeout(90_000),
      });
      const verdict = await response.json();
      if (!response.ok || typeof verdict.confidence !== "number" ||
          !Number.isFinite(verdict.confidence)) {
        throw new Error(
          `Vision request for ${scenario.relevant}/${report.id} failed (${response.status}). ${verdict.error ?? "No confidence returned."}`,
        );
      }
      return {
        id: report.id,
        confidence: verdict.confidence as number,
        exact: verdict.is_same_item === true && verdict.verdict === "Exact Match" && verdict.confidence >= 90,
        model: typeof verdict.model === "string" ? verdict.model as string : "",
      };
    }));
    const query = queryFor(scenario);
    const details = rankDetails(scenario);
    const combined = rankCandidates(
      query,
      reports,
      new Map(verdicts.map(({ id, confidence }) => [id, confidence])),
    ).map(({ report }) => report.id);
    results.push({
      relevant: scenario.relevant,
      details,
      combined,
      exact: verdicts.filter((verdict) => verdict.exact).map((verdict) => verdict.id),
      models: [...new Set(verdicts.map((verdict) => verdict.model).filter(Boolean))],
    });
  }
  return results;
}

function meanMetrics(results: { relevant: string; ranking: string[] }[], k: number) {
  // Each query has one labelled relevant report.
  const hits = results.filter((result) => result.ranking.slice(0, k).includes(result.relevant)).length;
  return { "Precision@K": (hits / (results.length * k)).toFixed(3), "Recall@K": (hits / results.length).toFixed(3) };
}

const rankDetails = (scenario: (typeof scenarios)[number]) =>
  rankCandidates(queryFor(scenario), reportsFor(scenario)).map(({ report }) => report.id);

if (process.argv[2] === "--self-test") {
  const scenario = scenarios[0];
  const reports = reportsFor(scenario);
  const query = queryFor(scenario);
  const scores = new Map([["silver-trim", 98], ["all-black", 74], ["earbuds", 10]]);
  assert.equal(rankCandidates(query, reports)[0]?.report.id, "all-black");
  assert.equal(rankCandidates(query, reports, scores)[0]?.report.id, "silver-trim");
  assert.equal(rankCandidates(query, reports, scores)[0]?.breakdown.visualScore, 98);
  assert.equal(rankCandidates({ ...query, targetType: "lost" }, reports, scores).length, 0);
  const combined = rankCandidates(query, [
    ...reports,
    { ...reports[0], id: "resolved", status: "reunited" },
  ], scores);
  assert.equal(combined.length, reports.length);
  console.log("Matching checks passed.");
} else if (process.argv[2] === "--baseline") {
  const results = scenarios.map((scenario) => ({
    relevant: scenario.relevant,
    ranking: rankDetails(scenario),
  }));
  console.table([1, 2, 3].map((k) => ({ K: k, ...meanMetrics(results, k) })));
} else {
  const results = await evaluate(process.argv[2] ?? "http://127.0.0.1:3000");
  console.log("Rankings by query");
  console.table(results.map((result) => ({
    expected: result.relevant,
    details: result.details.join(", "),
    combined: result.combined.join(", "),
    exact: result.exact.join(", "),
    model: result.models.join(", "),
  })));
  console.log("Macro-averaged ranking metrics");
  console.table([1, 2, 3].flatMap((k) => (["details", "combined"] as const).map((method) => {
    const rankings = results.map((result) => ({ relevant: result.relevant, ranking: result[method] }));
    return { K: k, method, ...meanMetrics(rankings, k) };
  })));
}
