import 'dart:convert';
import 'dart:typed_data';
import 'package:flutter/material.dart';
import '../config/campus_location.dart';

enum ReportType { lost, found }

enum ReportStatus { open, reunited }

enum ClaimStatus { none, pending, approved }

enum ItemCategory {
  drinkware('Drinkware'),
  electronics('Electronics'),
  bags('Bags'),
  keysAndIds('Keys & IDs'),
  umbrellas('Umbrellas'),
  wallets('Wallets'),
  accessories('Accessories');

  final String label;
  const ItemCategory(this.label);

  static ItemCategory fromName(String? value) {
    for (final c in ItemCategory.values) {
      if (c.name == value) return c;
    }
    return ItemCategory.accessories;
  }
}

class NamedColor {
  final String name;
  final Color color;
  const NamedColor(this.name, this.color);
}

class CampusZone {
  final String id;
  final String name;
  final String shortName;
  final double x; // 0..600 local grid
  final double y; // 0..420 local grid
  final double lat; // Real AMap GCJ-02 latitude
  final double lng; // Real AMap GCJ-02 longitude
  final String? safeHandoverDesk;
  final String description;

  const CampusZone({
    required this.id,
    required this.name,
    required this.shortName,
    required this.x,
    required this.y,
    required this.lat,
    required this.lng,
    this.safeHandoverDesk,
    required this.description,
  });
}

class ItemPhoto {
  final String? assetPath;
  final Uint8List? bytes;
  final String? remoteUrl;
  final String? thumbnailUrl;
  final String? storagePath;
  final String label;

  /// Upper bound for inline base64 persistence (~300 KB) to prevent browser
  /// localStorage quota overflow.
  static const int maxPersistedPhotoBytes = 300 * 1024;

  const ItemPhoto({
    this.assetPath,
    this.bytes,
    this.remoteUrl,
    this.thumbnailUrl,
    this.storagePath,
    this.label = 'Item photo',
  });

  const ItemPhoto.asset(this.assetPath, {this.label = 'Item photo'})
    : bytes = null,
      remoteUrl = null,
      thumbnailUrl = null,
      storagePath = null;
  const ItemPhoto.memory(this.bytes, {this.label = 'Uploaded photo'})
    : assetPath = null,
      remoteUrl = null,
      thumbnailUrl = null,
      storagePath = null;
  const ItemPhoto.network(
    this.remoteUrl, {
    this.thumbnailUrl,
    this.label = 'Found item photo',
  }) : assetPath = null,
       bytes = null,
       storagePath = null;
  const ItemPhoto.stored(this.storagePath, {this.label = 'Item photo'})
    : assetPath = null,
      bytes = null,
      thumbnailUrl = null,
      remoteUrl = null;

  Map<String, dynamic> toJson({bool includeBinary = true}) {
    final canEmbedBytes =
        includeBinary &&
        bytes != null &&
        bytes!.length <= maxPersistedPhotoBytes;
    return <String, dynamic>{
      if (assetPath != null) 'assetPath': assetPath,
      if (remoteUrl != null) 'remoteUrl': remoteUrl,
      if (thumbnailUrl != null) 'thumbnailUrl': thumbnailUrl,
      if (storagePath != null) 'storagePath': storagePath,
      if (canEmbedBytes) 'bytesBase64': base64Encode(bytes!),
      'label': label,
    };
  }

  static ItemPhoto? fromJson(Map<String, dynamic> json) {
    final label = (json['label'] as String?) ?? 'Item photo';
    final asset = json['assetPath'] as String?;
    final remoteUrl = json['remoteUrl'] as String?;
    final thumbnailUrl = json['thumbnailUrl'] as String?;
    final storagePath = json['storagePath'] as String?;
    final b64 = json['bytesBase64'] as String?;
    Uint8List? decodedBytes;
    if (b64 != null && b64.isNotEmpty) {
      try {
        decodedBytes = base64Decode(b64);
      } catch (_) {
        return null;
      }
    }
    if ((asset == null || asset.isEmpty) &&
        (remoteUrl == null || remoteUrl.isEmpty) &&
        (storagePath == null || storagePath.isEmpty) &&
        decodedBytes == null) {
      return null;
    }
    return ItemPhoto(
      assetPath: asset,
      bytes: decodedBytes,
      remoteUrl: remoteUrl,
      thumbnailUrl: thumbnailUrl,
      storagePath: storagePath,
      label: label,
    );
  }

