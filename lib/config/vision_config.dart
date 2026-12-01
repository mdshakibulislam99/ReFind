/// Configuration for Stage-2 AI Vision Verification via Zhipu AI (智谱 BigModel).
///
/// Credentials are supplied strictly via compile-time `--dart-define` flags
/// (or kept server-side behind [proxyUrl] via `tool/zhipu_vision_proxy.dart`)
/// and are never hardcoded in source code.
class VisionConfig {
  /// Recommended for Web and production: URL of your server-side proxy endpoint
  /// (e.g. `http://localhost:8787/api/vision/verify`). Keeps `ZHIPU_API_KEY`
  /// strictly on the backend and prevents browser CORS issues.
  static const String _envProxyUrl = String.fromEnvironment('ZHIPU_PROXY_URL');

  /// Optional direct API key for Android/iOS native builds or local dev.
  static const String _envApiKey = String.fromEnvironment('ZHIPU_API_KEY');

  /// Zhipu multimodal model ID. Defaults to permanently free `glm-4v-flash`.
  /// Also supports free `glm-4.1v-thinking-flash` or paid `glm-4v-plus`.
  static const String _envModel = String.fromEnvironment(
    'ZHIPU_VISION_MODEL',
    defaultValue: 'glm-4v-flash',
  );

  static const String directEndpoint =
      'https://open.bigmodel.cn/api/paas/v4/chat/completions';

  static String get proxyUrl => _envProxyUrl.trim();
  static String get apiKey => _envApiKey.trim();
  static String get model =>
      _envModel.trim().isEmpty ? 'glm-4v-flash' : _envModel.trim();

  static bool get useProxy => proxyUrl.isNotEmpty;
  static bool get isConfigured => useProxy || apiKey.isNotEmpty;
}
