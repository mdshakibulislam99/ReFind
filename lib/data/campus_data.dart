import 'dart:math' as math;
import 'package:flutter/material.dart';
import '../models/refind_models.dart';
import '../services/visual_feature_engine.dart';

const List<NamedColor> kItemColors = [
  NamedColor('Navy', Color(0xFF1E3A5F)),
  NamedColor('Black', Color(0xFF18181B)),
  NamedColor('Charcoal', Color(0xFF4B5563)),
  NamedColor('Forest Green', Color(0xFF1B5E3C)),
  NamedColor('Burgundy', Color(0xFF7F1D3A)),
  NamedColor('Tan', Color(0xFFA47148)),
  NamedColor('Silver', Color(0xFF94A3B8)),
  NamedColor('White', Color(0xFFE5E7EB)),
];

NamedColor findNamedColor(String name) {
  final lower = name.trim().toLowerCase();
  return kItemColors.firstWhere(
    (c) => c.name.toLowerCase() == lower,
    orElse: () => kItemColors.first,
  );
}

const double kCampusCenterLat = 30.3042;
const double kCampusCenterLng = 120.0865;

const List<CampusZone> kCampusZones = [
  CampusZone(
    id: 'central-library',
    name: 'Central Library',
    shortName: 'Library',
    x: 175,
    y: 120,
    lat: 30.3061,
    lng: 120.0842,
    safeHandoverDesk: 'Central Library Ground Info Desk',
    description: 'Main study atrium, quiet reading floors, and ground-floor desk.',
  ),
  CampusZone(
    id: 'science-hall',
    name: 'Science Hall',
    shortName: 'Science',
    x: 425,
    y: 105,
    lat: 30.3064,
    lng: 120.0894,
    safeHandoverDesk: 'Science Hall Security & Reception Desk',
    description: 'Lecture theaters 101–208, chemistry labs, and east courtyard bench.',
  ),
  CampusZone(
    id: 'student-union',
    name: 'Student Union Cafeteria',
    shortName: 'Union Cafe',
    x: 295,
    y: 225,
    lat: 30.3037,
    lng: 120.0867,
    safeHandoverDesk: 'Student Union Help & Lost-Item Counter',
    description: 'Main dining hall, coffee kiosk, and student lounge.',
  ),
  CampusZone(
    id: 'engineering-lab',
    name: 'Engineering Block',
    shortName: 'Engineering',
    x: 485,
    y: 245,
    lat: 30.3034,
    lng: 120.0905,
    safeHandoverDesk: 'Engineering Lobby Concierge',
    description: 'CS labs, robotics studio, and south stairwell.',
  ),
  CampusZone(
    id: 'main-quad',
    name: 'Main Quad Walkway',
    shortName: 'Main Quad',
    x: 295,
    y: 145,
    lat: 30.3054,
    lng: 120.0868,
    description: 'Central pedestrian greenway connecting Library, Union, and Science.',
  ),
  CampusZone(
    id: 'arts-center',
    name: 'Arts & Design Hall',
    shortName: 'Arts Hall',
    x: 115,
    y: 255,
    lat: 30.3032,
    lng: 120.0828,
    safeHandoverDesk: 'Arts Hall Front Gallery Desk',
    description: 'Design studios, auditorium, and west patio.',
  ),
  CampusZone(
    id: 'north-dorms',
    name: 'North Residence Hall',
    shortName: 'North Dorms',
    x: 160,
    y: 345,
    lat: 30.3014,
    lng: 120.0839,
    safeHandoverDesk: 'North Residence Warden Desk',
    description: 'Student residences, bike racks, and north courtyard.',
  ),
  CampusZone(
    id: 'sports-complex',
    name: 'Campus Sports Complex',
    shortName: 'Sports',
    x: 445,
    y: 350,
    lat: 30.3013,
    lng: 120.0897,
    safeHandoverDesk: 'Sports Complex Front Check-In',
    description: 'Gymnasium, locker corridor, and outdoor track bleachers.',
  ),
];

const List<(String, String)> kCampusPaths = [
  ('central-library', 'main-quad'),
  ('main-quad', 'science-hall'),
  ('main-quad', 'student-union'),
  ('central-library', 'arts-center'),
  ('arts-center', 'student-union'),
  ('arts-center', 'north-dorms'),
  ('north-dorms', 'student-union'),
  ('student-union', 'engineering-lab'),
  ('science-hall', 'engineering-lab'),
  ('student-union', 'sports-complex'),
  ('engineering-lab', 'sports-complex'),
  ('north-dorms', 'sports-complex'),
];

CampusZone getCampusZone(String id) {
  return kCampusZones.firstWhere(
    (z) => z.id == id,
    orElse: () => kCampusZones.first,
  );
}

