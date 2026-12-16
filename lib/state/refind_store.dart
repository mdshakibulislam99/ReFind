import 'dart:async';
import 'dart:convert';
import 'dart:math' as math;
import 'package:flutter/material.dart';
import '../data/campus_data.dart';
import '../models/refind_models.dart';
import '../services/local_storage_service.dart';
import '../services/password_hasher.dart';
import '../services/visual_feature_engine.dart';

enum NavTab { discover, match, map, cases }

typedef CloudAccountInitializer = Future<void> Function(UserProfile user);
typedef CloudAccountStateWriter =
    Future<void> Function(Map<String, dynamic> state);
typedef CloudClaimMutationWriter =
    Future<String?> Function(
      ItemReport report,
      String action,
      HandoverMessage? message,
    );

class ReFindStore extends ChangeNotifier {
  static const String _storageKey = 'refind_state_v2';
  static const int _schemaVersion = 2;

  static const UserProfile _defaultUser = UserProfile(
    name: 'Guest',
    studentId: 'GUEST-01',
    email: '',
    isGuest: true,
    matchAlerts: false,
  );

  static const int autoMatchThreshold = 65;

  final LocalStorageService _storage;
  final List<ItemReport> _reports = [];
  final List<AutoMatchAlert> _autoMatchAlerts = [];
  final List<AccountRecord> _accounts = [];
  final List<VisitedRouteStop> _visitedStops = [];
  final Set<String> _savedReportIds = <String>{};
  List<AutoMatchAlert> _lastCreatedAlerts = const [];
  int _nextCaseNumber = 2411;
  Timer? _cloudSyncTimer;
  CloudAccountInitializer? _cloudAccountInitializer;
  CloudAccountStateWriter? _cloudAccountStateWriter;
  CloudClaimMutationWriter? _cloudClaimMutationWriter;

  NavTab _activeTab = NavTab.discover;
  String? _matchTargetReportId;
  String? _matchFocusedCandidateId;
  String? _mapFocusZoneId;
  double? _mapFocusLat;
  double? _mapFocusLng;
  bool _darkMode = false;
  String? _cloudSyncError;
  UserProfile _user = _defaultUser;

  ReFindStore({LocalStorageService? storage})
    : _storage = storage ?? LocalStorageService.platform() {
    _hydrate();
  }

  List<ItemReport> get reports => List.unmodifiable(_reports);
  List<VisitedRouteStop> get visitedStops => List.unmodifiable(_visitedStops);
  List<AutoMatchAlert> get autoMatchAlerts =>
      List.unmodifiable(_autoMatchAlerts.where(_isAlertValid));
  List<AutoMatchAlert> get lastCreatedAlerts =>
      List.unmodifiable(_lastCreatedAlerts);
  List<AccountRecord> get registeredAccounts => List.unmodifiable(_accounts);
  bool get isSignedIn => !_user.isGuest;
  int get unreadAutoMatchCount =>
      autoMatchAlerts.where((a) => !a.isRead).length;
  int get totalNotificationCount => unreadAutoMatchCount + pendingClaimsCount;
  List<ItemReport> get savedReports => _reports
      .where((r) => _savedReportIds.contains(r.id) && !r.flagged)
      .toList();
  bool isSaved(String reportId) => _savedReportIds.contains(reportId);
  NavTab get activeTab => _activeTab;
  String? get matchTargetReportId => _matchTargetReportId;
  String? get matchFocusedCandidateId => _matchFocusedCandidateId;
  String? get mapFocusZoneId => _mapFocusZoneId;
  ({double lat, double lng})? get mapFocusPoint {
    final lat = _mapFocusLat;
    final lng = _mapFocusLng;
    return lat == null || lng == null ? null : (lat: lat, lng: lng);
  }

  bool get darkMode => _darkMode;
  UserProfile get user => _user;
  String? get cloudSyncError => _cloudSyncError;
  List<ItemReport> get localReportsForMigration {
    final seedIds = buildInitialReports().map((report) => report.id).toSet();
    return List.unmodifiable(
      _reports.where((report) => report.isMine && !seedIds.contains(report.id)),
    );
  }

  Map<String, dynamic> exportAccountState() => {
    'savedReportIds': _savedReportIds.toList(),
    'visitedStops': _visitedStops.map((stop) => stop.toJson()).toList(),
    'autoMatchAlerts': _autoMatchAlerts.map((alert) => alert.toJson()).toList(),
    'darkMode': _darkMode,
    'matchAlerts': _user.matchAlerts,
  };

  void configureCloudAccount({
    required CloudAccountInitializer initializeAccount,
    required CloudAccountStateWriter writeAccountState,
    required CloudClaimMutationWriter writeClaimMutation,
  }) {
    _cloudAccountInitializer = initializeAccount;
    _cloudAccountStateWriter = writeAccountState;
    _cloudClaimMutationWriter = writeClaimMutation;
  }

  Future<void> initializeCloudAccount(UserProfile user) async {
    final initializer = _cloudAccountInitializer;
    if (initializer == null) {
      activateCloudAccount(user);
      return;
    }
    await initializer(user);
  }

  Future<void> retryCloudAccountInitialization() async {
    if (_user.isGuest) return;
    await _cloudAccountInitializer?.call(_user);
  }

  void disposeCloudAccount() {
    _cloudSyncTimer?.cancel();
    _cloudSyncTimer = null;
    _cloudAccountStateWriter = null;
    _cloudClaimMutationWriter = null;
  }

  void _scheduleCloudStateSync() {
    final writer = _cloudAccountStateWriter;
    if (writer == null || _user.isGuest) return;
    final snapshot = exportAccountState();
    _cloudSyncTimer?.cancel();
    _cloudSyncTimer = Timer(const Duration(milliseconds: 700), () async {
      try {
        await writer(snapshot);
        if (_cloudSyncError != null) setCloudSyncError(null);
      } catch (error) {
        setCloudSyncError('Could not sync account data: $error');
      }
    });
  }

