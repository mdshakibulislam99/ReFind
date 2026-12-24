# ReFind for Android

This Flutter client loads the deployed ReFind web app in Android's system WebView. It uses the same reports, accounts, matching service, and interface. It connects the web forms to Android's photo picker and camera and asks for location permission when the app requests it.

## Run locally

1. Start the web app from the parent directory with `npm run dev`. A working Supabase configuration is required for sign-in and report actions.
2. Start an Android emulator. In this directory, run `flutter pub get` and `flutter run`. Debug builds default to `http://10.0.2.2:3000`, the emulator's address for the host machine.
3. To test on a physical device, point the client at an existing HTTPS deployment.

```sh
flutter run --dart-define=REFIND_WEB_URL=https://your-refind-host
flutter build apk --dart-define=REFIND_WEB_URL=https://your-refind-host
```

Use the same HTTPS deployment URL for the Supabase authentication redirect configuration. Android WebView geolocation requires a secure origin, so test device location against HTTPS.

Run `flutter test` to check URL handling. For a device smoke test, open the app, sign in, choose and capture a photo, publish a report, review the suggested matches, complete an approved handover, and verify Android back navigation.
