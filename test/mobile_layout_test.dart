import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:refind/main.dart';

void main() {
  testWidgets('All mobile tabs and bottom sheets render cleanly at 360x780 without overflow',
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
    await tester.tap(find.text('Matte navy insulated water bottle').first);
    await tester.pumpAndSettle();
    expect(find.text('Safe handover chat'), findsOneWidget);
  });

  testWidgets('Ultra-narrow 260x780 mobile width renders cleanly without overflow',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(260, 780);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    await tester.pumpWidget(const ReFindApp());
    await tester.pumpAndSettle();

    await tester.tap(find.text('Match').last);
    await tester.pumpAndSettle();

    await tester.tap(find.text('Map').last);
    await tester.pumpAndSettle();

    await tester.tap(find.text('Cases').last);
    await tester.pumpAndSettle();
  });
}