  void _scheduleCloudClaimSync(
    ItemReport report,
    String action, [
    HandoverMessage? message,
  ]) {
    final writer = _cloudClaimMutationWriter;
    if (writer == null || _user.isGuest) return;
    unawaited(() async {
      try {
        final handoverCode = await writer(report, action, message);
        if (handoverCode != null) {
          final index = _reports.indexWhere(
            (candidate) => candidate.id == report.id,
          );
          if (index != -1) {
            _reports[index] = _reports[index].copyWith(
              handoverCode: handoverCode,
            );
            _persist();
            notifyListeners();
          }
        }
        if (_cloudSyncError != null) setCloudSyncError(null);
      } catch (error) {
        setCloudSyncError('Could not sync the claim conversation: $error');
      }
    }());
  }

  /// Unique local calendar days with GPS-tracked stops (newest first),
  /// always including Today so tracking can start immediately.
  List<DateTime> get visitedDays {
    final now = DateTime.now();
    final today = DateTime(now.year, now.month, now.day);
    final byKey = <String, DateTime>{formatDayKey(today): today};
    for (final stop in _visitedStops) {
      if (stop.source != 'gps') continue;
      final local = stop.visitedAt.toLocal();
      final day = DateTime(local.year, local.month, local.day);
      byKey[formatDayKey(day)] = day;
    }
    final days = byKey.values.toList()..sort((a, b) => b.compareTo(a));
    return days;
  }

  /// Chronological visited stops for a given calendar day (oldest to newest).
  List<VisitedRouteStop> stopsForDay(DateTime day) {
    final key = formatDayKey(day);
    final matching =
        _visitedStops
            .where((s) => s.source == 'gps' && formatDayKey(s.visitedAt) == key)
            .toList()
          ..sort((a, b) => a.visitedAt.compareTo(b.visitedAt));
    return matching;
  }

  /// Open Found items located near the user's visited route on [day],
  /// ranked by proximity to visited stops/segments and recency.
  List<RouteFoundSuggestion> foundSuggestionsForDay(
    DateTime day, {
    int maxMeters = 450,
  }) {
    final stops = stopsForDay(day);
    if (stops.isEmpty) return const [];
    return foundSuggestionsForStops(stops, maxMeters: maxMeters);
  }

  List<RouteFoundSuggestion> foundSuggestionsForStops(
    List<VisitedRouteStop> stops, {
    int maxMeters = 450,
  }) {
    if (stops.isEmpty) return const [];
    final suggestions = <RouteFoundSuggestion>[];
    for (final r in _reports) {
      if (r.type != ReportType.found ||
          r.status != ReportStatus.open ||
          r.flagged) {
        continue;
      }
      final prox = computeRouteProximity(r.lat, r.lng, stops);
      if (prox == null || prox.distanceMeters > maxMeters) continue;

      final distScore = (1.0 - (prox.distanceMeters / (maxMeters + 50))).clamp(
        0.0,
        1.0,
      );
      var timeBonus = 0.0;
      if (prox.nearestStopTime != null) {
        final deltaHours =
            r.occurredAt.difference(prox.nearestStopTime!).inMinutes / 60.0;
        if (deltaHours >= -2 && deltaHours <= 12) {
          timeBonus = 0.18;
        } else if (deltaHours > 12 && deltaHours <= 48) {
          timeBonus = 0.10;
        }
      }
      final confidence = ((0.68 * distScore + 0.14 + timeBonus) * 100)
          .round()
          .clamp(45, 98);
      suggestions.add(
        RouteFoundSuggestion(
          report: r,
          distanceMeters: prox.distanceMeters,
          nearestStopLabel: prox.nearestStopLabel,
          nearestStopTime: prox.nearestStopTime,
          matchConfidence: confidence,
        ),
      );
    }

    suggestions.sort((a, b) {
      final byDist = a.distanceMeters.compareTo(b.distanceMeters);
      if (byDist != 0) return byDist;
      return b.matchConfidence.compareTo(a.matchConfidence);
    });
    return suggestions;
  }

  bool _isAlertValid(AutoMatchAlert alert) {
    final lost = findById(alert.lostReportId);
    final found = findById(alert.foundReportId);
    return lost != null &&
        found != null &&
        lost.status == ReportStatus.open &&
        found.status == ReportStatus.open &&
        !lost.flagged &&
        !found.flagged;
  }

  List<AutoMatchAlert> alertsForReport(String reportId) {
    return autoMatchAlerts
        .where((a) => a.lostReportId == reportId || a.foundReportId == reportId)
        .toList();
  }

  int get activeMyCasesCount => _reports
      .where((r) => r.isMine && r.status == ReportStatus.open && !r.flagged)
      .length;

  int get pendingClaimsCount => _reports
      .where(
        (r) =>
            r.status == ReportStatus.open &&
            r.claimStatus == ClaimStatus.pending,
      )
      .length;

  ItemReport? findById(String id) {
    for (final r in _reports) {
      if (r.id == id) return r;
    }
    return null;
  }

  bool _isLegacyDemoRoute(String id) =>
      id.startsWith('stop-today-') ||
      id.startsWith('stop-yest-') ||
      id.startsWith('stop-2d-');

