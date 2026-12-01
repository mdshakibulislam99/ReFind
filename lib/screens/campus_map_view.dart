import 'dart:async';
import 'package:flutter/material.dart';
import 'package:latlong2/latlong.dart';
import '../data/campus_data.dart';
import '../models/refind_models.dart';
import '../services/amap_geo_service.dart';
import '../state/refind_store.dart';
import '../theme/refind_theme.dart';
import '../widgets/amap_canvas.dart';
import '../widgets/item_media.dart';

enum _MapPinFilter { all, lost, found, nearRoute }

class _RouteStop {
  final LatLng point;
  final String label;

  const _RouteStop({required this.point, required this.label});
}

class CampusMapView extends StatefulWidget {
  final ReFindStore store;
  final void Function(ItemReport report) onOpenDetail;
  final VoidCallback? onOpenDesks;

  const CampusMapView({
    super.key,
    required this.store,
    required this.onOpenDetail,
    this.onOpenDesks,
  });

  @override
  State<CampusMapView> createState() => _CampusMapViewState();
}

class _CampusMapViewState extends State<CampusMapView> {
  final AMapController _mapController = AMapController();
  AMapStyle _mapStyle = AMapStyle.standard;
  _MapPinFilter _pinFilter = _MapPinFilter.all;
  String? _selectedReportId;

