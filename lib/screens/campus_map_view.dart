import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:latlong2/latlong.dart';
import '../data/campus_data.dart';
import '../models/refind_models.dart';
import '../state/refind_store.dart';
import '../theme/refind_theme.dart';
import '../widgets/amap_canvas.dart';
import '../widgets/item_media.dart';

enum _MapPinFilter { all, lost, found, nearRoute }

class CampusMapView extends StatefulWidget {
  final ReFindStore store;
  final void Function(ItemReport report) onOpenDetail;

  const CampusMapView({
    super.key,
    required this.store,
    required this.onOpenDetail,
  });

  @override
  State<CampusMapView> createState() => _CampusMapViewState();
}

class _CampusMapViewState extends State<CampusMapView> {
  final MapController _mapController = MapController();
  AMapStyle _mapStyle = AMapStyle.standard;
  _MapPinFilter _pinFilter = _MapPinFilter.all;
  String? _selectedReportId;

  // Real geographic waypoints on AMap (initialized to Library -> Main Quad -> Union)
  final List<LatLng> _routePoints = [
    LatLng(
      getCampusZone('central-library').lat,
      getCampusZone('central-library').lng,
    ),
    LatLng(
      getCampusZone('main-quad').lat,
      getCampusZone('main-quad').lng,
    ),
    LatLng(
      getCampusZone('student-union').lat,
      getCampusZone('student-union').lng,
    ),
  ];

  @override
  void dispose() {
    _mapController.dispose();
    super.dispose();
  }

  int? _distanceToRoute(ItemReport r) {
    if (_routePoints.length < 2) return null;
    int? best;
    for (var i = 0; i < _routePoints.length - 1; i++) {
      final a = _routePoints[i];
      final b = _routePoints[i + 1];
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
    if (_routePoints.length < 2) return 0;
    var total = 0;
    for (var i = 0; i < _routePoints.length - 1; i++) {
      final a = _routePoints[i];
      final b = _routePoints[i + 1];
      total += geoDistanceMeters(
        a.latitude,
        a.longitude,
        b.latitude,
        b.longitude,
      );
    }
    return total;
  }

  void _addRoutePoint(LatLng point) {
    setState(() {
      if (_routePoints.length >= 4) {
        _routePoints.removeAt(0);
      }
      _routePoints.add(point);
    });
  }

  void _focusReport(ItemReport report) {
    setState(() => _selectedReportId = report.id);
    _mapController.move(LatLng(report.lat, report.lng), 16.8);
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final openReports = widget.store.reports
        .where((r) => r.status == ReportStatus.open)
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

    // Build AMap Polylines for the retraced walking route
    final polylines = <Polyline>[
      if (_routePoints.length >= 2) ...[
        Polyline(
          points: _routePoints,
          strokeWidth: 26,
          color: p.brand.withValues(alpha: 0.16),
        ),
        Polyline(
          points: _routePoints,
          strokeWidth: 4,
          color: p.brand,
        ),
      ],
    ];

    // Build AMap Markers: Waypoints + Lost/Found Item Pins
    final markers = <Marker>[
      ..._routePoints.asMap().entries.map((entry) {
        return Marker(
          point: entry.value,
          width: 26,
          height: 26,
          child: Container(
            alignment: Alignment.center,
            decoration: BoxDecoration(
              color: p.brand,
              shape: BoxShape.circle,
              border: Border.all(color: Colors.white, width: 2.2),
              boxShadow: [
                BoxShadow(
                  color: p.brand.withValues(alpha: 0.35),
                  blurRadius: 6,
                ),
              ],
            ),
            child: Text(
              '${entry.key + 1}',
              style: ReFindTypography.mono(
                context,
                size: 11,
                weight: FontWeight.w600,
                color: Colors.white,
              ),
            ),
          ),
        );
      }),
      ...visibleReports.map((report) {
        final isSelected = selected?.id == report.id;
        final pinColor = report.type == ReportType.lost ? p.lost : p.found;
        return Marker(
          point: LatLng(report.lat, report.lng),
          width: isSelected ? 40 : 32,
          height: isSelected ? 40 : 32,
          child: GestureDetector(
            onTap: () => _focusReport(report),
            child: AnimatedContainer(
              duration: const Duration(milliseconds: 160),
              decoration: BoxDecoration(
                color: pinColor,
                shape: BoxShape.circle,
                border: Border.all(
                  color: Colors.white,
                  width: isSelected ? 3 : 2,
                ),
                boxShadow: [
                  BoxShadow(
                    color: pinColor.withValues(alpha: 0.45),
                    blurRadius: isSelected ? 12 : 6,
                    offset: const Offset(0, 2),
                  ),
                ],
              ),
              child: Icon(
                report.type == ReportType.lost
                    ? Icons.priority_high_rounded
                    : Icons.check_rounded,
                size: isSelected ? 18 : 14,
                color: Colors.white,
              ),
            ),
          ),
        );
      }),
    ];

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
                height: isWide ? 470 : 360,
                width: double.infinity,
                child: AMapCanvas(
                  controller: _mapController,
                  initialCenter: const LatLng(
                    kCampusCenterLat,
                    kCampusCenterLng,
                  ),
                  initialZoom: 15.8,
                  style: _mapStyle,
                  polylines: polylines,
                  markers: markers,
                  onTap: _addRoutePoint,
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
                            _routePoints.isEmpty
                                ? 'Tap anywhere on AMap to trace your walk'
                                : _routePoints
                                    .map(
                                      (pt) => nearestCampusZone(
                                        pt.latitude,
                                        pt.longitude,
                                      ).shortName,
                                    )
                                    .join(' → '),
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
                    if (_routePoints.isNotEmpty)
                      TextButton(
                        onPressed: () => setState(() => _routePoints.clear()),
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
              'Live AMap view — pan, zoom, and tap anywhere to trace your route.',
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
