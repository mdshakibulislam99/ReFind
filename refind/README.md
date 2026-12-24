# ReFind for Android

The APK includes the ReFind interface and loads it from Android app assets. Use internet access for Supabase sign-in, shared reports, photo matching, and private handover. The web project can be deployed separately.

## Build an APK

1. From the repository root, install the web dependencies with `npm install`.
2. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`, or point `REFIND_ENV_FILE` at the local ReFind environment file.
3. Build the bundled assets and the Android package.

```sh
REFIND_ENV_FILE=.env npm run build:android-assets
cd refind
flutter pub get
flutter build apk --release
```

Use the Supabase publishable or anon key. Keep service credentials and vision-provider secrets on the backend. The app uses Supabase Edge Functions for photo search and visual verification. To support email confirmation and password recovery, add `com.refind.recovery://auth/callback` to the project's Auth redirect URLs. Email delivery follows the project's SMTP configuration.

For a classroom test, install the APK on Android and sign in with the classroom account supplied separately. Open Browse to view reports, post a sample item with a photo, then use a second classroom account to search or submit a claim. The report owner approves ownership before completing the handover.