  // Real geographic waypoints on AMap (initialized to Library -> Main Quad -> Union)
  final List<_RouteStop> _routeStops = [
    _RouteStop(
      point: LatLng(
        getCampusZone('central-library').lat,
        getCampusZone('central-library').lng,
      ),
      label: getCampusZone('central-library').shortName,
    ),
    _RouteStop(
      point: LatLng(
        getCampusZone('main-quad').lat,
        getCampusZone('main-quad').lng,
      ),
      label: getCampusZone('main-quad').shortName,
    ),
    _RouteStop(
      point: LatLng(
        getCampusZone('student-union').lat,
        getCampusZone('student-union').lng,
      ),
      label: getCampusZone('student-union').shortName,
    ),
  ];

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _consumeFocusZoneIfNeeded();
    });
  }

  @override
  void didUpdateWidget(covariant CampusMapView oldWidget) {
    super.didUpdateWidget(oldWidget);
    _consumeFocusZoneIfNeeded();
  }

  void _consumeFocusZoneIfNeeded() {
    final zoneId = widget.store.mapFocusZoneId;
    if (zoneId == null || !mounted) return;
    final zone = getCampusZone(zoneId);
    _mapController.moveTo(LatLng(zone.lat, zone.lng), zoom: 16.6);
    widget.store.clearMapFocusZone();
  }

  @override
  void dispose() {
    _mapController.dispose();
    super.dispose();
  }

  List<LatLng> get _routePoints => _routeStops.map((s) => s.point).toList();

  int? _distanceToRoute(ItemReport r) {
    if (_routeStops.length < 2) return null;
    int? best;
    for (var i = 0; i < _routeStops.length - 1; i++) {
      final a = _routeStops[i].point;
      final b = _routeStops[i + 1].point;
      final d = pointToSegmentGeoMeters(
        r.lat,
        r.lng,
        a.latitude,
        a.longitude,
        b.latitude,
        b.longitude,
      );
      if (best == null || d < best) best = d;
    }
    return best;
  }

  int get _routeLengthMeters {
    if (_routeStops.length < 2) return 0;
    var total = 0;
    for (var i = 0; i < _routeStops.length - 1; i++) {
      final a = _routeStops[i].point;
      final b = _routeStops[i + 1].point;
      total += geoDistanceMeters(
        a.latitude,
        a.longitude,
        b.latitude,
        b.longitude,
      );
    }
    return total;
  }

  void _addRoutePoint(LatLng point, {String? presetLabel}) {
    final nearest = nearestCampusZone(point.latitude, point.longitude);
    final dist = geoDistanceMeters(
      point.latitude,
      point.longitude,
      nearest.lat,
      nearest.lng,
    );
    final initialLabel = presetLabel ??
        (dist <= 260
            ? nearest.shortName
            : '${point.latitude.toStringAsFixed(4)}, ${point.longitude.toStringAsFixed(4)}');

    final stop = _RouteStop(point: point, label: initialLabel);
    setState(() {
      if (_routeStops.length >= 4) {
        _routeStops.removeAt(0);
      }
      _routeStops.add(stop);
    });

    if (presetLabel == null && dist > 260) {
      unawaited(_resolveStopLabel(stop));
    }
  }

  Future<void> _resolveStopLabel(_RouteStop stop) async {
    final resolved = await _mapController.reverseGeocode(stop.point);
    if (!mounted) return;
    final idx = _routeStops.indexOf(stop);
    if (idx == -1) return;
    setState(() {
      _routeStops[idx] = _RouteStop(point: stop.point, label: resolved);
    });
  }

  void _handlePlaceSelected(GeoPlaceResult place) {
    _addRoutePoint(place.point, presetLabel: place.name);
  }

  void _focusReport(ItemReport report) {
    setState(() => _selectedReportId = report.id);
    _mapController.moveTo(LatLng(report.lat, report.lng), zoom: 16.8);
  }

  void _focusReportById(String id, List<ItemReport> reports) {
    for (final r in reports) {
      if (r.id == id) {
        _focusReport(r);
        return;
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final openReports = widget.store.reports
        .where((r) => r.status == ReportStatus.open && (!r.flagged || r.isMine))
        .toList();

    final visibleReports = openReports.where((r) {
      if (_pinFilter == _MapPinFilter.lost && r.type != ReportType.lost) {
        return false;
      }
      if (_pinFilter == _MapPinFilter.found && r.type != ReportType.found) {
        return false;
      }
      if (_pinFilter == _MapPinFilter.nearRoute) {
        final d = _distanceToRoute(r);
        if (d == null || d > 160) return false;
      }
      return true;
    }).toList();

    ItemReport? selected;
    if (_selectedReportId != null) {
      for (final r in visibleReports) {
        if (r.id == _selectedReportId) {
          selected = r;
          break;
        }
      }
    }
    selected ??= visibleReports.isNotEmpty ? visibleReports.first : null;

    final nearRouteCount = openReports.where((r) {
      final d = _distanceToRoute(r);
      return d != null && d <= 160;
    }).length;

    final pins = visibleReports.map((report) {
      final isSelected = selected?.id == report.id;
      final pinColor = report.type == ReportType.lost ? p.lost : p.found;
      return AMapPin(
        id: report.id,
        point: LatLng(report.lat, report.lng),
        color: pinColor,
        label: report.title,
        glyph: report.type == ReportType.lost ? '!' : '✓',
        selected: isSelected,
      );
    }).toList();

    return LayoutBuilder(
      builder: (context, constraints) {
        final isWide = constraints.maxWidth >= 900;

        final mapCard = Container(
          decoration: BoxDecoration(
            color: p.surface,
            borderRadius: BorderRadius.circular(20),
            border: Border.all(color: p.border),
            boxShadow: p.cardShadow,
          ),
          clipBehavior: Clip.antiAlias,
          child: Column(
            children: [
              SizedBox(
                height: isWide ? 490 : 380,
                width: double.infinity,
                child: AMapCanvas(
                  controller: _mapController,
                  initialCenter: const LatLng(
                    kCampusCenterLat,
                    kCampusCenterLng,
                  ),
                  initialZoom: 15.8,
                  style: _mapStyle,
                  pins: pins,
                  routePoints: _routePoints,
                  enableSearch: true,
                  searchHint: 'Search campus, building, or address in China…',
                  onTap: _addRoutePoint,
                  onPinTap: (id) => _focusReportById(id, visibleReports),
                  onPlaceSelected: _handlePlaceSelected,
                  onToggleStyle: (next) => setState(() => _mapStyle = next),
                ),
              ),

              // Overflow-Safe Route Summary Footer
              Container(
                padding:
                    const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                decoration: BoxDecoration(
                  color: p.surface,
                  border: Border(top: BorderSide(color: p.border)),
                ),
                child: Row(
                  children: [
                    Icon(Icons.route_rounded, size: 18, color: p.brand),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            _routeStops.isEmpty
                                ? 'Tap anywhere on AMap or search a place to trace your walk'
                                : _routeStops.map((s) => s.label).join(' → '),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: ReFindTypography.body(
                              context,
                              size: 13,
                              weight: FontWeight.w600,
                            ),
                          ),
                          if (_routeLengthMeters > 0)
                            Text(
                              '${_routeLengthMeters}m route · $nearRouteCount nearby pins',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: ReFindTypography.body(
                                context,
                                size: 11.5,
                                color: p.muted,
                              ),
                            ),
                        ],
                      ),
                    ),
                    if (_routeStops.isNotEmpty)
                      TextButton(
                        onPressed: () => setState(() => _routeStops.clear()),
                        style: TextButton.styleFrom(
                          foregroundColor: p.muted,
                          padding: const EdgeInsets.symmetric(horizontal: 10),
                        ),
                        child: const Text('Clear'),
                      ),
                  ],
                ),
              ),
            ],
          ),
        );

        final detailColumn = Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (selected != null)
              _SelectedPinCard(
                report: selected,
                distance: _distanceToRoute(selected),
                onInspect: () => widget.onOpenDetail(selected!),
                onMatch: () => widget.store.jumpToMatch(selected!),
              ),
            const SizedBox(height: 14),
            Container(
              decoration: BoxDecoration(
                color: p.surface,
                borderRadius: BorderRadius.circular(18),
                border: Border.all(color: p.border),
              ),
              clipBehavior: Clip.antiAlias,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Padding(
                    padding: const EdgeInsets.fromLTRB(16, 14, 16, 10),
                    child: Text(
                      'Pinned on AMap (${visibleReports.length})',
                      style: ReFindTypography.body(
                        context,
                        size: 13.5,
                        weight: FontWeight.w600,
                      ),
                    ),
                  ),
                  ...visibleReports.map((r) {
                    final active = selected?.id == r.id;
                    final d = _distanceToRoute(r);
                    return InkWell(
                      onTap: () => _focusReport(r),
                      child: Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 16,
                          vertical: 12,
                        ),
                        decoration: BoxDecoration(
                          color: active
                              ? p.brand.withValues(alpha: 0.06)
                              : Colors.transparent,
                          border: Border(top: BorderSide(color: p.border)),
                        ),
                        child: Row(
                          children: [
                            Container(
                              width: 9,
                              height: 9,
                              decoration: BoxDecoration(
                                color: r.type == ReportType.lost
                                    ? p.lost
                                    : p.found,
                                shape: BoxShape.circle,
                              ),
                            ),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    r.title,
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: ReFindTypography.body(
                                      context,
                                      size: 13.5,
                                      weight: FontWeight.w600,
                                    ),
                                  ),
                                  Text(
                                    getCampusZone(r.buildingId).name,
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: ReFindTypography.body(
                                      context,
                                      size: 12,
                                      color: p.muted,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            if (d != null)
                              Text(
                                '${d}m',
                                style: ReFindTypography.mono(
                                  context,
                                  size: 12,
                                  color: d <= 160 ? p.brand : p.muted,
                                ),
                              ),
                          ],
                        ),
                      ),
                    );
                  }),
                ],
              ),
            ),
          ],
        );

        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'Campus Map',
              style: ReFindTypography.display(context, size: 24),
            ),
            const SizedBox(height: 4),
            Text(
              'Live AMap (高德地图) — search places in China, locate your GPS, switch satellite view, or tap to trace your walk.',
              style: ReFindTypography.body(context, size: 13.5, color: p.muted),
            ),
            const SizedBox(height: 14),

            // Horizontally Scrollable Pin Filter Strip
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  _MapFilterChip(
                    label: 'All pins',
                    active: _pinFilter == _MapPinFilter.all,
                    onTap: () => setState(() => _pinFilter = _MapPinFilter.all),
                  ),
                  const SizedBox(width: 8),
                  _MapFilterChip(
                    label: 'Lost',
                    active: _pinFilter == _MapPinFilter.lost,
                    onTap: () => setState(() => _pinFilter = _MapPinFilter.lost),
                  ),
                  const SizedBox(width: 8),
                  _MapFilterChip(
                    label: 'Found',
                    active: _pinFilter == _MapPinFilter.found,
                    onTap: () =>
                        setState(() => _pinFilter = _MapPinFilter.found),
                  ),
                  const SizedBox(width: 8),
                  _MapFilterChip(
                    label: 'Along route ($nearRouteCount)',
                    active: _pinFilter == _MapPinFilter.nearRoute,
                    onTap: () =>
                        setState(() => _pinFilter = _MapPinFilter.nearRoute),
                  ),
                  if (widget.onOpenDesks != null) ...[
                    const SizedBox(width: 8),
                    InkWell(
                      onTap: widget.onOpenDesks,
                      borderRadius: BorderRadius.circular(12),
                      child: Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 13,
                          vertical: 9,
                        ),
                        decoration: BoxDecoration(
                          color: p.found.withValues(alpha: 0.1),
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(
                            color: p.found.withValues(alpha: 0.35),
                          ),
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Icon(
                              Icons.verified_user_outlined,
                              size: 15,
                              color: p.found,
                            ),
                            const SizedBox(width: 6),
                            Text(
                              'Safe Desks',
                              style: ReFindTypography.body(
                                context,
                                size: 13,
                                weight: FontWeight.w600,
                                color: p.found,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ],
                ],
              ),
            ),

            const SizedBox(height: 14),

            if (isWide)
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(flex: 7, child: mapCard),
                  const SizedBox(width: 20),
                  Expanded(flex: 4, child: detailColumn),
                ],
              )
            else ...[
              mapCard,
              const SizedBox(height: 14),
              detailColumn,
            ],
          ],
        );
      },
    );
  }
}

