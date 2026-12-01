import 'dart:convert';
import 'dart:math' as math;
import 'package:http/http.dart' as http;
import 'package:latlong2/latlong.dart';
import '../data/campus_data.dart';
import 'browser_geolocation_stub.dart'
    if (dart.library.js_interop) 'browser_geolocation_web.dart';

class GeoPlaceResult {
  final String name;
  final String subtitle;
  final LatLng point;
  final String? campusZoneId;

  const GeoPlaceResult({
    required this.name,
    required this.subtitle,
    required this.point,
    this.campusZoneId,
  });
}

/// Geographic utilities for AMap (GCJ-02) coordinate alignment, live place search,
/// reverse geocoding, and browser GPS positioning.
class AmapGeoService {
  static const double _a = 6378245.0;
  static const double _ee = 0.00669342162296594323;

  static bool isInChina(double lat, double lng) {
    return lng >= 72.004 && lng <= 137.8347 && lat >= 0.8293 && lat <= 55.8271;
  }

  static double _transformLat(double x, double y) {
    var ret = -100.0 +
        2.0 * x +
        3.0 * y +
        0.2 * y * y +
        0.1 * x * y +
        0.2 * math.sqrt(x.abs());
    ret += (20.0 * math.sin(6.0 * x * math.pi) +
            20.0 * math.sin(2.0 * x * math.pi)) *
        2.0 /
        3.0;
    ret += (20.0 * math.sin(y * math.pi) +
            40.0 * math.sin(y / 3.0 * math.pi)) *
        2.0 /
        3.0;
    ret += (160.0 * math.sin(y / 12.0 * math.pi) +
            320.0 * math.sin(y * math.pi / 30.0)) *
        2.0 /
        3.0;
    return ret;
  }

  static double _transformLng(double x, double y) {
    var ret = 300.0 +
        x +
        2.0 * y +
        0.1 * x * x +
        0.1 * x * y +
        0.1 * math.sqrt(x.abs());
    ret += (20.0 * math.sin(6.0 * x * math.pi) +
            20.0 * math.sin(2.0 * x * math.pi)) *
        2.0 /
        3.0;
    ret += (20.0 * math.sin(x * math.pi) +
            40.0 * math.sin(x / 3.0 * math.pi)) *
        2.0 /
        3.0;
    ret += (150.0 * math.sin(x / 12.0 * math.pi) +
            300.0 * math.sin(x / 30.0 * math.pi)) *
        2.0 /
        3.0;
    return ret;
  }

  /// Converts standard GPS WGS-84 coordinates into China AMap GCJ-02 coordinates.
  static LatLng wgs84ToGcj02(LatLng wgs) {
    if (!isInChina(wgs.latitude, wgs.longitude)) return wgs;
    var dLat = _transformLat(wgs.longitude - 105.0, wgs.latitude - 35.0);
    var dLng = _transformLng(wgs.longitude - 105.0, wgs.latitude - 35.0);
    final radLat = wgs.latitude / 180.0 * math.pi;
    var magic = math.sin(radLat);
    magic = 1 - _ee * magic * magic;
    final sqrtMagic = math.sqrt(magic);
    dLat = (dLat * 180.0) / ((_a * (1 - _ee)) / (magic * sqrtMagic) * math.pi);
    dLng = (dLng * 180.0) / (_a / sqrtMagic * math.cos(radLat) * math.pi);
    return LatLng(wgs.latitude + dLat, wgs.longitude + dLng);
  }

  /// Converts China AMap GCJ-02 coordinates back to approximate WGS-84.
  static LatLng gcj02ToWgs84(LatLng gcj) {
    if (!isInChina(gcj.latitude, gcj.longitude)) return gcj;
    final shifted = wgs84ToGcj02(gcj);
    return LatLng(
      gcj.latitude * 2 - shifted.latitude,
      gcj.longitude * 2 - shifted.longitude,
    );
  }

  /// Requests real GPS coordinates from the browser and aligns them to GCJ-02 for AMap.
  static Future<LatLng?> getCurrentLocation() async {
    final raw = await requestBrowserGpsPosition();
    if (raw == null) return null;
    return wgs84ToGcj02(raw);
  }

