import 'package:flutter/material.dart';
import 'package:latlong2/latlong.dart';
import '../models/amap_types.dart';
import '../services/amap_geo_service.dart';

class AmapJsController {
  void moveTo(LatLng center, {double? zoom}) {}
  void zoomBy(double delta) {}
  Future<List<GeoPlaceResult>> searchPlaces(String query) async => const [];
  Future<String?> reverseGeocode(LatLng point) async => null;
  Future<LatLng?> locateMe() async => null;
}

Widget? buildOfficialAmapJsView({
  required String apiKey,
  required String securityCode,
  required LatLng initialCenter,
  required double initialZoom,
  required AMapStyle style,
  required List<AMapPin> pins,
  required List<LatLng> routePoints,
  LatLng? userLocation,
  void Function(LatLng point)? onTap,
  void Function(String pinId)? onPinTap,
  AmapJsController? controller,
}) =>
    null;
