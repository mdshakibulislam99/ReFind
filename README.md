# ReFind — Smart Campus Lost & Found Recovery System

ReFind is a cross-platform Flutter lost-and-found recovery application designed for university campuses. It combines visual item matching, contextual proximity/time scoring, interactive campus route retracing, and private ownership verification into one unified workflow.

## Key Features

- **Campus Recovery Registry (`Discover`)**: Full-width responsive browsing with live search, status segmentation (`All Cases`, `Lost`, `Found`, `Reunited`), campus building filter, category filters, and quick reporting actions.
- **Visual Match Studio (`Visual Match`)**: Ranks opposite-type active reports using Combined Visual + Context scoring (`55%` visual traits + `45%` category/color/proximity/time) alongside a live **Baseline (Details Only)** comparison toggle, custom photo upload, and a staged **Precision@K / Recall@K Benchmark Lab**.
- **Interactive Campus Map & Route Retracer (`Campus Map`)**: Architectural campus map with 8 campus landmarks, clickable Lost/Found pins, and a 3-point Route Retracer (`Start → Stop → Destination`) that highlights your walking corridor and filters nearby items within 115m.
- **3-Step Reporting & Private Ownership Verification**: Upload up to 4 item photos, pick an approximate campus building zone and time window, and set a private verification question that claimants must answer before unlocking the safe campus handover thread.
- **My Cases & Account (`My Cases`)**: Manage your published reports, confirm reunions, switch between Student Profile and Guest mode, toggle Light/Dark themes, and inspect handover conversations.

## Run & Check

```sh
flutter pub get
flutter analyze
flutter build web
```