  ItemPhoto withStoragePath(String path) => ItemPhoto(
    assetPath: assetPath,
    bytes: bytes,
    remoteUrl: remoteUrl,
    thumbnailUrl: thumbnailUrl,
    storagePath: path,
    label: label,
  );
}

class HandoverMessage {
  final String id;
  final String senderName;
  final String senderId;
  final String text;
  final DateTime timestamp;
  final bool isVerificationAnswer;
  final String? suggestedMeetup;

  const HandoverMessage({
    required this.id,
    required this.senderName,
    required this.senderId,
    required this.text,
    required this.timestamp,
    this.isVerificationAnswer = false,
    this.suggestedMeetup,
  });

  Map<String, dynamic> toJson() => <String, dynamic>{
    'id': id,
    'senderName': senderName,
    'senderId': senderId,
    'text': text,
    'timestamp': timestamp.toIso8601String(),
    'isVerificationAnswer': isVerificationAnswer,
    if (suggestedMeetup != null) 'suggestedMeetup': suggestedMeetup,
  };

  factory HandoverMessage.fromJson(Map<String, dynamic> json) {
    return HandoverMessage(
      id:
          (json['id'] as String?) ??
          'msg-${DateTime.now().millisecondsSinceEpoch}',
      senderName: (json['senderName'] as String?) ?? 'Campus User',
      senderId: (json['senderId'] as String?) ?? 'UNKNOWN',
      text: (json['text'] as String?) ?? '',
      timestamp:
          DateTime.tryParse((json['timestamp'] as String?) ?? '') ??
          DateTime.now(),
      isVerificationAnswer: (json['isVerificationAnswer'] as bool?) ?? false,
      suggestedMeetup: json['suggestedMeetup'] as String?,
    );
  }
}

class ItemReport {
  final String id;
  final String caseCode;
  final ReportType type;
  final ReportStatus status;
  final String title;
  final ItemCategory category;
  final String colorName;
  final Color colorValue;
  final String brand;
  final String description;
  final List<ItemPhoto> photos;
  final List<String> visualTags;
  final String buildingId;
  final String locationNote;
  final double x;
  final double y;
  final double lat;
  final double lng;
  final DateTime occurredAt;
  final DateTime createdAt;
  final DateTime? updatedAt;
  final List<String> routeZoneIds;
  final String reporterName;
  final String reporterId;
  final bool isMine;
  final String verificationQuestion;
  final bool verifiedByCurrentUser;
  final ClaimStatus claimStatus;
  final String? handoverCode;
  final bool flagged;
  final String? flagReason;
  final List<HandoverMessage> messages;
  final DateTime? resolvedAt;
  final String? resolutionNote;

  const ItemReport({
    required this.id,
    required this.caseCode,
    required this.type,
    required this.status,
    required this.title,
    required this.category,
    required this.colorName,
    required this.colorValue,
    required this.brand,
    required this.description,
    required this.photos,
    required this.visualTags,
    required this.buildingId,
    required this.locationNote,
    required this.x,
    required this.y,
    required this.lat,
    required this.lng,
    required this.occurredAt,
    required this.createdAt,
    this.updatedAt,
    this.routeZoneIds = const [],
    required this.reporterName,
    required this.reporterId,
    this.isMine = false,
    required this.verificationQuestion,
    this.verifiedByCurrentUser = false,
    this.claimStatus = ClaimStatus.none,
    this.handoverCode,
    this.flagged = false,
    this.flagReason,
    this.messages = const [],
    this.resolvedAt,
    this.resolutionNote,
  });