  /// Searches campus zones plus real-world places across China (converted to GCJ-02).
  static Future<List<GeoPlaceResult>> searchPlaces(String query) async {
    final trimmed = query.trim();
    if (trimmed.isEmpty) return const [];
    final lower = trimmed.toLowerCase();

    final results = <GeoPlaceResult>[];

    // 1. Fast local campus landmark matches
    for (final zone in kCampusZones) {
      final haystack =
          '${zone.name} ${zone.shortName} ${zone.description}'.toLowerCase();
      if (haystack.contains(lower)) {
        results.add(
          GeoPlaceResult(
            name: zone.name,
            subtitle: zone.description,
            point: LatLng(zone.lat, zone.lng),
            campusZoneId: zone.id,
          ),
        );
      }
    }

    // 2. Live geocoding search across China (Zhejiang / Hangzhou biased, open to all of China)
    try {
      final uri = Uri.https('nominatim.openstreetmap.org', '/search', {
        'q': trimmed,
        'format': 'jsonv2',
        'limit': '6',
        'countrycodes': 'cn',
        'addressdetails': '1',
      });
      final response = await http.get(
        uri,
        headers: const {'Accept-Language': 'zh-CN,en;q=0.9'},
      ).timeout(const Duration(seconds: 6));

      if (response.statusCode == 200) {
        final decoded = jsonDecode(response.body);
        if (decoded is List) {
          for (final entry in decoded) {
            if (entry is! Map<String, dynamic>) continue;
            final lat = double.tryParse('${entry['lat']}');
            final lng = double.tryParse('${entry['lon']}');
            if (lat == null || lng == null) continue;
            final display = (entry['display_name'] ?? '').toString();
            final name = (entry['name'] ?? '').toString().trim();
            final parts = display.split(',').map((s) => s.trim()).toList();
            final title = name.isNotEmpty
                ? name
                : (parts.isNotEmpty ? parts.first : trimmed);
            final sub = parts.length > 1
                ? parts.skip(1).take(3).join(', ')
                : display;
            final gcj = wgs84ToGcj02(LatLng(lat, lng));
            results.add(
              GeoPlaceResult(
                name: title,
                subtitle: sub,
                point: gcj,
              ),
            );
          }
        }
      }
    } catch (_) {
      // Fall back gracefully to campus zone matches if network search is unreachable
    }

    return results.take(8).toList();
  }

  /// Resolves a human-readable place label for any GCJ-02 coordinate on AMap.
  static Future<String> reverseGeocode(LatLng point) async {
    // Snap to a campus zone only when actually within campus radius (~260m)
    final nearest = nearestCampusZone(point.latitude, point.longitude);
    final dist = geoDistanceMeters(
      point.latitude,
      point.longitude,
      nearest.lat,
      nearest.lng,
    );
    if (dist <= 260) {
      return nearest.name;
    }

    try {
      final wgs = gcj02ToWgs84(point);
      final uri = Uri.https('nominatim.openstreetmap.org', '/reverse', {
        'lat': wgs.latitude.toStringAsFixed(6),
        'lon': wgs.longitude.toStringAsFixed(6),
        'format': 'jsonv2',
        'zoom': '17',
      });
      final response = await http.get(
        uri,
        headers: const {'Accept-Language': 'zh-CN,en;q=0.9'},
      ).timeout(const Duration(seconds: 5));

      if (response.statusCode == 200) {
        final decoded = jsonDecode(response.body);
        if (decoded is Map<String, dynamic>) {
          final name = (decoded['name'] ?? '').toString().trim();
          final addr = decoded['address'];
          if (name.isNotEmpty) {
            if (addr is Map<String, dynamic>) {
              final road = (addr['road'] ?? addr['suburb'] ?? addr['city'] ?? '')
                  .toString()
                  .trim();
              if (road.isNotEmpty && road != name) return '$name · $road';
            }
            return name;
          }
          if (addr is Map<String, dynamic>) {
            final bits = [
              addr['amenity'],
              addr['building'],
              addr['road'],
              addr['suburb'] ?? addr['city_district'],
              addr['city'] ?? addr['town'],
            ]
                .where((v) => v != null && v.toString().trim().isNotEmpty)
                .map((v) => v.toString().trim())
                .take(2)
                .toList();
            if (bits.isNotEmpty) return bits.join(', ');
          }
          final display = (decoded['display_name'] ?? '').toString().trim();
          if (display.isNotEmpty) {
            return display.split(',').take(2).map((s) => s.trim()).join(', ');
          }
        }
      }
    } catch (_) {
      // Fall back to coordinate readout below
    }

    return '${point.latitude.toStringAsFixed(4)}, ${point.longitude.toStringAsFixed(4)}';
  }
}