  void _hydrate() {
    final raw = _storage.read(_storageKey);
    if (raw != null && raw.isNotEmpty) {
      try {
        final decoded = jsonDecode(raw);
        if (decoded is Map<String, dynamic> &&
            decoded['version'] == _schemaVersion) {
          final rawReports = decoded['reports'];
          var relocatedDemoReports = false;
          if (rawReports is List) {
            final parsed = rawReports
                .whereType<Map<String, dynamic>>()
                .map(ItemReport.fromJson)
                .toList();
            final seededReportsById = {
              for (final report in buildInitialReports()) report.id: report,
            };
            final migratedReports = parsed.map((report) {
              final seed = seededReportsById[report.id];
              if (seed == null ||
                  report.lat < 30.29 ||
                  report.lat > 30.32 ||
                  report.lng < 120.07 ||
                  report.lng > 120.10) {
                return report;
              }
              if (report.lat != seed.lat || report.lng != seed.lng) {
                relocatedDemoReports = true;
                return report.copyWith(lat: seed.lat, lng: seed.lng);
              }
              return report;
            }).toList();
            _reports
              ..clear()
              ..addAll(migratedReports);
          }
          final rawAlerts = decoded['autoMatchAlerts'];
          if (rawAlerts is List) {
            final parsedAlerts = rawAlerts
                .whereType<Map<String, dynamic>>()
                .map(AutoMatchAlert.fromJson)
                .toList();
            _autoMatchAlerts
              ..clear()
              ..addAll(parsedAlerts);
          }
          final rawSaved = decoded['savedReportIds'];
          if (rawSaved is List) {
            _savedReportIds
              ..clear()
              ..addAll(rawSaved.map((e) => e.toString()));
          }
          final rawAccounts = decoded['accounts'];
          if (rawAccounts is List) {
            final parsedAccounts = rawAccounts
                .whereType<Map<String, dynamic>>()
                .map(AccountRecord.fromJson)
                .where((a) => a.email.isNotEmpty)
                .toList();
            _accounts
              ..clear()
              ..addAll(parsedAccounts);
          }
          final rawStops = decoded['visitedStops'];
          var removedDemoRoute = false;
          if (rawStops is List) {
            final parsedStops = rawStops
                .whereType<Map<String, dynamic>>()
                .map(VisitedRouteStop.fromJson)
                .toList();
            final actualStops = parsedStops
                .where((stop) => !_isLegacyDemoRoute(stop.id))
                .toList();
            removedDemoRoute = actualStops.length != parsedStops.length;
            _visitedStops
              ..clear()
              ..addAll(actualStops);
          } else {
            _visitedStops
              ..clear()
              ..addAll(buildInitialVisitedRoutes());
          }
          _nextCaseNumber =
              (decoded['nextCaseNumber'] as int?) ?? _nextCaseNumber;
          _darkMode = (decoded['darkMode'] as bool?) ?? false;
          final rawUser = decoded['user'];
          if (rawUser is Map<String, dynamic>) {
            _user = UserProfile.fromJson(rawUser);
          }
          if (removedDemoRoute || relocatedDemoReports) _persist();
          return;
        }
      } catch (_) {
        // Corrupt or outdated payload: fall back to clean initial seed below.
      }
    }
    _reports
      ..clear()
      ..addAll(buildInitialReports());
    _visitedStops
      ..clear()
      ..addAll(buildInitialVisitedRoutes());
    _autoMatchAlerts.clear();
    _accounts.clear();
    _savedReportIds.clear();
  }

  Map<String, dynamic> _serializePayload({
    bool includeBinaryPhotos = true,
    bool includeCredentials = true,
  }) {
    return <String, dynamic>{
      'version': _schemaVersion,
      'exportedAt': DateTime.now().toIso8601String(),
      'nextCaseNumber': _nextCaseNumber,
      'darkMode': _darkMode,
      'user': _user.toJson(),
      'savedReportIds': _savedReportIds.toList(),
      'visitedStops': _visitedStops.map((s) => s.toJson()).toList(),
      if (includeCredentials)
        'accounts': _accounts.map((a) => a.toJson()).toList(),
      'autoMatchAlerts': _autoMatchAlerts.map((a) => a.toJson()).toList(),
      'reports': _reports
          .map((r) => r.toJson(includeBinaryPhotos: includeBinaryPhotos))
          .toList(),
    };
  }

  void _persist() {
    try {
      final fullPayload = jsonEncode(
        _serializePayload(includeBinaryPhotos: true, includeCredentials: true),
      );
      final ok = _storage.write(_storageKey, fullPayload);
      if (!ok) {
        // Quota fallback: persist metadata & asset photos without raw uploaded blobs.
        final compactPayload = jsonEncode(
          _serializePayload(
            includeBinaryPhotos: false,
            includeCredentials: true,
          ),
        );
        _storage.write(_storageKey, compactPayload);
      }
    } catch (_) {
      // Never throw on storage errors during user actions.
    }
    _scheduleCloudStateSync();
  }

  String exportStateJson() {
    const encoder = JsonEncoder.withIndent('  ');
    // Never include password hashes or salts in exported JSON backups.
    return encoder.convert(
      _serializePayload(includeBinaryPhotos: false, includeCredentials: false),
    );
  }

  static final RegExp _emailPattern = RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$');

  ({bool ok, String? error, UserProfile? user}) registerAccount({
    required String name,
    required String email,
    required String password,
  }) {
    final cleanName = name.trim();
    final cleanEmail = email.trim().toLowerCase();

    if (cleanName.length < 2 || cleanName.length > 60) {
      return (
        ok: false,
        error: 'Please enter your name (2–60 characters).',
        user: null,
      );
    }
    if (!_emailPattern.hasMatch(cleanEmail)) {
      return (
        ok: false,
        error: 'Please enter a valid email address.',
        user: null,
      );
    }
    if (password.length < 6 || password.length > 128) {
      return (
        ok: false,
        error: 'Password must be between 6 and 128 characters.',
        user: null,
      );
    }
    final alreadyExists = _accounts.any(
      (a) => a.email.toLowerCase() == cleanEmail,
    );
    if (alreadyExists) {
      return (
        ok: false,
        error: 'An account with this email already exists. Try signing in.',
        user: null,
      );
    }

    final hashed = PasswordHasher.hashPassword(password);
    final memberNumber = 1000 + math.Random.secure().nextInt(9000);
    final record = AccountRecord(
      id: 'acc-${DateTime.now().microsecondsSinceEpoch}',
      name: cleanName,
      email: cleanEmail,
      studentId: 'RF-$memberNumber',
      saltBase64: hashed.saltBase64,
      passwordHashBase64: hashed.hashBase64,
      createdAt: DateTime.now(),
    );

    _accounts.add(record);
    _user = record.toUserProfile(matchAlerts: true);
    _persist();
    notifyListeners();
    return (ok: true, error: null, user: _user);
  }

