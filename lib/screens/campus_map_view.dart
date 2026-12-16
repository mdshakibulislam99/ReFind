import 'dart:async';
import 'package:flutter/material.dart';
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
  late DateTime _selectedDay;
  bool _locatingStop = false;
  bool _hasCenteredOnGps = false;
  LatLng? _lastTrackedPoint;
  DateTime? _lastTrackedAt;

  @override
  void initState() {
    super.initState();
    final now = DateTime.now();
    _selectedDay = DateTime(now.year, now.month, now.day);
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
    final focusPoint = widget.store.mapFocusPoint;
    if (focusPoint != null && mounted) {
      _mapController.moveTo(LatLng(focusPoint.lat, focusPoint.lng), zoom: 16.4);
      widget.store.clearMapFocusZone();
      return;
    }

    final zoneId = widget.store.mapFocusZoneId;
    if (zoneId == null || !mounted) return;
    final zone = getCampusZone(zoneId);
    _mapController.moveTo(LatLng(zone.lat, zone.lng), zoom: 16.4);
    widget.store.clearMapFocusZone();
  }

  @override
  void dispose() {
    _mapController.dispose();
    super.dispose();
  }

  int _routeLengthMeters(List<VisitedRouteStop> stops) {
    if (stops.length < 2) return 0;
    var total = 0;
    for (var i = 0; i < stops.length - 1; i++) {
      total += geoDistanceMeters(
        stops[i].lat,
        stops[i].lng,
        stops[i + 1].lat,
        stops[i + 1].lng,
      );
    }
    return total;
  }

  String _formatDistance(int meters) {
    if (meters >= 1000) {
      return '${(meters / 1000).toStringAsFixed(1)} km';
    }
    return '${meters}m';
  }

  DateTime _timestampForSelectedDay() {
    final now = DateTime.now();
    final isToday = formatDayKey(_selectedDay) == formatDayKey(now);
    if (isToday) return now;
    final existing = widget.store.stopsForDay(_selectedDay);
    if (existing.isNotEmpty) {
      return existing.last.visitedAt.add(const Duration(minutes: 45));
    }
    return DateTime(
      _selectedDay.year,
      _selectedDay.month,
      _selectedDay.day,
      14,
      0,
    );
  }

  void _logVisitedPoint(LatLng point, {DateTime? visitedAt}) {
    final nearest = nearestCampusZone(point.latitude, point.longitude);
    final dist = geoDistanceMeters(
      point.latitude,
      point.longitude,
      nearest.lat,
      nearest.lng,
    );
    final initialLabel = dist <= 260
        ? nearest.name
        : '${point.latitude.toStringAsFixed(4)}, ${point.longitude.toStringAsFixed(4)}';

    final stop = widget.store.addVisitedStop(
      label: initialLabel,
      area: 'Live GPS trace',
      lat: point.latitude,
      lng: point.longitude,
      visitedAt: visitedAt ?? _timestampForSelectedDay(),
      source: 'gps',
    );

    if (dist > 260) {
      unawaited(_resolveStopLabel(stop.id, point));
    }
  }

  Future<void> _resolveStopLabel(String stopId, LatLng point) async {
    final resolved = await _mapController.reverseGeocode(point);
    if (!mounted) return;
    widget.store.updateVisitedStopLabel(stopId, resolved);
  }

  Future<void> _logCurrentGpsStop() async {
    if (_locatingStop) return;
    setState(() => _locatingStop = true);
    String? locationError;
    final pos = await _mapController.locateMe(
      onError: (message) => locationError = message,
    );
    if (!mounted) return;
    setState(() => _locatingStop = false);

    if (pos != null) {
      _mapController.moveTo(pos, zoom: 16.4);
      _handleGpsCheckIn(pos);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          behavior: SnackBarBehavior.floating,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(12),
          ),
          content: Text(
            'Logged your GPS location to ${formatDayLabel(_selectedDay)}\'s route.',
          ),
        ),
      );
    } else {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          behavior: SnackBarBehavior.floating,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(12),
          ),
          content: Text(
            locationError ??
                'Location unavailable. Allow browser GPS access and retry.',
          ),
        ),
      );
    }
  }

  void _focusReport(ItemReport report) {
    setState(() => _selectedReportId = report.id);
    _mapController.moveTo(LatLng(report.lat, report.lng), zoom: 16.6);
  }

  void _focusStop(VisitedRouteStop stop) {
    _mapController.moveTo(LatLng(stop.lat, stop.lng), zoom: 16.4);
  }

  void _focusReportById(String id, List<ItemReport> reports) {
    for (final r in reports) {
      if (r.id == id) {
        _focusReport(r);
        return;
      }
    }
  }

  void _handleLiveLocation(LatLng point) {
    final now = DateTime.now();
    if (!_hasCenteredOnGps) {
      _hasCenteredOnGps = true;
      final today = DateTime(now.year, now.month, now.day);
      setState(() => _selectedDay = today);
      _mapController.moveTo(point, zoom: 16.4);
    }
    final previous = _lastTrackedPoint;
    final previousAt = _lastTrackedAt;
    if (previous != null) {
      final meters = geoDistanceMeters(
        previous.latitude,
        previous.longitude,
        point.latitude,
        point.longitude,
      );
      if (meters < 25 &&
          (previousAt == null || now.difference(previousAt).inSeconds < 60)) {
        return;
      }
    }

    _lastTrackedPoint = point;
    _lastTrackedAt = now;
    _logVisitedPoint(point, visitedAt: now);
  }

  void _handleGpsCheckIn(LatLng point) {
    final now = DateTime.now();
    setState(() => _selectedDay = DateTime(now.year, now.month, now.day));
    _handleLiveLocation(point);
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final days = widget.store.visitedDays;
    final dayStops = widget.store.stopsForDay(_selectedDay);
    final routePoints = dayStops.map((s) => LatLng(s.lat, s.lng)).toList();
    final routeLength = _routeLengthMeters(dayStops);
    final dayLabel = formatDayLabel(_selectedDay);

    final openReports = widget.store.reports
        .where((r) => r.status == ReportStatus.open && (!r.flagged || r.isMine))
        .toList();

    final routeSuggestions = widget.store.foundSuggestionsForStops(
      dayStops,
      maxMeters: 450,
    );

    int? distToSelectedRoute(ItemReport r) {
      final prox = computeRouteProximity(r.lat, r.lng, dayStops);
      return prox?.distanceMeters;
    }

    final nearRouteCount = openReports.where((r) {
      final d = distToSelectedRoute(r);
      return d != null && d <= 450;
    }).length;

    final visibleReports = openReports.where((r) {
      if (_pinFilter == _MapPinFilter.lost && r.type != ReportType.lost) {
        return false;
      }
      if (_pinFilter == _MapPinFilter.found && r.type != ReportType.found) {
        return false;
      }
      if (_pinFilter == _MapPinFilter.nearRoute) {
        final d = distToSelectedRoute(r);
        if (d == null || d > 450) return false;
      }
      return true;
    }).toList();
    final userReports = widget.store.reports.where((r) => r.isMine).toList();
    final visibleReportIds = visibleReports.map((report) => report.id).toSet();
    final visibleUserReports = userReports
        .where((report) => visibleReportIds.contains(report.id))
        .toList();
    final mapFallbackReport = visibleUserReports.isNotEmpty
        ? visibleUserReports.first
        : visibleReports.isNotEmpty
        ? visibleReports.first
        : null;
    final mapFallbackCenter = mapFallbackReport != null
        ? LatLng(mapFallbackReport.lat, mapFallbackReport.lng)
        : const LatLng(kCampusCenterLat, kCampusCenterLng);
    final hasMapFallback = mapFallbackReport != null;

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
        final w = constraints.maxWidth;
        final isWide = w >= 900;

        final mapCard = Container(
          decoration: BoxDecoration(
            color: p.surface,
            borderRadius: BorderRadius.circular(18),
            border: Border.all(color: p.border),
            boxShadow: p.cardShadow,
          ),
          clipBehavior: Clip.antiAlias,
          child: Column(
            children: [
              SizedBox(
                height: isWide ? 470 : 350,
                width: double.infinity,
                child: AMapCanvas(
                  controller: _mapController,
                  initialCenter: dayStops.isNotEmpty
                      ? LatLng(dayStops.first.lat, dayStops.first.lng)
                      : mapFallbackCenter,
                  initialZoom: dayStops.isNotEmpty || hasMapFallback
                      ? 15.3
                      : 12.5,
                  style: _mapStyle,
                  pins: pins,
                  routePoints: routePoints,
                  enableSearch: true,
                  searchHint: 'Search any place, metro, mall, or street…',
                  onCurrentLocation: _handleGpsCheckIn,
                  onLiveLocation: _handleLiveLocation,
                  onPinTap: (id) => _focusReportById(id, visibleReports),
                  onToggleStyle: (next) => setState(() => _mapStyle = next),
                ),
              ),

              // Clean Route Summary Bar
              Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 14,
                  vertical: 11,
                ),
                decoration: BoxDecoration(
                  color: p.surface,
                  border: Border(top: BorderSide(color: p.border)),
                ),
                child: Row(
                  children: [
                    Icon(Icons.route_rounded, size: 17, color: p.brand),
                    const SizedBox(width: 9),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            dayStops.isEmpty
                                ? 'Allow GPS access to record your route for $dayLabel'
                                : dayStops.map((s) => s.label).join(' → '),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: ReFindTypography.body(
                              context,
                              size: 13,
                              weight: FontWeight.w600,
                            ),
                          ),
                          Text(
                            dayStops.isEmpty
                                ? 'Visited routes automatically match nearby found items'
                                : '${dayStops.length} ${dayStops.length == 1 ? 'stop' : 'stops'}${routeLength > 0 ? ' · ${_formatDistance(routeLength)}' : ''} · ${routeSuggestions.length} found near route',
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
                    const SizedBox(width: 6),
                    InkWell(
                      onTap: _locatingStop ? null : _logCurrentGpsStop,
                      borderRadius: BorderRadius.circular(8),
                      child: Padding(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 7,
                          vertical: 5,
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            if (_locatingStop)
                              const SizedBox(
                                width: 13,
                                height: 13,
                                child: CircularProgressIndicator(
                                  strokeWidth: 2,
                                ),
                              )
                            else
                              Icon(
                                Icons.my_location_rounded,
                                size: 14,
                                color: p.brand,
                              ),
                            if (w >= 320) ...[
                              const SizedBox(width: 4),
                              Text(
                                'Check in',
                                style: ReFindTypography.body(
                                  context,
                                  size: 12,
                                  weight: FontWeight.w600,
                                  color: p.brand,
                                ),
                              ),
                            ],
                          ],
                        ),
                      ),
                    ),
                    if (dayStops.isNotEmpty)
                      InkWell(
                        onTap: () => widget.store.clearDayRoute(_selectedDay),
                        borderRadius: BorderRadius.circular(8),
                        child: Padding(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 7,
                            vertical: 5,
                          ),
                          child: Text(
                            'Clear',
                            style: ReFindTypography.body(
                              context,
                              size: 12,
                              weight: FontWeight.w600,
                              color: p.muted,
                            ),
                          ),
                        ),
                      ),
                  ],
                ),
              ),
            ],
          ),
        );

        final routeTimelineCard = _VisitedTimelineCard(
          dayLabel: dayLabel,
          stops: dayStops,
          onTapStop: _focusStop,
          onRemoveStop: widget.store.removeVisitedStop,
        );

        final suggestionsCard = _RouteFoundSuggestionsCard(
          dayLabel: dayLabel,
          suggestions: routeSuggestions,
          onInspect: widget.onOpenDetail,
          onMatch: (report) => widget.store.jumpToMatch(report),
          onFocusOnMap: _focusReport,
        );

        final detailColumn = Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            suggestionsCard,
            const SizedBox(height: 14),
            routeTimelineCard,
            if (selected != null) ...[
              const SizedBox(height: 14),
              _SelectedPinCard(
                report: selected,
                distance: distToSelectedRoute(selected),
                onInspect: () => widget.onOpenDetail(selected!),
                onMatch: () => widget.store.jumpToMatch(selected!),
              ),
            ],
            const SizedBox(height: 14),
            Container(
              decoration: BoxDecoration(
                color: p.surface,
                borderRadius: BorderRadius.circular(16),
                border: Border.all(color: p.border),
              ),
              clipBehavior: Clip.antiAlias,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Padding(
                    padding: const EdgeInsets.fromLTRB(16, 13, 16, 9),
                    child: Text(
                      'Pinned on AMap (${visibleReports.length})',
                      style: ReFindTypography.body(
                        context,
                        size: 13.5,
                        weight: FontWeight.w600,
                      ),
                    ),
                  ),
                  if (visibleReports.isEmpty)
                    Padding(
                      padding: const EdgeInsets.fromLTRB(16, 4, 16, 16),
                      child: Text(
                        'No items match this filter yet. Try switching days or viewing all pins.',
                        style: ReFindTypography.body(
                          context,
                          size: 12.5,
                          color: p.muted,
                        ),
                      ),
                    )
                  else
                    ...visibleReports.map((r) {
                      final active = selected?.id == r.id;
                      final d = distToSelectedRoute(r);
                      return InkWell(
                        onTap: () => _focusReport(r),
                        child: Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 16,
                            vertical: 11,
                          ),
                          decoration: BoxDecoration(
                            color: active
                                ? p.brand.withValues(alpha: 0.05)
                                : Colors.transparent,
                            border: Border(top: BorderSide(color: p.border)),
                          ),
                          child: Row(
                            children: [
                              Container(
                                width: 8,
                                height: 8,
                                decoration: BoxDecoration(
                                  color: r.type == ReportType.lost
                                      ? p.lost
                                      : p.found,
                                  shape: BoxShape.circle,
                                ),
                              ),
                              const SizedBox(width: 11),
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
                                      formatReportPlaceLabel(r),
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
                              if (d != null) ...[
                                const SizedBox(width: 8),
                                Text(
                                  _formatDistance(d),
                                  style: ReFindTypography.mono(
                                    context,
                                    size: 11.5,
                                    color: d <= 450 ? p.brand : p.muted,
                                  ),
                                ),
                              ],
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
            Row(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                Expanded(
                  child: Text(
                    'Map & Routes',
                    style: ReFindTypography.pageTitle(context),
                  ),
                ),
                if (widget.onOpenDesks != null)
                  InkWell(
                    onTap: widget.onOpenDesks,
                    borderRadius: BorderRadius.circular(8),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 6,
                        vertical: 4,
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(
                            Icons.verified_user_outlined,
                            size: 15,
                            color: p.found,
                          ),
                          if (w >= 285) ...[
                            const SizedBox(width: 5),
                            Text(
                              'Safe desks',
                              style: ReFindTypography.body(
                                context,
                                size: 12.5,
                                weight: FontWeight.w600,
                                color: p.muted,
                              ),
                            ),
                          ],
                        ],
                      ),
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 5),
            Text(
              'Review places you visited each day on AMap (高德地图) and spot found items along your route anywhere in the city.',
              style: ReFindTypography.body(context, size: 14, color: p.muted),
            ),
            const SizedBox(height: 14),

            // Clean Underline Day Selector (Today, Yesterday, 2d ago...)
            Container(
              width: double.infinity,
              decoration: BoxDecoration(
                border: Border(bottom: BorderSide(color: p.border)),
              ),
              child: SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: Row(
                  children: days.map((day) {
                    final active =
                        formatDayKey(day) == formatDayKey(_selectedDay);
                    final stopCount = widget.store.stopsForDay(day).length;
                    return Padding(
                      padding: const EdgeInsets.only(right: 18),
                      child: _DayUnderlineTab(
                        label: formatDayLabel(day),
                        count: stopCount,
                        active: active,
                        onTap: () {
                          setState(() => _selectedDay = day);
                          final stops = widget.store.stopsForDay(day);
                          if (stops.isNotEmpty) {
                            _mapController.moveTo(
                              LatLng(stops.first.lat, stops.first.lng),
                              zoom: 15.3,
                            );
                          }
                        },
                      ),
                    );
                  }).toList(),
                ),
              ),
            ),

            const SizedBox(height: 8),

            // Quiet Unboxed Pin Filter Row
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  _QuietPinTab(
                    label: 'All pins',
                    active: _pinFilter == _MapPinFilter.all,
                    onTap: () => setState(() => _pinFilter = _MapPinFilter.all),
                  ),
                  const SizedBox(width: 4),
                  _QuietPinTab(
                    label: 'Lost',
                    active: _pinFilter == _MapPinFilter.lost,
                    onTap: () =>
                        setState(() => _pinFilter = _MapPinFilter.lost),
                  ),
                  const SizedBox(width: 4),
                  _QuietPinTab(
                    label: 'Found',
                    active: _pinFilter == _MapPinFilter.found,
                    onTap: () =>
                        setState(() => _pinFilter = _MapPinFilter.found),
                  ),
                  const SizedBox(width: 4),
                  _QuietPinTab(
                    label: 'Along route ($nearRouteCount)',
                    active: _pinFilter == _MapPinFilter.nearRoute,
                    onTap: () =>
                        setState(() => _pinFilter = _MapPinFilter.nearRoute),
                  ),
                ],
              ),
            ),

            const SizedBox(height: 12),

            if (isWide)
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(
                    flex: 7,
                    child: Column(
                      children: [
                        mapCard,
                        const SizedBox(height: 14),
                        routeTimelineCard,
                      ],
                    ),
                  ),
                  const SizedBox(width: 18),
                  Expanded(
                    flex: 4,
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        suggestionsCard,
                        if (selected != null) ...[
                          const SizedBox(height: 14),
                          _SelectedPinCard(
                            report: selected,
                            distance: distToSelectedRoute(selected),
                            onInspect: () => widget.onOpenDetail(selected!),
                            onMatch: () => widget.store.jumpToMatch(selected!),
                          ),
                        ],
                        const SizedBox(height: 14),
                        Container(
                          decoration: BoxDecoration(
                            color: p.surface,
                            borderRadius: BorderRadius.circular(16),
                            border: Border.all(color: p.border),
                          ),
                          clipBehavior: Clip.antiAlias,
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Padding(
                                padding: const EdgeInsets.fromLTRB(
                                  16,
                                  13,
                                  16,
                                  9,
                                ),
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
                                final d = distToSelectedRoute(r);
                                return InkWell(
                                  onTap: () => _focusReport(r),
                                  child: Container(
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 16,
                                      vertical: 11,
                                    ),
                                    decoration: BoxDecoration(
                                      color: active
                                          ? p.brand.withValues(alpha: 0.05)
                                          : Colors.transparent,
                                      border: Border(
                                        top: BorderSide(color: p.border),
                                      ),
                                    ),
                                    child: Row(
                                      children: [
                                        Container(
                                          width: 8,
                                          height: 8,
                                          decoration: BoxDecoration(
                                            color: r.type == ReportType.lost
                                                ? p.lost
                                                : p.found,
                                            shape: BoxShape.circle,
                                          ),
                                        ),
                                        const SizedBox(width: 11),
                                        Expanded(
                                          child: Column(
                                            crossAxisAlignment:
                                                CrossAxisAlignment.start,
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
                                                formatReportPlaceLabel(r),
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
                                        if (d != null) ...[
                                          const SizedBox(width: 8),
                                          Text(
                                            _formatDistance(d),
                                            style: ReFindTypography.mono(
                                              context,
                                              size: 11.5,
                                              color: d <= 450
                                                  ? p.brand
                                                  : p.muted,
                                            ),
                                          ),
                                        ],
                                      ],
                                    ),
                                  ),
                                );
                              }),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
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

class _VisitedTimelineCard extends StatelessWidget {
  final String dayLabel;
  final List<VisitedRouteStop> stops;
  final void Function(VisitedRouteStop stop) onTapStop;
  final void Function(String stopId) onRemoveStop;

  const _VisitedTimelineCard({
    required this.dayLabel,
    required this.stops,
    required this.onTapStop,
    required this.onRemoveStop,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;

    return Container(
      decoration: BoxDecoration(
        color: p.surface,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: p.border),
      ),
      clipBehavior: Clip.antiAlias,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 13, 16, 10),
            child: Row(
              children: [
                Icon(Icons.timeline_rounded, size: 17, color: p.brand),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    'Visited places · $dayLabel',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: ReFindTypography.body(
                      context,
                      size: 13.5,
                      weight: FontWeight.w700,
                    ),
                  ),
                ),
                Text(
                  '${stops.length} ${stops.length == 1 ? 'stop' : 'stops'}',
                  style: ReFindTypography.mono(
                    context,
                    size: 11.5,
                    color: p.muted,
                  ),
                ),
              ],
            ),
          ),
          if (stops.isEmpty)
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 2, 16, 16),
              child: Text(
                'No GPS route recorded for $dayLabel yet. Allow location access or tap Check in to add your current location.',
                style: ReFindTypography.body(
                  context,
                  size: 12.5,
                  color: p.muted,
                ),
              ),
            )
          else
            ...stops.asMap().entries.map((entry) {
              final idx = entry.key;
              final stop = entry.value;
              return InkWell(
                onTap: () => onTapStop(stop),
                child: Container(
                  padding: const EdgeInsets.fromLTRB(14, 10, 8, 10),
                  decoration: BoxDecoration(
                    border: Border(top: BorderSide(color: p.border)),
                  ),
                  child: Row(
                    children: [
                      Container(
                        width: 24,
                        height: 24,
                        alignment: Alignment.center,
                        decoration: BoxDecoration(
                          color: p.brand.withValues(alpha: 0.1),
                          shape: BoxShape.circle,
                        ),
                        child: Text(
                          '${idx + 1}',
                          style: ReFindTypography.mono(
                            context,
                            size: 11,
                            weight: FontWeight.w700,
                            color: p.brand,
                          ),
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              stop.label,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: ReFindTypography.body(
                                context,
                                size: 13.5,
                                weight: FontWeight.w600,
                              ),
                            ),
                            Text(
                              '${formatClockTime(stop.visitedAt)}${stop.area.isNotEmpty ? ' · ${stop.area}' : ''}',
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
                      IconButton(
                        tooltip: 'Remove stop',
                        visualDensity: VisualDensity.compact,
                        onPressed: () => onRemoveStop(stop.id),
                        icon: Icon(
                          Icons.close_rounded,
                          size: 16,
                          color: p.muted,
                        ),
                      ),
                    ],
                  ),
                ),
              );
            }),
        ],
      ),
    );
  }
}

