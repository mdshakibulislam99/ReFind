import 'dart:js_interop';
import 'dart:js_interop_unsafe';

String _readConfigField(String field) {
  try {
    final cfg = globalContext['__REFIND_AMAP_CONFIG__'];
    if (cfg == null || cfg.isUndefinedOrNull) return '';
    final obj = cfg as JSObject;
    final val = obj[field];
    if (val == null || val.isUndefinedOrNull) return '';
    return (val as JSString).toDart.trim();
  } catch (_) {
    return '';
  }
}

String readRuntimeAmapWebKey() => _readConfigField('webKey');

String readRuntimeAmapSecurityCode() => _readConfigField('securityCode');
