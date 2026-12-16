# ReFind — Location-Aware Lost & Found

ReFind is a cross-platform Flutter lost-and-found recovery application for general locations. People can choose any map point or search for a place when reporting or searching for an item; GPS is used only when they explicitly request their current location. The repository still includes campus demo reports and a campus-styled map, but those examples are not location limits or defaults for reports.

ReFind combines visual item matching, contextual proximity/time scoring, visited-route context, and private ownership verification. Live GPS requires location permission from the browser or device.

Photo matching uses BigModel as the primary decision-maker. Without Supabase, the app checks locally available report photos through the configured vision proxy. With Supabase, it searches a cached visual-profile index, then asks BigModel to verify only a small shortlist. Local visual/context rankings are shown only if AI search fails; a successful AI search with no positive decision reports no confirmed match in the searched candidates. AI confidence is model-reported, not a calibrated probability. Always verify a claimant using item-specific details.

## Key Features

- **Recovery Registry (`Discover`)**: Full-width responsive browsing with live search, status segmentation (`All Cases`, `Lost`, `Found`, `Reunited`), category filters, and quick reporting actions. The area filter selects any map point by search, tap, or GPS and filters reports within a 1–50 km radius.
- **Visual Match Studio (`Visual Match`)**: Select a search area on the map or search for a place, then check open report photos with BigModel. Local visual/context rankings are a fallback for AI errors; a successful scan with no positive verdict shows “Nothing found.” Also supports report comparison and route context.
- **Map & Route Retracer (`Campus Map`)**: Shows report pins and visited-route context. Campus landmarks and sample reports are illustrative demo content, not a required region.
- **3-Step Reporting & Private Ownership Verification**: Upload up to 4 item photos, select any approximate map point or place and time window, and set a private verification question that claimants must answer before proceeding with a handover.
- **My Cases & Account (`My Cases`)**: Manage reports saved to your account, confirm reunions, sign in/out, toggle Light/Dark themes, and inspect handover conversations.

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

The runner starts the local proxy and keeps the key out of the web bundle. It parses `.env.supabase` as `KEY=value` lines and passes the Supabase URL and public anon key to Flutter as Dart defines. Chrome runs on port `8080` by default so the same browser origin can restore its auth session after a restart; override this with `FLUTTER_WEB_PORT` in `.env` or `--web-port`. Without Supabase configuration, account creation is local to the browser and does not create a cloud account.

In local-only mode, uploading a search photo checks open report photos sequentially. Only explicit AI-positive decisions are shown as matches. If a request or structured AI response fails, it clearly falls back to local rankings. These calls may be subject to provider rate limits or usage costs.

For hosted deployments, run the proxy behind authentication and rate limiting, bind it only where needed, and set `ALLOWED_ORIGIN` to the exact app origin.

## Supabase Visual Search Setup

The Supabase integration stores report photos in a private bucket, asks BigModel to create a visual profile once per changed report photo, and retrieves a bounded shortlist using visual-profile similarity plus the selected loss-area radius and visited-route stops. BigModel then verifies at most four nearby/route candidates and four visually similar candidates outside that area. This avoids scanning every report on each search, but **the shortlist is not exhaustive**: a missed result can be unindexed or rank below the retrieval limit. The visual profile is descriptive metadata, not a learned image embedding.

1. Create a Supabase project and enable **Email** sign-in under Authentication providers. ReFind uses Supabase Auth for real email/password accounts; it does not create anonymous accounts for cloud features. Decide whether email confirmation should be required, and configure production SMTP so verification and password-recovery messages are deliverable. Set the Supabase Site URL and allow-list the app's local and deployed origins so recovery links return to ReFind.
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
   supabase functions deploy browse-reports
   supabase functions deploy search-photo
   supabase functions deploy verify-photo
   supabase functions deploy delete-report
   ```

5. Copy `.env.supabase.example` to the ignored `.env.supabase`, then set the project URL and **public anon key**. For local development, start the app with:

   ```sh
   dart run tool/run_dev.dart
   ```

   For direct Flutter commands, pass those values with `--dart-define=SUPABASE_URL=...` and `--dart-define=SUPABASE_ANON_KEY=...`. `--dart-define-from-file` requires JSON and cannot read the `KEY=value` format used by `.env.supabase`.

Users must create an account or sign in before creating reports, claiming items, or running cloud photo search. Each report's full private data is saved under its authenticated account with row-level security; its photos are stored privately and indexed once for visual retrieval. On sign-in, the app restores the account's reports, claims, and conversations. Guests can browse the 50 newest open lost and found listings; photos and item details are shown with coordinates rounded to an approximate area. Exact location notes, route details, verification questions, and claim conversations are not included in the guest view. Guest browsing is limited to 60 requests per hour per hashed client address. Verification answers and handover messages are readable only by the report owner and claimant.

The account workspace also syncs saved reports, visited routes, match alerts, and preferences across devices. On the first cloud sign-in, the app merges the existing device's saved state and attempts to migrate user-created local reports. Reports whose original photo bytes are no longer available are not silently discarded: the account screen reports the migration error and provides a retry action. Built-in demo reports are never migrated as user-owned data.

BigModel-backed Edge Functions enforce per-account hourly limits: 80 report-index requests, 30 searches, 250 verifications, and 120 browse requests. Configure Supabase Auth's email confirmation, production SMTP, CAPTCHA/abuse controls, and alerting before public launch. Searching can use up to one query-profile call plus eight candidate-verification calls; indexing uses one profile call per new/changed report photo. A successful zero-match response means no confirmed match was found in the retrieved shortlist, not proof that no report exists.

## Privacy Policy

`web/privacy-policy.html` is a draft policy page included in the web build. Replace every bracketed field and verify the data-retention, account-deletion, provider, and legal details before publishing it. The Android store listing needs a publicly accessible privacy-policy URL; the repository page alone is not that URL.

## Android Release

The Android package ID is `com.refind.refind`. Release builds require a private upload keystore; they intentionally fail instead of using the debug signing key. Generate and protect an upload keystore outside version control, then create the ignored signing file:

```sh
keytool -genkey -v -keystore android/upload-keystore.jks \
  -keyalg RSA -keysize 2048 -validity 10000 -alias upload
cp android/key.properties.example android/key.properties
```

Set the actual store/key passwords in `android/key.properties`, keep both it and the keystore backed up securely, and replace the placeholder values when building with the Supabase URL and public anon key from your build environment:

```sh
flutter build appbundle --release \
  --dart-define=SUPABASE_URL=https://your-project-ref.supabase.co \
  --dart-define=SUPABASE_ANON_KEY=your-public-anon-key
```

The repository currently has Android and web targets; it has no iOS project scaffold or store-signing setup.

## Production AMap Setup

The web build must contain the AMap Web JS API key and security code. Restrict the key to the production domain in the AMap console, and pass only those public client credentials at build time:

```sh
flutter build web \
  --dart-define=SUPABASE_URL=https://your-project-ref.supabase.co \
  --dart-define=SUPABASE_ANON_KEY=your-public-anon-key \
  --dart-define=AMAP_WEB_KEY=your_amap_web_js_key \
  --dart-define=AMAP_WEB_SECURITY_CODE=your_amap_security_jscode
```

Do not pass `.env` to Flutter as a define file: it contains the server-only `ZHIPU_API_KEY`. For a prebuilt/static deployment, set `window.__REFIND_AMAP_CONFIG__` at runtime without including server credentials. The official AMap JS SDK is then used for real tiles, search, geocoding, satellite view, and GPS positioning. Without a key, the app uses OpenStreetMap tiles as a development fallback.