class _RouteFoundSuggestionsCard extends StatelessWidget {
  final String dayLabel;
  final List<RouteFoundSuggestion> suggestions;
  final void Function(ItemReport report) onInspect;
  final void Function(ItemReport report) onMatch;
  final void Function(ItemReport report) onFocusOnMap;

  const _RouteFoundSuggestionsCard({
    required this.dayLabel,
    required this.suggestions,
    required this.onInspect,
    required this.onMatch,
    required this.onFocusOnMap,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;

    return Container(
      decoration: BoxDecoration(
        color: p.surface,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(
          color: suggestions.isNotEmpty
              ? p.found.withValues(alpha: 0.35)
              : p.border,
        ),
        boxShadow: p.cardShadow,
      ),
      clipBehavior: Clip.antiAlias,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 13, 16, 10),
            child: Row(
              children: [
                Icon(Icons.auto_awesome_outlined, size: 17, color: p.found),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    'Found along your route',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: ReFindTypography.body(
                      context,
                      size: 13.5,
                      weight: FontWeight.w700,
                    ),
                  ),
                ),
                Text(
                  '${suggestions.length} suggested',
                  style: ReFindTypography.mono(
                    context,
                    size: 11.5,
                    color: suggestions.isNotEmpty ? p.found : p.muted,
                  ),
                ),
              ],
            ),
          ),
          if (suggestions.isEmpty)
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 2, 16, 15),
              child: Text(
                'No open found items within 450m of your $dayLabel path yet. Add places you visited to check nearby finds.',
                style: ReFindTypography.body(
                  context,
                  size: 12.5,
                  color: p.muted,
                ),
              ),
            )
          else
            ...suggestions.take(4).map((s) {
              final timeText = s.nearestStopTime != null
                  ? '${formatClockTime(s.nearestStopTime!)} '
                  : '';
              return InkWell(
                onTap: () => onFocusOnMap(s.report),
                child: Container(
                  padding: const EdgeInsets.fromLTRB(14, 10, 12, 10),
                  decoration: BoxDecoration(
                    border: Border(top: BorderSide(color: p.border)),
                  ),
                  child: Row(
                    children: [
                      SizedBox(
                        width: 46,
                        child: ItemMedia(
                          photo: s.report.photos.isNotEmpty
                              ? s.report.photos.first
                              : null,
                          category: s.report.category,
                          colorValue: s.report.colorValue,
                          colorName: s.report.colorName,
                          aspectRatio: 1,
                          borderRadius: BorderRadius.circular(10),
                        ),
                      ),
                      const SizedBox(width: 11),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              s.report.title,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: ReFindTypography.body(
                                context,
                                size: 13.5,
                                weight: FontWeight.w600,
                              ),
                            ),
                            const SizedBox(height: 2),
                            Text(
                              '${s.distanceMeters}m from $timeText${s.nearestStopLabel}',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: ReFindTypography.body(
                                context,
                                size: 11.5,
                                color: p.found,
                                weight: FontWeight.w600,
                              ),
                            ),
                            const SizedBox(height: 5),
                            Wrap(
                              spacing: 10,
                              runSpacing: 4,
                              children: [
                                InkWell(
                                  onTap: () => onInspect(s.report),
                                  borderRadius: BorderRadius.circular(6),
                                  child: Padding(
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 4,
                                      vertical: 2,
                                    ),
                                    child: Text(
                                      'Inspect',
                                      style: ReFindTypography.body(
                                        context,
                                        size: 12,
                                        weight: FontWeight.w600,
                                        color: p.ink,
                                      ),
                                    ),
                                  ),
                                ),
                                InkWell(
                                  onTap: () => onMatch(s.report),
                                  borderRadius: BorderRadius.circular(6),
                                  child: Padding(
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 4,
                                      vertical: 2,
                                    ),
                                    child: Text(
                                      'Visual match',
                                      style: ReFindTypography.body(
                                        context,
                                        size: 12,
                                        weight: FontWeight.w600,
                                        color: p.brand,
                                      ),
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              );
            }),
        ],
      ),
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
    final placeLabel = formatReportPlaceLabel(report, short: true);
    final locationLabel = distance != null
        ? '$placeLabel · ${distance}m from route'
        : report.isMine
        ? '$placeLabel · ${report.lat.toStringAsFixed(5)}, ${report.lng.toStringAsFixed(5)}'
        : placeLabel;

    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: p.surface,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: p.border),
        boxShadow: p.cardShadow,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              SizedBox(
                width: 64,
                child: ItemMedia(
                  photo: report.photos.isNotEmpty ? report.photos.first : null,
                  category: report.category,
                  colorValue: report.colorValue,
                  colorName: report.colorName,
                  aspectRatio: 1,
                  borderRadius: BorderRadius.circular(11),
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
                      style: ReFindTypography.cardTitle(context, size: 16.5),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      locationLabel,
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
                  height: 42,
                  child: FilledButton(
                    onPressed: onInspect,
                    style: FilledButton.styleFrom(
                      backgroundColor: p.primaryButtonBg,
                      foregroundColor: p.primaryButtonFg,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(11),
                      ),
                    ),
                    child: const Text(
                      'View details',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                ),
              ),
              const SizedBox(width: 8),
              SizedBox(
                height: 42,
                child: OutlinedButton(
                  onPressed: onMatch,
                  style: OutlinedButton.styleFrom(
                    foregroundColor: p.ink,
                    side: BorderSide(color: p.borderStrong),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(11),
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

class _DayUnderlineTab extends StatelessWidget {
  final String label;
  final int count;
  final bool active;
  final VoidCallback onTap;

  const _DayUnderlineTab({
    required this.label,
    required this.count,
    required this.active,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return InkWell(
      onTap: onTap,
      borderRadius: const BorderRadius.vertical(top: Radius.circular(6)),
      child: Container(
        padding: const EdgeInsets.fromLTRB(2, 6, 2, 9),
        decoration: BoxDecoration(
          border: Border(
            bottom: BorderSide(
              color: active ? p.ink : Colors.transparent,
              width: 2,
            ),
          ),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              label,
              style: ReFindTypography.body(
                context,
                size: 13.5,
                weight: active ? FontWeight.w700 : FontWeight.w500,
                color: active ? p.ink : p.muted,
              ),
            ),
            const SizedBox(width: 5),
            Text(
              '$count',
              style: ReFindTypography.mono(
                context,
                size: 11.5,
                color: active ? p.ink : p.muted.withValues(alpha: 0.8),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _QuietPinTab extends StatelessWidget {
  final String label;
  final bool active;
  final VoidCallback onTap;

  const _QuietPinTab({
    required this.label,
    required this.active,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(8),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
        decoration: BoxDecoration(
          color: active ? p.subtle : Colors.transparent,
          borderRadius: BorderRadius.circular(8),
        ),
        child: Text(
          label,
          style: ReFindTypography.body(
            context,
            size: 12.5,
            weight: active ? FontWeight.w600 : FontWeight.w500,
            color: active ? p.ink : p.muted,
          ),
        ),
      ),
    );
  }
}
