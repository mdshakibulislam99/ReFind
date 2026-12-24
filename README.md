# ReFind — Community Lost & Found

ReFind is a full-stack **React + TypeScript + Vite + Express** web application for recovering lost belongings and reuniting found items through visual photo matching, area and route search, and private ownership verification.

## Features

- **Discover Registry (`/`)**: Search and filter open or returned lost and found reports by intent, category, area, and status, with Grid and Split-Map layouts plus a quick photo-match upload trigger.
- **Visual Match Studio (`/match`)**:
  - **Search by photo**: Upload an item photo (auto-compressed), choose an approximate search area and radius (100 m – 5 km), optionally combine with your retraced route stops, and verify candidate matches with AI vision.
  - **Match a posted report**: Publishing a report with a photo opens its match search. The initial search looks for open reports of the opposite type and ranks candidates using visual confidence, item details, location, and incident time.
- **Live Map & Route Retracer (`/map`)**: Interactive map (AMap Web JS with automatic OpenStreetMap/Leaflet fallback), address search, GPS pinning, and daily route stop logging to retrace where an item may have been dropped.
- **3-Step Report Wizard**: Post or edit Lost and Found cases with compressed photo uploads, map location pinning, and private ownership verification questions.
- **Case Detail & Handover Pass (`/cases/:id`)**: View photo galleries, submit private ownership verification answers, coordinate pickup in a case handover chat, approve/reject claims, and issue a Handover Pass for safe pickup. Found reports require a verified, approved claim before they can be marked reunited.
- **My Cases & Account (`/my-cases`)**: Manage your active/returned reports, saved cases, dark mode, and match alerts. Uses Supabase for sign-in and account data.

## Getting Started

```bash
npm install
npm run dev
```

The Express + Vite development server runs on `http://localhost:3000`.

### Scripts

- `npm run dev` — Start Express with Vite dev middleware on port 3000
- `npm run build` — Build the React client bundle to `dist/`
- `npm run start` — Serve the production build via `node server.ts`
- `npm run lint` / `npm run typecheck` — Run TypeScript type checking (`tsc --noEmit`)

## Optional Environment Variables

Copy `.env.example` to `.env` if you want to enable optional cloud services:

- `VITE_SUPABASE_URL` & `VITE_SUPABASE_ANON_KEY` — Enables cloud authentication, persistent cloud reports/claims, and Supabase Edge Function visual search (`supabase/`). Sign-in and publishing require this configuration.
- `VITE_AMAP_WEB_KEY` & `VITE_AMAP_WEB_SECURITY_CODE` — Enables AMap Web JS tiles and geocoding. Without these, ReFind automatically uses OpenStreetMap/Leaflet and Nominatim.
- `ZHIPU_API_KEY` & `ZHIPU_VISION_MODEL` — Enables the server-side `POST /api/vision/verify` route for side-by-side AI visual comparison.


## Android prototype

The [Android client](refind/README.md) uses the same web interface and backend. It can run against the local development server from an Android emulator or connect to an HTTPS deployment.

## Matching evaluation

Run `npm run eval:matching -- --self-test` to check ranking and report eligibility, or run `npm run eval:matching -- --baseline` to measure the staged details-only baseline. Neither command contacts the vision provider. With the web server and vision provider configured, run `npm run eval:matching` to compare the details-only baseline with combined ranking. Pass a ReFind server URL as an optional argument.

The evaluation uses three labelled headphone/earbud queries and three candidate photos from the bundled demo assets. A cropped, brightness-adjusted version of each photo represents its query, with the original labelled relevant and the other items labelled irrelevant. Both methods rank the same pool. The script prints Precision@K and Recall@K for K = 1, 2, and 3, as well as the candidates that meet the exact-match threshold. The small staged set checks ranking behavior under crop and lighting changes. It cannot estimate campus recovery rates or performance on independently captured photos.

A run on December 24, 2026 used ReFind's Zhipu BigModel integration. The combined ranking put the labelled candidate first in all three queries, compared with two for the details-only baseline. All three labelled candidates met the exact-match threshold.

| K | Details-only Precision@K | Details-only Recall@K | Combined Precision@K | Combined Recall@K |
|---|---:|---:|---:|---:|
| 1 | 0.667 | 0.667 | 1.000 | 1.000 |
| 2 | 0.500 | 1.000 | 0.500 | 1.000 |
| 3 | 0.333 | 1.000 | 0.333 | 1.000 |

## Updating an existing deployment

Apply `supabase/migrations/20261224000000_verified_handover_resolution.sql` and deploy the updated `index-report` function alongside the web app so the database and the reporting interface enforce the same handover rules.