  ({bool ok, String? error, UserProfile? user}) signInWithEmail({
    required String email,
    required String password,
  }) {
    final cleanEmail = email.trim().toLowerCase();
    if (!_emailPattern.hasMatch(cleanEmail) || password.isEmpty) {
      return (
        ok: false,
        error: 'Please enter your email and password.',
        user: null,
      );
    }

    AccountRecord? match;
    for (final acc in _accounts) {
      if (acc.email.toLowerCase() == cleanEmail) {
        match = acc;
        break;
      }
    }

    if (match == null ||
        !PasswordHasher.verifyPassword(
          password: password,
          saltBase64: match.saltBase64,
          expectedHashBase64: match.passwordHashBase64,
        )) {
      return (ok: false, error: 'Incorrect email or password.', user: null);
    }

    _user = match.toUserProfile(matchAlerts: true);
    _persist();
    notifyListeners();
    return (ok: true, error: null, user: _user);
  }

  void signOut() {
    disposeCloudAccount();
    _user = _defaultUser;
    _reports.removeWhere(
      (report) => report.isMine || report.id.startsWith('cloud-'),
    );
    _savedReportIds.clear();
    _visitedStops.clear();
    _autoMatchAlerts.clear();
    _cloudSyncError = null;
    _persist();
    notifyListeners();
  }

  void activateCloudAccount(UserProfile user) {
    _user = user.copyWith(isGuest: false);
    _reports.removeWhere(
      (report) => report.isMine || report.id.startsWith('cloud-'),
    );
    _savedReportIds.clear();
    _visitedStops.clear();
    _autoMatchAlerts.clear();
    _cloudSyncError = null;
    _persist();
    notifyListeners();
  }

  void replaceCloudReports(List<ItemReport> reports) {
    final incoming = reports
        .map(
          (report) => ItemReport.fromJson({
            ...report.toJson(includeBinaryPhotos: false),
            'isMine': true,
          }),
        )
        .toList();
    final reportIds = incoming.map((report) => report.id).toSet();
    _reports.removeWhere(
      (report) => report.isMine || reportIds.contains(report.id),
    );
    _reports.insertAll(0, incoming);
    _cloudSyncError = null;
    _persist();
    notifyListeners();
  }

  void replaceCloudWorkspace(
    List<ItemReport> reports, {
    List<ItemReport> pendingLocalReports = const [],
  }) {
    final incoming = reports
        .map(
          (report) => ItemReport.fromJson({
            ...report.toJson(includeBinaryPhotos: false),
            'isMine': report.isMine,
          }),
        )
        .toList();
    final reportIds = incoming.map((report) => report.id).toSet();
    _reports.removeWhere(
      (report) =>
          report.isMine ||
          report.id.startsWith('cloud-') ||
          reportIds.contains(report.id),
    );
    _reports.insertAll(0, incoming);
    _reports.addAll(
      pendingLocalReports.where((report) => !reportIds.contains(report.id)),
    );
    _cloudSyncError = null;
    _persist();
    notifyListeners();
  }

  void replacePublicReports(List<ItemReport> reports) {
    final incoming = reports
        .map(
          (report) => ItemReport.fromJson({
            ...report.toJson(includeBinaryPhotos: false),
            'isMine': false,
          }),
        )
        .toList();
    final reportIds = incoming.map((report) => report.id).toSet();
    _reports.removeWhere(
      (report) =>
          (report.id.startsWith('cloud-') && !report.isMine) ||
          reportIds.contains(report.id),
    );
    _reports.insertAll(0, incoming);
    _cloudSyncError = null;
    _persist();
    notifyListeners();
  }

  void mergeCloudAccountState({
    required Map<String, dynamic> remoteState,
    required Map<String, dynamic> localState,
  }) {
    final remoteStops = _parseStops(remoteState['visitedStops']);
    final localStops = _parseStops(localState['visitedStops']);
    final stopsById = <String, VisitedRouteStop>{
      for (final stop in localStops) stop.id: stop,
      for (final stop in remoteStops) stop.id: stop,
    };
    _visitedStops
      ..clear()
      ..addAll(stopsById.values);

    final remoteAlerts = _parseAlerts(remoteState['autoMatchAlerts']);
    final localAlerts = _parseAlerts(localState['autoMatchAlerts']);
    final alertsById = <String, AutoMatchAlert>{
      for (final alert in localAlerts) alert.id: alert,
      for (final alert in remoteAlerts) alert.id: alert,
    };
    _autoMatchAlerts
      ..clear()
      ..addAll(alertsById.values);

    final remoteSaved = _parseStringSet(remoteState['savedReportIds']);
    final localSaved = _parseStringSet(localState['savedReportIds']);
    _savedReportIds
      ..clear()
      ..addAll(remoteSaved)
      ..addAll(localSaved);

    _darkMode =
        (remoteState['darkMode'] as bool?) ??
        (localState['darkMode'] as bool?) ??
        _darkMode;
    _user = _user.copyWith(
      matchAlerts:
          (remoteState['matchAlerts'] as bool?) ??
          (localState['matchAlerts'] as bool?) ??
          _user.matchAlerts,
    );
    _persist();
    notifyListeners();
  }

