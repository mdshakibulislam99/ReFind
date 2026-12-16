import 'dart:convert';
import 'package:flutter/foundation.dart' show debugPrint, kIsWeb;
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

class SupabaseAccountWorkspace {
  final List<ItemReport> reports;
  final Map<String, dynamic> accountState;

  const SupabaseAccountWorkspace({
    required this.reports,
    required this.accountState,
  });
}

class ReportPhotoIndexingException implements Exception {
  final Object cause;

  const ReportPhotoIndexingException(this.cause);

  @override
  String toString() =>
      'The report was saved to your account, but AI indexing failed: $cause';
}

class SupabaseImageSearchService {
  SupabaseImageSearchService._();

  static final SupabaseImageSearchService instance =
      SupabaseImageSearchService._();

  bool get isConfigured => SupabaseConfig.isConfigured;

  SupabaseClient get _client => Supabase.instance.client;
  final Map<String, String> _claimIdsByReport = {};

  bool get hasAuthenticatedUser {
    final user = isConfigured ? _client.auth.currentUser : null;
    return user != null && !user.isAnonymous;
  }

  UserProfile? get currentUserProfile {
    final user = isConfigured ? _client.auth.currentUser : null;
    if (user == null || user.isAnonymous) return null;
    return _profileForUser(user);
  }

  static Future<void> initialize() async {
    if (!SupabaseConfig.isConfigured) return;
    await Supabase.initialize(
      url: SupabaseConfig.url.trim(),
      anonKey: SupabaseConfig.anonKey.trim(),
    );
  }

  Future<UserProfile?> createAccount({
    required String name,
    required String email,
    required String password,
  }) async {
    if (!isConfigured) {
      throw StateError('Supabase is not configured for account creation.');
    }
    final response = await _client.auth.signUp(
      email: email.trim().toLowerCase(),
      password: password,
      data: {'full_name': name.trim()},
    );
    final user = response.user;
    if (user == null) {
      throw AuthException('Supabase did not return the created account.');
    }
    if (response.session == null || user.isAnonymous) return null;
    return _profileForUser(user);
  }

  Future<UserProfile> signInWithPassword({
    required String email,
    required String password,
  }) async {
    if (!isConfigured) {
      throw StateError('Supabase is not configured for sign in.');
    }
    final response = await _client.auth.signInWithPassword(
      email: email.trim().toLowerCase(),
      password: password,
    );
    final user = response.user;
    if (user == null || user.isAnonymous) {
      throw AuthException('Sign in did not create an authenticated account.');
    }
    return _profileForUser(user);
  }

  Future<void> sendPasswordResetEmail({required String email}) async {
    if (!isConfigured) {
      throw StateError('Supabase is not configured for password recovery.');
    }
    await _client.auth.resetPasswordForEmail(
      email.trim().toLowerCase(),
      redirectTo: kIsWeb ? Uri.base.origin : null,
    );
  }

  Future<void> updatePassword({required String password}) async {
    if (!hasAuthenticatedUser) {
      throw StateError(
        'Open the password recovery link before changing password.',
      );
    }
    await _client.auth.updateUser(UserAttributes(password: password));
  }

  Future<void> signOut() async {
    if (isConfigured && _client.auth.currentSession != null) {
      await _client.auth.signOut();
    }
  }

  Future<List<ItemReport>> loadMyReports() async {
    final userId = _requireUserId();
    final rows = await _client
        .from('user_reports')
        .select('report_payload, created_at')
        .eq('owner_id', userId)
        .order('updated_at', ascending: false);
    final reportPayloads = <Map<String, dynamic>>[];
    final photoPaths = <String>{};
    final thumbnailPaths = <String>{};
    for (final row in rows) {
      final payload = _record(row['report_payload'], 'saved report');
      payload['isMine'] = true;
      payload['createdAt'] = row['created_at'] as String;
      final rawPhotos = payload['photos'];
      if (rawPhotos is List) {
        var firstStoredPath = true;
        for (final rawPhoto in rawPhotos) {
          if (rawPhoto is! Map) continue;
          final photo = rawPhoto.map((key, value) => MapEntry('$key', value));
          final path = photo['storagePath'];
          if (path is String && path.startsWith('$userId/')) {
            photoPaths.add(path);
            if (firstStoredPath) thumbnailPaths.add(path);
            firstStoredPath = false;
          }
        }
      }
      reportPayloads.add(payload);
    }

    final signedUrlsFuture = photoPaths.isEmpty
        ? Future.value(const <SignedUrlResult>[])
        : _client.storage
              .from('report-photos')
              .createSignedUrlsResult(photoPaths.toList(), 3600);
    final thumbnailUrlsFuture = Future.wait(
      thumbnailPaths.map((path) async {
        try {
          final signed = await _client.storage
              .from('report-photos')
              .createSignedUrl(
                path,
                3600,
                transform: const TransformOptions(
                  width: 720,
                  height: 720,
                  resize: ResizeMode.contain,
                  quality: 70,
                ),
              );
          return MapEntry(path, signed);
        } on StorageException catch (error) {
          debugPrint(
            'Could not create optimized report thumbnail for $path: $error',
          );
          return null;
        }
      }),
    );
    final signedUrls = <String, String>{};
    for (final result in await signedUrlsFuture) {
      switch (result) {
        case SignedUrlSuccess(:final path, :final signedUrl):
          signedUrls[path] = signedUrl;
        case SignedUrlFailure(:final path, :final error):
          throw StateError('Could not sign report photo "$path": $error');
      }
    }
    final thumbnailUrls = <String, String>{
      for (final result in await thumbnailUrlsFuture)
        if (result != null) result.key: result.value,
    };

    final reports = <ItemReport>[];
    for (final payload in reportPayloads) {
      final rawPhotos = payload['photos'];
      if (rawPhotos is List) {
        final photos = <Map<String, dynamic>>[];
        var firstStoredPath = true;
        for (final rawPhoto in rawPhotos) {
          if (rawPhoto is! Map) continue;
          final photo = rawPhoto.map((key, value) => MapEntry('$key', value));
          final path = photo['storagePath'];
          if (path is String && signedUrls.containsKey(path)) {
            photo['remoteUrl'] = signedUrls[path];
            if (firstStoredPath) {
              photo['thumbnailUrl'] = thumbnailUrls[path];
              firstStoredPath = false;
            }
          }
          photos.add(photo);
        }
        payload['photos'] = photos;
      }
      reports.add(ItemReport.fromJson(payload));
    }
    return reports;
  }

