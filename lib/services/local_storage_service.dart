import 'local_storage_service_stub.dart'
    if (dart.library.js_interop) 'local_storage_service_web.dart' as impl;

/// Cross-platform key-value persistence abstraction for ReFind state.
///
/// Uses browser `localStorage` on Web and an isolated in-memory backing store
/// on non-web/test environments. Safe against quota errors or disabled storage.
abstract class LocalStorageService {
  String? read(String key);
  bool write(String key, String value);
  void remove(String key);

  factory LocalStorageService.platform() => impl.createPlatformStorage();
  factory LocalStorageService.memory() => MemoryLocalStorageService();
}

class MemoryLocalStorageService implements LocalStorageService {
  final Map<String, String> _map = <String, String>{};

  @override
  String? read(String key) => _map[key];

  @override
  bool write(String key, String value) {
    _map[key] = value;
    return true;
  }

  @override
  void remove(String key) {
    _map.remove(key);
  }
}