  ItemReport copyWith({
    ReportType? type,
    ReportStatus? status,
    String? title,
    ItemCategory? category,
    String? colorName,
    Color? colorValue,
    String? brand,
    String? description,
    List<ItemPhoto>? photos,
    List<String>? visualTags,
    String? buildingId,
    String? locationNote,
    double? x,
    double? y,
    double? lat,
    double? lng,
    DateTime? occurredAt,
    DateTime? updatedAt,
    List<String>? routeZoneIds,
    String? verificationQuestion,
    bool? verifiedByCurrentUser,
    ClaimStatus? claimStatus,
    String? handoverCode,
    bool clearHandoverCode = false,
    bool? flagged,
    String? flagReason,
    List<HandoverMessage>? messages,
    DateTime? resolvedAt,
    bool clearResolvedAt = false,
    String? resolutionNote,
    bool clearResolutionNote = false,
  }) {
    return ItemReport(
      id: id,
      caseCode: caseCode,
      type: type ?? this.type,
      status: status ?? this.status,
      title: title ?? this.title,
      category: category ?? this.category,
      colorName: colorName ?? this.colorName,
      colorValue: colorValue ?? this.colorValue,
      brand: brand ?? this.brand,
      description: description ?? this.description,
      photos: photos ?? this.photos,
      visualTags: visualTags ?? this.visualTags,
      buildingId: buildingId ?? this.buildingId,
      locationNote: locationNote ?? this.locationNote,
      x: x ?? this.x,
      y: y ?? this.y,
      lat: lat ?? this.lat,
      lng: lng ?? this.lng,
      occurredAt: occurredAt ?? this.occurredAt,
      createdAt: createdAt,
      updatedAt: updatedAt ?? this.updatedAt,
      routeZoneIds: routeZoneIds ?? this.routeZoneIds,
      reporterName: reporterName,
      reporterId: reporterId,
      isMine: isMine,
      verificationQuestion: verificationQuestion ?? this.verificationQuestion,
      verifiedByCurrentUser:
          verifiedByCurrentUser ?? this.verifiedByCurrentUser,
      claimStatus: claimStatus ?? this.claimStatus,
      handoverCode: clearHandoverCode
          ? null
          : (handoverCode ?? this.handoverCode),
      flagged: flagged ?? this.flagged,
      flagReason: flagReason ?? this.flagReason,
      messages: messages ?? this.messages,
      resolvedAt: clearResolvedAt ? null : (resolvedAt ?? this.resolvedAt),
      resolutionNote: clearResolutionNote
          ? null
          : (resolutionNote ?? this.resolutionNote),
    );
  }

  Map<String, dynamic> toJson({bool includeBinaryPhotos = true}) =>
      <String, dynamic>{
        'id': id,
        'caseCode': caseCode,
        'type': type.name,
        'status': status.name,
        'title': title,
        'category': category.name,
        'colorName': colorName,
        'colorValue': colorValue.toARGB32(),
        'brand': brand,
        'description': description,
        'photos': photos
            .map((p) => p.toJson(includeBinary: includeBinaryPhotos))
            .toList(),
        'visualTags': visualTags,
        'buildingId': buildingId,
        'locationNote': locationNote,
        'x': x,
        'y': y,
        'lat': lat,
        'lng': lng,
        'occurredAt': occurredAt.toIso8601String(),
        'createdAt': createdAt.toIso8601String(),
        if (updatedAt != null) 'updatedAt': updatedAt!.toIso8601String(),
        'routeZoneIds': routeZoneIds,
        'reporterName': reporterName,
        'reporterId': reporterId,
        'isMine': isMine,
        'verificationQuestion': verificationQuestion,
        'verifiedByCurrentUser': verifiedByCurrentUser,
        'claimStatus': claimStatus.name,
        if (handoverCode != null) 'handoverCode': handoverCode,
        'flagged': flagged,
        if (flagReason != null) 'flagReason': flagReason,
        'messages': messages.map((m) => m.toJson()).toList(),
        if (resolvedAt != null) 'resolvedAt': resolvedAt!.toIso8601String(),
        if (resolutionNote != null) 'resolutionNote': resolutionNote,
      };

