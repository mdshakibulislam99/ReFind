import 'package:flutter/material.dart';
import 'package:latlong2/latlong.dart';

enum AMapStyle { standard, satellite }

class AMapPin {
  final String id;
  final LatLng point;
  final Color color;
  final String label;
  final String glyph;
  final bool selected;

  const AMapPin({
    required this.id,
    required this.point,
    required this.color,
    required this.label,
    required this.glyph,
    this.selected = false,
  });
}