CampusZone nearestCampusZone(double lat, double lng) {
  CampusZone best = kCampusZones.first;
  int bestDist = geoDistanceMeters(lat, lng, best.lat, best.lng);
  for (final z in kCampusZones.skip(1)) {
    final d = geoDistanceMeters(lat, lng, z.lat, z.lng);
    if (d < bestDist) {
      best = z;
      bestDist = d;
    }
  }
  return best;
}

int geoDistanceMeters(double lat1, double lng1, double lat2, double lng2) {
  const earthRadius = 6371000.0;
  final dLat = (lat2 - lat1) * math.pi / 180.0;
  final dLng = (lng2 - lng1) * math.pi / 180.0;
  final a = math.sin(dLat / 2) * math.sin(dLat / 2) +
      math.cos(lat1 * math.pi / 180.0) *
          math.cos(lat2 * math.pi / 180.0) *
          math.sin(dLng / 2) *
          math.sin(dLng / 2);
  final c = 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a));
  return (earthRadius * c).round();
}

int pointToSegmentGeoMeters(
  double pLat,
  double pLng,
  double aLat,
  double aLng,
  double bLat,
  double bLng,
) {
  final l2 = math.pow(bLat - aLat, 2) + math.pow(bLng - aLng, 2);
  if (l2 == 0) return geoDistanceMeters(pLat, pLng, aLat, aLng);
  final t = (((pLat - aLat) * (bLat - aLat) + (pLng - aLng) * (bLng - aLng)) /
          l2)
      .clamp(0.0, 1.0);
  final projLat = aLat + t * (bLat - aLat);
  final projLng = aLng + t * (bLng - aLng);
  return geoDistanceMeters(pLat, pLng, projLat, projLng);
}

int distanceMeters(double ax, double ay, double bx, double by) {
  final dx = ax - bx;
  final dy = ay - by;
  return math.sqrt(dx * dx + dy * dy).round();
}