  factory ItemReport.fromJson(Map<String, dynamic> json) {
    final rawPhotos = (json['photos'] as List<dynamic>?) ?? const [];
    final parsedPhotos = <ItemPhoto>[];
    for (final entry in rawPhotos) {
      if (entry is Map<String, dynamic>) {
        final photo = ItemPhoto.fromJson(entry);
        if (photo != null) parsedPhotos.add(photo);
      }
    }

    final rawMessages = (json['messages'] as List<dynamic>?) ?? const [];
    final parsedMessages = rawMessages
        .whereType<Map<String, dynamic>>()
        .map(HandoverMessage.fromJson)
        .toList();

    final typeName = json['type'] as String?;
    final statusName = json['status'] as String?;
    final claimName = json['claimStatus'] as String?;

    return ItemReport(
      id:
          (json['id'] as String?) ??
          'rep-${DateTime.now().millisecondsSinceEpoch}',
      caseCode: (json['caseCode'] as String?) ?? 'RF-0000',
      type: typeName == ReportType.found.name
          ? ReportType.found
          : ReportType.lost,
      status: statusName == ReportStatus.reunited.name
          ? ReportStatus.reunited
          : ReportStatus.open,
      title: (json['title'] as String?) ?? 'Untitled item',
      category: ItemCategory.fromName(json['category'] as String?),
      colorName: (json['colorName'] as String?) ?? 'Navy',
      colorValue: Color((json['colorValue'] as int?) ?? 0xFF1E3A5F),
      brand: (json['brand'] as String?) ?? 'Unbranded',
      description: (json['description'] as String?) ?? '',
      photos: parsedPhotos,
      visualTags: ((json['visualTags'] as List<dynamic>?) ?? const [])
          .map((e) => e.toString())
          .toList(),
      buildingId: (json['buildingId'] as String?) ?? 'central-library',
      locationNote: (json['locationNote'] as String?) ?? '',
      x: (json['x'] as num?)?.toDouble() ?? 175,
      y: (json['y'] as num?)?.toDouble() ?? 120,
      lat: (json['lat'] as num?)?.toDouble() ?? kCampusCenterLat,
      lng: (json['lng'] as num?)?.toDouble() ?? kCampusCenterLng,
      occurredAt:
          DateTime.tryParse((json['occurredAt'] as String?) ?? '') ??
          DateTime.now(),
      createdAt:
          DateTime.tryParse((json['createdAt'] as String?) ?? '') ??
          DateTime.now(),
      updatedAt: DateTime.tryParse((json['updatedAt'] as String?) ?? ''),
      routeZoneIds: ((json['routeZoneIds'] as List<dynamic>?) ?? const [])
          .map((e) => e.toString())
          .toList(),
      reporterName: (json['reporterName'] as String?) ?? 'Campus User',
      reporterId: (json['reporterId'] as String?) ?? 'UNKNOWN',
      isMine: (json['isMine'] as bool?) ?? false,
      verificationQuestion:
          (json['verificationQuestion'] as String?) ??
          'Describe one distinctive detail not visible in the listing.',
      verifiedByCurrentUser: (json['verifiedByCurrentUser'] as bool?) ?? false,
      claimStatus: ClaimStatus.values.firstWhere(
        (c) => c.name == claimName,
        orElse: () => ClaimStatus.none,
      ),
      handoverCode: json['handoverCode'] as String?,
      flagged: (json['flagged'] as bool?) ?? false,
      flagReason: json['flagReason'] as String?,
      messages: parsedMessages,
      resolvedAt: DateTime.tryParse((json['resolvedAt'] as String?) ?? ''),
      resolutionNote: json['resolutionNote'] as String?,
    );
  }
}

class VisitedRouteStop {
  final String id;
  final String label;
  final String area;
  final double lat;
  final double lng;
  final DateTime visitedAt;
  final String source; // 'gps' | 'search' | 'map' | 'report'

  const VisitedRouteStop({
    required this.id,
    required this.label,
    this.area = '',
    required this.lat,
    required this.lng,
    required this.visitedAt,
    this.source = 'map',
  });

  VisitedRouteStop copyWith({
    String? label,
    String? area,
    double? lat,
    double? lng,
    DateTime? visitedAt,
    String? source,
  }) {
    return VisitedRouteStop(
      id: id,
      label: label ?? this.label,
      area: area ?? this.area,
      lat: lat ?? this.lat,
      lng: lng ?? this.lng,
      visitedAt: visitedAt ?? this.visitedAt,
      source: source ?? this.source,
    );
  }

  Map<String, dynamic> toJson() => <String, dynamic>{
    'id': id,
    'label': label,
    'area': area,
    'lat': lat,
    'lng': lng,
    'visitedAt': visitedAt.toIso8601String(),
    'source': source,
  };

  factory VisitedRouteStop.fromJson(Map<String, dynamic> json) {
    return VisitedRouteStop(
      id:
          (json['id'] as String?) ??
          'stop-${DateTime.now().microsecondsSinceEpoch}',
      label: (json['label'] as String?) ?? 'Visited place',
      area: (json['area'] as String?) ?? '',
      lat: (json['lat'] as num?)?.toDouble() ?? kCampusCenterLat,
      lng: (json['lng'] as num?)?.toDouble() ?? kCampusCenterLng,
      visitedAt:
          DateTime.tryParse((json['visitedAt'] as String?) ?? '') ??
          DateTime.now(),
      source: (json['source'] as String?) ?? 'map',
    );
  }
}

class RouteFoundSuggestion {
  final ItemReport report;
  final int distanceMeters;
  final String nearestStopLabel;
  final DateTime? nearestStopTime;
  final int matchConfidence;

