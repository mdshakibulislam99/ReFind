import 'package:flutter_test/flutter_test.dart';
import 'package:refind/main.dart';

void main() {
  test('allows a deployed ReFind HTTPS URL', () {
    expect(parseAppUrl('https://example.com')?.host, 'example.com');
  });

  test('allows cleartext only for an explicitly enabled emulator', () {
    expect(parseAppUrl('http://10.0.2.2:3000'), isNull);
    expect(
      parseAppUrl('http://10.0.2.2:3000', allowEmulator: true)?.port,
      3000,
    );
    expect(parseAppUrl('http://example.com', allowEmulator: true), isNull);
    expect(parseAppUrl('file:///etc/passwd'), isNull);
    expect(parseAppUrl('https://user@example.com'), isNull);
  });
}