  Future<Map<String, dynamic>> loadAccountState() async {
    final userId = _requireUserId();
    final row = await _client
        .from('user_account_state')
        .select('state')
        .eq('owner_id', userId)
        .maybeSingle();
    if (row == null) return <String, dynamic>{};
    return _record(row['state'], 'account state');
  }

  Future<void> syncAccountState(Map<String, dynamic> state) async {
    final userId = _requireUserId();
    await _client.from('user_account_state').upsert({
      'owner_id': userId,
      'state': state,
      'updated_at': DateTime.now().toUtc().toIso8601String(),
    }, onConflict: 'owner_id');
  }

  Future<SupabaseAccountWorkspace> loadAccountWorkspace() async {
    final userId = _requireUserId();
    final accountState = await loadAccountState();
    final ownerReports = await loadMyReports();
    final publicReports = await _loadPublicReports();
    final currentUserStudentId = currentUserProfile?.studentId;
    final rows = await _client
        .from('report_claims')
        .select(
          'id, report_id, report_owner_id, claimant_id, status, '
          'verified_by_claimant, handover_code',
        )
        .or('report_owner_id.eq.$userId,claimant_id.eq.$userId')
        .order('updated_at', ascending: false);

    final claimIds = rows.map((row) => row['id'] as String).toList();
    final messagesByClaim = <String, List<HandoverMessage>>{};
    if (claimIds.isNotEmpty) {
      final messageRows = await _client
          .from('report_claim_messages')
          .select(
            'id, claim_id, sender_name, sender_id, body, '
            'is_verification_answer, suggested_meetup, created_at',
          )
          .inFilter('claim_id', claimIds)
          .order('created_at');
      for (final row in messageRows) {
        final claimId = row['claim_id'] as String;
        (messagesByClaim[claimId] ??= <HandoverMessage>[]).add(
          HandoverMessage(
            id: row['id'] as String,
            senderName: row['sender_name'] as String,
            senderId: row['sender_id'] == userId
                ? currentUserStudentId ?? userId
                : row['sender_id'] as String,
            text: row['body'] as String,
            timestamp: DateTime.parse(row['created_at'] as String),
            isVerificationAnswer: row['is_verification_answer'] as bool,
            suggestedMeetup: row['suggested_meetup'] as String?,
          ),
        );
      }
    }

    final reportsById = <String, ItemReport>{
      for (final report in [...ownerReports, ...publicReports])
        report.id: report,
    };
    for (final row in rows) {
      final ownerId = row['report_owner_id'] as String;
      final reportId = row['report_id'] as String;
      final isOwner = ownerId == userId;
      final targetId = isOwner ? reportId : 'cloud-$ownerId-$reportId';
      final report = reportsById[targetId];
      if (report == null) continue;
      final claimId = row['id'] as String;
      final claimStatus = row['status'] as String;
      if (claimStatus == 'rejected' || claimStatus == 'resolved') {
        _claimIdsByReport.remove(targetId);
      } else {
        _claimIdsByReport[targetId] = claimId;
      }
      reportsById[targetId] = report.copyWith(
        claimStatus: ClaimStatus.values.firstWhere(
          (status) => status.name == claimStatus,
          orElse: () => ClaimStatus.none,
        ),
        verifiedByCurrentUser: row['verified_by_claimant'] as bool,
        handoverCode: row['handover_code'] as String?,
        messages: messagesByClaim[claimId] ?? const [],
      );
    }

    return SupabaseAccountWorkspace(
      reports: reportsById.values.toList(),
      accountState: accountState,
    );
  }

