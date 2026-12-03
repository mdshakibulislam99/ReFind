import 'dart:convert';
import 'dart:io';

/// Lightweight zero-dependency server-side proxy for Zhipu AI (`glm-4v-flash`).
///
/// Keeps `ZHIPU_API_KEY` strictly on the server (never exposed in Flutter Web JS)
/// and adds clean CORS headers for browser clients.
///
/// Usage:
///   1) Put `ZHIPU_API_KEY=your_key` in `.env` (copied from `.env.example`), then:
///      `dart run tool/zhipu_vision_proxy.dart`
///   2) Or pass inline:
///      `ZHIPU_API_KEY=your_key dart run tool/zhipu_vision_proxy.dart`
Future<void> main() async {
  final dotEnv = _loadDotEnv();
  String readEnv(String key, [String fallback = '']) {
    final fromShell = (Platform.environment[key] ?? '').trim();
    if (fromShell.isNotEmpty) return fromShell;
    final fromFile = (dotEnv[key] ?? '').trim();
    if (fromFile.isNotEmpty) return fromFile;
    return fallback;
  }

  final apiKey = readEnv('ZHIPU_API_KEY');
  final configuredModel = readEnv('ZHIPU_VISION_MODEL', 'glm-4v-flash');
  final port = int.tryParse(readEnv('PORT', '8787')) ?? 8787;
  final bindHost = readEnv('HOST', '127.0.0.1');
  final allowedOrigins =
      readEnv('ALLOWED_ORIGIN', 'http://localhost,http://127.0.0.1')
          .split(',')
          .map((origin) => origin.trim())
          .where((origin) => origin.isNotEmpty)
          .toList();
  const allowedModels = {
    'glm-4v-flash',
    'glm-4.1v-thinking-flash',
    'glm-4v-plus',
  };
  final defaultModel = allowedModels.contains(configuredModel)
      ? configuredModel
      : 'glm-4v-flash';

  if (apiKey.isEmpty) {
    stderr.writeln(
      'ERROR: Missing ZHIPU_API_KEY.\n'
      'Add ZHIPU_API_KEY=your_bigmodel_key to .env (or pass it as an env var) and re-run.',
    );
    exitCode = 1;
    return;
  }

  final server = await HttpServer.bind(bindHost, port);
  stdout.writeln(
    'ReFind Zhipu Vision Proxy listening on $bindHost:$port '
    '(default model: $defaultModel)',
  );

  final upstreamClient = HttpClient()
    ..connectionTimeout = const Duration(seconds: 20);

  await for (final req in server) {
    final origin = req.headers.value('origin');
    if (origin != null && !_isOriginAllowed(origin, allowedOrigins)) {
      _sendJson(req.response, HttpStatus.forbidden, {
        'error': 'Origin is not allowed by the vision proxy.',
      });
      continue;
    }
    _applyCors(req.response, origin);

    if (req.method == 'OPTIONS') {
      req.response.statusCode = HttpStatus.noContent;
      await req.response.close();
      continue;
    }

    if (req.method == 'GET' && req.uri.path == '/health') {
      _sendJson(req.response, HttpStatus.ok, {
        'ok': true,
        'model': defaultModel,
      });
      continue;
    }

    if (req.method != 'POST' || req.uri.path != '/api/vision/verify') {
      _sendJson(req.response, HttpStatus.notFound, {
        'error': 'Route not found. Use POST /api/vision/verify',
      });
      continue;
    }

    try {
      final rawBytes = await _readBoundedBody(req, maxBytes: 4 * 1024 * 1024);
      final body = jsonDecode(utf8.decode(rawBytes));
      if (body is! Map<String, dynamic>) {
        _sendJson(req.response, HttpStatus.badRequest, {
          'error': 'Invalid JSON payload.',
        });
        continue;
      }

      final base64Image = (body['compositeImageBase64'] ?? '')
          .toString()
          .trim();
      final queryTitle = (body['queryTitle'] ?? 'Query item').toString().trim();
      final candidateTitle = (body['candidateTitle'] ?? 'Candidate item')
          .toString()
          .trim();
      final model = (body['model'] ?? defaultModel).toString().trim();

      if (base64Image.isEmpty) {
        _sendJson(req.response, HttpStatus.badRequest, {
          'error': 'Missing compositeImageBase64 field.',
        });
        continue;
      }

      final safeModel = allowedModels.contains(model) ? model : defaultModel;

      final prompt =
          '''
You are a lost-and-found visual forensic verifier.
The single image shows TWO items side-by-side:
- LEFT: Query item ("$queryTitle")
- RIGHT: Candidate item ("$candidateTitle")

Compare the LEFT and RIGHT physical objects carefully (brand, logo, shape, material, color, cap/zipper hardware, stickers, scratches, printed text). Ignore background tables and lighting differences.

Return ONLY valid JSON with these exact keys:
{
  "is_same_item": true or false,
  "confidence": integer 0 to 100,
  "verdict": "Exact Match" | "Likely Match" | "Uncertain" | "Different Item",
  "matching_features": ["short visual match detail"],
  "differences": ["short visual difference"],
  "reasoning": "1-2 concise sentences explaining why they match or differ."
}
''';

      final upstreamReq = await upstreamClient.postUrl(
        Uri.parse('https://open.bigmodel.cn/api/paas/v4/chat/completions'),
      );
      upstreamReq.headers.contentType = ContentType.json;
      upstreamReq.headers.set('Authorization', 'Bearer $apiKey');
      upstreamReq.write(
        jsonEncode({
          'model': safeModel,
          'temperature': 0.1,
          'max_tokens': 512,
          'messages': [
            {
              'role': 'user',
              'content': [
                {
                  'type': 'image_url',
                  'image_url': {'url': 'data:image/png;base64,$base64Image'},
                },
                {'type': 'text', 'text': prompt},
              ],
            },
          ],
        }),
      );

      final upstreamRes = await upstreamReq.close().timeout(
        const Duration(seconds: 35),
      );
      final upstreamBody = await utf8.decoder
          .bind(upstreamRes)
          .join()
          .timeout(const Duration(seconds: 35));

      req.response.statusCode = upstreamRes.statusCode;
      req.response.headers.contentType = ContentType.json;
      req.response.write(upstreamBody);
      await req.response.close();
    } catch (e) {
      _sendJson(req.response, HttpStatus.badGateway, {
        'error': 'Proxy request failed: $e',
      });
    }
  }
}

