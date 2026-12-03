import 'dart:convert';
import 'dart:ui' as ui;
import 'package:flutter/painting.dart';
import 'package:flutter/services.dart';
import 'package:http/http.dart' as http;
import '../config/supabase_config.dart';
import '../config/vision_config.dart';
import '../models/refind_models.dart';
import 'supabase_image_search_service.dart';
import 'visual_feature_engine.dart';

/// Structured Stage-2 visual verification result returned by Zhipu AI
/// (`glm-4v-flash` / `glm-4.1v-thinking-flash`).
class ZhipuMatchVerdict {
  final bool isSameItem;
  final bool hasExplicitDecision;
  final int confidence; // 0..100
  final String verdict;
  final List<String> matchingFeatures;
  final List<String> differences;
  final String reasoning;
  final String model;

  const ZhipuMatchVerdict({
    required this.isSameItem,
    this.hasExplicitDecision = true,
    required this.confidence,
    required this.verdict,
    required this.matchingFeatures,
    required this.differences,
    required this.reasoning,
    required this.model,
  });
}

class ZhipuCandidateMatch {
  final ItemReport report;
  final ZhipuMatchVerdict verdict;

  const ZhipuCandidateMatch({required this.report, required this.verdict});
}

class ZhipuVisionException implements Exception {
  final String message;
  const ZhipuVisionException(this.message);

  @override
  String toString() => message;
}

/// Stage-2 semantic image verification powered by Zhipu AI BigModel
/// (`glm-4v-flash`, 0 RMB permanently in Mainland China).
///
/// Because `glm-4v-flash` accepts a single image per request, this service
/// composites both photos side-by-side (`LEFT: QUERY` | `RIGHT: CANDIDATE`)
/// onto one PNG frame using `dart:ui` before calling the API.
class ZhipuVisionService {
  static final Map<String, ZhipuMatchVerdict> _cache = {};

  static bool get isConfigured => VisionConfig.isConfigured;

  static void clearCache() => _cache.clear();

  static String _pairKey(ItemPhoto queryPhoto, ItemPhoto candidatePhoto) =>
      '${VisualFeatureEngine.photoKey(queryPhoto)}::${VisualFeatureEngine.photoKey(candidatePhoto)}';

  static ZhipuMatchVerdict? getCached(
    ItemPhoto? queryPhoto,
    ItemPhoto? candidatePhoto,
  ) {
    if (queryPhoto == null || candidatePhoto == null) return null;
    return _cache[_pairKey(queryPhoto, candidatePhoto)];
  }

  /// Resolves raw compressed bytes from an [ItemPhoto] (memory upload or asset).
  static Future<Uint8List?> _loadPhotoBytes(ItemPhoto photo) async {
    if (photo.bytes != null && photo.bytes!.isNotEmpty) {
      return photo.bytes;
    }
    if (photo.remoteUrl != null && photo.remoteUrl!.isNotEmpty) {
      final response = await http
          .get(Uri.parse(photo.remoteUrl!))
          .timeout(const Duration(seconds: 20));
      if (response.statusCode < 200 || response.statusCode >= 300) {
        throw ZhipuVisionException(
          'Could not load candidate photo (HTTP ${response.statusCode}).',
        );
      }
      if (response.bodyBytes.isEmpty) {
        throw const ZhipuVisionException('Candidate photo was empty.');
      }
      return response.bodyBytes;
    }
    if (photo.storagePath != null && photo.storagePath!.isNotEmpty) {
      return SupabaseImageSearchService.instance.readStoredPhoto(
        photo.storagePath!,
      );
    }
    if (photo.assetPath != null && photo.assetPath!.isNotEmpty) {
      try {
        final data = await rootBundle.load(photo.assetPath!);
        return data.buffer.asUint8List(data.offsetInBytes, data.lengthInBytes);
      } catch (_) {
        return null;
      }
    }
    return null;
  }