  Future<String?> syncClaimMutation(
    ItemReport report,
    String action,
    HandoverMessage? message,
  ) async {
    final userId = _requireUserId();
    var claimId = _claimIdsByReport[report.id];

    if (claimId == null && !report.isMine) {
      final response = await _client.rpc(
        'create_report_claim',
        params: {'p_public_id': report.id},
      );
      if (response is! String || response.isEmpty) {
        throw const FormatException('Could not create the report claim.');
      }
      claimId = response;
      _claimIdsByReport[report.id] = response;
    } else if (claimId == null && report.isMine) {
      final row = await _client
          .from('report_claims')
          .select('id')
          .eq('report_owner_id', userId)
          .eq('report_id', report.id)
          .order('updated_at', ascending: false)
          .limit(1)
          .maybeSingle();
      if (row == null) return null;
      claimId = row['id'] as String;
      _claimIdsByReport[report.id] = claimId;
    }

    if (claimId == null) return null;

    String? handoverCode;
    if (action == 'approve') {
      final response = await _client.rpc(
        'set_report_claim_status',
        params: {'p_claim_id': claimId, 'p_status': 'approved'},
      );
      if (response is! String || response.isEmpty) {
        throw const FormatException('Claim approval returned no pickup code.');
      }
      handoverCode = response;
    }

    if (message != null) {
      final syncedText = action == 'approve' && handoverCode != null
          ? message.text.replaceAll(RegExp(r'HND-[A-Za-z0-9-]+'), handoverCode)
          : message.text;
      await _client.rpc(
        'post_report_claim_message',
        params: {
          'p_claim_id': claimId,
          'p_message_id': message.id,
          'p_body': syncedText,
          'p_is_verification_answer': message.isVerificationAnswer,
          'p_suggested_meetup': message.suggestedMeetup,
        },
      );
    }

    if (action == 'approve' || action == 'reject' || action == 'resolve') {
      if (action != 'approve') {
        final status = action == 'reject' ? 'rejected' : 'resolved';
        await _client.rpc(
          'set_report_claim_status',
          params: {'p_claim_id': claimId, 'p_status': status},
        );
      }
    }
    if (report.isMine) {
      await indexReport(
        report.copyWith(handoverCode: handoverCode ?? report.handoverCode),
      );
    }
    return handoverCode;
  }

  Future<List<ItemReport>> loadPublicReports() =>
      _loadPublicReports(firstPageOnly: true);

  Future<List<ItemReport>> _loadPublicReports({
    bool firstPageOnly = false,
  }) async {
    final reports = <ItemReport>[];
    String? cursor;
    while (true) {
      final response = await _client.functions.invoke(
        'browse-reports',
        body: {if (cursor != null) 'before': cursor},
      );
      final data = _record(response.data, 'public reports response');
      final rawReports = data['reports'];
      if (rawReports is! List) {
        throw const FormatException('Public reports response is invalid.');
      }
      reports.addAll(
        rawReports.map((entry) {
          final report = _record(entry, 'public report');
          return ItemReport.fromJson(report);
        }),
      );
      final nextCursor = data['nextCursor'];
      if (firstPageOnly ||
          nextCursor is! String ||
          nextCursor.isEmpty ||
          rawReports.isEmpty) {
        return reports;
      }
      cursor = nextCursor;
    }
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
    return _requireUserId();
  }

  String _requireUserId() {
    if (!isConfigured) {
      throw StateError('Supabase is not configured.');
    }
    final user = _client.auth.currentUser;
    if (user == null || user.isAnonymous) {
      throw AuthException(
        'Create an account or sign in to use cloud features.',
      );
    }
    return user.id;
  }

  static UserProfile _profileForUser(User user) {
    final email = user.email ?? '';
    final metadataName = user.userMetadata?['full_name'];
    final name = metadataName is String && metadataName.trim().isNotEmpty
        ? metadataName.trim()
        : email.split('@').first;
    final memberSuffix = user.id.replaceAll('-', '').substring(0, 6);
    return UserProfile(
      name: name,
      studentId: 'RF-${memberSuffix.toUpperCase()}',
      email: email,
      isGuest: false,
      matchAlerts: true,
    );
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
    await _client.from('user_reports').upsert({
      'owner_id': userId,
      'report_id': uploadedReport.id,
      'report_payload': uploadedReport.toJson(includeBinaryPhotos: false),
      'updated_at': DateTime.now().toUtc().toIso8601String(),
    }, onConflict: 'owner_id,report_id');
    try {
      await _client.functions.invoke(
        'index-report',
        body: {
          'report': uploadedReport.toJson(includeBinaryPhotos: false),
          'photos': photos,
        },
      );
    } catch (error) {
      throw ReportPhotoIndexingException(error);
    }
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