  const RouteFoundSuggestion({
    required this.report,
    required this.distanceMeters,
    required this.nearestStopLabel,
    this.nearestStopTime,
    required this.matchConfidence,
  });
}

class MatchScoreBreakdown {
  final int? visualScore;
  final int contextScore;
  final int combinedScore;
  final int categoryPoints;
  final int colorAttributePoints;
  final int proximityPoints;
  final int timePoints;
  final int distanceMeters;
  final int? routeDistanceMeters;
  final String? matchedRouteStopLabel;
  final double timeDeltaHours;
  final String visualReasoning;
  final String contextSummary;
  final int baselineRank;
  final int combinedRank;
  final bool pixelMatched;
  final int? colorSimScore;
  final int? shapeSimScore;
  final int? spatialSimScore;
  final int? structureSimScore;
  final List<Color> queryPalette;
  final List<Color> candidatePalette;

  const MatchScoreBreakdown({
    required this.visualScore,
    required this.contextScore,
    required this.combinedScore,
    required this.categoryPoints,
    required this.colorAttributePoints,
    required this.proximityPoints,
    required this.timePoints,
    required this.distanceMeters,
    this.routeDistanceMeters,
    this.matchedRouteStopLabel,
    required this.timeDeltaHours,
    required this.visualReasoning,
    required this.contextSummary,
    required this.baselineRank,
    required this.combinedRank,
    this.pixelMatched = false,
    this.colorSimScore,
    this.shapeSimScore,
    this.spatialSimScore,
    this.structureSimScore,
    this.queryPalette = const [],
    this.candidatePalette = const [],
  });

  bool get matchedAlongRoute =>
      routeDistanceMeters != null && routeDistanceMeters! <= 450;

  MatchScoreBreakdown withRanks({
    required int baseline,
    required int combined,
  }) {
    return MatchScoreBreakdown(
      visualScore: visualScore,
      contextScore: contextScore,
      combinedScore: combinedScore,
      categoryPoints: categoryPoints,
      colorAttributePoints: colorAttributePoints,
      proximityPoints: proximityPoints,
      timePoints: timePoints,
      distanceMeters: distanceMeters,
      routeDistanceMeters: routeDistanceMeters,
      matchedRouteStopLabel: matchedRouteStopLabel,
      timeDeltaHours: timeDeltaHours,
      visualReasoning: visualReasoning,
      contextSummary: contextSummary,
      baselineRank: baseline,
      combinedRank: combined,
      pixelMatched: pixelMatched,
      colorSimScore: colorSimScore,
      shapeSimScore: shapeSimScore,
      spatialSimScore: spatialSimScore,
      structureSimScore: structureSimScore,
      queryPalette: queryPalette,
      candidatePalette: candidatePalette,
    );
  }
}

class MatchCandidate {
  final ItemReport report;
  final MatchScoreBreakdown breakdown;

  const MatchCandidate({required this.report, required this.breakdown});
}

class AutoMatchAlert {
  final String id;
  final String lostReportId;
  final String foundReportId;
  final int score;
  final bool pixelMatched;
  final String reason;
  final DateTime createdAt;
  final bool isRead;

  const AutoMatchAlert({
    required this.id,
    required this.lostReportId,
    required this.foundReportId,
    required this.score,
    this.pixelMatched = false,
    required this.reason,
    required this.createdAt,
    this.isRead = false,
  });

  AutoMatchAlert copyWith({
    int? score,
    bool? pixelMatched,
    String? reason,
    bool? isRead,
  }) {
    return AutoMatchAlert(
      id: id,
      lostReportId: lostReportId,
      foundReportId: foundReportId,
      score: score ?? this.score,
      pixelMatched: pixelMatched ?? this.pixelMatched,
      reason: reason ?? this.reason,
      createdAt: createdAt,
      isRead: isRead ?? this.isRead,
    );
  }

  Map<String, dynamic> toJson() => <String, dynamic>{
    'id': id,
    'lostReportId': lostReportId,
    'foundReportId': foundReportId,
    'score': score,
    'pixelMatched': pixelMatched,
    'reason': reason,
    'createdAt': createdAt.toIso8601String(),
    'isRead': isRead,
  };