  /// Stitches two photos side-by-side into a single labeled PNG image so
  /// single-image free models like `glm-4v-flash` can inspect both items
  /// simultaneously in one API request.
  static Future<Uint8List?> stitchPairToPng(
    Uint8List leftBytes,
    Uint8List rightBytes,
  ) async {
    ui.Codec? leftCodec;
    ui.Codec? rightCodec;
    ui.Image? leftImg;
    ui.Image? rightImg;
    ui.Image? outImg;

    try {
      leftCodec = await ui.instantiateImageCodec(leftBytes, targetWidth: 384);
      rightCodec = await ui.instantiateImageCodec(rightBytes, targetWidth: 384);

      leftImg = (await leftCodec.getNextFrame()).image;
      rightImg = (await rightCodec.getNextFrame()).image;

      const double canvasW = 780;
      const double headerH = 32;
      const double bodyH = 388;
      const double canvasH = headerH + bodyH;
      const double panelW = 384;
      const double dividerW = 12;

      final recorder = ui.PictureRecorder();
      final canvas = Canvas(
        recorder,
        const Rect.fromLTWH(0, 0, canvasW, canvasH),
      );

      // Neutral slate background
      canvas.drawRect(
        const Rect.fromLTWH(0, 0, canvasW, canvasH),
        Paint()..color = const Color(0xFF14181F),
      );

      // Header labels
      _drawLabel(canvas, 'LEFT: QUERY ITEM', const Offset(12, 8));
      _drawLabel(
        canvas,
        'RIGHT: CANDIDATE ITEM',
        const Offset(panelW + dividerW + 12, 8),
      );

      // Draw left & right photos with cover-fit inside each 384x388 panel
      _drawFittedImage(
        canvas,
        leftImg,
        const Rect.fromLTWH(0, headerH, panelW, bodyH),
      );
      _drawFittedImage(
        canvas,
        rightImg,
        const Rect.fromLTWH(panelW + dividerW, headerH, panelW, bodyH),
      );

      // Center divider line
      canvas.drawRect(
        const Rect.fromLTWH(panelW, headerH, dividerW, bodyH),
        Paint()..color = const Color(0xFF2B3240),
      );

      final picture = recorder.endRecording();
      outImg = await picture.toImage(canvasW.toInt(), canvasH.toInt());
      final pngData = await outImg.toByteData(format: ui.ImageByteFormat.png);
      if (pngData == null) return null;
      return pngData.buffer.asUint8List(
        pngData.offsetInBytes,
        pngData.lengthInBytes,
      );
    } catch (_) {
      return null;
    } finally {
      leftImg?.dispose();
      rightImg?.dispose();
      outImg?.dispose();
      leftCodec?.dispose();
      rightCodec?.dispose();
    }
  }

  static void _drawLabel(Canvas canvas, String text, Offset offset) {
    final builder =
        ui.ParagraphBuilder(
            ui.ParagraphStyle(fontSize: 13, fontWeight: FontWeight.w700),
          )
          ..pushStyle(ui.TextStyle(color: const Color(0xFFFFFFFF)))
          ..addText(text);
    final paragraph = builder.build()
      ..layout(const ui.ParagraphConstraints(width: 360));
    canvas.drawParagraph(paragraph, offset);
  }

  static void _drawFittedImage(Canvas canvas, ui.Image image, Rect dst) {
    final srcSize = Size(image.width.toDouble(), image.height.toDouble());
    final fitted = applyBoxFit(BoxFit.contain, srcSize, dst.size);
    final renderDst = Alignment.center.inscribe(fitted.destination, dst);
    final src = Alignment.center.inscribe(fitted.source, Offset.zero & srcSize);
    canvas.drawRect(dst, Paint()..color = const Color(0xFF1E242E));
    canvas.drawImageRect(
      image,
      src,
      renderDst,
      Paint()..filterQuality = FilterQuality.medium,
    );
  }

