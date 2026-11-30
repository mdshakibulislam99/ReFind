import 'dart:math' as math;
import 'package:flutter/material.dart';
import '../data/campus_data.dart';
import '../models/refind_models.dart';

enum NavTab { discover, match, map, cases }

class ReFindStore extends ChangeNotifier {
  final List<ItemReport> _reports = buildInitialReports();
  int _nextCaseNumber = 2411;

  NavTab _activeTab = NavTab.discover;
  String? _matchTargetReportId;
  bool _darkMode = false;

  UserProfile _user = const UserProfile(
    name: 'MD Golam Mahbub Shihab',
    studentId: 'F24040132',
    email: 'shihab@campus.edu',
    isGuest: false,
    matchAlerts: true,
  );

  List<ItemReport> get reports => List.unmodifiable(_reports);
  NavTab get activeTab => _activeTab;
  String? get matchTargetReportId => _matchTargetReportId;
  bool get darkMode => _darkMode;
  UserProfile get user => _user;

  ItemReport? findById(String id) {
    for (final r in _reports) {
      if (r.id == id) return r;
    }
    return null;
  }

  void setActiveTab(NavTab tab) {
    _activeTab = tab;
    notifyListeners();
  }

  void jumpToMatch(ItemReport report) {
    _matchTargetReportId = report.id;
    _activeTab = NavTab.match;
    notifyListeners();
  }

  void toggleDarkMode() {
    _darkMode = !_darkMode;
    notifyListeners();
  }

  void updateUser(UserProfile next) {
    _user = next;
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
      id: 'rep-${DateTime.now().millisecondsSinceEpoch}',
      caseCode: 'RF-${_nextCaseNumber++}',
      type: type,
      status: ReportStatus.open,
      title: title.trim(),
      category: category,
      colorName: color.name,
      colorValue: color.color,
      brand: brand.trim().isEmpty ? 'Unbranded' : brand.trim(),
      description: description.trim(),
      photos: photos,
      visualTags: MatchEngine.inferVisualTags(category, color.name, '$title $description'),
      buildingId: zone.id,
      locationNote: locationNote.trim().isEmpty ? zone.name : locationNote.trim(),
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
    notifyListeners();
    return created;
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
      id: 'msg-${DateTime.now().millisecondsSinceEpoch}',
      senderName: _user.name,
      senderId: _user.studentId,
      text: text.trim(),
      timestamp: DateTime.now(),
      isVerificationAnswer: isVerificationAnswer,
      suggestedMeetup: suggestedMeetup?.trim().isEmpty == true ? null : suggestedMeetup,
    );

    _reports[idx] = existing.copyWith(
      messages: [...existing.messages, msg],
      verifiedByCurrentUser: isVerificationAnswer ? true : existing.verifiedByCurrentUser,
    );
    notifyListeners();
  }

  void resolveReport(String reportId, {String? resolutionNote}) {
    final idx = _reports.indexWhere((r) => r.id == reportId);
    if (idx == -1) return;

    final existing = _reports[idx];
    final zone = getCampusZone(existing.buildingId);
    _reports[idx] = existing.copyWith(
      status: ReportStatus.reunited,
      resolvedAt: DateTime.now(),
      resolutionNote: resolutionNote?.trim().isNotEmpty == true
          ? resolutionNote!.trim()
          : 'Ownership verified and safely returned at ${zone.safeHandoverDesk ?? zone.name}.',
    );
    notifyListeners();
  }
}
