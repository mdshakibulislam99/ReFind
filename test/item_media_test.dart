import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:refind/models/refind_models.dart';
import 'package:refind/widgets/item_media.dart';

void main() {
  testWidgets('Remote photos show a category placeholder while loading', (
    WidgetTester tester,
  ) async {
    await tester.pumpWidget(
      const MaterialApp(
        home: Scaffold(
          body: SizedBox(
            width: 320,
            child: ItemMedia(
              photo: ItemPhoto(remoteUrl: 'https://example.test/photo.jpg'),
              category: ItemCategory.electronics,
              colorValue: Colors.blue,
              colorName: 'Blue',
            ),
          ),
        ),
      ),
    );

    expect(find.byType(CircularProgressIndicator), findsOneWidget);
    expect(find.text('Blue Electronics'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
}
