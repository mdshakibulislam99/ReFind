import 'dart:convert';
import 'dart:typed_data';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:latlong2/latlong.dart';
import 'package:refind/data/campus_data.dart';
import 'package:refind/main.dart';
import 'package:refind/models/refind_models.dart';
import 'package:refind/services/amap_geo_service.dart';
import 'package:refind/services/local_storage_service.dart';
import 'package:refind/services/visual_feature_engine.dart';
import 'package:refind/services/zhipu_vision_service.dart';
import 'package:refind/state/refind_store.dart';

/// Builds a synthetic 64x64 RGBA raster containing a centered object shape
/// on a light table background so pixel-vision descriptors can be unit tested
/// deterministically.
Uint8List _makeSyntheticRgba({
  required Color bg,
  required Color fg,
  required bool verticalCylinder,
  int brightnessShift = 0,
  bool flipHorizontal = false,
}) {
  const w = 64;
  const h = 64;
  final out = Uint8List(w * h * 4);
  int clampByte(int v) => v.clamp(0, 255);

  final bgR = (bg.r * 255).round();
  final bgG = (bg.g * 255).round();
  final bgB = (bg.b * 255).round();
  final fgR = (fg.r * 255).round();
  final fgG = (fg.g * 255).round();
  final fgB = (fg.b * 255).round();

  for (var y = 0; y < h; y++) {
    for (var x = 0; x < w; x++) {
      final sx = flipHorizontal ? (w - 1 - x) : x;
      final bool isObject;
      if (verticalCylinder) {
        // Tall vertical bottle silhouette with bright decal band near bottom
        isObject = sx >= 22 && sx <= 42 && y >= 8 && y <= 56;
      } else {
        // Wide horizontal object with diagonal strap lines
        isObject = sx >= 6 && sx <= 58 && y >= 22 && y <= 46;
      }

      int r = isObject ? fgR : bgR;
      int g = isObject ? fgG : bgG;
      int b = isObject ? fgB : bgB;

      // Add distinctive white sticker stripe on left side of cylinder
      if (verticalCylinder && isObject && y >= 42 && y <= 47 && sx >= 24 && sx <= 34) {
        r = 240;
        g = 240;
        b = 240;
      }

      final off = (y * w + x) * 4;
      out[off] = clampByte(r + brightnessShift);
      out[off + 1] = clampByte(g + brightnessShift);
      out[off + 2] = clampByte(b + brightnessShift);
      out[off + 3] = 255;
    }
  }
  return out;
}

