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
import 'package:refind/widgets/auth_sheet.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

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
      if (verticalCylinder &&
          isObject &&
          y >= 42 &&
          y <= 47 &&
          sx >= 24 &&
          sx <= 34) {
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
  group('Auth error messages', () {
    test('replaces invalid credential API details with clear guidance', () {
      const error = AuthApiException(
        'Invalid login credentials',
        statusCode: '400',
        code: 'invalid_credentials',
      );

      expect(
        authErrorMessage(error),
        'Email or password doesn’t match. Please check and try again.',
      );
    });
  });

  group('Report timestamp formatting', () {
    test('formats local dates and times with an unambiguous date', () {
      expect(
        formatDateTime(DateTime(2026, 12, 10, 16, 5)),
        'Dec 10, 2026 · 4:05 PM',
      );
      expect(
        formatDateTime(DateTime(2026, 12, 10, 0, 7)),
        'Dec 10, 2026 · 12:07 AM',
      );
    });
  });

  group('ItemPhoto cloud metadata persistence', () {
    test('round-trips signed URLs, thumbnails, and private storage paths', () {
      const signedUrl = 'https://storage.example/item?token=short-lived';
      const thumbnailUrl =
          'https://storage.example/render/image?token=thumbnail-token';
      const storagePath = 'user-id/report-id/photo-0.img';

      final remotePhoto = ItemPhoto.network(
        signedUrl,
        thumbnailUrl: thumbnailUrl,
      );
      final restoredRemote = ItemPhoto.fromJson(remotePhoto.toJson());
      expect(restoredRemote?.remoteUrl, signedUrl);
      expect(restoredRemote?.thumbnailUrl, thumbnailUrl);

      final storedPhoto = ItemPhoto.stored(storagePath);
      final restoredStored = ItemPhoto.fromJson(storedPhoto.toJson());
      expect(restoredStored?.storagePath, storagePath);
    });

    test('preserves a thumbnail when attaching a storage path', () {
      const photo = ItemPhoto.network(
        'https://storage.example/item',
        thumbnailUrl: 'https://storage.example/thumbnail',
      );

      expect(
        photo.withStoragePath('user/report/photo-0.img').thumbnailUrl,
        photo.thumbnailUrl,
      );
    });
  });

  group('VisualFeatureEngine real pixel-level image matching', () {
    test(
      'scores identical, flipped, and lighting-shifted objects high and rejects distinct products',
      () {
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
        expect(
          diffProduct.overallScore,
          lessThan(sameProduct.overallScore - 20),
        );
        expect(sameProduct.shapeScore, greaterThan(diffProduct.shapeScore));
        expect(sameProduct.colorScore, greaterThan(diffProduct.colorScore));
      },
    );

    test(
      'ranks visually matching product #1 purely from pixel signatures even with no category filter',
      () {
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

        final conflictingCategory = MatchEngine.rankCandidates(
          query: MatchQuerySpec(
            queryType: ReportType.lost,
            title: 'Uploaded photo',
            category: ItemCategory.electronics,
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
        final wrongCategoryCandidate = conflictingCategory.firstWhere(
          (candidate) => candidate.report.id == 'rep-105',
        );
        expect(
          wrongCategoryCandidate.breakdown.visualScore,
          lessThanOrEqualTo(22),
        );
        expect(
          wrongCategoryCandidate.breakdown.contextSummary,
          contains('Different category'),
        );
      },
    );
  });

  group('AmapGeoService coordinate transforms & geocoding', () {
    test('place search is global instead of restricted to China', () async {
      Uri? requestUri;
      final client = MockClient((request) async {
        requestUri = request.url;
        return http.Response(
          jsonEncode([
            {
              'name': 'Toronto',
              'display_name': 'Toronto, Ontario, Canada',
              'lat': '43.6532',
              'lon': '-79.3832',
            },
          ]),
          200,
        );
      });

      final places = await AmapGeoService.searchPlaces(
        'Toronto',
        client: client,
      );

      expect(requestUri?.queryParameters['q'], 'Toronto');
      expect(requestUri?.queryParameters.containsKey('countrycodes'), isFalse);
      expect(places, hasLength(1));
      expect(places.first.name, 'Toronto');
      expect(places.first.point.latitude, 43.6532);
      expect(places.first.point.longitude, -79.3832);
    });

    test(
      'WGS-84 to GCJ-02 shifts China coordinates and round-trips accurately',
      () {
        const xianlinWgs = LatLng(32.113519, 118.930872);
        final gcj = AmapGeoService.wgs84ToGcj02(xianlinWgs);
        final shiftMeters = geoDistanceMeters(
          xianlinWgs.latitude,
          xianlinWgs.longitude,
          gcj.latitude,
          gcj.longitude,
        );
        // China GCJ-02 offset is typically ~100m–700m
        expect(shiftMeters, greaterThan(50));
        expect(shiftMeters, lessThan(1200));

        final back = AmapGeoService.gcj02ToWgs84(gcj);
        final roundTripError = geoDistanceMeters(
          xianlinWgs.latitude,
          xianlinWgs.longitude,
          back.latitude,
          back.longitude,
        );
        expect(roundTripError, lessThanOrEqualTo(3));
      },
    );
  });

  group('NU-T Xianlin demo locations', () {
    test('campus zones and sample reports are clustered around Xianlin', () {
      for (final zone in kCampusZones) {
        expect(
          geoDistanceMeters(
            kCampusCenterLat,
            kCampusCenterLng,
            zone.lat,
            zone.lng,
          ),
          lessThan(1500),
          reason: '${zone.name} should be near the demo campus',
        );
      }

      for (final report in buildInitialReports()) {
        expect(
          geoDistanceMeters(
            kCampusCenterLat,
            kCampusCenterLng,
            report.lat,
            report.lng,
          ),
          lessThan(1500),
          reason: '${report.id} should be near the demo campus',
        );
      }
    });

    test('moves persisted sample reports from the old demo campus', () {
      final storage = LocalStorageService.memory();
      storage.write(
        'refind_state_v2',
        jsonEncode({
          'version': 2,
          'reports': [
            {
              'id': 'rep-101',
              'title': 'Edited sample item',
              'lat': 30.3060,
              'lng': 120.0844,
            },
          ],
        }),
      );

      final store = ReFindStore(storage: storage);
      final report = store.findById('rep-101')!;
      expect(report.title, 'Edited sample item');
      expect(report.lat, closeTo(32.115319, 0.000001));
      expect(report.lng, closeTo(118.928772, 0.000001));

      final saved = jsonDecode(storage.read('refind_state_v2')!) as Map;
      final savedReport = (saved['reports'] as List).first as Map;
      expect(savedReport['lat'], closeTo(32.115319, 0.000001));
      expect(savedReport['lng'], closeTo(118.928772, 0.000001));
    });

    test('WGS-84 coordinates outside China are not shifted', () {
      const london = LatLng(51.5074, -0.1278);
      final gcj = AmapGeoService.wgs84ToGcj02(london);
      expect(gcj.latitude, equals(london.latitude));
      expect(gcj.longitude, equals(london.longitude));
    });

    test('reverseGeocode snaps near campus zones without network', () async {
      final lib = getCampusZone('central-library');
      final label = await AmapGeoService.reverseGeocode(
        LatLng(lib.lat, lib.lng),
      );
      expect(label, equals('Central Library'));
    });
  });

  group('MatchEngine geospatial ranking', () {
    test(
      'computes real Haversine distance and ranks true bottle above plastic decoy',
      () {
        final reports = buildInitialReports();
        final lostBottle = reports.firstWhere((r) => r.id == 'rep-101');
        final candidates = MatchEngine.rankCandidates(
          query: MatchQuerySpec.fromReport(lostBottle),
          allReports: reports,
          combinedMode: true,
        );

        expect(candidates, isNotEmpty);
        expect(candidates.first.report.id, equals('rep-102'));
        expect(
          candidates.first.breakdown.combinedScore,
          greaterThanOrEqualTo(85),
        );

        // Verify Haversine distance matches geoDistanceMeters directly
        final topFound = candidates.first.report;
        final expectedMeters = geoDistanceMeters(
          lostBottle.lat,
          lostBottle.lng,
          topFound.lat,
          topFound.lng,
        );
        expect(
          candidates.first.breakdown.distanceMeters,
          equals(expectedMeters),
        );
      },
    );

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
    test(
      'persists created/edited reports, dark mode, and user profile across restarts',
      () {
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
          description:
              'Brushed aluminum case with two drafting pencils inside.',
          photos: [
            ItemPhoto.memory(
              Uint8List.fromList([1, 2, 3, 4]),
              label: 'case.jpg',
            ),
          ],
          buildingId: 'engineering-lab',
          locationNote: 'Lab 205 bench',
          occurredAt: DateTime.now().subtract(const Duration(hours: 1)),
          verificationQuestion: 'What brand is the green eraser inside?',
          lat: 32.112719,
          lng: 118.934872,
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
          locationNote: 'Teaching Building 101',
          occurredAt: created.occurredAt,
          verificationQuestion: 'What brand is the green eraser inside?',
          lat: 32.115719,
          lng: 118.933772,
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
        expect(
          reloaded.photos.first.bytes,
          equals(Uint8List.fromList([1, 2, 3, 4])),
        );
      },
    );

    test(
      'supports full claim verification, handover code approval, resolve, reopen, and delete',
      () {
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
        store.resolveReport(
          'rep-103',
          resolutionNote: 'Returned at Union Desk',
        );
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
        final exported =
            jsonDecode(store.exportStateJson()) as Map<String, dynamic>;
        expect(exported['version'], equals(2));
        store.resetDemoData();
        expect(store.findById('rep-103'), isNotNull);
      },
    );

    test('removes built-in sample reports and routes in cloud mode', () {
      final storage = LocalStorageService.memory();
      final store = ReFindStore(storage: storage);
      final initialReportIds = buildInitialReports()
          .map((report) => report.id)
          .toSet();
      final initialStopIds = buildInitialVisitedRoutes()
          .map((stop) => stop.id)
          .toSet();
      final userReport = store.addReport(
        type: ReportType.lost,
        title: 'User-owned report',
        category: ItemCategory.accessories,
        color: findNamedColor('Black'),
        brand: '',
        description: 'Private test report.',
        photos: const [],
        buildingId: '',
        locationNote: 'Test location',
        occurredAt: DateTime.now(),
        verificationQuestion: 'What is the test detail?',
        lat: 32.1,
        lng: 118.9,
      );

      store.removeBuiltInDemoData();
      final reloadedStore = ReFindStore(storage: storage);

      expect(
        store.reports.any(
          (report) => !report.isMine && initialReportIds.contains(report.id),
        ),
        isFalse,
      );
      expect(reloadedStore.findById(userReport.id), isNotNull);
      expect(
        store.visitedStops.any((stop) => initialStopIds.contains(stop.id)),
        isFalse,
      );
    });
  });

  group('UI Production Integration', () {
    testWidgets(
      'Discover banner dynamically reflects actual top matched report title',
      (tester) async {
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
          description:
              'Matte black over-ear wireless headphones with silver hinges.',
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
      },
    );
  });

  group('ZhipuVisionService (free glm-4v-flash Stage-2 verification)', () {
    test(
      'parses raw JSON, markdown-fenced JSON, and <think> reasoning output',
      () {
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
      },
    );

    test('does not infer an exact item match from confidence alone', () {
      final contradictory = ZhipuVisionService.parseVerdictMap({
        'is_same_item': false,
        'confidence': 96,
        'verdict': 'Exact Match',
      }, model: 'glm-4v-flash');
      expect(contradictory.isSameItem, isFalse);
      expect(contradictory.verdict, 'Different Item');

      final contradictoryPositive = ZhipuVisionService.parseVerdictMap({
        'is_same_item': true,
        'confidence': 96,
        'verdict': 'Different Item',
      }, model: 'glm-4v-flash');
      expect(contradictoryPositive.isSameItem, isFalse);
      expect(contradictoryPositive.verdict, 'Uncertain');

      final uncertainPositive = ZhipuVisionService.parseVerdictMap({
        'is_same_item': true,
        'confidence': 89,
        'verdict': 'Uncertain',
      }, model: 'glm-4v-flash');
      expect(uncertainPositive.isSameItem, isFalse);
      expect(uncertainPositive.verdict, 'Uncertain');

      final missingDecision = ZhipuVisionService.parseVerdictMap({
        'confidence': 96,
        'verdict': 'Exact Match',
      }, model: 'glm-4v-flash');
      expect(missingDecision.isSameItem, isFalse);
      expect(missingDecision.verdict, 'Uncertain');
      expect(missingDecision.hasExplicitDecision, isFalse);
    });

    test(
      'requires a server-side proxy instead of a client-side API key',
      () async {
        await expectLater(
          () => ZhipuVisionService.verifyMatch(
            queryPhoto: ItemPhoto.memory(Uint8List.fromList([1, 2, 3])),
            candidatePhoto: ItemPhoto.memory(Uint8List.fromList([4, 5, 6])),
            queryTitle: 'Mask',
            candidateTitle: 'Headphones',
            preStitchedPngOverride: Uint8List.fromList([137, 80, 78, 71]),
          ),
          throwsA(
            isA<ZhipuVisionException>().having(
              (e) => e.message,
              'message',
              contains('proxy is not configured'),
            ),
          ),
        );
      },
    );

    test(
      'sends the side-by-side image through the BigModel proxy and handles 429',
      () async {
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
                      'reasoning':
                          'Matches across shape, color, and lid hardware.',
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
          proxyUrlOverride: 'http://127.0.0.1:8787/api/vision/verify',
          modelOverride: 'glm-4v-flash',
          preStitchedPngOverride: Uint8List.fromList([137, 80, 78, 71]),
        );

        expect(capturedAuth, isNull);
        expect(capturedBody!['model'], equals('glm-4v-flash'));
        expect(capturedBody!['queryTitle'], 'Navy Hydro Flask');
        expect(capturedBody!['candidateTitle'], 'Navy insulated bottle');
        expect(
          capturedBody!['compositeImageBase64'],
          base64Encode([137, 80, 78, 71]),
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
              contains('rate limit'),
            ),
          ),
        );
      },
    );

    test(
      'checks report photos until a positive verdict and returns AI-positive results',
      () async {
        final reports = buildInitialReports();
        final candidates = [
          reports
              .firstWhere((report) => report.id == 'rep-102')
              .copyWith(
                photos: [
                  ItemPhoto.memory(Uint8List.fromList([4, 5, 6])),
                  ItemPhoto.memory(Uint8List.fromList([7, 8, 9])),
                ],
              ),
          reports.firstWhere((report) => report.id == 'rep-103'),
          reports.firstWhere(
            (report) =>
                report.status == ReportStatus.open && report.photos.isEmpty,
          ),
        ];
        var requests = 0;
        final candidateLabels = <String>[];
        final mockClient = MockClient((request) async {
          requests++;
          final body = jsonDecode(request.body) as Map<String, dynamic>;
          candidateLabels.add(body['candidateTitle'] as String);
          final isBackpack = requests == 3;
          final same = isBackpack || requests == 2;
          return http.Response(
            jsonEncode({
              'choices': [
                {
                  'message': {
                    'content': jsonEncode({
                      'is_same_item': same,
                      'confidence': isBackpack ? 93 : (same ? 87 : 12),
                      'verdict': isBackpack
                          ? 'Exact Match'
                          : (same ? 'Likely Match' : 'Different Item'),
                    }),
                  },
                },
              ],
            }),
            200,
          );
        });

        final matches = await ZhipuVisionService.searchCandidates(
          queryPhoto: ItemPhoto.memory(Uint8List.fromList([1, 2, 3])),
          candidates: candidates,
          queryTitle: 'Uploaded item photo',
          client: mockClient,
          proxyUrlOverride: 'http://127.0.0.1:8787/api/vision/verify',
          preStitchedPngOverride: Uint8List.fromList([137, 80, 78, 71]),
        );

        expect(requests, 3);
        expect(candidateLabels, everyElement('Open report photo'));
        expect(matches.map((match) => match.report.id), ['rep-103', 'rep-102']);
        expect(matches.first.verdict.confidence, 93);
      },
    );

    test(
      'a successful scan with no positive AI verdict returns no matches',
      () async {
        final reports = buildInitialReports();
        final candidates = reports
            .where((report) => report.id == 'rep-102' || report.id == 'rep-103')
            .toList();
        final mockClient = MockClient(
          (_) async => http.Response(
            jsonEncode({
              'choices': [
                {
                  'message': {
                    'content': jsonEncode({
                      'is_same_item': false,
                      'confidence': 8,
                      'verdict': 'Different Item',
                    }),
                  },
                },
              ],
            }),
            200,
          ),
        );

        final matches = await ZhipuVisionService.searchCandidates(
          queryPhoto: ItemPhoto.memory(Uint8List.fromList([1, 2, 3])),
          candidates: candidates,
          queryTitle: 'Uploaded item photo',
          client: mockClient,
          proxyUrlOverride: 'http://127.0.0.1:8787/api/vision/verify',
          preStitchedPngOverride: Uint8List.fromList([137, 80, 78, 71]),
        );

        expect(matches, isEmpty);
      },
    );

    test(
      'AI request failures throw so the caller can use local fallback',
      () async {
        final reports = buildInitialReports();
        final candidate = reports.firstWhere(
          (report) => report.id == 'rep-102',
        );
        final mockClient = MockClient(
          (_) async => http.Response('{"error":"unavailable"}', 503),
        );

        await expectLater(
          () => ZhipuVisionService.searchCandidates(
            queryPhoto: ItemPhoto.memory(Uint8List.fromList([1, 2, 3])),
            candidates: [candidate],
            queryTitle: 'Uploaded item photo',
            client: mockClient,
            proxyUrlOverride: 'http://127.0.0.1:8787/api/vision/verify',
            preStitchedPngOverride: Uint8List.fromList([137, 80, 78, 71]),
          ),
          throwsA(isA<ZhipuVisionException>()),
        );
      },
    );

    test(
      'unstructured model output fails the scan instead of meaning no match',
      () async {
        final candidate = buildInitialReports().firstWhere(
          (report) => report.id == 'rep-102',
        );
        final mockClient = MockClient(
          (_) async => http.Response(
            jsonEncode({
              'choices': [
                {
                  'message': {'content': 'This is probably the same item.'},
                },
              ],
            }),
            200,
          ),
        );

        await expectLater(
          () => ZhipuVisionService.searchCandidates(
            queryPhoto: ItemPhoto.memory(Uint8List.fromList([1, 2, 3])),
            candidates: [candidate],
            queryTitle: 'Uploaded item photo',
            client: mockClient,
            proxyUrlOverride: 'http://127.0.0.1:8787/api/vision/verify',
            preStitchedPngOverride: Uint8List.fromList([137, 80, 78, 71]),
          ),
          throwsA(
            isA<ZhipuVisionException>().having(
              (error) => error.message,
              'message',
              contains('structured item-match decision'),
            ),
          ),
        );
      },
    );
  });

  group('Automatic matching & Match page all-items browse flow', () {
    test(
      'automatically matches a user Lost application when a matching Found item is added later',
      () {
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
        expect(
          reloadedStore.alertsForReport(lostWallet.id).first.isRead,
          isTrue,
        );
      },
    );

    testWidgets(
      'Match page displays photo search, suggested match pairs, and 1-tap compare list by default',
      (tester) async {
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
      },
    );
  });

  group(
    'UX Redesign: Watchlist, Notifications Center, Safe Desks & Handover Pass',
    () {
      test(
        'persists saved watchlist items and supports map focus & markAllAlertsRead',
        () {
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

          // Jump to a campus zone on the map.
          storeB.jumpToMapZone('central-library');
          expect(storeB.activeTab, equals(NavTab.map));
          expect(storeB.mapFocusZoneId, equals('central-library'));
          expect(storeB.mapFocusPoint, isNull);

          // Map focus can also target any geographic point.
          storeB.jumpToMapLocation(43.6532, -79.3832);
          expect(storeB.mapFocusZoneId, isNull);
          expect(storeB.mapFocusPoint, (lat: 43.6532, lng: -79.3832));

          storeB.clearMapFocusZone();
          expect(storeB.mapFocusZoneId, isNull);
          expect(storeB.mapFocusPoint, isNull);
        },
      );

      testWidgets(
        'opens Notifications Center, Campus Safe Desks, and Handover Pass cleanly on mobile',
        (tester) async {
          tester.view.physicalSize = const Size(390, 844);
          tester.view.devicePixelRatio = 1.0;
          addTearDown(tester.view.resetPhysicalSize);
          addTearDown(tester.view.resetDevicePixelRatio);

          final store = ReFindStore(storage: LocalStorageService.memory());
          store.activateCloudAccount(
            const UserProfile(
              name: 'Alex Chen',
              studentId: 'RF-123456',
              email: 'alex@example.com',
              isGuest: false,
              matchAlerts: true,
            ),
          );
          store.replaceCloudReports([
            buildInitialReports().firstWhere(
              (report) => report.id == 'rep-103',
            ),
          ]);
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
          await tester.tap(find.byTooltip('Campus Safe Desks'));
          await tester.pumpAndSettle();
          expect(find.text('Campus Safe Desks'), findsOneWidget);
          expect(find.text('Show on AMap'), findsWidgets);
        },
      );
    },
  );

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
        await tester.ensureVisible(
          find.text('Matte navy insulated water bottle').first,
        );
        await tester.pumpAndSettle();
        await tester.tap(find.text('Matte navy insulated water bottle').first);
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);
        expect(find.text('Top matches'), findsOneWidget);
        expect(find.text('Start claim or chat'), findsOneWidget);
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

        await tester.ensureVisible(
          find.text('Matte navy insulated water bottle').first,
        );
        await tester.pumpAndSettle();
        await tester.tap(find.text('Matte navy insulated water bottle').first);
        await tester.pumpAndSettle();
        await tester.ensureVisible(find.text('Start claim or chat'));
        await tester.tap(find.text('Start claim or chat'));
        await tester.pumpAndSettle();
        expect(find.text('Sign in to claim this item'), findsOneWidget);
        expect(tester.takeException(), isNull);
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
    test(
      'cloud account restores only its own reports into the account store',
      () {
        final store = ReFindStore(storage: LocalStorageService.memory());
        expect(store.isSignedIn, isFalse);

        store.activateCloudAccount(
          const UserProfile(
            name: 'Alex Chen',
            studentId: 'RF-123456',
            email: 'alex@example.com',
            isGuest: false,
            matchAlerts: true,
          ),
        );
        final cloudReport = ItemReport.fromJson({
          ...buildInitialReports().first.toJson(includeBinaryPhotos: false),
          'id': 'account-report-1',
          'isMine': true,
        });

        store.replaceCloudReports([cloudReport]);

        expect(store.user.email, 'alex@example.com');
        expect(store.findById('account-report-1')?.isMine, isTrue);
        expect(store.activeMyCasesCount, 1);
        expect(
          store.reports.any(
            (report) => report.isMine && report.id != 'account-report-1',
          ),
          isFalse,
        );
      },
    );

    test('keeps local reports visible when cloud migration is pending', () {
      final store = ReFindStore(storage: LocalStorageService.memory());
      final pendingReport = ItemReport.fromJson({
        ...buildInitialReports().first.toJson(includeBinaryPhotos: false),
        'id': 'pending-local-report',
        'isMine': true,
      });

      store.activateCloudAccount(
        const UserProfile(
          name: 'Alex Chen',
          studentId: 'RF-123456',
          email: 'alex@example.com',
          isGuest: false,
          matchAlerts: true,
        ),
      );
      store.replaceCloudWorkspace(
        const [],
        pendingLocalReports: [pendingReport],
      );

      expect(store.findById('pending-local-report'), isNotNull);
      expect(store.findById('pending-local-report')?.isMine, isTrue);
    });

    test('replaces guest public reports without marking them as owned', () {
      final store = ReFindStore(storage: LocalStorageService.memory());
      final demoReport = buildInitialReports().first;
      final publicReport = ItemReport.fromJson({
        ...demoReport.toJson(includeBinaryPhotos: false),
        'id': 'cloud-public-report',
        'isMine': true,
      });

      store.replacePublicReports([publicReport]);

      expect(store.findById('cloud-public-report')?.isMine, isFalse);
      expect(store.findById(demoReport.id), isNotNull);

      store.replacePublicReports(const []);

      expect(store.findById('cloud-public-report'), isNull);
      expect(store.findById(demoReport.id), isNotNull);
    });

    test(
      'registers salted account, persists across reload, excludes credentials from backup, and verifies login',
      () {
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
      },
    );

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
    test(
      'persists multi-day visited stops and suggests nearby found items along that day route',
      () {
        final storage = LocalStorageService.memory();
        final storeA = ReFindStore(storage: storage);

        final now = DateTime.now();
        final today = DateTime(now.year, now.month, now.day);
        final yesterday = today.subtract(const Duration(days: 1));

        expect(storeA.visitedStops, isEmpty);

        storeA.addVisitedStop(
          label: 'Central Library',
          lat: 32.115519,
          lng: 118.928372,
          visitedAt: DateTime(today.year, today.month, today.day, 10),
          source: 'gps',
        );
        storeA.addVisitedStop(
          label: 'Teaching Building',
          lat: 32.115719,
          lng: 118.933772,
          visitedAt: DateTime(
            yesterday.year,
            yesterday.month,
            yesterday.day,
            10,
          ),
          source: 'gps',
        );

        final todayStops = storeA.stopsForDay(today);
        expect(todayStops, hasLength(1));
        expect(storeA.stopsForDay(yesterday), isNotEmpty);

        // Found suggestions for Today immediately surface found items along Today's path
        final todaySuggestions = storeA.foundSuggestionsForDay(today);
        expect(todaySuggestions, isNotEmpty);
        expect(todaySuggestions.any((s) => s.report.id == 'rep-102'), isTrue);

        // Add a custom city stop and verify reload persistence
        final added = storeA.addVisitedStop(
          label: 'My evening walk',
          area: 'Evening walk',
          lat: 32.1050,
          lng: 118.9500,
          visitedAt: DateTime(today.year, today.month, today.day, 19, 10),
          source: 'gps',
        );
        expect(storeA.stopsForDay(today).any((s) => s.id == added.id), isTrue);

        final storeB = ReFindStore(storage: storage);
        expect(
          storeB.stopsForDay(today).any((s) => s.label == 'My evening walk'),
          isTrue,
        );

        storeB.removeVisitedStop(added.id);
        expect(storeB.stopsForDay(today).any((s) => s.id == added.id), isFalse);
      },
    );

    test(
      'removes previously seeded demo GPS stops but preserves user routes',
      () {
        final storage = LocalStorageService.memory();
        storage.write(
          'refind_state_v2',
          jsonEncode({
            'version': 2,
            'visitedStops': [
              {
                'id': 'stop-today-1',
                'label': 'West Lake Metro Station',
                'lat': 30.2996,
                'lng': 120.0812,
                'visitedAt': DateTime.now().toIso8601String(),
                'source': 'gps',
              },
              {
                'id': 'user-stop-1',
                'label': 'My location',
                'lat': 35.0,
                'lng': 139.0,
                'visitedAt': DateTime.now().toIso8601String(),
                'source': 'gps',
              },
              {
                'id': 'search-stop-1',
                'label': 'Searched place',
                'lat': 35.1,
                'lng': 139.1,
                'visitedAt': DateTime.now().toIso8601String(),
                'source': 'search',
              },
            ],
          }),
        );

        final store = ReFindStore(storage: storage);
        expect(store.visitedStops.map((stop) => stop.id), [
          'user-stop-1',
          'search-stop-1',
        ]);
        expect(store.stopsForDay(DateTime.now()).map((stop) => stop.id), [
          'user-stop-1',
        ]);
        final saved = jsonDecode(storage.read('refind_state_v2')!) as Map;
        expect((saved['visitedStops'] as List), hasLength(2));
      },
    );

    test(
      'MatchEngine boosts found items along user visited route even when far from initial lost pin',
      () {
        final now = DateTime.now();
        final today = DateTime(now.year, now.month, now.day);

        // User walked from Xianlin South Gate to Xianlin East Gate today
        final route = [
          VisitedRouteStop(
            id: 'r1',
            label: 'Xianlin South Gate',
            lat: 32.106261,
            lng: 118.931664,
            visitedAt: DateTime(today.year, today.month, today.day, 9, 0),
          ),
          VisitedRouteStop(
            id: 'r2',
            label: 'Xianlin East Gate',
            lat: 32.116219,
            lng: 118.935502,
            visitedAt: DateTime(today.year, today.month, today.day, 12, 0),
          ),
        ];

        // Found item #1 is near Xianlin East Gate (on the visited route!)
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
          description: 'Found near Xianlin East Gate.',
          photos: const [],
          visualTags: const [],
          buildingId: 'hubin-plaza',
          locationNote: 'Xianlin East Gate',
          x: 260,
          y: 45,
          lat: 32.116319,
          lng: 118.935402,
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
          lat: 32.1600,
          lng: 118.9900,
          occurredAt: now.subtract(const Duration(hours: 1)),
          createdAt: now.subtract(const Duration(hours: 1)),
          reporterName: 'Finder B',
          reporterId: 'F-2',
          verificationQuestion: 'What color is the case interior?',
        );

        // User guesses they lost it at South Gate but attaches the route through East Gate.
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
            lat: 32.106261,
            lng: 118.931664,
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
          equals('Xianlin East Gate'),
        );
        expect(
          ranked.first.breakdown.combinedScore,
          greaterThan(ranked.last.breakdown.combinedScore),
        );
      },
    );

    test(
      'auto-matches a newly posted Found item along user visited route on the lost day',
      () {
        final store = ReFindStore(storage: LocalStorageService.memory());
        final now = DateTime.now();

        // User posts a Lost item pinned at Xianlin South Gate.
        final lostItem = store.addReport(
          type: ReportType.lost,
          title: 'Silver titanium sunglasses',
          category: ItemCategory.accessories,
          color: findNamedColor('Silver'),
          brand: 'Gentle Monster',
          description: 'Thin silver frame sunglasses in black pouch.',
          photos: const [],
          buildingId: 'west-lake-metro',
          locationNote: 'Xianlin South Gate',
          occurredAt: now.subtract(const Duration(hours: 3)),
          verificationQuestion: 'What color is the cleaning cloth inside?',
          lat: 32.106261,
          lng: 118.931664,
        );

        store.addVisitedStop(
          label: 'Xianlin South Gate',
          lat: 32.106261,
          lng: 118.931664,
          visitedAt: now.subtract(const Duration(hours: 2)),
          source: 'gps',
        );
        store.addVisitedStop(
          label: 'Xianlin East Gate',
          lat: 32.116219,
          lng: 118.935502,
          visitedAt: now.subtract(const Duration(hours: 1)),
          source: 'gps',
        );

        // Someone finds the sunglasses at East Gate, which is on Today's route.
        final foundItem = store.addReport(
          type: ReportType.found,
          title: 'Silver frame sunglasses in pouch',
          category: ItemCategory.accessories,
          color: findNamedColor('Silver'),
          brand: 'Gentle Monster',
          description: 'Found at Xianlin East Gate.',
          photos: const [],
          buildingId: 'hubin-plaza',
          locationNote: 'Xianlin East Gate',
          occurredAt: now.subtract(const Duration(minutes: 30)),
          verificationQuestion: 'What color is the cloth inside?',
          lat: 32.116219,
          lng: 118.935502,
        );

        final alerts = store.alertsForReport(lostItem.id);
        expect(alerts, isNotEmpty);
        expect(alerts.first.foundReportId, equals(foundItem.id));
        expect(alerts.first.reason, contains('Along your route'));
      },
    );

    testWidgets(
      'Map & Routes screen renders day selector, visited timeline, and route suggestions cleanly on mobile',
      (tester) async {
        tester.view.physicalSize = const Size(360, 780);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);

        final store = ReFindStore(storage: LocalStorageService.memory());
        await tester.pumpWidget(ReFindApp(store: store));
        await tester.pumpAndSettle();

        await tester.tap(find.text('Map').last);
        await tester.pumpAndSettle();

        expect(tester.takeException(), isNull);
        expect(find.text('Map & Routes'), findsOneWidget);
        expect(find.text('Today'), findsOneWidget);
        expect(find.text('Yesterday'), findsNothing);
        expect(find.text('Found along your route'), findsOneWidget);
        expect(find.textContaining('Visited places · Today'), findsOneWidget);
        expect(
          find.textContaining('No GPS route recorded for Today yet.'),
          findsOneWidget,
        );
      },
    );
  });
}