class _SelectedPinCard extends StatelessWidget {
  final ItemReport report;
  final int? distance;
  final VoidCallback onInspect;
  final VoidCallback onMatch;

  const _SelectedPinCard({
    required this.report,
    required this.distance,
    required this.onInspect,
    required this.onMatch,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final zone = getCampusZone(report.buildingId);

    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: p.surface,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: p.border),
        boxShadow: p.cardShadow,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              SizedBox(
                width: 68,
                child: ItemMedia(
                  photo: report.photos.isNotEmpty ? report.photos.first : null,
                  category: report.category,
                  colorValue: report.colorValue,
                  colorName: report.colorName,
                  aspectRatio: 1,
                  borderRadius: BorderRadius.circular(12),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      '${report.type == ReportType.lost ? 'Lost' : 'Found'} · ${report.caseCode}',
                      style: ReFindTypography.body(
                        context,
                        size: 12,
                        weight: FontWeight.w700,
                        color: report.type == ReportType.lost
                            ? p.lost
                            : p.found,
                      ),
                    ),
                    const SizedBox(height: 3),
                    Text(
                      report.title,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: ReFindTypography.display(
                        context,
                        size: 16,
                        weight: FontWeight.w600,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      distance != null
                          ? '${zone.shortName} · ${distance}m from route'
                          : '${zone.shortName} · ${report.lat.toStringAsFixed(4)}, ${report.lng.toStringAsFixed(4)}',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: ReFindTypography.body(
                        context,
                        size: 12,
                        color: p.muted,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          Row(
            children: [
              Expanded(
                child: SizedBox(
                  height: 44,
                  child: FilledButton(
                    onPressed: onInspect,
                    style: FilledButton.styleFrom(
                      backgroundColor: p.primaryButtonBg,
                      foregroundColor: p.primaryButtonFg,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(12),
                      ),
                    ),
                    child: const Text('View details'),
                  ),
                ),
              ),
              const SizedBox(width: 10),
              SizedBox(
                height: 44,
                child: OutlinedButton(
                  onPressed: onMatch,
                  style: OutlinedButton.styleFrom(
                    foregroundColor: p.ink,
                    side: BorderSide(color: p.borderStrong),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(12),
                    ),
                  ),
                  child: const Text('Match'),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _MapFilterChip extends StatelessWidget {
  final String label;
  final bool active;
  final VoidCallback onTap;

  const _MapFilterChip({
    required this.label,
    required this.active,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(12),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
        decoration: BoxDecoration(
          color: active ? p.ink : p.surface,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: active ? p.ink : p.border),
        ),
        child: Text(
          label,
          style: ReFindTypography.body(
            context,
            size: 13,
            weight: FontWeight.w600,
            color: active ? p.canvas : p.ink,
          ),
        ),
      ),
    );
  }
}