  /// Sends a side-by-side comparison of [queryPhoto] and [candidatePhoto] to
  /// Zhipu AI (`glm-4v-flash` by default) to verify whether both photos show
  /// the exact same physical item.
  static Future<ZhipuMatchVerdict> verifyMatch({
    required ItemPhoto queryPhoto,
    required ItemPhoto candidatePhoto,
    required String queryTitle,
    required String candidateTitle,
    http.Client? client,
    String? proxyUrlOverride,
    String? modelOverride,
    Uint8List? preStitchedPngOverride,
  }) async {
    final cacheKey = _pairKey(queryPhoto, candidatePhoto);
    if (preStitchedPngOverride == null && _cache.containsKey(cacheKey)) {
      return _cache[cacheKey]!;
    }

    final proxyUrl = (proxyUrlOverride ?? VisionConfig.proxyUrl).trim();
    final model = (modelOverride ?? VisionConfig.model).trim();
    final useSupabase = proxyUrlOverride == null && SupabaseConfig.isConfigured;

    if (proxyUrl.isEmpty && !useSupabase) {
      throw const ZhipuVisionException(
        'Zhipu Vision proxy is not configured. Set up Supabase BigModel secrets or configure ZHIPU_PROXY_URL.',
      );
    }

    Uint8List? compositePng = preStitchedPngOverride;
    if (compositePng == null) {
      final leftBytes = await _loadPhotoBytes(queryPhoto);
      final rightBytes = await _loadPhotoBytes(candidatePhoto);
      if (leftBytes == null || rightBytes == null) {
        throw const ZhipuVisionException(
          'Both items need a valid photo before running AI verification.',
        );
      }
      compositePng = await stitchPairToPng(leftBytes, rightBytes);
      if (compositePng == null) {
        throw const ZhipuVisionException(
          'Could not prepare side-by-side comparison image.',
        );
      }
    }

    if (useSupabase) {
      try {
        final response = await SupabaseImageSearchService.instance
            .verifyComposite(
              compositePng: compositePng,
              queryTitle: queryTitle,
              candidateTitle: candidateTitle,
            );
        final verdict = parseVerdictMap(response, model: 'Supabase BigModel');
        if (preStitchedPngOverride == null) {
          _cache[cacheKey] = verdict;
        }
        return verdict;
      } on ZhipuVisionException {
        rethrow;
      } catch (error) {
        throw ZhipuVisionException(
          'Supabase BigModel verification failed. ($error)',
        );
      }
    }

    final base64Png = base64Encode(compositePng);
    final httpClient = client ?? http.Client();
    final ownsClient = client == null;

    try {
      final response = await httpClient
          .post(
            Uri.parse(proxyUrl),
            headers: const {'Content-Type': 'application/json'},
            body: jsonEncode({
              'model': model,
              'queryTitle': queryTitle,
              'candidateTitle': candidateTitle,
              'compositeImageBase64': base64Png,
            }),
          )
          .timeout(const Duration(seconds: 35));

      if (response.statusCode == 401 || response.statusCode == 403) {
        throw const ZhipuVisionException(
          'Zhipu API authentication failed (HTTP 401/403). Check your ZHIPU_API_KEY.',
        );
      }
      if (response.statusCode == 429) {
        throw const ZhipuVisionException(
          'BigModel rate limit reached. Wait a few seconds and retry.',
        );
      }
      if (response.statusCode < 200 || response.statusCode >= 300) {
        throw ZhipuVisionException(
          'Zhipu Vision request failed (HTTP ${response.statusCode}).',
        );
      }

      final decoded = jsonDecode(utf8.decode(response.bodyBytes));
      if (decoded is! Map<String, dynamic>) {
        throw const ZhipuVisionException(
          'Unexpected response payload from vision service.',
        );
      }

      // Proxy may return already-parsed verdict JSON or raw OpenAI choices envelope
      final ZhipuMatchVerdict verdict;
      if (decoded.containsKey('choices')) {
        final choices = decoded['choices'];
        if (choices is! List || choices.isEmpty) {
          throw const ZhipuVisionException(
            'Vision model returned an empty response.',
          );
        }
        final message =
            (choices.first as Map<String, dynamic>)['message']
                as Map<String, dynamic>?;
        final content = message?['content']?.toString() ?? '';
        verdict = parseVerdictContent(content, model: model);
      } else {
        verdict = parseVerdictMap(decoded, model: model);
      }

      if (preStitchedPngOverride == null) {
        _cache[cacheKey] = verdict;
      }
      return verdict;
    } on ZhipuVisionException {
      rethrow;
    } catch (e) {
      throw ZhipuVisionException(
        'Could not reach Zhipu Vision endpoint. If running on Web, use ZHIPU_PROXY_URL to avoid browser CORS. ($e)',
      );
    } finally {
      if (ownsClient) httpClient.close();
    }
  }