void main() {
  group('VisualFeatureEngine real pixel-level image matching', () {
    test('scores identical, flipped, and lighting-shifted objects high and rejects distinct products', () {
      final bottleRgba = _makeSyntheticRgba(
        bg: const Color(0xFFF0F2F5),
        fg: const Color(0xFF1E3A5F),
        verticalCylinder: true,
      );
      final bottleLitFlippedRgba = _makeSyntheticRgba(
        bg: const Color(0xFFF0F2F5),
        fg: const Color(0xFF1E3A5F),
        verticalCylinder: true,
        brightnessShift: 16,
        flipHorizontal: true,
      );
      final greenUmbrellaRgba = _makeSyntheticRgba(
        bg: const Color(0xFFEAEAEA),
        fg: const Color(0xFF1B5E3C),
        verticalCylinder: false,
      );

      final sigA = VisualFeatureEngine.extractFromRgba(
        bottleRgba,
        width: 64,
        height: 64,
        key: 'bottle-a',
      );
      final sigAFlipped = VisualFeatureEngine.extractFromRgba(
        bottleLitFlippedRgba,
        width: 64,
        height: 64,
        key: 'bottle-a-flipped',
      );
      final sigB = VisualFeatureEngine.extractFromRgba(
        greenUmbrellaRgba,
        width: 64,
        height: 64,
        key: 'umbrella-b',
      );

      expect(sigA.detectedColorName, equals('Navy'));
      expect(sigB.detectedColorName, equals('Forest Green'));

      final sameProduct = VisualFeatureEngine.compare(sigA, sigAFlipped);
      final diffProduct = VisualFeatureEngine.compare(sigA, sigB);

      expect(sameProduct.overallScore, greaterThanOrEqualTo(80));
      expect(diffProduct.overallScore, lessThan(sameProduct.overallScore - 20));
      expect(sameProduct.shapeScore, greaterThan(diffProduct.shapeScore));
      expect(sameProduct.colorScore, greaterThan(diffProduct.colorScore));
    });

    test('ranks visually matching product #1 purely from pixel signatures even with no category filter', () {
      final reports = buildInitialReports();
      final querySig = VisualFeatureEngine.extractFromRgba(
        _makeSyntheticRgba(
          bg: const Color(0xFFF0F2F5),
          fg: const Color(0xFF1B5E3C),
          verticalCylinder: false,
        ),
        width: 64,
        height: 64,
        key: 'query-green',
      );

      final candidateSigs = <String, VisualSignature>{
        'rep-102': VisualFeatureEngine.extractFromRgba(
          _makeSyntheticRgba(
            bg: const Color(0xFFF0F2F5),
            fg: const Color(0xFF1E3A5F),
            verticalCylinder: true,
          ),
          width: 64,
          height: 64,
          key: 'cand-bottle',
        ),
        'rep-105': VisualFeatureEngine.extractFromRgba(
          _makeSyntheticRgba(
            bg: const Color(0xFFF0F2F5),
            fg: const Color(0xFF1B5E3C),
            verticalCylinder: false,
            brightnessShift: 10,
          ),
          width: 64,
          height: 64,
          key: 'cand-umbrella',
        ),
      };

      final ranked = MatchEngine.rankCandidates(
        query: MatchQuerySpec(
          queryType: ReportType.lost,
          title: 'Uploaded photo',
          category: null, // Pure visual search across all categories
          colorName: querySig.detectedColorName,
          buildingId: 'central-library',
          x: 175,
          y: 120,
          occurredAt: DateTime.now().subtract(const Duration(hours: 2)),
        ),
        allReports: reports,
        combinedMode: true,
        querySignature: querySig,
        candidateSignatures: candidateSigs,
      );

      expect(ranked.first.report.id, equals('rep-105'));
      expect(ranked.first.breakdown.pixelMatched, isTrue);
      expect(ranked.first.breakdown.colorSimScore, greaterThanOrEqualTo(75));
      expect(ranked.first.breakdown.shapeSimScore, greaterThanOrEqualTo(85));
    });
  });

  group('AmapGeoService coordinate transforms & geocoding', () {
    test('WGS-84 to GCJ-02 shifts China coordinates and round-trips accurately', () {
      const hangzhouWgs = LatLng(30.3042, 120.0865);
      final gcj = AmapGeoService.wgs84ToGcj02(hangzhouWgs);
      final shiftMeters = geoDistanceMeters(
        hangzhouWgs.latitude,
        hangzhouWgs.longitude,
        gcj.latitude,
        gcj.longitude,
      );
      // China GCJ-02 offset is typically ~100m–700m
      expect(shiftMeters, greaterThan(50));
      expect(shiftMeters, lessThan(1200));

      final back = AmapGeoService.gcj02ToWgs84(gcj);
      final roundTripError = geoDistanceMeters(
        hangzhouWgs.latitude,
        hangzhouWgs.longitude,
        back.latitude,
        back.longitude,
      );
      expect(roundTripError, lessThanOrEqualTo(3));
    });

    test('WGS-84 coordinates outside China are not shifted', () {
      const london = LatLng(51.5074, -0.1278);
      final gcj = AmapGeoService.wgs84ToGcj02(london);
      expect(gcj.latitude, equals(london.latitude));
      expect(gcj.longitude, equals(london.longitude));
    });

    test('reverseGeocode snaps near campus zones without network', () async {
      final lib = getCampusZone('central-library');
      final label = await AmapGeoService.reverseGeocode(LatLng(lib.lat, lib.lng));
      expect(label, equals('Central Library'));
    });
  });

  group('MatchEngine geospatial ranking', () {
    test('computes real Haversine distance and ranks true bottle above plastic decoy', () {
      final reports = buildInitialReports();
      final lostBottle = reports.firstWhere((r) => r.id == 'rep-101');
      final candidates = MatchEngine.rankCandidates(
        query: MatchQuerySpec.fromReport(lostBottle),
        allReports: reports,
        combinedMode: true,
      );

      expect(candidates, isNotEmpty);
      expect(candidates.first.report.id, equals('rep-102'));
      expect(candidates.first.breakdown.combinedScore, greaterThanOrEqualTo(85));

      // Verify Haversine distance matches geoDistanceMeters directly
      final topFound = candidates.first.report;
      final expectedMeters = geoDistanceMeters(
        lostBottle.lat,
        lostBottle.lng,
        topFound.lat,
        topFound.lng,
      );
      expect(candidates.first.breakdown.distanceMeters, equals(expectedMeters));
    });

    test('excludes flagged reports from match candidates', () {
      final store = ReFindStore(storage: LocalStorageService.memory());
      store.flagReport('rep-102', reason: 'Duplicate listing');

      final lostBottle = store.findById('rep-101')!;
      final candidates = MatchEngine.rankCandidates(
        query: MatchQuerySpec.fromReport(lostBottle),
        allReports: store.reports,
        combinedMode: true,
      );

      expect(candidates.any((c) => c.report.id == 'rep-102'), isFalse);
    });
  });

  group('ReFindStore persistence, CRUD & handover workflow', () {
    test('persists created/edited reports, dark mode, and user profile across restarts', () {
      final sharedStorage = LocalStorageService.memory();
      final storeA = ReFindStore(storage: sharedStorage);

      storeA.toggleDarkMode();
      storeA.updateUser(
        storeA.user.copyWith(
          name: 'Lin Wei',
          studentId: 'ZJU2026008',
          email: 'lin.wei@zju.edu.cn',
        ),
      );

      final created = storeA.addReport(
        type: ReportType.lost,
        title: 'Silver mechanical pencil case',
        category: ItemCategory.accessories,
        color: findNamedColor('Silver'),
        brand: 'Muji',
        description: 'Brushed aluminum case with two drafting pencils inside.',
        photos: [ItemPhoto.memory(Uint8List.fromList([1, 2, 3, 4]), label: 'case.jpg')],
        buildingId: 'engineering-lab',
        locationNote: 'Lab 205 bench',
        occurredAt: DateTime.now().subtract(const Duration(hours: 1)),
        verificationQuestion: 'What brand is the green eraser inside?',
        lat: 30.3034,
        lng: 120.0905,
      );

      // Update report
      final updated = storeA.updateReport(
        reportId: created.id,
        type: ReportType.lost,
        title: 'Silver Muji aluminum pencil case',
        category: ItemCategory.accessories,
        color: findNamedColor('Silver'),
        brand: 'Muji',
        description: 'Updated description with engraving note.',
        photos: created.photos,
        buildingId: 'science-hall',
        locationNote: 'Science Hall 101',
        occurredAt: created.occurredAt,
        verificationQuestion: 'What brand is the green eraser inside?',
        lat: 30.3064,
        lng: 120.0894,
      );
      expect(updated, isNotNull);
      expect(updated!.title, equals('Silver Muji aluminum pencil case'));

      // Hydrate a fresh store instance from the same storage
      final storeB = ReFindStore(storage: sharedStorage);
      expect(storeB.darkMode, isTrue);
      expect(storeB.user.name, equals('Lin Wei'));
      expect(storeB.user.studentId, equals('ZJU2026008'));

      final reloaded = storeB.findById(created.id);
      expect(reloaded, isNotNull);
      expect(reloaded!.title, equals('Silver Muji aluminum pencil case'));
      expect(reloaded.buildingId, equals('science-hall'));
      expect(reloaded.photos.length, equals(1));
      expect(reloaded.photos.first.bytes, equals(Uint8List.fromList([1, 2, 3, 4])));
    });

    test('supports full claim verification, handover code approval, resolve, reopen, and delete', () {
      final store = ReFindStore(storage: LocalStorageService.memory());

      // Submit verification answer on found report
      store.sendMessage(
        reportId: 'rep-103',
        text: 'Blue spiral notebook and green highlighter inside front pouch',
        isVerificationAnswer: true,
      );
      var report = store.findById('rep-103')!;
      expect(report.verifiedByCurrentUser, isTrue);
      expect(report.claimStatus, equals(ClaimStatus.pending));
      expect(report.handoverCode, isNotNull);
      expect(report.handoverCode, startsWith('HND-'));

      // Approve claim
      store.approveClaim('rep-103');
      report = store.findById('rep-103')!;
      expect(report.claimStatus, equals(ClaimStatus.approved));

      // Resolve then reopen
      store.resolveReport('rep-103', resolutionNote: 'Returned at Union Desk');
      report = store.findById('rep-103')!;
      expect(report.status, equals(ReportStatus.reunited));
      expect(report.resolutionNote, equals('Returned at Union Desk'));

      store.reopenReport('rep-103');
      report = store.findById('rep-103')!;
      expect(report.status, equals(ReportStatus.open));
      expect(report.resolvedAt, isNull);

      // Delete
      final deleted = store.deleteReport('rep-103');
      expect(deleted, isTrue);
      expect(store.findById('rep-103'), isNull);

      // Export & Reset
      final exported = jsonDecode(store.exportStateJson()) as Map<String, dynamic>;
      expect(exported['version'], equals(2));
      store.resetDemoData();
      expect(store.findById('rep-103'), isNotNull);
    });
  });

  group('UI Production Integration', () {
    testWidgets('Discover banner dynamically reflects actual top matched report title', (tester) async {
      tester.view.physicalSize = const Size(400, 840);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final store = ReFindStore(storage: LocalStorageService.memory());
      // Remove default bottle and add a custom headphones report owned by user
      store.deleteReport('rep-101');
      store.addReport(
        type: ReportType.lost,
        title: 'Sony WH-1000XM5 black headphones',
        category: ItemCategory.electronics,
        color: findNamedColor('Black'),
        brand: 'Sony',
        description: 'Matte black over-ear wireless headphones with silver hinges.',
        photos: const [],
        buildingId: 'science-hall',
        locationNote: 'Room 204',
        occurredAt: DateTime.now().subtract(const Duration(hours: 8)),
        verificationQuestion: 'What sticker is inside the earcup?',
      );

      await tester.pumpWidget(ReFindApp(store: store));
      await tester.pumpAndSettle();

      // Should NOT show hardcoded "your bottle"
      expect(find.textContaining('for your bottle'), findsNothing);
      expect(
        find.textContaining('Sony WH-1000XM5 black headphones'),
        findsWidgets,
      );
    });
  });

  group('ZhipuVisionService (free glm-4v-flash Stage-2 verification)', () {
    test('parses raw JSON, markdown-fenced JSON, and <think> reasoning output', () {
      final raw = '''
<think>Inspecting left and right bottles: both have matte navy coating and identical white mountain decal near the base.</think>
```json
{
  "is_same_item": true,
  "confidence": 94,
  "verdict": "Exact Match",
  "matching_features": ["Matte navy finish", "White mountain decal near base"],
  "differences": ["Warmer desk lighting on right"],
  "reasoning": "Both photos show the exact same insulated bottle including decal placement."
}
```
''';
      final verdict = ZhipuVisionService.parseVerdictContent(
        raw,
        model: 'glm-4.1v-thinking-flash',
      );
      expect(verdict.isSameItem, isTrue);
      expect(verdict.confidence, equals(94));
      expect(verdict.verdict, equals('Exact Match'));
      expect(verdict.matchingFeatures.length, equals(2));
      expect(verdict.differences.first, contains('lighting'));
    });

    test('sends single side-by-side PNG data URI in direct glm-4v-flash mode and handles 429', () async {
      Map<String, dynamic>? capturedBody;
      String? capturedAuth;

      final mockClient = MockClient((request) async {
        capturedAuth = request.headers['Authorization'];
        capturedBody = jsonDecode(request.body) as Map<String, dynamic>;
        return http.Response(
          jsonEncode({
            'choices': [
              {
                'message': {
                  'content': jsonEncode({
                    'is_same_item': true,
                    'confidence': 91,
                    'verdict': 'Exact Match',
                    'matching_features': ['Same silhouette', 'Identical lid'],
                    'differences': [],
                    'reasoning': 'Matches across shape, color, and lid hardware.',
                  }),
                },
              },
            ],
          }),
          200,
          headers: {'content-type': 'application/json'},
        );
      });

      final verdict = await ZhipuVisionService.verifyMatch(
        queryPhoto: ItemPhoto.memory(Uint8List.fromList([1, 2, 3])),
        candidatePhoto: ItemPhoto.memory(Uint8List.fromList([4, 5, 6])),
        queryTitle: 'Navy Hydro Flask',
        candidateTitle: 'Navy insulated bottle',
        client: mockClient,
        apiKeyOverride: 'test_zhipu_key',
        modelOverride: 'glm-4v-flash',
        preStitchedPngOverride: Uint8List.fromList([137, 80, 78, 71]),
      );

      expect(capturedAuth, equals('Bearer test_zhipu_key'));
      expect(capturedBody!['model'], equals('glm-4v-flash'));
      final content = ((capturedBody!['messages'] as List).first
          as Map<String, dynamic>)['content'] as List;
      final imageItems = content.where((e) => e['type'] == 'image_url').toList();
      // Must send exactly 1 stitched image for glm-4v-flash compatibility
      expect(imageItems.length, equals(1));
      expect(
        (imageItems.first['image_url']['url'] as String),
        startsWith('data:image/png;base64,'),
      );
      expect(verdict.isSameItem, isTrue);
      expect(verdict.confidence, equals(91));

      // Verify clean 429 concurrency limit error handling
      final rateLimitedClient = MockClient(
        (_) async => http.Response('{"error":"rate limit"}', 429),
      );
      await expectLater(
        () => ZhipuVisionService.verifyMatch(
          queryPhoto: ItemPhoto.memory(Uint8List.fromList([1, 2, 3])),
          candidatePhoto: ItemPhoto.memory(Uint8List.fromList([4, 5, 6])),
          queryTitle: 'A',
          candidateTitle: 'B',
          client: rateLimitedClient,
          proxyUrlOverride: 'http://localhost:8787/api/vision/verify',
          preStitchedPngOverride: Uint8List.fromList([137, 80, 78, 71]),
        ),
        throwsA(
          isA<ZhipuVisionException>().having(
            (e) => e.message,
            'message',
            contains('concurrency limit'),
          ),
        ),
      );
    });
  });

  group('Automatic matching & Match page all-items browse flow', () {
    test('automatically matches a user Lost application when a matching Found item is added later', () {
      final sharedStorage = LocalStorageService.memory();
      final store = ReFindStore(storage: sharedStorage);

      // Step 1: User submits a Lost item application
      final lostWallet = store.addReport(
        type: ReportType.lost,
        title: 'Burgundy Coach leather wallet',
        category: ItemCategory.wallets,
        color: findNamedColor('Burgundy'),
        brand: 'Coach',
        description: 'Bifold burgundy leather wallet with brass snap.',
        photos: const [],
        buildingId: 'engineering-lab',
        locationNote: 'Engineering Lab 302',
        occurredAt: DateTime.now().subtract(const Duration(hours: 2)),
        verificationQuestion: 'What color is the transit card inside?',
      );

      final alertsBeforeFound = store.alertsForReport(lostWallet.id);
      expect(alertsBeforeFound, isEmpty);

      // Step 2: Later, a matching Found item is added
      final foundWallet = store.addReport(
        type: ReportType.found,
        title: 'Burgundy leather wallet',
        category: ItemCategory.wallets,
        color: findNamedColor('Burgundy'),
        brand: 'Coach',
        description: 'Found near Engineering Lab 302 desk.',
        photos: const [],
        buildingId: 'engineering-lab',
        locationNote: 'Engineering Lab hallway',
        occurredAt: DateTime.now().subtract(const Duration(minutes: 25)),
        verificationQuestion: 'What card is inside the front slot?',
      );

      // Step 3: System automatically matched them and raised an unread alert
      final alerts = store.alertsForReport(lostWallet.id);
      expect(alerts, isNotEmpty);
      expect(alerts.first.lostReportId, equals(lostWallet.id));
      expect(alerts.first.foundReportId, equals(foundWallet.id));
      expect(alerts.first.score, greaterThanOrEqualTo(65));
      expect(alerts.first.isRead, isFalse);
      expect(store.unreadAutoMatchCount, greaterThanOrEqualTo(1));

      // Step 4: Persists across restart and marks read on jumpToMatchPair
      final reloadedStore = ReFindStore(storage: sharedStorage);
      expect(reloadedStore.alertsForReport(lostWallet.id), isNotEmpty);

      reloadedStore.jumpToMatchPair(lostWallet.id, foundWallet.id);
      expect(reloadedStore.activeTab, equals(NavTab.match));
      expect(reloadedStore.matchTargetReportId, equals(lostWallet.id));
      expect(reloadedStore.matchFocusedCandidateId, equals(foundWallet.id));
      expect(reloadedStore.alertsForReport(lostWallet.id).first.isRead, isTrue);
    });

    testWidgets('Match page displays photo search, suggested match pairs, and 1-tap compare list by default', (tester) async {
      tester.view.physicalSize = const Size(400, 840);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final store = ReFindStore(storage: LocalStorageService.memory());
      // Trigger an auto-match alert
      store.addReport(
        type: ReportType.lost,
        title: 'Burgundy Coach leather wallet',
        category: ItemCategory.wallets,
        color: findNamedColor('Burgundy'),
        brand: 'Coach',
        description: 'Bifold leather wallet.',
        photos: const [],
        buildingId: 'engineering-lab',
        locationNote: 'Lab 302',
        occurredAt: DateTime.now().subtract(const Duration(hours: 2)),
        verificationQuestion: 'What transit card is inside?',
      );
      store.addReport(
        type: ReportType.found,
        title: 'Found burgundy leather wallet',
        category: ItemCategory.wallets,
        color: findNamedColor('Burgundy'),
        brand: 'Coach',
        description: 'Found by Lab 302.',
        photos: const [],
        buildingId: 'engineering-lab',
        locationNote: 'Lab 302 door',
        occurredAt: DateTime.now().subtract(const Duration(minutes: 15)),
        verificationQuestion: 'What card is inside?',
      );

      await tester.pumpWidget(ReFindApp(store: store));
      await tester.pumpAndSettle();

      await tester.tap(find.text('Match').last);
      await tester.pumpAndSettle();

      // Default Match Hub shows photo search studio, suggested auto-match pair,
      // and 1-tap compare report list.
      expect(find.text('Search with a photo'), findsOneWidget);
      expect(find.text('Suggested matches'), findsOneWidget);
      expect(find.text('Compare a report'), findsOneWidget);
      expect(find.text('Found burgundy leather wallet'), findsWidgets);
    });
  });

  group('UX Redesign: Watchlist, Notifications Center, Safe Desks & Handover Pass', () {
    test('persists saved watchlist items and supports jumpToMapZone & markAllAlertsRead', () {
      final sharedStorage = LocalStorageService.memory();
      final storeA = ReFindStore(storage: sharedStorage);

      expect(storeA.isSaved('rep-102'), isFalse);
      storeA.toggleSaved('rep-102');
      expect(storeA.isSaved('rep-102'), isTrue);
      expect(storeA.savedReports.map((r) => r.id), contains('rep-102'));

      // Reload from storage and verify persistence
      final storeB = ReFindStore(storage: sharedStorage);
      expect(storeB.isSaved('rep-102'), isTrue);

      storeB.toggleSaved('rep-102');
      expect(storeB.isSaved('rep-102'), isFalse);

      // Jump to campus desk on map
      storeB.jumpToMapZone('central-library');
      expect(storeB.activeTab, equals(NavTab.map));
      expect(storeB.mapFocusZoneId, equals('central-library'));
      storeB.clearMapFocusZone();
      expect(storeB.mapFocusZoneId, isNull);
    });

    testWidgets('opens Notifications Center, Campus Safe Desks, and Handover Pass cleanly on mobile', (tester) async {
      tester.view.physicalSize = const Size(390, 844);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final store = ReFindStore(storage: LocalStorageService.memory());
      // Create an approved claim with handover code so Notifications & Handover Pass show rich state
      store.sendMessage(
        reportId: 'rep-103',
        text: 'Blue spiral notebook inside front pouch',
        isVerificationAnswer: true,
      );
      store.approveClaim('rep-103');

      await tester.pumpWidget(ReFindApp(store: store));
      await tester.pumpAndSettle();

      // 1. Open Notifications Center from top bar bell
      await tester.tap(find.byTooltip('Activity & notifications'));
      await tester.pumpAndSettle();
      expect(find.text('Activity & Alerts'), findsOneWidget);
      expect(find.textContaining('Open Handover Pass'), findsWidgets);

      // 2. Open Handover Verification Pass right from the notification card
      await tester.tap(find.textContaining('Open Handover Pass').first);
      await tester.pumpAndSettle();
      expect(find.text('Handover Pass'), findsOneWidget);
      expect(find.text('Confirm returned'), findsOneWidget);

      // Close Handover Pass
      await tester.tap(find.byIcon(Icons.close_rounded).last);
      await tester.pumpAndSettle();

      // 3. Open Campus Safe Desks from Discover quick-utility strip
      await tester.tap(find.text('Safe desks'));
      await tester.pumpAndSettle();
      expect(find.text('Campus Safe Desks'), findsOneWidget);
      expect(find.text('Show on AMap'), findsWidgets);
    });
  });

  group('Visual Match Rendering & Comparison Mode (Desktop & Mobile)', () {
    testWidgets(
      'Visual Match renders cleanly in hub and comparison modes at desktop 1440x900',
      (tester) async {
        tester.view.physicalSize = const Size(1440, 900);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);

        final store = ReFindStore(storage: LocalStorageService.memory());
        await tester.pumpWidget(ReFindApp(store: store));
        await tester.pumpAndSettle();

        // Click Visual Match tab in desktop header
        await tester.tap(find.text('Visual Match').first);
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);
        expect(find.text('Upload photo'), findsOneWidget);
        expect(find.text('Compare a report'), findsOneWidget);

        // Tap first report directly to enter comparison studio
        await tester.tap(find.text('Matte navy insulated water bottle').first);
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);
        expect(find.text('Top matches'), findsOneWidget);
        expect(find.text('Verify ownership & claim'), findsOneWidget);
        expect(find.text('Visual + Route'), findsOneWidget);
        expect(find.text('Details Only'), findsOneWidget);

        // Toggle scoring mode cleanly
        await tester.ensureVisible(find.text('Details Only'));
        await tester.pumpAndSettle();
        await tester.tap(find.text('Details Only'));
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);

        // Tap All reset button back to Match Hub
        await tester.ensureVisible(find.text('All'));
        await tester.pumpAndSettle();
        await tester.tap(find.text('All'));
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);
        expect(find.text('Compare a report'), findsOneWidget);
      },
    );

    testWidgets(
      'Jumping directly into Visual Match comparison from Home renders cleanly on mobile 360x780',
      (tester) async {
        tester.view.physicalSize = const Size(360, 780);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);

        final store = ReFindStore(storage: LocalStorageService.memory());
        await tester.pumpWidget(ReFindApp(store: store));
        await tester.pumpAndSettle();

        // Jump straight to match comparison for an open lost item
        final lost = store.reports.firstWhere(
          (r) => r.type == ReportType.lost && r.status == ReportStatus.open,
        );
        store.jumpToMatch(lost);
        await tester.pumpAndSettle();

        expect(tester.takeException(), isNull);
        expect(find.text('Visual Match'), findsOneWidget);
        expect(find.text('Top matches'), findsOneWidget);
        expect(find.text('Switch'), findsOneWidget);
      },
    );
  });

  group('Account Creation, Sign In & Sign Out', () {
    test('registers salted account, persists across reload, excludes credentials from backup, and verifies login', () {
      final storage = LocalStorageService.memory();
      final store = ReFindStore(storage: storage);

      // Validation checks
      expect(
        store
            .registerAccount(
              name: 'A',
              email: 'alex@campus.edu',
              password: 'password123',
            )
            .ok,
        isFalse,
      );
      expect(
        store
            .registerAccount(
              name: 'Alex Chen',
              email: 'not-an-email',
              password: 'password123',
            )
            .ok,
        isFalse,
      );
      expect(
        store
            .registerAccount(
              name: 'Alex Chen',
              email: 'alex@campus.edu',
              password: '123',
            )
            .ok,
        isFalse,
      );

      // Register valid account
      final reg = store.registerAccount(
        name: 'Alex Chen',
        email: 'Alex@Campus.edu',
        password: 'MySecret99!',
      );
      expect(reg.ok, isTrue);
      expect(store.user.name, 'Alex Chen');
      expect(store.user.email, 'alex@campus.edu');
      expect(store.isSignedIn, isTrue);

      // Duplicate email rejected
      final dup = store.registerAccount(
        name: 'Another Alex',
        email: 'alex@campus.edu',
        password: 'OtherPassword1',
      );
      expect(dup.ok, isFalse);

      // Password never stored in plaintext or exported in JSON backup
      final backup = store.exportStateJson();
      expect(backup.contains('MySecret99!'), isFalse);
      expect(backup.contains('passwordHashBase64'), isFalse);
      expect(backup.contains('saltBase64'), isFalse);

      // Sign out & reload store from persistence
      store.signOut();
      expect(store.isSignedIn, isFalse);
      expect(store.user.isGuest, isTrue);

      final reloaded = ReFindStore(storage: storage);
      expect(reloaded.isSignedIn, isFalse);

      // Wrong password rejected with generic error
      final badLogin = reloaded.signInWithEmail(
        email: 'alex@campus.edu',
        password: 'WrongPassword',
      );
      expect(badLogin.ok, isFalse);
      expect(badLogin.error, 'Incorrect email or password.');

      // Correct password signs back in
      final goodLogin = reloaded.signInWithEmail(
        email: 'ALEX@campus.edu',
        password: 'MySecret99!',
      );
      expect(goodLogin.ok, isTrue);
      expect(reloaded.isSignedIn, isTrue);
      expect(reloaded.user.name, 'Alex Chen');
    });

    testWidgets(
      'creates account via Auth sheet UI, updates profile, signs out, and signs back in',
      (tester) async {
        tester.view.physicalSize = const Size(390, 844);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);

        final store = ReFindStore(storage: LocalStorageService.memory());
        await tester.pumpWidget(ReFindApp(store: store));
        await tester.pumpAndSettle();

        // Open Auth sheet from top bar
        await tester.tap(find.byTooltip('Account & sign in'));
        await tester.pumpAndSettle();
        expect(find.text('Full name'), findsOneWidget);

        // Fill Name, Email, Password and submit
        await tester.enterText(
          find.widgetWithText(TextField, 'Full name'),
          'Lina Wang',
        );
        await tester.enterText(
          find.widgetWithText(TextField, 'Email'),
          'lina@campus.edu',
        );
        await tester.enterText(
          find.widgetWithText(TextField, 'Password'),
          'Campus2026',
        );
        await tester.tap(find.widgetWithText(FilledButton, 'Create account'));
        await tester.pumpAndSettle();

        expect(store.user.name, 'Lina Wang');
        expect(store.user.email, 'lina@campus.edu');

        // Navigate to Cases tab and verify name + Sign out
        await tester.tap(find.text('Cases'));
        await tester.pumpAndSettle();
        expect(find.text('Lina Wang'), findsOneWidget);

        await tester.tap(find.text('Sign out'));
        await tester.pumpAndSettle();
        expect(store.isSignedIn, isFalse);
        expect(find.text('Sign in'), findsOneWidget);

        // Sign back in via My Cases button
        await tester.tap(find.text('Sign in'));
        await tester.pumpAndSettle();
        await tester.enterText(
          find.widgetWithText(TextField, 'Email'),
          'lina@campus.edu',
        );
        await tester.enterText(
          find.widgetWithText(TextField, 'Password'),
          'Campus2026',
        );
        await tester.tap(find.widgetWithText(FilledButton, 'Sign in'));
        await tester.pumpAndSettle();

        expect(store.isSignedIn, isTrue);
        expect(store.user.name, 'Lina Wang');
      },
    );
  });

  group('Daily Visited Routes, Citywide Recovery & Route-Aware Matching', () {
    test('persists multi-day visited stops and suggests nearby found items along that day route', () {
      final storage = LocalStorageService.memory();
      final storeA = ReFindStore(storage: storage);

      final now = DateTime.now();
      final today = DateTime(now.year, now.month, now.day);
      final yesterday = today.subtract(const Duration(days: 1));

      // Seeded multi-day routes exist beyond campus (e.g. West Lake Metro, Hubin Plaza)
      final todayStops = storeA.stopsForDay(today);
      expect(todayStops.length, greaterThanOrEqualTo(3));
      expect(
        todayStops.any((s) => s.label.contains('West Lake Metro')),
        isTrue,
      );
      expect(storeA.stopsForDay(yesterday), isNotEmpty);

      // Found suggestions for Today immediately surface found items along Today's path
      final todaySuggestions = storeA.foundSuggestionsForDay(today);
      expect(todaySuggestions, isNotEmpty);
      expect(
        todaySuggestions.any((s) => s.report.id == 'rep-102'),
        isTrue,
      );

      // Add a custom city stop and verify reload persistence
      final added = storeA.addVisitedStop(
        label: 'West Lake Lakeside Park',
        area: 'Evening walk',
        lat: 30.2580,
        lng: 120.1500,
        visitedAt: DateTime(today.year, today.month, today.day, 19, 10),
        source: 'search',
      );
      expect(storeA.stopsForDay(today).any((s) => s.id == added.id), isTrue);

      final storeB = ReFindStore(storage: storage);
      expect(
        storeB.stopsForDay(today).any((s) => s.label == 'West Lake Lakeside Park'),
        isTrue,
      );

      storeB.removeVisitedStop(added.id);
      expect(storeB.stopsForDay(today).any((s) => s.id == added.id), isFalse);
    });

    test('MatchEngine boosts found items along user visited route even when far from initial lost pin', () {
      final now = DateTime.now();
      final today = DateTime(now.year, now.month, now.day);

      // User visited West Lake Metro -> Hubin Shopping Plaza today
      final route = [
        VisitedRouteStop(
          id: 'r1',
          label: 'West Lake Metro Station',
          lat: 30.2996,
          lng: 120.0812,
          visitedAt: DateTime(today.year, today.month, today.day, 9, 0),
        ),
        VisitedRouteStop(
          id: 'r2',
          label: 'Hubin Shopping Plaza',
          lat: 30.3086,
          lng: 120.0856,
          visitedAt: DateTime(today.year, today.month, today.day, 12, 0),
        ),
      ];

      // Found item #1 is right by Hubin Shopping Plaza (on the visited route!)
      final foundOnRoute = ItemReport(
        id: 'found-route',
        caseCode: 'RF-9001',
        type: ReportType.found,
        status: ReportStatus.open,
        title: 'Black wireless earbuds case',
        category: ItemCategory.electronics,
        colorName: 'Black',
        colorValue: const Color(0xFF18181B),
        brand: 'Sony',
        description: 'Found near Hubin Plaza south entrance.',
        photos: const [],
        visualTags: const [],
        buildingId: 'hubin-plaza',
        locationNote: 'Hubin Shopping Plaza 1F',
        x: 260,
        y: 45,
        lat: 30.3085,
        lng: 120.0855,
        occurredAt: now.subtract(const Duration(hours: 1)),
        createdAt: now.subtract(const Duration(hours: 1)),
        reporterName: 'Finder A',
        reporterId: 'F-1',
        verificationQuestion: 'What color is the case interior?',
      );

      // Found item #2 is 6km away, off the user's visited route
      final foundFarOffRoute = ItemReport(
        id: 'found-far',
        caseCode: 'RF-9002',
        type: ReportType.found,
        status: ReportStatus.open,
        title: 'Black wireless earbuds case',
        category: ItemCategory.electronics,
        colorName: 'Black',
        colorValue: const Color(0xFF18181B),
        brand: 'Sony',
        description: 'Found far across town.',
        photos: const [],
        visualTags: const [],
        buildingId: 'tech-park',
        locationNote: 'Far East District',
        x: 545,
        y: 85,
        lat: 30.2500,
        lng: 120.1600,
        occurredAt: now.subtract(const Duration(hours: 1)),
        createdAt: now.subtract(const Duration(hours: 1)),
        reporterName: 'Finder B',
        reporterId: 'F-2',
        verificationQuestion: 'What color is the case interior?',
      );

      // User guesses they lost it at West Lake Metro (1 km away from Hubin Plaza),
      // but attaches Today's visited route passing through Hubin Shopping Plaza.
      final ranked = MatchEngine.rankCandidates(
        query: MatchQuerySpec(
          queryType: ReportType.lost,
          title: 'Black Sony earbuds case',
          category: ItemCategory.electronics,
          colorName: 'Black',
          brand: 'Sony',
          buildingId: 'west-lake-metro',
          x: 90,
          y: 390,
          lat: 30.2996,
          lng: 120.0812,
          occurredAt: now.subtract(const Duration(hours: 2)),
          visitedRoute: route,
        ),
        allReports: [foundFarOffRoute, foundOnRoute],
        combinedMode: true,
      );

      expect(ranked.first.report.id, equals('found-route'));
      expect(ranked.first.breakdown.matchedAlongRoute, isTrue);
      expect(ranked.first.breakdown.routeDistanceMeters, lessThan(50));
      expect(
        ranked.first.breakdown.matchedRouteStopLabel,
        equals('Hubin Shopping Plaza'),
      );
      expect(
        ranked.first.breakdown.combinedScore,
        greaterThan(ranked.last.breakdown.combinedScore),
      );
    });

    test('auto-matches a newly posted Found item along user visited route on the lost day', () {
      final store = ReFindStore(storage: LocalStorageService.memory());
      final now = DateTime.now();

      // User posts Lost item pinned at West Lake Metro (start of Today's route)
      final lostItem = store.addReport(
        type: ReportType.lost,
        title: 'Silver titanium sunglasses',
        category: ItemCategory.accessories,
        color: findNamedColor('Silver'),
        brand: 'Gentle Monster',
        description: 'Thin silver frame sunglasses in black pouch.',
        photos: const [],
        buildingId: 'west-lake-metro',
        locationNote: 'West Lake Metro Exit B',
        occurredAt: now.subtract(const Duration(hours: 3)),
        verificationQuestion: 'What color is the cleaning cloth inside?',
        lat: 30.2996,
        lng: 120.0812,
      );

      // Someone finds those sunglasses 1 km away at Hubin Shopping Plaza
      // (which IS a stop on Today's visited route!)
      final foundItem = store.addReport(
        type: ReportType.found,
        title: 'Silver frame sunglasses in pouch',
        category: ItemCategory.accessories,
        color: findNamedColor('Silver'),
        brand: 'Gentle Monster',
        description: 'Found at Hubin Plaza 1F seating.',
        photos: const [],
        buildingId: 'hubin-plaza',
        locationNote: 'Hubin Shopping Plaza 1F',
        occurredAt: now.subtract(const Duration(minutes: 30)),
        verificationQuestion: 'What color is the cloth inside?',
        lat: 30.3086,
        lng: 120.0856,
      );

      final alerts = store.alertsForReport(lostItem.id);
      expect(alerts, isNotEmpty);
      expect(alerts.first.foundReportId, equals(foundItem.id));
      expect(alerts.first.reason, contains('Along your route'));
    });

    testWidgets('Map & Routes screen renders day selector, visited timeline, and route suggestions cleanly on mobile', (tester) async {
      tester.view.physicalSize = const Size(360, 780);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final store = ReFindStore(storage: LocalStorageService.memory());
      await tester.pumpWidget(ReFindApp(store: store));
      await tester.pumpAndSettle();

      await tester.tap(find.text('Map'));
      await tester.pumpAndSettle();

      expect(tester.takeException(), isNull);
      expect(find.text('Map & Routes'), findsOneWidget);
      expect(find.text('Today'), findsOneWidget);
      expect(find.text('Yesterday'), findsOneWidget);
      expect(find.text('Found along your route'), findsOneWidget);
      expect(find.textContaining('Visited places · Today'), findsOneWidget);
      expect(find.text('West Lake Metro Station'), findsWidgets);

      // Switch to Yesterday's route and verify timeline updates cleanly
      await tester.tap(find.text('Yesterday'));
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      expect(find.textContaining('Visited places · Yesterday'), findsOneWidget);
      expect(find.text('Wenyi Rd Coffee & Co-work'), findsWidgets);
    });
  });
}


