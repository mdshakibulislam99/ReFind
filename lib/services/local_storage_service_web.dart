import 'package:web/web.dart' as web;
import 'local_storage_service.dart';

class _WebLocalStorageService implements LocalStorageService {
  final Map<String, String> _fallback = <String, String>{};

  @override
  String? read(String key) {
    try {
      return web.window.localStorage.getItem(key) ?? _fallback[key];
    } catch (_) {
      return _fallback[key];
    }
  }

  @override
  bool write(String key, String value) {
    _fallback[key] = value;
    try {
      web.window.localStorage.setItem(key, value);
      return true;
    } catch (_) {
      // Storage disabled (private mode) or quota exceeded.
      return false;
    }
  }

  @override
  void remove(String key) {
    _fallback.remove(key);
    try {
      web.window.localStorage.removeItem(key);
    } catch (_) {
      // Ignore unavailable storage.
    }
  }
}

LocalStorageService createPlatformStorage() => _WebLocalStorageService();