  /// Checks each report's photos sequentially and stops at its first positive
  /// verdict. Returns only AI-confirmed reports in descending model confidence.
  /// Any request or parsing failure is thrown so callers can distinguish
  /// failure from a successful no-match scan.
  static Future<List<ZhipuCandidateMatch>> searchCandidates({
    required ItemPhoto queryPhoto,
    required List<ItemReport> candidates,
    required String queryTitle,
    http.Client? client,
    String? proxyUrlOverride,
    String? modelOverride,
    Uint8List? preStitchedPngOverride,
    void Function(int completed, int total)? onProgress,
    bool Function()? shouldCancel,
  }) async {
    final proxyUrl = (proxyUrlOverride ?? VisionConfig.proxyUrl).trim();
    if (proxyUrl.isEmpty && !SupabaseConfig.isConfigured) {
      throw const ZhipuVisionException(
        'Zhipu Vision proxy is not configured. Set up Supabase BigModel secrets or configure ZHIPU_PROXY_URL.',
      );
    }

    final photoCandidates = candidates
        .where((candidate) => candidate.photos.isNotEmpty)
        .toList();
    final httpClient = client ?? http.Client();
    final ownsClient = client == null;
    final matches = <ZhipuCandidateMatch>[];

    try {
      for (var i = 0; i < photoCandidates.length; i++) {
        if (shouldCancel?.call() == true) return matches;
        final candidate = photoCandidates[i];
        ZhipuMatchVerdict? positiveVerdict;
        for (final candidatePhoto in candidate.photos) {
          if (shouldCancel?.call() == true) return matches;
          final verdict = await verifyMatch(
            queryPhoto: queryPhoto,
            candidatePhoto: candidatePhoto,
            queryTitle: queryTitle,
            candidateTitle: 'Open report photo',
            client: httpClient,
            proxyUrlOverride: proxyUrlOverride,
            modelOverride: modelOverride,
            preStitchedPngOverride: preStitchedPngOverride,
          );
          if (!verdict.hasExplicitDecision) {
            throw const ZhipuVisionException(
              'BigModel did not return a structured item-match decision.',
            );
          }
          if (verdict.isSameItem) {
            positiveVerdict = verdict;
            break;
          }
        }
        if (positiveVerdict != null) {
          matches.add(
            ZhipuCandidateMatch(report: candidate, verdict: positiveVerdict),
          );
        }
        onProgress?.call(i + 1, photoCandidates.length);
      }
    } finally {
      if (ownsClient) httpClient.close();
    }

    matches.sort(
      (a, b) => b.verdict.confidence.compareTo(a.verdict.confidence),
    );
    return matches;
  }