  List<VisitedRouteStop> _parseStops(Object? value) {
    if (value is! List) return const [];
    return value
        .whereType<Map<String, dynamic>>()
        .map(VisitedRouteStop.fromJson)
        .toList();
  }

  List<AutoMatchAlert> _parseAlerts(Object? value) {
    if (value is! List) return const [];
    return value
        .whereType<Map<String, dynamic>>()
        .map(AutoMatchAlert.fromJson)
        .toList();
  }

  Set<String> _parseStringSet(Object? value) {
    if (value is! List) return const {};
    return value.map((entry) => entry.toString()).toSet();
  }

  void upsertPublicReport(ItemReport report) {
    if (report.isMine) return;
    final index = _reports.indexWhere((candidate) => candidate.id == report.id);
    if (index == -1) {
      _reports.insert(0, report);
    } else {
      _reports[index] = report;
    }
    notifyListeners();
  }

  void setCloudSyncError(String? error) {
    _cloudSyncError = error;
    notifyListeners();
  }

  void resetDemoData() {
    _storage.remove(_storageKey);
    _reports
      ..clear()
      ..addAll(buildInitialReports());
    _visitedStops
      ..clear()
      ..addAll(buildInitialVisitedRoutes());
    _autoMatchAlerts.clear();
    _accounts.clear();
    _savedReportIds.clear();
    _lastCreatedAlerts = const [];
    _nextCaseNumber = 2411;
    _matchTargetReportId = null;
    _matchFocusedCandidateId = null;
    _mapFocusZoneId = null;
    _mapFocusLat = null;
    _mapFocusLng = null;
    _user = _defaultUser;
    _persist();
    notifyListeners();
  }

  void removeBuiltInDemoData() {
    final demoReportIds = buildInitialReports()
        .map((report) => report.id)
        .toSet();
    final demoStopIds = buildInitialVisitedRoutes()
        .map((stop) => stop.id)
        .toSet();
    bool isDemoAlert(AutoMatchAlert alert) =>
        demoReportIds.contains(alert.lostReportId) ||
        demoReportIds.contains(alert.foundReportId);

    final hadDemoData =
        _reports.any(
          (report) => !report.isMine && demoReportIds.contains(report.id),
        ) ||
        _visitedStops.any((stop) => demoStopIds.contains(stop.id)) ||
        _autoMatchAlerts.any(isDemoAlert) ||
        _lastCreatedAlerts.any(isDemoAlert) ||
        _savedReportIds.any(demoReportIds.contains);
    if (!hadDemoData) return;

    _reports.removeWhere(
      (report) => !report.isMine && demoReportIds.contains(report.id),
    );
    _visitedStops.removeWhere((stop) => demoStopIds.contains(stop.id));
    _autoMatchAlerts.removeWhere(isDemoAlert);
    _lastCreatedAlerts = _lastCreatedAlerts
        .where((a) => !isDemoAlert(a))
        .toList();
    _savedReportIds.removeAll(demoReportIds);
    _persist();
    notifyListeners();
  }

  VisitedRouteStop addVisitedStop({
    required String label,
    String area = '',
    required double lat,
    required double lng,
    DateTime? visitedAt,
    String source = 'map',
  }) {
    final cleanLabel = label.trim().isEmpty
        ? '${lat.toStringAsFixed(4)}, ${lng.toStringAsFixed(4)}'
        : label.trim();
    final stop = VisitedRouteStop(
      id: 'stop-${DateTime.now().microsecondsSinceEpoch}',
      label: cleanLabel,
      area: area.trim(),
      lat: lat,
      lng: lng,
      visitedAt: visitedAt ?? DateTime.now(),
      source: source,
    );
    _visitedStops.add(stop);
    _persist();
    notifyListeners();
    return stop;
  }

  void updateVisitedStopLabel(String stopId, String label) {
    final idx = _visitedStops.indexWhere((s) => s.id == stopId);
    if (idx == -1 || label.trim().isEmpty) return;
    _visitedStops[idx] = _visitedStops[idx].copyWith(label: label.trim());
    _persist();
    notifyListeners();
  }

  void removeVisitedStop(String stopId) {
    final before = _visitedStops.length;
    _visitedStops.removeWhere((s) => s.id == stopId);
    if (_visitedStops.length != before) {
      _persist();
      notifyListeners();
    }
  }

  void clearDayRoute(DateTime day) {
    final key = formatDayKey(day);
    final before = _visitedStops.length;
    _visitedStops.removeWhere((s) => formatDayKey(s.visitedAt) == key);
    if (_visitedStops.length != before) {
      _persist();
      notifyListeners();
    }
  }

  void setActiveTab(NavTab tab) {
    if (_activeTab == tab) return;
    _activeTab = tab;
    notifyListeners();
  }

  void toggleSaved(String reportId) {
    if (_savedReportIds.contains(reportId)) {
      _savedReportIds.remove(reportId);
    } else {
      _savedReportIds.add(reportId);
    }
    _persist();
    notifyListeners();
  }

  void jumpToMapZone(String zoneId) {
    _mapFocusZoneId = zoneId;
    _mapFocusLat = null;
    _mapFocusLng = null;
    _activeTab = NavTab.map;
    notifyListeners();
  }

  void jumpToMapLocation(double lat, double lng) {
    _mapFocusZoneId = null;
    _mapFocusLat = lat;
    _mapFocusLng = lng;
    _activeTab = NavTab.map;
    notifyListeners();
  }

  void clearMapFocusZone() {
    _mapFocusZoneId = null;
    _mapFocusLat = null;
    _mapFocusLng = null;
  }

  void jumpToMatch(ItemReport report) {
    _matchTargetReportId = report.id;
    _matchFocusedCandidateId = null;
    _activeTab = NavTab.match;
    notifyListeners();
  }

