# ReFind — Location-Aware Lost & Found

ReFind is a cross-platform Flutter lost-and-found recovery application for general locations. People can choose any map point or search for a place when reporting or searching for an item; GPS is used only when they explicitly request their current location. The repository still includes campus demo reports and a campus-styled map, but those examples are not location limits or defaults for reports.

ReFind combines visual item matching, contextual proximity/time scoring, visited-route context, and private ownership verification. Live GPS requires location permission from the browser or device.

Photo matching uses BigModel as the primary decision-maker. Without Supabase, the app checks locally available report photos through the configured vision proxy. With Supabase, it searches a cached visual-profile index, then asks BigModel to verify only a small shortlist. Local visual/context rankings are shown only if AI search fails; a successful AI search with no positive decision reports no confirmed match in the searched candidates. AI confidence is model-reported, not a calibrated probability. Always verify a claimant using item-specific details.

## Key Features

- **Recovery Registry (`Discover`)**: Full-width responsive browsing with live search, status segmentation (`All Cases`, `Lost`, `Found`, `Reunited`), location and category filters, and quick reporting actions.
- **Visual Match Studio (`Visual Match`)**: Select a search area on the map or search for a place, then check open report photos with BigModel. Local visual/context rankings are a fallback for AI errors; a successful scan with no positive verdict shows “Nothing found.” Also supports report comparison and route context.
- **Map & Route Retracer (`Campus Map`)**: Shows report pins and visited-route context. Campus landmarks and sample reports are illustrative demo content, not a required region.
- **3-Step Reporting & Private Ownership Verification**: Upload up to 4 item photos, select any approximate map point or place and time window, and set a private verification question that claimants must answer before proceeding with a handover.
- **My Cases & Account (`My Cases`)**: Manage your published reports, confirm reunions, switch between Student Profile and Guest mode, toggle Light/Dark themes, and inspect handover conversations.

## AMap (高德地图) Configuration

ReFind renders live AMap (GCJ-02) standard and satellite maps when configured. AMap provides the best place-search coverage in China; global place search uses the app's general geocoding fallback where available. To enable the official **AMap Web JS API v2.0** (`AMap.Map`, `AMap.PlaceSearch`, `AMap.Geocoder`, `AMap.Geolocation`) with your AMap key, pass your credentials via `--dart-define` (see `.env.example`):

Location selection does not request GPS automatically. Users can pan and tap the map, search for a place, or explicitly tap the GPS control.

```sh
flutter run -d chrome \
  --dart-define=AMAP_WEB_KEY=your_amap_web_js_key \
  --dart-define=AMAP_WEB_SECURITY_CODE=your_amap_security_jscode
```

## Run & Check

```sh
flutter pub get
flutter analyze
flutter build web
```

## BigModel Vision Verification

For local development without Supabase, the app uses Zhipu BigModel (`glm-4v-flash`) through the local proxy. Add `ZHIPU_API_KEY` to your ignored `.env` file and start ReFind with:

```sh
dart run tool/run_dev.dart
```

The runner starts the local proxy and keeps the key out of the web bundle. In local-only mode, uploading a search photo checks open report photos sequentially. Only explicit AI-positive decisions are shown as matches. If a request or structured AI response fails, it clearly falls back to local rankings. These calls may be subject to provider rate limits or usage costs.

For hosted deployments, run the proxy behind authentication and rate limiting, bind it only where needed, and set `ALLOWED_ORIGIN` to the exact app origin.

## Supabase Visual Search Setup

The Supabase integration stores report photos in a private bucket, asks BigModel to create a visual profile once per changed report photo, and retrieves a bounded shortlist using visual-profile similarity plus the selected loss-area radius and visited-route stops. BigModel then verifies at most four nearby/route candidates and four visually similar candidates outside that area. This avoids scanning every report on each search, but **the shortlist is not exhaustive**: a missed result can be unindexed or rank below the retrieval limit. The visual profile is descriptive metadata, not a learned image embedding.

1. Create a Supabase project and enable **Anonymous Sign-Ins** under Authentication settings.
2. Install the Supabase CLI, log in, then link the project and apply the migration:

   ```sh
   supabase login
   supabase link --project-ref YOUR_PROJECT_REF
   supabase db push
   ```

3. In the Supabase dashboard, add Edge Function secrets `ZHIPU_API_KEY` and (optionally) `ZHIPU_VISION_MODEL`. Keep the BigModel key server-side; never add a service-role key to the app or a `--dart-define`.
4. Deploy the Edge Functions:

   ```sh
   supabase functions deploy index-report
   supabase functions deploy search-photo
   supabase functions deploy verify-photo
   supabase functions deploy delete-report
   ```

5. Copy `.env.supabase.example` to the ignored `.env.supabase`, then set the project URL and **public anon key**. Build/run with:

   ```sh
   flutter run -d chrome --dart-define-from-file=.env.supabase
   ```

New and edited reports are uploaded and indexed when saved. Reports already stored in this app's local browser/device are not automatically uploaded; re-save those reports after configuring Supabase if you want them indexed. Photos remain private in Storage, and signed links are short-lived. The app creates an anonymous Supabase session; this is device-scoped and does not provide cross-device account recovery or a complete cloud claim/handover workflow.

Before public launch, add rate limiting and abuse controls for anonymous sign-ups and BigModel Edge Function calls. Searching can use up to one query-profile call plus eight candidate-verification calls; indexing uses one profile call per new/changed report photo. A successful zero-match response means no confirmed match was found in the retrieved shortlist, not proof that no report exists.

## Production AMap Setup

The web build does not contain any AMap credentials. Configure an AMap Web JS API key before launch:

```sh
flutter build web \
  --dart-define=AMAP_WEB_KEY=your_amap_web_js_key \
  --dart-define=AMAP_WEB_SECURITY_CODE=your_amap_security_jscode
```

For a prebuilt/static deployment, set `window.__REFIND_AMAP_CONFIG__` in `web/index.html` or inject the same global at runtime. The official AMap JS SDK is then used for real tiles, search, geocoding, satellite view, and GPS positioning. Without a key, the app uses OpenStreetMap tiles as a development fallback.
