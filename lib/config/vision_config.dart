import 'supabase_config.dart';

/// Configuration for Stage-2 AI Vision Verification via Zhipu AI (智谱 BigModel).
///
/// The API key remains on the server behind [proxyUrl] and is never compiled
/// into the Flutter application.
class VisionConfig {
  /// Recommended for Web and production: URL of your server-side proxy endpoint
  /// (e.g. `http://localhost:8787/api/vision/verify`). Keeps `ZHIPU_API_KEY`
  /// strictly on the backend and prevents browser CORS issues.
  static const String _envProxyUrl = String.fromEnvironment('ZHIPU_PROXY_URL');

  /// Zhipu multimodal model ID. Defaults to permanently free `glm-4v-flash`.
  /// Also supports free `glm-4.1v-thinking-flash` or paid `glm-4v-plus`.
  static const String _envModel = String.fromEnvironment(
    'ZHIPU_VISION_MODEL',
    defaultValue: 'glm-4v-flash',
  );

  static String get proxyUrl => _envProxyUrl.trim();
  static String get model =>
      _envModel.trim().isEmpty ? 'glm-4v-flash' : _envModel.trim();

  static bool get isConfigured =>
      proxyUrl.isNotEmpty || SupabaseConfig.isConfigured;
}