  void jumpToMatchPair(String lostReportId, String foundReportId) {
    _matchTargetReportId = lostReportId;
    _matchFocusedCandidateId = foundReportId;
    _activeTab = NavTab.match;
    // Mark corresponding alert read automatically
    for (var i = 0; i < _autoMatchAlerts.length; i++) {
      final a = _autoMatchAlerts[i];
      if (a.lostReportId == lostReportId &&
          a.foundReportId == foundReportId &&
          !a.isRead) {
        _autoMatchAlerts[i] = a.copyWith(isRead: true);
      }
    }
    _persist();
    notifyListeners();
  }

  void clearMatchTarget() {
    if (_matchTargetReportId == null && _matchFocusedCandidateId == null)
      return;
    _matchTargetReportId = null;
    _matchFocusedCandidateId = null;
    notifyListeners();
  }

  void markAlertRead(String alertId) {
    final idx = _autoMatchAlerts.indexWhere((a) => a.id == alertId);
    if (idx == -1 || _autoMatchAlerts[idx].isRead) return;
    _autoMatchAlerts[idx] = _autoMatchAlerts[idx].copyWith(isRead: true);
    _persist();
    notifyListeners();
  }

  void markAllAlertsRead() {
    var changed = false;
    for (var i = 0; i < _autoMatchAlerts.length; i++) {
      if (!_autoMatchAlerts[i].isRead) {
        _autoMatchAlerts[i] = _autoMatchAlerts[i].copyWith(isRead: true);
        changed = true;
      }
    }
    if (changed) {
      _persist();
      notifyListeners();
    }
  }

  void dismissAlert(String alertId) {
    final before = _autoMatchAlerts.length;
    _autoMatchAlerts.removeWhere((a) => a.id == alertId);
    if (_autoMatchAlerts.length != before) {
      _persist();
      notifyListeners();
    }
  }

  void toggleDarkMode() {
    _darkMode = !_darkMode;
    _persist();
    notifyListeners();
  }

  void updateUser(UserProfile next) {
    _user = next;
    _persist();
    notifyListeners();
  }

  ItemReport addReport({
    required ReportType type,
    required String title,
    required ItemCategory category,
    required NamedColor color,
    required String brand,
    required String description,
    required List<ItemPhoto> photos,
    required String buildingId,
    required String locationNote,
    required DateTime occurredAt,
    required String verificationQuestion,
    double? lat,
    double? lng,
    List<String> routeZoneIds = const [],
  }) {
    final zone = getCampusZone(buildingId);
    final rng = math.Random();
    final jitterX = (rng.nextDouble() - 0.5) * 24;
    final jitterY = (rng.nextDouble() - 0.5) * 24;
    final resolvedLat = lat ?? (zone.lat + (rng.nextDouble() - 0.5) * 0.0005);
    final resolvedLng = lng ?? (zone.lng + (rng.nextDouble() - 0.5) * 0.0006);

    final created = ItemReport(
      id: 'rep-${DateTime.now().microsecondsSinceEpoch}',
      caseCode: 'RF-${_nextCaseNumber++}',
      type: type,
      status: ReportStatus.open,
      title: title.trim(),
      category: category,
      colorName: color.name,
      colorValue: color.color,
      brand: brand.trim().isEmpty ? 'Unbranded' : brand.trim(),
      description: description.trim(),
      photos: List<ItemPhoto>.from(photos),
      visualTags: MatchEngine.inferVisualTags(
        category,
        color.name,
        '$title $description',
      ),
      buildingId: zone.id,
      locationNote: locationNote.trim().isEmpty
          ? '${resolvedLat.toStringAsFixed(5)}, ${resolvedLng.toStringAsFixed(5)}'
          : locationNote.trim(),
      x: (zone.x + jitterX).clamp(35, 565),
      y: (zone.y + jitterY).clamp(35, 385),
      lat: resolvedLat,
      lng: resolvedLng,
      occurredAt: occurredAt,
      createdAt: DateTime.now(),
      routeZoneIds: routeZoneIds,
      reporterName: _user.name,
      reporterId: _user.studentId,
      isMine: true,
      verificationQuestion: verificationQuestion.trim().isEmpty
          ? 'Describe one distinctive detail not visible in the public listing.'
          : verificationQuestion.trim(),
    );

    _reports.insert(0, created);
    _lastCreatedAlerts = _runAutoMatchForReport(created);
    _persist();
    notifyListeners();
    unawaited(_refineAutoMatchWithPixels(created));
    return created;
  }