Future<List<int>> _readBoundedBody(
  HttpRequest req, {
  required int maxBytes,
}) async {
  final chunks = <int>[];
  await for (final chunk in req) {
    if (chunks.length + chunk.length > maxBytes) {
      throw const FormatException('Request body exceeds 4 MB limit.');
    }
    chunks.addAll(chunk);
  }
  return chunks;
}

bool _isOriginAllowed(String origin, List<String> allowedOrigins) {
  for (final allowed in allowedOrigins) {
    if (allowed == '*') return true;
    if (allowed == origin) return true;

    final allowedUri = Uri.tryParse(allowed);
    final originUri = Uri.tryParse(origin);
    if (allowedUri == null || originUri == null) continue;
    if (!allowedUri.hasPort &&
        allowedUri.scheme == originUri.scheme &&
        allowedUri.host.isNotEmpty &&
        allowedUri.host == originUri.host &&
        allowedUri.userInfo.isEmpty &&
        originUri.userInfo.isEmpty) {
      return true;
    }
  }
  return false;
}

void _applyCors(HttpResponse res, String? origin) {
  if (origin == null || origin.isEmpty) return;
  res.headers.set('Access-Control-Allow-Origin', origin);
  res.headers.set('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
  res.headers.set('Access-Control-Allow-Headers', 'Content-Type');
  res.headers.set(HttpHeaders.varyHeader, 'Origin');
}

void _sendJson(HttpResponse res, int statusCode, Map<String, dynamic> data) {
  res.statusCode = statusCode;
  res.headers.contentType = ContentType.json;
  res.write(jsonEncode(data));
  res.close();
}

Map<String, String> _loadDotEnv() {
  final file = File('.env');
  if (!file.existsSync()) return const {};
  final map = <String, String>{};
  for (final rawLine in file.readAsLinesSync()) {
    final line = rawLine.trim();
    if (line.isEmpty || line.startsWith('#')) continue;
    final eq = line.indexOf('=');
    if (eq <= 0) continue;
    final key = line.substring(0, eq).trim();
    var value = line.substring(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))) {
      value = value.substring(1, value.length - 1);
    }
    map[key] = value;
  }
  return map;
}