  factory AutoMatchAlert.fromJson(Map<String, dynamic> json) {
    return AutoMatchAlert(
      id:
          (json['id'] as String?) ??
          'alert-${DateTime.now().millisecondsSinceEpoch}',
      lostReportId: (json['lostReportId'] as String?) ?? '',
      foundReportId: (json['foundReportId'] as String?) ?? '',
      score: ((json['score'] as num?)?.round() ?? 0).clamp(0, 100),
      pixelMatched: (json['pixelMatched'] as bool?) ?? false,
      reason:
          (json['reason'] as String?) ??
          'High-confidence visual & location match',
      createdAt:
          DateTime.tryParse((json['createdAt'] as String?) ?? '') ??
          DateTime.now(),
      isRead: (json['isRead'] as bool?) ?? false,
    );
  }
}

class BenchmarkPairResult {
  final String id;
  final String lostItem;
  final String foundItem;
  final String challenge;
  final int baselineRank;
  final int combinedRank;
  final int baselineScore;
  final int combinedScore;

  const BenchmarkPairResult({
    required this.id,
    required this.lostItem,
    required this.foundItem,
    required this.challenge,
    required this.baselineRank,
    required this.combinedRank,
    required this.baselineScore,
    required this.combinedScore,
  });
}

class EvaluationSummary {
  final int totalPairs;
  final double baselineP1;
  final double baselineP3;
  final double baselineR3;
  final double baselineMrr;
  final double combinedP1;
  final double combinedP3;
  final double combinedR3;
  final double combinedMrr;
  final List<BenchmarkPairResult> pairs;

  const EvaluationSummary({
    required this.totalPairs,
    required this.baselineP1,
    required this.baselineP3,
    required this.baselineR3,
    required this.baselineMrr,
    required this.combinedP1,
    required this.combinedP3,
    required this.combinedR3,
    required this.combinedMrr,
    required this.pairs,
  });
}

class UserProfile {
  final String name;
  final String studentId;
  final String email;
  final bool isGuest;
  final bool matchAlerts;

  const UserProfile({
    required this.name,
    required this.studentId,
    required this.email,
    required this.isGuest,
    required this.matchAlerts,
  });

  UserProfile copyWith({
    String? name,
    String? studentId,
    String? email,
    bool? isGuest,
    bool? matchAlerts,
  }) {
    return UserProfile(
      name: name ?? this.name,
      studentId: studentId ?? this.studentId,
      email: email ?? this.email,
      isGuest: isGuest ?? this.isGuest,
      matchAlerts: matchAlerts ?? this.matchAlerts,
    );
  }

  Map<String, dynamic> toJson() => <String, dynamic>{
    'name': name,
    'studentId': studentId,
    'email': email,
    'isGuest': isGuest,
    'matchAlerts': matchAlerts,
  };

  factory UserProfile.fromJson(Map<String, dynamic> json) {
    return UserProfile(
      name: (json['name'] as String?) ?? 'Campus User',
      studentId: (json['studentId'] as String?) ?? 'GUEST-01',
      email: (json['email'] as String?) ?? 'guest@campus.edu',
      isGuest: (json['isGuest'] as bool?) ?? false,
      matchAlerts: (json['matchAlerts'] as bool?) ?? true,
    );
  }
}

class AccountRecord {
  final String id;
  final String name;
  final String email;
  final String studentId;
  final String saltBase64;
  final String passwordHashBase64;
  final DateTime createdAt;

  const AccountRecord({
    required this.id,
    required this.name,
    required this.email,
    required this.studentId,
    required this.saltBase64,
    required this.passwordHashBase64,
    required this.createdAt,
  });

  UserProfile toUserProfile({bool matchAlerts = true}) {
    return UserProfile(
      name: name,
      studentId: studentId,
      email: email,
      isGuest: false,
      matchAlerts: matchAlerts,
    );
  }

  Map<String, dynamic> toJson() => <String, dynamic>{
    'id': id,
    'name': name,
    'email': email,
    'studentId': studentId,
    'saltBase64': saltBase64,
    'passwordHashBase64': passwordHashBase64,
    'createdAt': createdAt.toIso8601String(),
  };

  factory AccountRecord.fromJson(Map<String, dynamic> json) {
    return AccountRecord(
      id:
          (json['id'] as String?) ??
          'acc-${DateTime.now().millisecondsSinceEpoch}',
      name: (json['name'] as String?) ?? 'Campus Member',
      email: (json['email'] as String?) ?? '',
      studentId: (json['studentId'] as String?) ?? 'RF-0001',
      saltBase64: (json['saltBase64'] as String?) ?? '',
      passwordHashBase64: (json['passwordHashBase64'] as String?) ?? '',
      createdAt:
          DateTime.tryParse((json['createdAt'] as String?) ?? '') ??
          DateTime.now(),
    );
  }
}