  /// Automatically matches newly added Found items against open Lost
  /// applications (including each Lost report's day visited route!) and newly
  /// added Lost applications against existing Found items so owners are alerted
  /// as soon as a matching product appears along their path.
  List<AutoMatchAlert> _runAutoMatchForReport(
    ItemReport report, {
    VisualSignature? querySignature,
    Map<String, VisualSignature>? candidateSignatures,
  }) {
    if (report.status != ReportStatus.open || report.flagged) return const [];

    final pairs =
        <
          ({ItemReport lost, ItemReport found, MatchScoreBreakdown breakdown})
        >[];

    if (report.type == ReportType.lost) {
      final dayStops = stopsForDay(report.occurredAt);
      final ranked = MatchEngine.rankCandidates(
        query: MatchQuerySpec.fromReport(report, visitedRoute: dayStops),
        allReports: _reports,
        combinedMode: true,
        querySignature: querySignature,
        candidateSignatures: candidateSignatures,
      );
      for (final cand in ranked) {
        pairs.add((
          lost: report,
          found: cand.report,
          breakdown: cand.breakdown,
        ));
      }
    } else {
      // A newly added Found item: evaluate against every open Lost report
      // using THAT lost report's visited route for that day.
      final openLost = _reports.where(
        (r) =>
            r.id != report.id &&
            r.type == ReportType.lost &&
            r.status == ReportStatus.open &&
            !r.flagged,
      );
      final foundSigs = <String, VisualSignature>{
        if (querySignature != null) report.id: querySignature,
        ...?candidateSignatures,
      };
      for (final lost in openLost) {
        final dayStops = stopsForDay(lost.occurredAt);
        final ranked = MatchEngine.rankCandidates(
          query: MatchQuerySpec.fromReport(lost, visitedRoute: dayStops),
          allReports: [report],
          combinedMode: true,
          querySignature: candidateSignatures?[lost.id],
          candidateSignatures: foundSigs,
        );
        if (ranked.isNotEmpty) {
          pairs.add((
            lost: lost,
            found: report,
            breakdown: ranked.first.breakdown,
          ));
        }
      }
    }

    final createdAlerts = <AutoMatchAlert>[];
    for (final pair in pairs) {
      final score = pair.breakdown.combinedScore;
      if (score < autoMatchThreshold) continue;

      final lost = pair.lost;
      final found = pair.found;

      // Only generate inbox alerts when at least one side belongs to the user.
      if (!lost.isMine && !found.isMine) continue;

      final existingIdx = _autoMatchAlerts.indexWhere(
        (a) => a.lostReportId == lost.id && a.foundReportId == found.id,
      );

      final placeName = formatReportPlaceLabel(found, short: true);
      final bd = pair.breakdown;
      final String reason;
      if (bd.pixelMatched && bd.matchedAlongRoute) {
        reason =
            'Pixel ${bd.visualScore}% · ${bd.routeDistanceMeters}m from your route ($placeName)';
      } else if (bd.matchedAlongRoute) {
        reason =
            'Along your route (${bd.routeDistanceMeters}m near ${bd.matchedRouteStopLabel ?? placeName})';
      } else {
        reason =
            '${bd.pixelMatched ? 'Pixel ${bd.visualScore}%' : '${bd.distanceMeters}m away'} · Found at $placeName';
      }

      if (existingIdx != -1) {
        final existing = _autoMatchAlerts[existingIdx];
        if (score > existing.score ||
            (bd.pixelMatched && !existing.pixelMatched)) {
          _autoMatchAlerts[existingIdx] = existing.copyWith(
            score: score,
            pixelMatched: bd.pixelMatched,
            reason: reason,
          );
        }
        continue;
      }

      final alert = AutoMatchAlert(
        id: 'am-${DateTime.now().microsecondsSinceEpoch}-${createdAlerts.length}',
        lostReportId: lost.id,
        foundReportId: found.id,
        score: score,
        pixelMatched: bd.pixelMatched,
        reason: reason,
        createdAt: DateTime.now(),
      );
      _autoMatchAlerts.insert(0, alert);
      createdAlerts.add(alert);
    }

    return createdAlerts;
  }

  /// Asynchronously extracts real pixel descriptors for a newly added report
  /// and opposite-type open reports to upgrade auto-match scores using actual
  /// image pixels.
  Future<void> _refineAutoMatchWithPixels(ItemReport report) async {
    if (report.photos.isEmpty) return;
    final qSig = await VisualFeatureEngine.extractFromPhoto(
      report.photos.first,
    );
    if (qSig == null) return;

    final opposite = _reports.where(
      (r) =>
          r.id != report.id &&
          r.status == ReportStatus.open &&
          !r.flagged &&
          r.type != report.type &&
          r.photos.isNotEmpty,
    );
    final candSigs = <String, VisualSignature>{};
    for (final r in opposite) {
      final s = await VisualFeatureEngine.extractFromPhoto(r.photos.first);
      if (s != null) candSigs[r.id] = s;
    }
    if (candSigs.isEmpty) return;

    final beforeCount = _autoMatchAlerts.length;
    final added = _runAutoMatchForReport(
      report,
      querySignature: qSig,
      candidateSignatures: candSigs,
    );
    if (added.isNotEmpty || _autoMatchAlerts.length != beforeCount) {
      _persist();
      notifyListeners();
    }
  }

  ItemReport? updateReport({
    required String reportId,
    required ReportType type,
    required String title,
    required ItemCategory category,
    required NamedColor color,
    required String brand,
    required String description,
    required List<ItemPhoto> photos,
    required String buildingId,
    required String locationNote,
    required DateTime occurredAt,
    required String verificationQuestion,
    required double lat,
    required double lng,
  }) {
    final idx = _reports.indexWhere((r) => r.id == reportId);
    if (idx == -1) return null;

    final existing = _reports[idx];
    final zone = getCampusZone(buildingId);
    final updated = existing.copyWith(
      type: type,
      title: title.trim(),
      category: category,
      colorName: color.name,
      colorValue: color.color,
      brand: brand.trim().isEmpty ? 'Unbranded' : brand.trim(),
      description: description.trim(),
      photos: List<ItemPhoto>.from(photos),
      visualTags: MatchEngine.inferVisualTags(
        category,
        color.name,
        '$title $description',
      ),
      buildingId: zone.id,
      locationNote: locationNote.trim().isEmpty
          ? '${lat.toStringAsFixed(5)}, ${lng.toStringAsFixed(5)}'
          : locationNote.trim(),
      x: zone.x,
      y: zone.y,
      lat: lat,
      lng: lng,
      occurredAt: occurredAt,
      updatedAt: DateTime.now(),
      verificationQuestion: verificationQuestion.trim().isEmpty
          ? existing.verificationQuestion
          : verificationQuestion.trim(),
    );

    _reports[idx] = updated;
    _persist();
    notifyListeners();
    return updated;
  }

  void persistReportPhotoPaths(String reportId, List<ItemPhoto> photos) {
    final idx = _reports.indexWhere((report) => report.id == reportId);
    if (idx == -1) return;
    _reports[idx] = _reports[idx].copyWith(photos: photos);
    _persist();
    notifyListeners();
  }

