import 'dart:typed_data';
import 'package:flutter/material.dart';

enum ReportType { lost, found }

enum ReportStatus { open, reunited }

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
  final String label;

  const ItemPhoto.asset(this.assetPath, {this.label = 'Item photo'}) : bytes = null;
  const ItemPhoto.memory(this.bytes, {this.label = 'Uploaded photo'}) : assetPath = null;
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
  final List<String> routeZoneIds;
  final String reporterName;
  final String reporterId;
  final bool isMine;
  final String verificationQuestion;
  final bool verifiedByCurrentUser;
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
    this.routeZoneIds = const [],
    required this.reporterName,
    required this.reporterId,
    this.isMine = false,
    required this.verificationQuestion,
    this.verifiedByCurrentUser = false,
    this.messages = const [],
    this.resolvedAt,
    this.resolutionNote,
  });

  ItemReport copyWith({
    ReportStatus? status,
    bool? verifiedByCurrentUser,
    List<HandoverMessage>? messages,
    DateTime? resolvedAt,
    String? resolutionNote,
  }) {
    return ItemReport(
      id: id,
      caseCode: caseCode,
      type: type,
      status: status ?? this.status,
      title: title,
      category: category,
      colorName: colorName,
      colorValue: colorValue,
      brand: brand,
      description: description,
      photos: photos,
      visualTags: visualTags,
      buildingId: buildingId,
      locationNote: locationNote,
      x: x,
      y: y,
      lat: lat,
      lng: lng,
      occurredAt: occurredAt,
      createdAt: createdAt,
      routeZoneIds: routeZoneIds,
      reporterName: reporterName,
      reporterId: reporterId,
      isMine: isMine,
      verificationQuestion: verificationQuestion,
      verifiedByCurrentUser: verifiedByCurrentUser ?? this.verifiedByCurrentUser,
      messages: messages ?? this.messages,
      resolvedAt: resolvedAt ?? this.resolvedAt,
      resolutionNote: resolutionNote ?? this.resolutionNote,
    );
  }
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
  final double timeDeltaHours;
  final String visualReasoning;
  final String contextSummary;
  final int baselineRank;
  final int combinedRank;

  const MatchScoreBreakdown({
    required this.visualScore,
    required this.contextScore,
    required this.combinedScore,
    required this.categoryPoints,
    required this.colorAttributePoints,
    required this.proximityPoints,
    required this.timePoints,
    required this.distanceMeters,
    required this.timeDeltaHours,
    required this.visualReasoning,
    required this.contextSummary,
    required this.baselineRank,
    required this.combinedRank,
  });

  MatchScoreBreakdown withRanks({required int baseline, required int combined}) {
    return MatchScoreBreakdown(
      visualScore: visualScore,
      contextScore: contextScore,
      combinedScore: combinedScore,
      categoryPoints: categoryPoints,
      colorAttributePoints: colorAttributePoints,
      proximityPoints: proximityPoints,
      timePoints: timePoints,
      distanceMeters: distanceMeters,
      timeDeltaHours: timeDeltaHours,
      visualReasoning: visualReasoning,
      contextSummary: contextSummary,
      baselineRank: baseline,
      combinedRank: combined,
    );
  }
}

class MatchCandidate {
  final ItemReport report;
  final MatchScoreBreakdown breakdown;

  const MatchCandidate({required this.report, required this.breakdown});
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
}