  /// Extracts and parses structured JSON from model text output (supports raw
  /// JSON, markdown ```json blocks, and `<think>...</think>` reasoning models).
  static ZhipuMatchVerdict parseVerdictContent(
    String rawContent, {
    required String model,
  }) {
    var cleaned = rawContent.trim();
    // Strip chain-of-thought tags from glm-4.1v-thinking-flash
    cleaned = cleaned
        .replaceAll(
          RegExp(r'<think>[\s\S]*?</think>', caseSensitive: false),
          '',
        )
        .trim();

    // Strip markdown fences if present
    final fenceMatch = RegExp(
      r'```(?:json)?\s*([\s\S]*?)```',
      caseSensitive: false,
    ).firstMatch(cleaned);
    if (fenceMatch != null) {
      cleaned = fenceMatch.group(1)!.trim();
    }

    // Isolate outermost JSON object
    final firstBrace = cleaned.indexOf('{');
    final lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace != -1 && lastBrace > firstBrace) {
      cleaned = cleaned.substring(firstBrace, lastBrace + 1);
    }

    try {
      final map = jsonDecode(cleaned);
      if (map is Map<String, dynamic>) {
        return parseVerdictMap(map, model: model);
      }
    } catch (_) {
      // Fall back to safe text summary if model didn't follow strict JSON
    }

    return ZhipuMatchVerdict(
      isSameItem: false,
      hasExplicitDecision: false,
      confidence: 50,
      verdict: 'Uncertain',
      matchingFeatures: const [],
      differences: const [],
      reasoning: rawContent.trim().isEmpty
          ? 'Model returned an unreadable response.'
          : rawContent.trim(),
      model: model,
    );
  }

  static ZhipuMatchVerdict parseVerdictMap(
    Map<String, dynamic> map, {
    required String model,
  }) {
    final rawConf = map['confidence'];
    final int confidence = rawConf is num
        ? rawConf.round().clamp(0, 100)
        : (int.tryParse(rawConf?.toString() ?? '') ?? 50).clamp(0, 100);

    final rawIsSame = map.containsKey('is_same_item')
        ? map['is_same_item']
        : map['isSameItem'];
    final bool? explicitIsSame = rawIsSame is bool ? rawIsSame : null;
    final rawVerdict = (map['verdict'] ?? '').toString().trim();
    final normalizedVerdict = rawVerdict.toLowerCase();
    final saysSame =
        normalizedVerdict == 'exact match' ||
        normalizedVerdict == 'likely match';
    final saysDifferent = normalizedVerdict == 'different item';
    final isSame =
        explicitIsSame == true &&
        !saysDifferent &&
        (rawVerdict.isEmpty || saysSame);
    final fallbackVerdict = explicitIsSame == null
        ? 'Uncertain'
        : (isSame
              ? (confidence >= 90 ? 'Exact Match' : 'Likely Match')
              : (confidence >= 55 ? 'Uncertain' : 'Different Item'));
    final verdict = explicitIsSame == null && saysSame
        ? 'Uncertain'
        : (explicitIsSame == false && saysSame
              ? 'Different Item'
              : (explicitIsSame == true && saysDifferent
                    ? 'Uncertain'
                    : (rawVerdict.isNotEmpty ? rawVerdict : fallbackVerdict)));

    List<String> parseList(dynamic value) {
      if (value is! List) return const [];
      return value
          .map((e) => e.toString().trim())
          .where((s) => s.isNotEmpty)
          .take(5)
          .toList();
    }

    final matching = parseList(
      map['matching_features'] ?? map['matchingFeatures'],
    );
    final diffs = parseList(map['differences']);
    final reasoning = (map['reasoning'] ?? '').toString().trim();

    return ZhipuMatchVerdict(
      isSameItem: isSame,
      hasExplicitDecision: explicitIsSame != null,
      confidence: confidence,
      verdict: verdict,
      matchingFeatures: matching,
      differences: diffs,
      reasoning: reasoning.isNotEmpty
          ? reasoning
          : 'AI visual comparison completed ($confidence% confidence).',
      model: (map['model'] ?? model).toString(),
    );
  }
}