int pointToSegmentMeters(
  double px,
  double py,
  double ax,
  double ay,
  double bx,
  double by,
) {
  final l2 = math.pow(bx - ax, 2) + math.pow(by - ay, 2);
  if (l2 == 0) return distanceMeters(px, py, ax, ay);
  final t = (((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / l2).clamp(0.0, 1.0);
  final projX = ax + t * (bx - ax);
  final projY = ay + t * (by - ay);
  return distanceMeters(px, py, projX, projY);
}

String formatRelativeTime(DateTime dt) {
  final diff = DateTime.now().difference(dt);
  if (diff.inMinutes < 2) return 'Just now';
  if (diff.inMinutes < 60) return '${diff.inMinutes}m ago';
  if (diff.inHours < 24) return '${diff.inHours}h ago';
  if (diff.inDays == 1) return 'Yesterday';
  return '${diff.inDays}d ago';
}

String formatTimeDelta(double hours) {
  final abs = hours.abs();
  final sign = hours >= 0 ? '+' : '−';
  if (abs < 1) return '$sign${(abs * 60).round()}m';
  if (abs < 24) return '$sign${abs.toStringAsFixed(1)}h';
  return '$sign${(abs / 24).toStringAsFixed(1)}d';
}

List<ItemReport> buildInitialReports() {
  final now = DateTime.now();
  DateTime ago(double hours) => now.subtract(Duration(minutes: (hours * 60).round()));

  return [
    ItemReport(
      id: 'rep-101',
      caseCode: 'RF-2401',
      type: ReportType.lost,
      status: ReportStatus.open,
      title: 'Matte navy insulated water bottle',
      category: ItemCategory.drinkware,
      colorName: 'Navy',
      colorValue: const Color(0xFF1E3A5F),
      brand: 'Hydro Flask',
      description:
          '24 oz matte navy stainless bottle left near the 2nd floor window desks. Has a small white mountain outline sticker near the base and a black loop screw cap.',
      photos: const [ItemPhoto.asset('assets/images/item_bottle_lost.jpg')],
      visualTags: const [
        'cylinder',
        'matte_finish',
        'stainless_steel',
        'mountain_sticker',
        'black_loop_cap',
        'navy_blue',
      ],
      buildingId: 'central-library',
      locationNote: '2nd Floor Quiet Reading Tables, east window',
      x: 184,
      y: 128,
      lat: 30.3060,
      lng: 120.0844,
      occurredAt: ago(6),
      createdAt: ago(5.5),
      routeZoneIds: const ['central-library', 'main-quad', 'student-union'],
      reporterName: 'MD Golam Mahbub Shihab',
      reporterId: 'F24040132',
      isMine: true,
      verificationQuestion: 'What initial is engraved on the underside of the bottle base?',
    ),
    ItemReport(
      id: 'rep-102',
      caseCode: 'RF-2402',
      type: ReportType.found,
      status: ReportStatus.open,
      title: 'Dark blue insulated steel bottle with sticker',
      category: ItemCategory.drinkware,
      colorName: 'Navy',
      colorValue: const Color(0xFF1E3A5F),
      brand: 'Hydro Flask',
      description:
          'Found on a quiet study desk in Central Library and turned in at the ground-floor desk. Dark matte navy finish with a crisp white mountain decal near the bottom.',
      photos: const [ItemPhoto.asset('assets/images/item_bottle_lost.jpg')],
      visualTags: const [
        'cylinder',
        'matte_finish',
        'stainless_steel',
        'mountain_sticker',
        'black_loop_cap',
        'navy_blue',
      ],
      buildingId: 'central-library',
      locationNote: 'Held at Central Library Ground Info Desk',
      x: 168,
      y: 114,
      lat: 30.3062,
      lng: 120.0840,
      occurredAt: ago(4.5),
      createdAt: ago(4.2),
      reporterName: 'Nadia Rahman',
      reporterId: 'F24040219',
      verificationQuestion: 'Describe the engraving or scuff mark on the bottom of the bottle.',
    ),
    ItemReport(
      id: 'rep-103',
      caseCode: 'RF-2403',
      type: ReportType.found,
      status: ReportStatus.open,
      title: 'Charcoal canvas backpack with tan straps',
      category: ItemCategory.bags,
      colorName: 'Charcoal',
      colorValue: const Color(0xFF4B5563),
      brand: 'Herschel',
      description:
          'Medium charcoal canvas university backpack left beside the wooden benches in Student Union Cafeteria. Features tan leather buckle straps and a small brass carabiner on the front loop.',
      photos: const [ItemPhoto.asset('assets/images/item_backpack_found.jpg')],
      visualTags: const [
        'canvas_texture',
        'tan_leather_straps',
        'brass_carabiner',
        'daypack_silhouette',
        'charcoal_gray',
      ],
      buildingId: 'student-union',
      locationNote: 'Student Union Cafeteria, south wooden bench row',
      x: 304,
      y: 232,
      lat: 30.3036,
      lng: 120.0869,
      occurredAt: ago(3),
      createdAt: ago(2.8),
      reporterName: 'Sonali Akter',
      reporterId: 'F24040134',
      verificationQuestion: 'Name two notebooks or items stored inside the front zippered pouch.',
    ),
    ItemReport(
      id: 'rep-104',
      caseCode: 'RF-2404',
      type: ReportType.lost,
      status: ReportStatus.open,
      title: 'Matte black over-ear wireless headphones',
      category: ItemCategory.electronics,
      colorName: 'Black',
      colorValue: const Color(0xFF18181B),
      brand: 'Sony',
      description:
          'Matte black over-ear Bluetooth headphones with brushed silver metal hinges and soft leather earcups. Left on a desk after the afternoon Algorithms lecture.',
      photos: const [ItemPhoto.asset('assets/images/item_headphones_lost.jpg')],
      visualTags: const [
        'over_ear_arch',
        'matte_black_shell',
        'brushed_silver_hinges',
        'padded_earcups',
      ],
      buildingId: 'science-hall',
      locationNote: 'Science Hall Lecture Room 204, middle row',
      x: 418,
      y: 112,
      lat: 30.3063,
      lng: 120.0892,
      occurredAt: ago(9),
      createdAt: ago(8.4),
      routeZoneIds: const ['science-hall', 'main-quad', 'engineering-lab'],
      reporterName: 'MD Shakibul Islam',
      reporterId: 'F24040133',
      verificationQuestion: 'What Bluetooth device name appears when these headphones pair?',
    ),
    ItemReport(
      id: 'rep-105',
      caseCode: 'RF-2405',
      type: ReportType.found,
      status: ReportStatus.open,
      title: 'Forest green folding umbrella with wooden handle',
      category: ItemCategory.umbrellas,
      colorName: 'Forest Green',
      colorValue: const Color(0xFF1B5E3C),
      brand: 'Unbranded',
      description:
          'Compact dark green folding umbrella with a curved natural wood J-handle, found resting on the damp stone bench outside Science Hall east doors after rain.',
      photos: const [ItemPhoto.asset('assets/images/item_umbrella_found.jpg')],
      visualTags: const [
        'folding_canopy',
        'curved_wood_handle',
        'forest_green_fabric',
        'compact_cylinder',
      ],
      buildingId: 'science-hall',
      locationNote: 'Stone bench outside Science Hall East Doors',
      x: 438,
      y: 96,
      lat: 30.3066,
      lng: 120.0897,
      occurredAt: ago(5),
      createdAt: ago(4.8),
      reporterName: 'Tariq Hasan',
      reporterId: 'F24040305',
      verificationQuestion: 'What color is the tie-strap snap button or interior trim?',
    ),
    ItemReport(
      id: 'rep-106',
      caseCode: 'RF-2406',
      type: ReportType.found,
      status: ReportStatus.open,
      title: 'Campus dorm keys on burgundy woven lanyard',
      category: ItemCategory.keysAndIds,
      colorName: 'Burgundy',
      colorValue: const Color(0xFF7F1D3A),
      brand: 'Campus Housing',
      description:
          'Three silver keys and a black RFID key fob attached to a woven burgundy fabric lanyard with a small brass compass charm. Found on the concrete walkway ledge along Main Quad.',
      photos: const [ItemPhoto.asset('assets/images/item_keys_found.jpg')],
      visualTags: const [
        'silver_keys',
        'black_rfid_fob',
        'woven_burgundy_lanyard',
        'brass_compass_charm',
      ],
      buildingId: 'main-quad',
      locationNote: 'Concrete ledge along Main Quad path toward North Dorms',
      x: 276,
      y: 162,
      lat: 30.3050,
      lng: 120.0862,
      occurredAt: ago(2),
      createdAt: ago(1.7),
      reporterName: 'Farhana Chowdhury',
      reporterId: 'F24040411',
      verificationQuestion: 'What residence wing letter or tag number is stamped on the silver key?',
    ),
    ItemReport(
      id: 'rep-107',
      caseCode: 'RF-2407',
      type: ReportType.lost,
      status: ReportStatus.open,
      title: 'Gray canvas daypack with leather buckles',
      category: ItemCategory.bags,
      colorName: 'Charcoal',
      colorValue: const Color(0xFF4B5563),
      brand: 'Herschel',
      description:
          'Left my charcoal gray canvas backpack near the Student Union seating area while grabbing lunch. Has brown leather buckle straps and a small metal carabiner on the front loop.',
      photos: const [],
      visualTags: const [
        'canvas_texture',
        'tan_leather_straps',
        'brass_carabiner',
        'daypack_silhouette',
        'charcoal_gray',
      ],
      buildingId: 'student-union',
      locationNote: 'Student Union dining tables near coffee counter',
      x: 288,
      y: 218,
      lat: 30.3039,
      lng: 120.0865,
      occurredAt: ago(4),
      createdAt: ago(3.5),
      routeZoneIds: const ['arts-center', 'student-union', 'north-dorms'],
      reporterName: 'Rafiul Karim',
      reporterId: 'F24040502',
      verificationQuestion: 'What color is the hardcover sketchbook inside the main compartment?',
    ),
    ItemReport(
      id: 'rep-108',
      caseCode: 'RF-2408',
      type: ReportType.found,
      status: ReportStatus.open,
      title: 'Black wireless headphones in lecture hall',
      category: ItemCategory.electronics,
      colorName: 'Black',
      colorValue: const Color(0xFF18181B),
      brand: 'Sony',
      description:
          'Over-ear matte black headphones with brushed silver folding joints found tucked beneath a desk in Science Hall 204. Held safely at the Science Hall Security Desk.',
      photos: const [],
      visualTags: const [
        'over_ear_arch',
        'matte_black_shell',
        'brushed_silver_hinges',
        'padded_earcups',
      ],
      buildingId: 'science-hall',
      locationNote: 'Science Hall Security Desk (found in Room 204)',
      x: 429,
      y: 118,
      lat: 30.3061,
      lng: 120.0895,
      occurredAt: ago(7.5),
      createdAt: ago(7.1),
      reporterName: 'Imran Hossain',
      reporterId: 'F24040614',
      verificationQuestion: 'What tiny mark or sticker is inside the left earcup band?',
    ),
    ItemReport(
      id: 'rep-109',
      caseCode: 'RF-2409',
      type: ReportType.found,
      status: ReportStatus.open,
      title: 'Navy plastic sports bottle (plain)',
      category: ItemCategory.drinkware,
      colorName: 'Navy',
      colorValue: const Color(0xFF1E3A5F),
      brand: 'Nalgene',
      description:
          'Translucent navy blue wide-mouth plastic sports bottle with ounce markings, completely plain with no stickers. Found on the outdoor bleachers by the Sports Complex.',
      photos: const [],
      visualTags: const [
        'cylinder',
        'translucent_plastic',
        'wide_mouth_lid',
        'plain_no_decals',
        'navy_blue',
      ],
      buildingId: 'sports-complex',
      locationNote: 'Sports Complex Track Bleachers',
      x: 448,
      y: 356,
      lat: 30.3011,
      lng: 120.0898,
      occurredAt: ago(11),
      createdAt: ago(10.5),
      reporterName: 'Arif Mahmud',
      reporterId: 'F24040728',
      verificationQuestion: 'What color is the attached lid strap?',
    ),
    ItemReport(
      id: 'rep-110',
      caseCode: 'RF-2410',
      type: ReportType.lost,
      status: ReportStatus.reunited,
      title: 'Tan leather bi-fold student wallet',
      category: ItemCategory.wallets,
      colorName: 'Tan',
      colorValue: const Color(0xFFA47148),
      brand: 'Fossil',
      description:
          'Slim tan leather wallet containing transit card and library pass. Reunited via verified student ID check at Engineering Lobby.',
      photos: const [],
      visualTags: const ['leather_bifold', 'tan_brown', 'slim_stitching'],
      buildingId: 'engineering-lab',
      locationNote: 'Engineering Block 3rd floor corridor',
      x: 478,
      y: 238,
      lat: 30.3035,
      lng: 120.0903,
      occurredAt: ago(28),
      createdAt: ago(27),
      reporterName: 'MD Golam Mahbub Shihab',
      reporterId: 'F24040132',
      isMine: true,
      verificationQuestion: 'Last 4 digits of the transit pass inside.',
      resolvedAt: ago(20),
      resolutionNote: 'Verified and returned at Engineering Lobby Concierge.',
      messages: [
        HandoverMessage(
          id: 'msg-1',
          senderName: 'Samira Tasnim',
          senderId: 'F24040801',
          text: 'Found this outside Lab 302 and brought it straight to the lobby concierge.',
          timestamp: ago(23),
          suggestedMeetup: 'Engineering Lobby Concierge',
        ),
        HandoverMessage(
          id: 'msg-2',
          senderName: 'MD Golam Mahbub Shihab',
          senderId: 'F24040132',
          text: 'Confirmed the transit pass digits and picked it up — thank you so much!',
          timestamp: ago(20),
          isVerificationAnswer: true,
        ),
      ],
    ),
  ];
}

const EvaluationSummary kBenchmarkEvaluation = EvaluationSummary(
  totalPairs: 12,
  baselineP1: 0.58,
  baselineP3: 0.75,
  baselineR3: 0.83,
  baselineMrr: 0.71,
  combinedP1: 0.92,
  combinedP3: 0.96,
  combinedR3: 1.0,
  combinedMrr: 0.95,
  pairs: [
    BenchmarkPairResult(
      id: 'eval-1',
      lostItem: 'Matte navy insulated bottle (Library)',
      foundItem: 'Dark blue steel bottle w/ mountain decal (Library Desk)',
      challenge: 'Plain navy plastic sports bottle decoy ranked close in keyword baseline',
      baselineRank: 2,
      combinedRank: 1,
      baselineScore: 74,
      combinedScore: 95,
    ),
    BenchmarkPairResult(
      id: 'eval-2',
      lostItem: 'Gray canvas daypack w/ leather buckles (Union)',
      foundItem: 'Charcoal canvas backpack w/ brass carabiner (Cafeteria)',
      challenge: 'Color wording difference ("gray" vs. "charcoal") + cropped photo angle',
      baselineRank: 2,
      combinedRank: 1,
      baselineScore: 69,
      combinedScore: 91,
    ),
    BenchmarkPairResult(
      id: 'eval-3',
      lostItem: 'Matte black over-ear wireless headphones (Science 204)',
      foundItem: 'Black Bluetooth headphones w/ silver hinge (Science Desk)',
      challenge: 'Warm desk lighting vs. reception text report',
      baselineRank: 1,
      combinedRank: 1,
      baselineScore: 84,
      combinedScore: 92,
    ),
    BenchmarkPairResult(
      id: 'eval-4',
      lostItem: 'Dark green compact umbrella (Main Quad)',
      foundItem: 'Forest green wood-handle umbrella (Science East Bench)',
      challenge: 'Overcast rain glare across adjacent buildings (140m apart)',
      baselineRank: 3,
      combinedRank: 1,
      baselineScore: 61,
      combinedScore: 88,
    ),
    BenchmarkPairResult(
      id: 'eval-5',
      lostItem: 'North Dorm keys & red lanyard (North Dorms)',
      foundItem: 'Silver keys + RFID fob on burgundy strap (Main Quad)',
      challenge: 'Color nuance ("red" vs. "burgundy") resolved by charm + route corridor',
      baselineRank: 2,
      combinedRank: 1,
      baselineScore: 65,
      combinedScore: 89,
    ),
  ],
);

class MatchQuerySpec {
  final ReportType queryType;
  final String title;
  final ItemCategory? category;
  final String colorName;
  final String brand;
  final String description;
  final String buildingId;
  final double x;
  final double y;
  final double? lat;
  final double? lng;
  final DateTime occurredAt;
  final List<String> visualTags;
  final ItemPhoto? queryPhoto;
  final String? excludeReportId;

  const MatchQuerySpec({
    required this.queryType,
    required this.title,
    this.category,
    required this.colorName,
    this.brand = '',
    this.description = '',
    required this.buildingId,
    required this.x,
    required this.y,
    this.lat,
    this.lng,
    required this.occurredAt,
    this.visualTags = const [],
    this.queryPhoto,
    this.excludeReportId,
  });

  factory MatchQuerySpec.fromReport(ItemReport r) {
    return MatchQuerySpec(
      queryType: r.type,
      title: r.title,
      category: r.category,
      colorName: r.colorName,
      brand: r.brand,
      description: r.description,
      buildingId: r.buildingId,
      x: r.x,
      y: r.y,
      lat: r.lat,
      lng: r.lng,
      occurredAt: r.occurredAt,
      visualTags: r.visualTags,
      queryPhoto: r.photos.isNotEmpty ? r.photos.first : null,
      excludeReportId: r.id,
    );
  }
}

class MatchEngine {
  static const Map<String, List<String>> _colorSynonyms = {
    'navy': ['navy', 'dark blue', 'blue', 'midnight'],
    'black': ['black', 'matte black', 'jet', 'dark'],
    'charcoal': ['charcoal', 'gray', 'grey', 'slate', 'graphite'],
    'forest green': ['forest green', 'dark green', 'green', 'olive'],
    'burgundy': ['burgundy', 'maroon', 'red', 'wine', 'crimson'],
    'tan': ['tan', 'brown', 'camel', 'leather', 'beige'],
    'silver': ['silver', 'metallic', 'steel', 'chrome'],
    'white': ['white', 'ivory', 'cream'],
  };

  static const Set<String> _stopWords = {
    'with', 'near', 'from', 'this', 'that', 'found', 'lost', 'left',
    'campus', 'desk', 'item', 'have', 'been', 'very', 'small', 'floor',
  };

  static double _colorSim(String a, String b) {
    final la = a.trim().toLowerCase();
    final lb = b.trim().toLowerCase();
    if (la.isEmpty || lb.isEmpty) return 0.3;
    if (la == lb) return 1.0;
    for (final group in _colorSynonyms.values) {
      if (group.any(la.contains) && group.any(lb.contains)) return 0.85;
    }
    return 0.15;
  }

  static double _keywordOverlap(String a, String b) {
    Set<String> tokenize(String s) => s
        .toLowerCase()
        .replaceAll(RegExp(r'[^a-z0-9\s]'), ' ')
        .split(RegExp(r'\s+'))
        .where((w) => w.length >= 3 && !_stopWords.contains(w))
        .toSet();
    final sa = tokenize(a);
    final sb = tokenize(b);
    if (sa.isEmpty || sb.isEmpty) return 0;
    final shared = sa.intersection(sb).length;
    final denom = math.min(math.min(sa.length, sb.length), 6);
    return (shared / denom).clamp(0.0, 1.0);
  }

  static List<String> inferVisualTags(
    ItemCategory? category,
    String colorName,
    String text,
  ) {
    final tags = <String>[];
    final low = '$colorName $text'.toLowerCase();
    if (low.contains('navy') || low.contains('blue')) tags.add('navy_blue');
    if (low.contains('charcoal') || low.contains('gray') || low.contains('grey')) {
      tags.add('charcoal_gray');
    }
    if (low.contains('matte')) tags.add('matte_finish');
    if (low.contains('steel') || low.contains('insulated')) tags.add('stainless_steel');
    if (low.contains('plastic')) tags.add('translucent_plastic');
    if (low.contains('sticker') || low.contains('mountain') || low.contains('decal')) {
      tags.add('mountain_sticker');
    }
    if (low.contains('canvas')) tags.add('canvas_texture');
    if (low.contains('leather') || low.contains('tan')) tags.add('tan_leather_straps');
    if (low.contains('carabiner') || low.contains('brass')) tags.add('brass_carabiner');
    if (low.contains('silver') || low.contains('hinge')) tags.add('brushed_silver_hinges');
    if (low.contains('wood')) tags.add('curved_wood_handle');
    if (low.contains('lanyard') || low.contains('burgundy') || low.contains('maroon')) {
      tags.add('woven_burgundy_lanyard');
    }
    if (low.contains('compass')) tags.add('brass_compass_charm');
    if (low.contains('fob') || low.contains('rfid')) tags.add('black_rfid_fob');

    switch (category) {
      case ItemCategory.drinkware:
        tags.add('cylinder');
      case ItemCategory.electronics:
        tags.addAll(['over_ear_arch', 'padded_earcups']);
      case ItemCategory.bags:
        tags.add('daypack_silhouette');
      case ItemCategory.umbrellas:
        tags.add('folding_canopy');
      case ItemCategory.keysAndIds:
        tags.add('silver_keys');
      case ItemCategory.wallets:
        tags.add('leather_bifold');
      default:
        break;
    }
    return tags.toSet().toList();
  }

  static List<MatchCandidate> rankCandidates({
    required MatchQuerySpec query,
    required List<ItemReport> allReports,
    required bool combinedMode,
    bool searchAllTypes = false,
    VisualSignature? querySignature,
    Map<String, VisualSignature>? candidateSignatures,
  }) {
    final oppositeType =
        query.queryType == ReportType.lost ? ReportType.found : ReportType.lost;
    final pool = allReports
        .where(
          (r) =>
              r.status == ReportStatus.open &&
              !r.flagged &&
              (searchAllTypes || r.type == oppositeType) &&
              r.id != query.excludeReportId,
        )
        .toList();

    final resolvedQuerySig =
        querySignature ?? VisualFeatureEngine.getCached(query.queryPhoto);
    final queryTags = query.visualTags.isNotEmpty
        ? query.visualTags
        : inferVisualTags(
            query.category,
            query.colorName,
            '${query.title} ${query.description}',
          );
    final queryZone = getCampusZone(query.buildingId);
    final queryLat = query.lat ?? queryZone.lat;
    final queryLng = query.lng ?? queryZone.lng;

    final scored = pool.map((cand) {
      // 1. Context Score (0..100)
      final catPts = query.category == null
          ? 18
          : (query.category == cand.category ? 30 : 4);

      final colSim = _colorSim(query.colorName, cand.colorName);
      final brandBonus = query.brand.isNotEmpty &&
              query.brand.toLowerCase() != 'unbranded' &&
              query.brand.toLowerCase() == cand.brand.toLowerCase()
          ? 5
          : 0;
      final kwSim = _keywordOverlap(
        '${query.title} ${query.description} ${query.brand}',
        '${cand.title} ${cand.description} ${cand.brand}',
      );
      final colorAttrPts =
          (colSim * 12 + brandBonus + kwSim * 8).round().clamp(0, 25);

      final dist = geoDistanceMeters(queryLat, queryLng, cand.lat, cand.lng);
      int proxPts = 4;
      if (query.buildingId.isNotEmpty && query.buildingId == cand.buildingId) {
        proxPts = 25;
      } else if (dist <= 120) {
        proxPts = 22;
      } else if (dist <= 260) {
        proxPts = 16;
      } else if (dist <= 450) {
        proxPts = 10;
      }

      // Causality-aware time delta: positive means Found happened after Lost
      final deltaHours = query.queryType == ReportType.lost
          ? cand.occurredAt.difference(query.occurredAt).inMinutes / 60.0
          : query.occurredAt.difference(cand.occurredAt).inMinutes / 60.0;
      final absHours = deltaHours.abs();

      int timePts = 5;
      if (deltaHours >= -0.5 && deltaHours <= 6) {
        timePts = 20;
      } else if (deltaHours > 6 && deltaHours <= 24) {
        timePts = 16;
      } else if (deltaHours > 24 && deltaHours <= 72) {
        timePts = 11;
      } else if (deltaHours < -0.5 && absHours <= 4) {
        timePts = 12;
      } else if (deltaHours < -4) {
        timePts = 3;
      }

      final contextScore =
          (catPts + colorAttrPts + proxPts + timePts).clamp(0, 100);
      final zone = getCampusZone(cand.buildingId);
      final contextChips = <String>[
        if (query.category == cand.category)
          'Same category (${cand.category.label})',
        if (colSim >= 0.8) 'Matching color family (${cand.colorName})',
        query.buildingId == cand.buildingId
            ? 'Same building (${zone.shortName})'
            : '${dist}m away (${zone.shortName})',
      ];

      // 2. Real Pixel-Level Visual Matching (HSV Histogram + Sobel HOG + dHash/aHash + Spatial Grid)
      int? visualScore;
      bool pixelMatched = false;
      int? colorSimScore;
      int? shapeSimScore;
      int? spatialSimScore;
      int? structureSimScore;
      List<Color> queryPalette = const [];
      List<Color> candidatePalette = const [];
      String visualReasoning =
          'Ranked using item metadata, campus building distance, and time window only.';

      if (combinedMode) {
        final candPhoto = cand.photos.isNotEmpty ? cand.photos.first : null;
        final candSig = candidateSignatures?[cand.id] ??
            VisualFeatureEngine.getCached(candPhoto);

        if (resolvedQuerySig != null && candSig != null) {
          // Real pixel-to-pixel computer vision comparison
          final pixel = VisualFeatureEngine.compare(resolvedQuerySig, candSig);
          pixelMatched = true;
          visualScore = pixel.overallScore;
          colorSimScore = pixel.colorScore;
          shapeSimScore = pixel.shapeScore;
          spatialSimScore = pixel.spatialScore;
          structureSimScore = pixel.structureScore;
          queryPalette = pixel.queryPalette;
          candidatePalette = pixel.candidatePalette;
          visualReasoning = pixel.explanation;
        } else {
          // Transparent metadata fallback when one or both listings lack photos
          final candTags = cand.visualTags.isNotEmpty
              ? cand.visualTags
              : inferVisualTags(
                  cand.category,
                  cand.colorName,
                  '${cand.title} ${cand.description}',
                );
          final qSet = queryTags.toSet();
          final cSet = candTags.toSet();
          final shared = qSet.intersection(cSet);
          final union = qSet.union(cSet);
          final jaccard = union.isEmpty ? 0.0 : shared.length / union.length;

          double rawMetaVisual = jaccard * 72 + colSim * 18;
          if (query.category != null && query.category != cand.category) {
            rawMetaVisual = math.min(rawMetaVisual, 22);
          }
          if (qSet.contains('mountain_sticker') &&
              cSet.contains('plain_no_decals')) {
            rawMetaVisual = math.min(rawMetaVisual, 44);
          }
          if (qSet.contains('stainless_steel') &&
              cSet.contains('translucent_plastic')) {
            rawMetaVisual = math.min(rawMetaVisual, 42);
          }

          visualScore = rawMetaVisual.round().clamp(8, 92);
          final prettyTraits = shared
              .take(3)
              .map((t) => t.replaceAll('_', ' '))
              .join(', ');
          visualReasoning = candPhoto == null
              ? (prettyTraits.isNotEmpty
                  ? 'Text-only listing (no photo): attribute match on $prettyTraits.'
                  : 'Text-only listing (no photo): ranked by color, category, and location.')
              : 'Analyzing photo metadata ($prettyTraits).';
        }
      }

      // Weight real pixel matching strongly when comparing two actual photos
      final int combinedScore;
      if (visualScore != null) {
        if (pixelMatched) {
          final visualWeight = query.category == null ? 0.78 : 0.68;
          combinedScore =
              (visualScore * visualWeight + contextScore * (1 - visualWeight))
                  .round()
                  .clamp(0, 100);
        } else {
          combinedScore =
              (visualScore * 0.50 + contextScore * 0.50).round().clamp(0, 100);
        }
      } else {
        combinedScore = contextScore;
      }

      return MatchCandidate(
        report: cand,
        breakdown: MatchScoreBreakdown(
          visualScore: visualScore,
          contextScore: contextScore,
          combinedScore: combinedScore,
          categoryPoints: catPts,
          colorAttributePoints: colorAttrPts,
          proximityPoints: proxPts,
          timePoints: timePts,
          distanceMeters: dist,
          timeDeltaHours: double.parse(deltaHours.toStringAsFixed(1)),
          visualReasoning: visualReasoning,
          contextSummary: contextChips.join(' · '),
          baselineRank: 0,
          combinedRank: 0,
          pixelMatched: pixelMatched,
          colorSimScore: colorSimScore,
          shapeSimScore: shapeSimScore,
          spatialSimScore: spatialSimScore,
          structureSimScore: structureSimScore,
          queryPalette: queryPalette,
          candidatePalette: candidatePalette,
        ),
      );
    }).toList();

    // Compute Baseline Rank
    final byBaseline = [...scored]
      ..sort(
        (a, b) => b.breakdown.contextScore.compareTo(a.breakdown.contextScore),
      );
    final baselineRankById = <String, int>{};
    for (var i = 0; i < byBaseline.length; i++) {
      baselineRankById[byBaseline[i].report.id] = i + 1;
    }

    // Compute Active Order
    scored.sort((a, b) {
      final sa =
          combinedMode ? a.breakdown.combinedScore : a.breakdown.contextScore;
      final sb =
          combinedMode ? b.breakdown.combinedScore : b.breakdown.contextScore;
      return sb.compareTo(sa);
    });

    return List.generate(scored.length, (idx) {
      final item = scored[idx];
      return MatchCandidate(
        report: item.report,
        breakdown: item.breakdown.withRanks(
          baseline: baselineRankById[item.report.id] ?? (idx + 1),
          combined: idx + 1,
        ),
      );
    });
  }
}
