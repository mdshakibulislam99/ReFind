import 'dart:convert';
import 'package:flutter/services.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import '../config/supabase_config.dart';
import '../models/refind_models.dart';

class SupabaseVisualCandidate {
  final ItemReport report;
  final String resultGroup;
  final double retrievalScore;
  final double distanceMeters;

  const SupabaseVisualCandidate({
    required this.report,
    required this.resultGroup,
    required this.retrievalScore,
    required this.distanceMeters,
  });
}

class SupabaseVisualSearchResult {
  final List<SupabaseVisualCandidate> nearby;
  final List<SupabaseVisualCandidate> outsideAreaSuggestions;
  final int checkedReports;
  final bool isExhaustive;
  final Map<String, dynamic> queryProfile;

  const SupabaseVisualSearchResult({
    required this.nearby,
    required this.outsideAreaSuggestions,
    required this.checkedReports,
    required this.isExhaustive,
    required this.queryProfile,
  });
}

class SupabaseImageSearchService {
  SupabaseImageSearchService._();

  static final SupabaseImageSearchService instance =
      SupabaseImageSearchService._();

  bool get isConfigured => SupabaseConfig.isConfigured;

  SupabaseClient get _client => Supabase.instance.client;

  static Future<void> initialize() async {
    if (!SupabaseConfig.isConfigured) return;
    await Supabase.initialize(
      url: SupabaseConfig.url.trim(),
      anonKey: SupabaseConfig.anonKey.trim(),
    );
  }

  Future<Map<String, dynamic>> verifyComposite({
    required Uint8List compositePng,
    required String queryTitle,
    required String candidateTitle,
  }) async {
    if (!isConfigured) {
      throw StateError('Supabase is not configured for AI verification.');
    }
    await _ensureUserId();
    if (compositePng.length > 3 * 1024 * 1024) {
      throw StateError(
        'Composite comparison exceeds the 3 MB verification limit.',
      );
    }
    final response = await _client.functions.invoke(
      'verify-photo',
      body: {
        'compositeImageBase64': base64Encode(compositePng),
        'queryTitle': queryTitle,
        'candidateTitle': candidateTitle,
      },
    );
    return _record(response.data, 'verification response');
  }

  Future<String> _ensureUserId() async {
    final user = _client.auth.currentUser;
    if (user != null) return user.id;
    final response = await _client.auth.signInAnonymously();
    final signedInUser = response.user;
    if (signedInUser == null) {
      throw AuthException('Supabase anonymous sign-in returned no user.');
    }
    return signedInUser.id;
  }

  Future<ItemReport> indexReport(
    ItemReport report, {
    void Function(ItemReport report)? onPhotosUploaded,
  }) async {
    if (!isConfigured) return report;
    _validatePathPart(report.id, 'Report ID');
    final userId = await _ensureUserId();
    final photos = <Map<String, String>>[];
    final indexedPhotos = <ItemPhoto>[];

    for (var index = 0; index < report.photos.length; index++) {
      final photo = report.photos[index];
      final photoKey = 'photo-$index';
      final String path;
      if (photo.storagePath case final storagePath?
          when storagePath.startsWith('$userId/${report.id}/')) {
        path = storagePath;
      } else {
        final bytes = await _readPhoto(photo);
        if (bytes.length > 6 * 1024 * 1024) {
          throw StateError('A report photo exceeds the 6 MB storage limit.');
        }
        final mimeType = _imageMimeType(bytes);
        path = '$userId/${report.id}/$photoKey.img';
        await _client.storage
            .from('report-photos')
            .uploadBinary(
              path,
              bytes,
              fileOptions: FileOptions(contentType: mimeType, upsert: true),
            );
      }
      photos.add({'photoKey': photoKey, 'path': path});
      indexedPhotos.add(photo.withStoragePath(path));
    }

    final uploadedReport = report.copyWith(photos: indexedPhotos);
    onPhotosUploaded?.call(uploadedReport);
    await _client.functions.invoke(
      'index-report',
      body: {
        'report': report.toJson(includeBinaryPhotos: false),
        'photos': photos,
      },
    );
    return uploadedReport;
  }

  Future<Uint8List> readStoredPhoto(String path) async {
    final userId = await _ensureUserId();
    if (!path.startsWith('$userId/')) {
      throw StateError(
        "Stored photo is outside the authenticated user's folder.",
      );
    }
    final response = await _client.storage.from('report-photos').download(path);
    return response;
  }

