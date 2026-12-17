# ReFind — Community Lost & Found

ReFind is a full-stack **React + TypeScript + Vite + Express** web application for recovering lost belongings and reuniting found items through visual photo matching, area and route search, and private ownership verification.

## Features

- **Discover Registry (`/`)**: Search and filter open or returned lost and found reports by intent, category, area, and status, with Grid and Split-Map layouts plus a quick photo-match upload trigger.
- **Visual Match Studio (`/match`)**:
  - **Search by photo**: Upload an item photo (auto-compressed), choose an approximate search area and radius (100 m – 5 km), optionally combine with your retraced route stops, and verify candidate matches with AI vision.
  - **Compare open cases**: Inspect context-ranked opposite-type candidates (category, color, brand/keywords, area/route proximity, and timing) side-by-side with on-demand AI visual verification.
- **Live Map & Route Retracer (`/map`)**: Interactive map (AMap Web JS with automatic OpenStreetMap/Leaflet fallback), address search, GPS pinning, and daily route stop logging to retrace where an item may have been dropped.
- **3-Step Report Wizard**: Post or edit Lost and Found cases with compressed photo uploads, map location pinning, and private ownership verification questions.
- **Case Detail & Handover Pass (`/cases/:id`)**: View photo galleries, submit private ownership verification answers, coordinate pickup in a case handover chat, approve/reject claims, and generate a deterministic 11×11 visual Handover Pass code for safe pickup.
- **My Cases & Account (`/my-cases`)**: Manage your active/returned reports, saved cases, dark mode, and match alerts. Works out of the box with local browser persistence and local accounts, or syncs to the cloud when Supabase credentials are provided.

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

- `VITE_SUPABASE_URL` & `VITE_SUPABASE_ANON_KEY` — Enables cloud authentication, persistent cloud reports/claims, and Supabase Edge Function visual search (`supabase/`). Without these, ReFind uses local browser storage and local accounts.
- `VITE_AMAP_WEB_KEY` & `VITE_AMAP_WEB_SECURITY_CODE` — Enables AMap Web JS tiles and geocoding. Without these, ReFind automatically uses OpenStreetMap/Leaflet and Nominatim.
- `ZHIPU_API_KEY` & `ZHIPU_VISION_MODEL` — Enables the server-side `POST /api/vision/verify` route for side-by-side AI visual comparison.
