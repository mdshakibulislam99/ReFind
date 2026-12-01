import 'amap_config_stub.dart'
    if (dart.library.js_interop) 'amap_config_web.dart';

/// Reads AMap (高德地图) API keys from compile-time `--dart-define` values
/// or optional runtime web config without hardcoding any credentials in source.
class AmapConfig {
  static const String _envWebKey = String.fromEnvironment('AMAP_WEB_KEY');
  static const String _envWebSecurityCode =
      String.fromEnvironment('AMAP_WEB_SECURITY_CODE');
  static const String androidKey = String.fromEnvironment('AMAP_ANDROID_KEY');
  static const String iosKey = String.fromEnvironment('AMAP_IOS_KEY');

  static String get webKey {
    if (_envWebKey.trim().isNotEmpty) return _envWebKey.trim();
    return readRuntimeAmapWebKey();
  }

  static String get webSecurityCode {
    if (_envWebSecurityCode.trim().isNotEmpty) {
      return _envWebSecurityCode.trim();
    }
    return readRuntimeAmapSecurityCode();
  }

  static bool get hasWebKey => webKey.isNotEmpty;
}