  Future<SupabaseVisualSearchResult> searchPhoto({
    required Uint8List photoBytes,
    required double lat,
    required double lng,
    required int areaRadiusMeters,
    required List<VisitedRouteStop> routeStops,
    required String reportType,
    Map<String, dynamic>? queryProfile,
  }) async {
    if (!isConfigured) {
      throw StateError('Supabase is not configured for photo search.');
    }
    if (photoBytes.isEmpty) throw ArgumentError.value(photoBytes, 'photoBytes');
    if (photoBytes.length > 6 * 1024 * 1024) {
      throw StateError('Search photo exceeds the 6 MB storage limit.');
    }

    final userId = await _ensureUserId();
    String? path;
    if (queryProfile == null) {
      final mimeType = _imageMimeType(photoBytes);
      final extension = switch (mimeType) {
        'image/png' => 'png',
        'image/webp' => 'webp',
        _ => 'jpg',
      };
      path =
          '$userId/queries/query-${DateTime.now().microsecondsSinceEpoch}.$extension';
      await _client.storage
          .from('report-photos')
          .uploadBinary(
            path,
            photoBytes,
            fileOptions: FileOptions(contentType: mimeType, upsert: false),
          );
    }

    try {
      final response = await _client.functions.invoke(
        'search-photo',
        body: {
          if (path != null) 'queryPath': path,
          if (queryProfile != null) 'queryProfile': queryProfile,
          'lat': lat,
          'lng': lng,
          'areaRadiusMeters': areaRadiusMeters,
          'reportType': reportType,
          'routeStops': routeStops
              .map((stop) => {'lat': stop.lat, 'lng': stop.lng})
              .toList(),
        },
      );
      final data = _record(response.data, 'search response');
      final responseProfile = _record(data['queryProfile'], 'query profile');
      return SupabaseVisualSearchResult(
        nearby: _parseMatches(data['nearby'], 'nearby'),
        outsideAreaSuggestions: _parseMatches(
          data['outsideAreaSuggestions'],
          'outside_area',
        ),
        checkedReports: _intValue(data['checkedReports'], 'checkedReports'),
        isExhaustive: data['indexedSearchIsExhaustive'] == true,
        queryProfile: responseProfile,
      );
    } catch (error) {
      if (path != null) {
        try {
          await _client.storage.from('report-photos').remove([path]);
        } catch (cleanupError) {
          throw StateError(
            'Photo search failed ($error) and temporary photo cleanup failed ($cleanupError).',
          );
        }
      }
      rethrow;
    }
  }

  Future<void> deleteReport(String reportId) async {
    if (!isConfigured) return;
    _validatePathPart(reportId, 'Report ID');
    await _ensureUserId();
    await _client.functions.invoke(
      'delete-report',
      body: {'reportId': reportId},
    );
  }

  List<SupabaseVisualCandidate> _parseMatches(
    Object? value,
    String expectedGroup,
  ) {
    if (value is! List) {
      throw const FormatException('Search response omitted a result group.');
    }
    return value.map((entry) {
      final result = _record(entry, 'search result');
      final reportJson = _record(result['report'], 'matched report');
      final resultGroup = result['resultGroup'];
      if (resultGroup != expectedGroup) {
        throw const FormatException(
          'Search response has an invalid result group.',
        );
      }
      return SupabaseVisualCandidate(
        report: ItemReport.fromJson(reportJson),
        resultGroup: expectedGroup,
        retrievalScore: _doubleValue(
          result['retrievalScore'],
          'retrievalScore',
        ),
        distanceMeters: _doubleValue(
          result['distanceMeters'],
          'distanceMeters',
        ),
      );
    }).toList();
  }

  Future<Uint8List> _readPhoto(ItemPhoto photo) async {
    if (photo.bytes case final bytes? when bytes.isNotEmpty) return bytes;
    if (photo.assetPath case final assetPath? when assetPath.isNotEmpty) {
      final data = await rootBundle.load(assetPath);
      return data.buffer.asUint8List(data.offsetInBytes, data.lengthInBytes);
    }
    throw StateError('A report photo has no uploadable image data.');
  }

  static String _imageMimeType(Uint8List bytes) {
    if (bytes.length >= 3 &&
        bytes[0] == 0xFF &&
        bytes[1] == 0xD8 &&
        bytes[2] == 0xFF) {
      return 'image/jpeg';
    }
    if (bytes.length >= 8 &&
        bytes[0] == 0x89 &&
        bytes[1] == 0x50 &&
        bytes[2] == 0x4E &&
        bytes[3] == 0x47) {
      return 'image/png';
    }
    if (bytes.length >= 12 &&
        bytes[0] == 0x52 &&
        bytes[1] == 0x49 &&
        bytes[2] == 0x46 &&
        bytes[3] == 0x46 &&
        bytes[8] == 0x57 &&
        bytes[9] == 0x45 &&
        bytes[10] == 0x42 &&
        bytes[11] == 0x50) {
      return 'image/webp';
    }
    throw const FormatException(
      'Only JPEG, PNG, and WebP images are supported.',
    );
  }

  static void _validatePathPart(String value, String label) {
    if (!RegExp(r'^[A-Za-z0-9_-]+$').hasMatch(value)) {
      throw ArgumentError.value(
        value,
        label,
        'contains unsupported characters',
      );
    }
  }

  static Map<String, dynamic> _record(Object? value, String name) {
    if (value is Map<String, dynamic>) return value;
    if (value is Map) return value.map((key, value) => MapEntry('$key', value));
    throw FormatException('Invalid $name in Supabase response.');
  }

  static int _intValue(Object? value, String name) {
    if (value is num && value.isFinite) return value.round();
    throw FormatException('Invalid $name in Supabase response.');
  }

  static double _doubleValue(Object? value, String name) {
    if (value is num && value.isFinite) return value.toDouble();
    throw FormatException('Invalid $name in Supabase response.');
  }

}