  bool deleteReport(String reportId) {
    final idx = _reports.indexWhere((r) => r.id == reportId);
    if (idx == -1) return false;

    _reports.removeAt(idx);
    _autoMatchAlerts.removeWhere(
      (a) => a.lostReportId == reportId || a.foundReportId == reportId,
    );
    if (_matchTargetReportId == reportId) {
      _matchTargetReportId = null;
    }
    if (_matchFocusedCandidateId == reportId) {
      _matchFocusedCandidateId = null;
    }
    _persist();
    notifyListeners();
    return true;
  }

  String _generateHandoverCode(String caseCode) {
    final rng = math.Random();
    final digits = 1000 + rng.nextInt(9000);
    final prefix = caseCode.split('-').last;
    return 'HND-$prefix-$digits';
  }

  void sendMessage({
    required String reportId,
    required String text,
    bool isVerificationAnswer = false,
    String? suggestedMeetup,
  }) {
    final idx = _reports.indexWhere((r) => r.id == reportId);
    if (idx == -1 || text.trim().isEmpty) return;

    final existing = _reports[idx];
    final msg = HandoverMessage(
      id: 'msg-${DateTime.now().microsecondsSinceEpoch}',
      senderName: _user.name,
      senderId: _user.studentId,
      text: text.trim(),
      timestamp: DateTime.now(),
      isVerificationAnswer: isVerificationAnswer,
      suggestedMeetup: suggestedMeetup?.trim().isEmpty == true
          ? null
          : suggestedMeetup,
    );

    final nextClaimStatus = isVerificationAnswer
        ? (existing.claimStatus == ClaimStatus.approved
              ? ClaimStatus.approved
              : ClaimStatus.pending)
        : existing.claimStatus;
    final nextCode = isVerificationAnswer && existing.handoverCode == null
        ? _generateHandoverCode(existing.caseCode)
        : existing.handoverCode;

    final updated = existing.copyWith(
      messages: [...existing.messages, msg],
      verifiedByCurrentUser: isVerificationAnswer
          ? true
          : existing.verifiedByCurrentUser,
      claimStatus: nextClaimStatus,
      handoverCode: nextCode,
    );
    _reports[idx] = updated;
    _persist();
    notifyListeners();
    _scheduleCloudClaimSync(updated, 'message', msg);
  }

  void approveClaim(String reportId) {
    final idx = _reports.indexWhere((r) => r.id == reportId);
    if (idx == -1) return;

    final existing = _reports[idx];
    final code =
        existing.handoverCode ?? _generateHandoverCode(existing.caseCode);
    final handoverLocation = suggestedHandoverLocation(existing);

    final confirmMsg = HandoverMessage(
      id: 'msg-${DateTime.now().microsecondsSinceEpoch}',
      senderName: _user.name,
      senderId: _user.studentId,
      text:
          'Ownership confirmed. Show handover code $code at $handoverLocation.',
      timestamp: DateTime.now(),
      suggestedMeetup: handoverLocation,
    );

    final updated = existing.copyWith(
      claimStatus: ClaimStatus.approved,
      handoverCode: code,
      verifiedByCurrentUser: true,
      messages: [...existing.messages, confirmMsg],
    );
    _reports[idx] = updated;
    _persist();
    notifyListeners();
    _scheduleCloudClaimSync(updated, 'approve', confirmMsg);
  }

  void rejectClaim(String reportId) {
    final idx = _reports.indexWhere((r) => r.id == reportId);
    if (idx == -1) return;

    final existing = _reports[idx];
    final rejectMsg = HandoverMessage(
      id: 'msg-${DateTime.now().microsecondsSinceEpoch}',
      senderName: _user.name,
      senderId: _user.studentId,
      text:
          'The verification detail did not match. Please double-check and provide another distinguishing mark.',
      timestamp: DateTime.now(),
    );

    final updated = existing.copyWith(
      claimStatus: ClaimStatus.none,
      clearHandoverCode: true,
      messages: [...existing.messages, rejectMsg],
    );
    _reports[idx] = updated;
    _persist();
    notifyListeners();
    _scheduleCloudClaimSync(updated, 'reject', rejectMsg);
  }

  void resolveReport(String reportId, {String? resolutionNote}) {
    final idx = _reports.indexWhere((r) => r.id == reportId);
    if (idx == -1) return;

    final existing = _reports[idx];
    final zone = getCampusZone(existing.buildingId);
    final updated = existing.copyWith(
      status: ReportStatus.reunited,
      claimStatus: ClaimStatus.approved,
      resolvedAt: DateTime.now(),
      resolutionNote: resolutionNote?.trim().isNotEmpty == true
          ? resolutionNote!.trim()
          : 'Ownership verified and safely returned at ${zone.safeHandoverDesk ?? zone.name}.',
    );
    _reports[idx] = updated;
    _persist();
    notifyListeners();
    _scheduleCloudClaimSync(updated, 'resolve');
  }

  void reopenReport(String reportId) {
    final idx = _reports.indexWhere((r) => r.id == reportId);
    if (idx == -1) return;

    final existing = _reports[idx];
    _reports[idx] = existing.copyWith(
      status: ReportStatus.open,
      clearResolvedAt: true,
      clearResolutionNote: true,
      updatedAt: DateTime.now(),
    );
    _persist();
    notifyListeners();
  }

  void flagReport(String reportId, {required String reason}) {
    final idx = _reports.indexWhere((r) => r.id == reportId);
    if (idx == -1) return;

    final existing = _reports[idx];
    _reports[idx] = existing.copyWith(
      flagged: true,
      flagReason: reason.trim().isEmpty
          ? 'Flagged by community member'
          : reason.trim(),
    );
    _persist();
    notifyListeners();
  }
}
