import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:refind/data/campus_data.dart';
import 'package:refind/main.dart';
import 'package:refind/models/refind_models.dart';
import 'package:refind/services/local_storage_service.dart';
import 'package:refind/state/refind_store.dart';
import 'package:refind/widgets/amap_canvas.dart';

void main() {
  testWidgets('Map opens near available reports when no route is recorded', (
    WidgetTester tester,
  ) async {
    tester.view.physicalSize = const Size(360, 780);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final store = ReFindStore(storage: LocalStorageService.memory());
    final expectedReport = store.reports.firstWhere(
      (report) =>
          report.status == ReportStatus.open &&
          (!report.flagged || report.isMine),
    );
    await tester.pumpWidget(ReFindApp(store: store));
    await tester.pumpAndSettle();

    await tester.tap(find.text('Map').last);
    await tester.pumpAndSettle();

    final map = tester.widget<AMapCanvas>(find.byType(AMapCanvas));
    expect(map.initialCenter.latitude, expectedReport.lat);
    expect(map.initialCenter.longitude, expectedReport.lng);
    expect(tester.takeException(), isNull);
  });

  testWidgets('Map stays centered on campus when there are no reports', (
    WidgetTester tester,
  ) async {
    tester.view.physicalSize = const Size(360, 780);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final store = ReFindStore(storage: LocalStorageService.memory());
    store.removeBuiltInDemoData();
    await tester.pumpWidget(ReFindApp(store: store));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Map').last);
    await tester.pumpAndSettle();

    final map = tester.widget<AMapCanvas>(find.byType(AMapCanvas));
    expect(map.initialCenter.latitude, kCampusCenterLat);
    expect(map.initialCenter.longitude, kCampusCenterLng);
    expect(map.initialZoom, 12.5);
    expect(tester.takeException(), isNull);
  });

  testWidgets('Guest cases do not show seeded demo handover conversations', (
    WidgetTester tester,
  ) async {
    tester.view.physicalSize = const Size(360, 780);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    await tester.pumpWidget(
      ReFindApp(store: ReFindStore(storage: LocalStorageService.memory())),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('Cases').last);
    await tester.pumpAndSettle();

    expect(
      find.text(
        'Confirmed the transit pass digits and picked it up — thank you so much!',
      ),
      findsNothing,
    );
    expect(
      find.text(
        'Verify ownership on an item to start a private handover chat.',
      ),
      findsOneWidget,
    );
    expect(tester.takeException(), isNull);
  });

  testWidgets('Found reports in Discover open the claim and chat flow', (
    WidgetTester tester,
  ) async {
    tester.view.physicalSize = const Size(360, 780);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    await tester.pumpWidget(const ReFindApp());
    await tester.pumpAndSettle();

    await tester.ensureVisible(find.text('Claim').first);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Claim').first);
    await tester.pumpAndSettle();

    expect(find.text('Sign in to claim this item'), findsOneWidget);
    expect(find.textContaining('Posted ', skipOffstage: false), findsWidgets);
    expect(tester.takeException(), isNull);
  });

  testWidgets('Browse filters apply and clear status and category together', (
    WidgetTester tester,
  ) async {
    tester.view.physicalSize = const Size(360, 780);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final store = ReFindStore(storage: LocalStorageService.memory());
    final openLostCount = store.reports
        .where(
          (report) =>
              report.type == ReportType.lost &&
              report.status == ReportStatus.open &&
              (!report.flagged || report.isMine),
        )
        .length;
    final expectedCount = store.reports
        .where(
          (report) =>
              report.type == ReportType.lost &&
              report.status == ReportStatus.open &&
              report.category == ItemCategory.electronics &&
              (!report.flagged || report.isMine),
        )
        .length;
    await tester.pumpWidget(ReFindApp(store: store));
    await tester.pumpAndSettle();

    expect(
      find.descendant(
        of: find.byTooltip('Choose an area on the map'),
        matching: find.text('Map'),
      ),
      findsOneWidget,
    );
    await tester.tap(find.byTooltip('Filter reports'));
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(ChoiceChip, 'Lost ($openLostCount)'));
    await tester.tap(find.widgetWithText(ChoiceChip, 'Electronics'));
    await tester.tap(find.text('Show results'));
    await tester.pumpAndSettle();

    expect(
      find.text('$expectedCount ${expectedCount == 1 ? 'item' : 'items'}'),
      findsOneWidget,
    );
    await tester.tap(find.byTooltip('Filter reports'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Clear filters'));
    await tester.pumpAndSettle();
    expect(find.text('Filter 0'), findsNothing);
    expect(find.text('Filter'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('Report location picker opens at campus without a false pin', (
    WidgetTester tester,
  ) async {
    tester.view.physicalSize = const Size(360, 780);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    await tester.pumpWidget(const ReFindApp());
    await tester.pumpAndSettle();
    await tester.tap(find.byIcon(Icons.add_rounded).last);
    await tester.pumpAndSettle();

    final itemNameField = find.byWidgetPredicate(
      (widget) =>
          widget is TextField && widget.decoration?.labelText == 'Item name',
    );
    await tester.enterText(itemNameField, 'Lost key ring');
    await tester.tap(find.text('Continue').last);
    await tester.pumpAndSettle();

    final map = tester.widget<AMapCanvas>(find.byType(AMapCanvas));
    expect(map.initialCenter.latitude, kCampusCenterLat);
    expect(map.initialCenter.longitude, kCampusCenterLng);
    expect(find.textContaining('No location selected yet'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets(
    'All mobile tabs and bottom sheets render cleanly at 360x780 without overflow',
    (WidgetTester tester) async {
      tester.view.physicalSize = const Size(360, 780);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      await tester.pumpWidget(const ReFindApp());
      await tester.pumpAndSettle();

      // Switch through every bottom nav tab
      await tester.tap(find.text('Match').last);
      await tester.pumpAndSettle();

      await tester.tap(find.text('Map').last);
      await tester.pumpAndSettle();

      await tester.tap(find.text('Cases').last);
      await tester.pumpAndSettle();

      await tester.tap(find.text('Home').last);
      await tester.pumpAndSettle();

      // Open Report bottom sheet from center "+" button
      await tester.tap(find.byIcon(Icons.add_rounded).last);
      await tester.pumpAndSettle();
      expect(find.text('Item details'), findsOneWidget);

      await tester.tap(find.byIcon(Icons.close_rounded).last);
      await tester.pumpAndSettle();

      // Open first item detail sheet
      await tester.ensureVisible(
        find.text('Matte navy insulated water bottle').first,
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('Matte navy insulated water bottle').first);
      await tester.pumpAndSettle();
      expect(
        find.textContaining('Claim and handover conversations are available'),
        findsOneWidget,
      );
      expect(
        find.byWidgetPredicate(
          (widget) =>
              widget is Text &&
              RegExp(
                r'\(\d+\.\d{4,},\s*\d+\.\d{4,}\)',
              ).hasMatch(widget.data ?? ''),
        ),
        findsNothing,
      );
    },
  );

  testWidgets(
    'Ultra-narrow 260x780 mobile width renders cleanly without overflow',
    (WidgetTester tester) async {
      tester.view.physicalSize = const Size(260, 780);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      await tester.pumpWidget(const ReFindApp());
      await tester.pumpAndSettle();

      await tester.tap(find.text('Match').last);
      await tester.pumpAndSettle();
      await tester.ensureVisible(
        find.text('Matte navy insulated water bottle').first,
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('Matte navy insulated water bottle').first);
      await tester.pumpAndSettle();
      expect(find.text('Start claim or chat'), findsOneWidget);

      await tester.tap(find.text('Map').last);
      await tester.pumpAndSettle();

      await tester.tap(find.text('Cases').last);
      await tester.pumpAndSettle();
    },
  );

  testWidgets(
    'Desktop mouse hover, map zoom, pan, and pin taps do not trigger MouseTracker or map assertions',
    (WidgetTester tester) async {
      tester.view.physicalSize = const Size(1280, 800);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      await tester.pumpWidget(const ReFindApp());
      await tester.pumpAndSettle();

      final gesture = await tester.createGesture(kind: PointerDeviceKind.mouse);
      await gesture.addPointer(location: const Offset(200, 200));
      await tester.pumpAndSettle();

      // Switch to Map & Routes and hover/pan/zoom on AMapCanvas
      await tester.tap(find.text('Map & Routes').first);
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);

      await gesture.moveTo(const Offset(420, 320));
      await tester.pump();
      await gesture.moveTo(const Offset(500, 360));
      await tester.pumpAndSettle();

      // Tap Zoom in & Zoom out controls
      await tester.tap(find.byIcon(Icons.add_rounded).last);
      await tester.pumpAndSettle();
      await tester.tap(find.byIcon(Icons.remove_rounded).last);
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);

      // Switch to Visual Match and hover across cards
      await tester.tap(find.text('Visual Match').first);
      await tester.pumpAndSettle();
      await gesture.moveTo(const Offset(360, 420));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Matte navy insulated water bottle').first);
      await tester.pumpAndSettle();
      await gesture.moveTo(const Offset(540, 460));
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);

      await gesture.removePointer();
    },
  );
}
