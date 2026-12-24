import 'package:flutter_test/flutter_test.dart';
import 'package:refind/main.dart';

void main() {
  test('routes only the ReFind auth callback into the bundled app', () {
    expect(
      bundledAuthCallback('com.refind.recovery://auth/callback?code=one')
          ?.toString(),
      'https://appassets.androidplatform.net/?code=one',
    );
    expect(bundledAuthCallback('https://example.com/?code=one'), isNull);
    expect(bundledAuthCallback('com.refind.recovery://auth/other'), isNull);
    expect(
      bundledAuthCallback('com.refind.recovery://user@auth/callback'),
      isNull,
    );
  });
}
