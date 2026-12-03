import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:refind/main.dart';

void main() {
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
      expect(find.text('Verify ownership & claim'), findsOneWidget);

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
