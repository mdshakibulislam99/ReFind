import 'package:flutter/material.dart';
import '../data/campus_data.dart';
import '../models/refind_models.dart';
import '../theme/refind_theme.dart';
import '../widgets/item_media.dart';

enum _MapPinFilter { all, lost, found }

class CampusMapView extends StatefulWidget {
  final List<ItemReport> reports;
  final void Function(ItemReport report) onSelectReport;
  final void Function(ItemReport report) onMatchReport;

  const CampusMapView({
    super.key,
    required this.reports,
    required this.onSelectReport,
    required this.onMatchReport,
  });

  @override
  State<CampusMapView> createState() => _CampusMapViewState();
}

class _CampusMapViewState extends State<CampusMapView> {
  _MapPinFilter _pinFilter = _MapPinFilter.all;
  String? _selectedReportId;
  String? _routeStart;
  String? _routeVia;
  String? _routeEnd;

  List<CampusZone> get _routeZones {
    final ids = [_routeStart, _routeVia, _routeEnd].whereType<String>().where((s) => s.isNotEmpty);
    return ids.map(getCampusZone).toList();
  }

  int get _routeDistanceMeters {
    final zones = _routeZones;
    if (zones.length < 2) return 0;
    var total = 0;
    for (var i = 0; i < zones.length - 1; i++) {
      total += distanceMeters(zones[i].x, zones[i].y, zones[i + 1].x, zones[i + 1].y);
    }
    return total;
  }

  bool _isNearRoute(ItemReport r) {
    final zones = _routeZones;
    if (zones.length < 2) return true;
    for (var i = 0; i < zones.length - 1; i++) {
      final d = pointToSegmentMeters(
        r.x,
        r.y,
        zones[i].x,
        zones[i].y,
        zones[i + 1].x,
        zones[i + 1].y,
      );
      if (d <= 115) return true;
    }
    return false;
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final routeZones = _routeZones;

    final visibleReports = widget.reports.where((r) {
      if (r.status == ReportStatus.reunited) return false;
      if (_pinFilter == _MapPinFilter.lost && r.type != ReportType.lost) return false;
      if (_pinFilter == _MapPinFilter.found && r.type != ReportType.found) return false;
      if (routeZones.length >= 2 && !_isNearRoute(r)) return false;
      return true;
    }).toList();

    final activeReport = visibleReports.isEmpty
        ? null
        : visibleReports.firstWhere(
            (r) => r.id == _selectedReportId,
            orElse: () => visibleReports.first,
          );

    return LayoutBuilder(
      builder: (context, constraints) {
        final isWide = constraints.maxWidth >= 920;

        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // Header
            Container(
              padding: const EdgeInsets.only(bottom: 24),
              decoration: BoxDecoration(
                border: Border(bottom: BorderSide(color: p.border)),
              ),
              child: Wrap(
                spacing: 20,
                runSpacing: 16,
                alignment: WrapAlignment.spaceBetween,
                crossAxisAlignment: WrapCrossAlignment.end,
                children: [
                  ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 620),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Approximate Campus Spatial Index',
                          style: ReFindTypography.body(
                            context,
                            size: 12.5,
                            weight: FontWeight.w600,
                            color: p.muted,
                          ),
                        ),
                        const SizedBox(height: 6),
                        Text(
                          'Campus Map & Route Retracer',
                          style: ReFindTypography.display(context, size: 30),
                        ),
                        const SizedBox(height: 8),
                        Text(
                          'Inspect active reports by campus building without exposing exact personal addresses. Retrace your walking path between classes to isolate items found along your corridor.',
                          style: ReFindTypography.body(context, size: 14, color: p.muted),
                        ),
                      ],
                    ),
                  ),
                  Container(
                    padding: const EdgeInsets.all(4),
                    decoration: BoxDecoration(
                      color: p.subtle,
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        for (final item in const [
                          (_MapPinFilter.all, 'All Open'),
                          (_MapPinFilter.lost, 'Lost Only'),
                          (_MapPinFilter.found, 'Found Only'),
                        ])
                          InkWell(
                            borderRadius: BorderRadius.circular(9),
                            onTap: () => setState(() => _pinFilter = item.$1),
                            child: Container(
                              constraints: const BoxConstraints(minHeight: 36),
                              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
                              decoration: BoxDecoration(
                                color: _pinFilter == item.$1 ? p.surface : Colors.transparent,
                                borderRadius: BorderRadius.circular(9),
                              ),
                              child: Text(
                                item.$2,
                                style: ReFindTypography.body(
                                  context,
                                  size: 12.5,
                                  weight: FontWeight.w600,
                                  color: _pinFilter == item.$1 ? p.ink : p.muted,
                                ),
                              ),
                            ),
                          ),
                      ],
                    ),
                  ),
                ],
              ),
            ),

            const SizedBox(height: 20),

            // Route Retracer Card
            Container(
              padding: const EdgeInsets.all(18),
              decoration: BoxDecoration(
                color: p.surface,
                borderRadius: BorderRadius.circular(16),
                border: Border.all(color: p.border),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Row(
                        children: [
                          Icon(Icons.route_outlined, size: 18, color: p.cobalt),
                          const SizedBox(width: 8),
                          Text(
                            'Retrace Your Campus Route',
                            style: ReFindTypography.display(context, size: 15.5),
                          ),
                        ],
                      ),
                      if (routeZones.length >= 2)
                        Row(
                          children: [
                            Text(
                              '~${_routeDistanceMeters}m corridor · ${visibleReports.length} nearby',
                              style: ReFindTypography.mono(
                                context,
                                size: 12,
                                weight: FontWeight.w600,
                                color: p.cobalt,
                              ),
                            ),
                            const SizedBox(width: 10),
                            TextButton(
                              onPressed: () => setState(() {
                                _routeStart = null;
                                _routeVia = null;
                                _routeEnd = null;
                              }),
                              child: const Text('Reset'),
                            ),
                          ],
                        ),
                    ],
                  ),
                  const SizedBox(height: 14),
                  LayoutBuilder(
                    builder: (context, c) {
                      final wideBar = c.maxWidth >= 660;
                      final fields = [
                        DropdownButtonFormField<String>(
                          value: _routeStart,
                          isExpanded: true,
                          decoration: const InputDecoration(labelText: '1. Starting Building'),
                          items: [
                            const DropdownMenuItem(value: null, child: Text('Select start…')),
                            for (final z in kCampusZones)
                              DropdownMenuItem(value: z.id, child: Text(z.name)),
                          ],
                          onChanged: (v) => setState(() => _routeStart = v),
                        ),
                        DropdownButtonFormField<String>(
                          value: _routeVia,
                          isExpanded: true,
                          decoration: const InputDecoration(labelText: '2. Stop Along the Way'),
                          items: [
                            const DropdownMenuItem(value: null, child: Text('None (direct)')),
                            for (final z in kCampusZones)
                              DropdownMenuItem(value: z.id, child: Text(z.name)),
                          ],
                          onChanged: (v) => setState(() => _routeVia = v),
                        ),
                        DropdownButtonFormField<String>(
                          value: _routeEnd,
                          isExpanded: true,
                          decoration: const InputDecoration(labelText: '3. Destination Building'),
                          items: [
                            const DropdownMenuItem(value: null, child: Text('Select destination…')),
                            for (final z in kCampusZones)
                              DropdownMenuItem(value: z.id, child: Text(z.name)),
                          ],
                          onChanged: (v) => setState(() => _routeEnd = v),
                        ),
                      ];

                      if (wideBar) {
                        return Row(
                          children: [
                            Expanded(child: fields[0]),
                            const SizedBox(width: 12),
                            Expanded(child: fields[1]),
                            const SizedBox(width: 12),
                            Expanded(child: fields[2]),
                          ],
                        );
                      }
                      return Column(
                        children: [
                          fields[0],
                          const SizedBox(height: 10),
                          fields[1],
                          const SizedBox(height: 10),
                          fields[2],
                        ],
                      );
                    },
                  ),
                ],
              ),
            ),

            const SizedBox(height: 22),

            // Interactive Campus Map + Selected Pin Panel
            if (isWide)
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(
                    flex: 8,
                    child: _buildMapCard(context, visibleReports, activeReport, routeZones),
                  ),
                  const SizedBox(width: 24),
                  Expanded(
                    flex: 4,
                    child: _buildInspectionRail(context, visibleReports, activeReport, routeZones),
                  ),
                ],
              )
            else ...[
              _buildMapCard(context, visibleReports, activeReport, routeZones),
              const SizedBox(height: 20),
              _buildInspectionRail(context, visibleReports, activeReport, routeZones),
            ],
          ],
        );
      },
    );
  }

  Widget _buildMapCard(
    BuildContext context,
    List<ItemReport> visibleReports,
    ItemReport? activeReport,
    List<CampusZone> routeZones,
  ) {
    final p = context.palette;

    return Container(
      decoration: BoxDecoration(
        color: p.surface,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: p.border),
      ),
      clipBehavior: Clip.antiAlias,
      child: Column(
        children: [
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 12),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Wrap(
                  spacing: 16,
                  runSpacing: 6,
                  children: [
                    _LegendItem(color: p.lost, label: 'Lost item'),
                    _LegendItem(color: p.found, label: 'Found item'),
                    if (routeZones.length >= 2)
                      _LegendItem(color: p.cobalt, label: 'Retraced corridor (115m)'),
                  ],
                ),
                Text(
                  'Scale: 100m grid',
                  style: ReFindTypography.mono(context, size: 11.5, color: p.muted),
                ),
              ],
            ),
          ),
          Divider(height: 1, color: p.border),
          Padding(
            padding: const EdgeInsets.all(14),
            child: AspectRatio(
              aspectRatio: 600 / 420,
              child: LayoutBuilder(
                builder: (context, mapBox) {
                  final sx = mapBox.maxWidth / 600.0;
                  final sy = mapBox.maxHeight / 420.0;

                  return ClipRRect(
                    borderRadius: BorderRadius.circular(12),
                    child: Stack(
                      children: [
                        Positioned.fill(
                          child: CustomPaint(
                            painter: _CampusMapPainter(
                              isDark: p.isDark,
                              routeZones: routeZones,
                              cobalt: p.cobalt,
                            ),
                          ),
                        ),
                        // Interactive Building Labels
                        for (final z in kCampusZones)
                          Positioned(
                            left: (z.x - 48) * sx,
                            top: (z.y + 22) * sy,
                            width: 96 * sx,
                            child: Text(
                              z.shortName,
                              textAlign: TextAlign.center,
                              style: TextStyle(
                                fontSize: (10.5 * sx).clamp(9.0, 12.0),
                                fontWeight: FontWeight.w600,
                                color: p.isDark ? const Color(0xFFCBD5E1) : const Color(0xFF374151),
                              ),
                            ),
                          ),
                        // Interactive Clickable Pins
                        for (final report in visibleReports)
                          Positioned(
                            left: report.x * sx - 18,
                            top: report.y * sy - 18,
                            width: 36,
                            height: 36,
                            child: Tooltip(
                              message: '${report.caseCode} · ${report.title}',
                              child: InkWell(
                                customBorder: const CircleBorder(),
                                onTap: () => setState(() => _selectedReportId = report.id),
                                child: Center(
                                  child: AnimatedContainer(
                                    duration: const Duration(milliseconds: 160),
                                    width: activeReport?.id == report.id ? 28 : 22,
                                    height: activeReport?.id == report.id ? 28 : 22,
                                    decoration: BoxDecoration(
                                      color: report.type == ReportType.lost ? p.lost : p.found,
                                      shape: BoxShape.circle,
                                      border: Border.all(color: Colors.white, width: 2.5),
                                      boxShadow: [
                                        if (activeReport?.id == report.id)
                                          BoxShadow(
                                            color: (report.type == ReportType.lost
                                                    ? p.lost
                                                    : p.found)
                                                .withValues(alpha: 0.35),
                                            blurRadius: 10,
                                            spreadRadius: 3,
                                          ),
                                      ],
                                    ),
                                    child: Center(
                                      child: Text(
                                        report.type == ReportType.lost ? 'L' : 'F',
                                        style: const TextStyle(
                                          color: Colors.white,
                                          fontSize: 10,
                                          fontWeight: FontWeight.w800,
                                        ),
                                      ),
                                    ),
                                  ),
                                ),
                              ),
                            ),
                          ),
                      ],
                    ),
                  );
                },
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildInspectionRail(
    BuildContext context,
    List<ItemReport> visibleReports,
    ItemReport? activeReport,
    List<CampusZone> routeZones,
  ) {
    final p = context.palette;

    return Column(
      children: [
        if (activeReport != null)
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
                ItemMedia(
                  photo: activeReport.photos.isNotEmpty ? activeReport.photos.first : null,
                  category: activeReport.category,
                  colorValue: activeReport.colorValue,
                  colorName: activeReport.colorName,
                ),
                Padding(
                  padding: const EdgeInsets.all(18),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text(
                            '${activeReport.type == ReportType.lost ? 'Lost' : 'Found'} · ${activeReport.category.label}',
                            style: ReFindTypography.body(
                              context,
                              size: 12,
                              weight: FontWeight.w700,
                              color: activeReport.type == ReportType.lost ? p.lost : p.found,
                            ),
                          ),
                          Text(
                            activeReport.caseCode,
                            style: ReFindTypography.mono(context, size: 11.5, color: p.muted),
                          ),
                        ],
                      ),
                      const SizedBox(height: 6),
                      Text(
                        activeReport.title,
                        style: ReFindTypography.display(context, size: 18),
                      ),
                      const SizedBox(height: 8),
                      Text(
                        '${getCampusZone(activeReport.buildingId).name} — ${activeReport.locationNote}',
                        style: ReFindTypography.body(context, size: 12.5, color: p.muted),
                      ),
                      const SizedBox(height: 8),
                      Text(
                        activeReport.description,
                        maxLines: 3,
                        overflow: TextOverflow.ellipsis,
                        style: ReFindTypography.body(context, size: 12.5),
                      ),
                      const SizedBox(height: 16),
                      Row(
                        children: [
                          Expanded(
                            child: FilledButton(
                              onPressed: () => widget.onSelectReport(activeReport),
                              style: FilledButton.styleFrom(
                                backgroundColor: p.primaryButtonBg,
                                foregroundColor: p.primaryButtonFg,
                                minimumSize: const Size(0, 42),
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(11),
                                ),
                              ),
                              child: const Text('Inspect Case'),
                            ),
                          ),
                          const SizedBox(width: 8),
                          OutlinedButton(
                            onPressed: () => widget.onMatchReport(activeReport),
                            style: OutlinedButton.styleFrom(
                              side: BorderSide(color: p.border),
                              foregroundColor: p.ink,
                              minimumSize: const Size(0, 42),
                              shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(11),
                              ),
                            ),
                            child: const Text('Match'),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              ],
            ),
          )
        else
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(24),
            decoration: BoxDecoration(
              color: p.surface,
              borderRadius: BorderRadius.circular(18),
              border: Border.all(color: p.border),
            ),
            child: Text(
              'No open cases found along this corridor. Reset your route or switch pin filters.',
              style: ReFindTypography.body(context, size: 13, color: p.muted),
            ),
          ),
        const SizedBox(height: 14),
        Container(
          width: double.infinity,
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: p.surface,
            borderRadius: BorderRadius.circular(18),
            border: Border.all(color: p.border),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 4),
                child: Text(
                  routeZones.length >= 2
                      ? 'Cases along route (${visibleReports.length})'
                      : 'Active campus pins (${visibleReports.length})',
                  style: ReFindTypography.body(
                    context,
                    size: 12,
                    weight: FontWeight.w600,
                    color: p.muted,
                  ),
                ),
              ),
              const SizedBox(height: 4),
              for (final r in visibleReports)
                InkWell(
                  borderRadius: BorderRadius.circular(10),
                  onTap: () => setState(() => _selectedReportId = r.id),
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 10),
                    decoration: BoxDecoration(
                      color: activeReport?.id == r.id ? p.subtle : Colors.transparent,
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: Row(
                      children: [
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
                                  size: 12.5,
                                  weight: FontWeight.w600,
                                ),
                              ),
                              const SizedBox(height: 2),
                              Text(
                                '${r.type == ReportType.lost ? 'Lost' : 'Found'} · ${getCampusZone(r.buildingId).shortName} · ${formatRelativeTime(r.occurredAt)}',
                                style: ReFindTypography.body(
                                  context,
                                  size: 11.5,
                                  color: p.muted,
                                ),
                              ),
                            ],
                          ),
                        ),
                        Text(
                          r.caseCode,
                          style: ReFindTypography.mono(context, size: 11, color: p.muted),
                        ),
                      ],
                    ),
                  ),
                ),
            ],
          ),
        ),
      ],
    );
  }
}

class _LegendItem extends StatelessWidget {
  final Color color;
  final String label;

  const _LegendItem({required this.color, required this.label});

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Container(
          width: 9,
          height: 9,
          decoration: BoxDecoration(color: color, shape: BoxShape.circle),
        ),
        const SizedBox(width: 6),
        Text(
          label,
          style: ReFindTypography.body(context, size: 12, weight: FontWeight.w500, color: p.muted),
        ),
      ],
    );
  }
}

class _CampusMapPainter extends CustomPainter {
  final bool isDark;
  final List<CampusZone> routeZones;
  final Color cobalt;

  const _CampusMapPainter({
    required this.isDark,
    required this.routeZones,
    required this.cobalt,
  });

  @override
  void paint(Canvas canvas, Size size) {
    final sx = size.width / 600.0;
    final sy = size.height / 420.0;

    // Background ground
    canvas.drawRect(
      Offset.zero & size,
      Paint()..color = isDark ? const Color(0xFF0D1117) : const Color(0xFFEAE8E1),
    );

    // Architectural grid
    final gridPaint = Paint()
      ..color = isDark ? Colors.white.withValues(alpha: 0.04) : Colors.black.withValues(alpha: 0.05)
      ..strokeWidth = 0.8;
    for (double x = 0; x <= 600; x += 50) {
      canvas.drawLine(Offset(x * sx, 0), Offset(x * sx, size.height), gridPaint);
    }
    for (double y = 0; y <= 420; y += 50) {
      canvas.drawLine(Offset(0, y * sy), Offset(size.width, y * sy), gridPaint);
    }

    // Quad greenery
    final parkPaint = Paint()
      ..color = isDark ? const Color(0xFF13241C) : const Color(0xFFDCE8DC);
    canvas.drawOval(
      Rect.fromCenter(
        center: Offset(295 * sx, 165 * sy),
        width: 192 * sx,
        height: 112 * sy,
      ),
      parkPaint,
    );
    canvas.drawRRect(
      RRect.fromRectAndRadius(
        Rect.fromLTWH(55 * sx, 45 * sy, 95 * sx, 68 * sy),
        const Radius.circular(18),
      ),
      parkPaint,
    );

    // Pedestrian paths
    final pathPaint = Paint()
      ..color = isDark ? const Color(0xFF1E2633) : Colors.white.withValues(alpha: 0.88)
      ..strokeWidth = 5 * sx
      ..strokeCap = StrokeCap.round;
    for (final edge in kCampusPaths) {
      final a = getCampusZone(edge.$1);
      final b = getCampusZone(edge.$2);
      canvas.drawLine(Offset(a.x * sx, a.y * sy), Offset(b.x * sx, b.y * sy), pathPaint);
    }

    // Highlighted retraced route corridor
    if (routeZones.length >= 2) {
      final routePath = Path()..moveTo(routeZones.first.x * sx, routeZones.first.y * sy);
      for (var i = 1; i < routeZones.length; i++) {
        routePath.lineTo(routeZones[i].x * sx, routeZones[i].y * sy);
      }
      canvas.drawPath(
        routePath,
        Paint()
          ..color = cobalt.withValues(alpha: 0.16)
          ..style = PaintingStyle.stroke
          ..strokeWidth = 34 * sx
          ..strokeCap = StrokeCap.round
          ..strokeJoin = StrokeJoin.round,
      );
      canvas.drawPath(
        routePath,
        Paint()
          ..color = cobalt
          ..style = PaintingStyle.stroke
          ..strokeWidth = 3.2 * sx
          ..strokeCap = StrokeCap.round
          ..strokeJoin = StrokeJoin.round,
      );
    }

    // Building footprints
    for (final z in kCampusZones) {
      final onRoute = routeZones.any((rz) => rz.id == z.id);
      final rect = RRect.fromRectAndRadius(
        Rect.fromCenter(
          center: Offset(z.x * sx, z.y * sy),
          width: 82 * sx,
          height: 38 * sy,
        ),
        const Radius.circular(7),
      );
      canvas.drawRRect(
        rect,
        Paint()
          ..color = onRoute
              ? (isDark ? const Color(0xFF172554) : const Color(0xFFDBEAFE))
              : (isDark ? const Color(0xFF161D27) : const Color(0xFFF9F9F7)),
      );
      canvas.drawRRect(
        rect,
        Paint()
          ..color = onRoute
              ? cobalt
              : (isDark ? const Color(0xFF2D3748) : const Color(0xFFD0CEC6))
          ..style = PaintingStyle.stroke
          ..strokeWidth = onRoute ? 2.0 : 1.2,
      );
    }

    // Scale bar bottom-left
    final scalePaint = Paint()
      ..color = isDark ? const Color(0xFF94A3B8) : const Color(0xFF575E6B)
      ..strokeWidth = 1.6;
    canvas.drawLine(Offset(20 * sx, 396 * sy), Offset(90 * sx, 396 * sy), scalePaint);
    canvas.drawLine(Offset(20 * sx, 392 * sy), Offset(20 * sx, 400 * sy), scalePaint);
    canvas.drawLine(Offset(90 * sx, 392 * sy), Offset(90 * sx, 400 * sy), scalePaint);
  }

  @override
  bool shouldRepaint(covariant _CampusMapPainter oldDelegate) =>
      oldDelegate.isDark != isDark ||
      oldDelegate.routeZones.length != routeZones.length ||
      oldDelegate.cobalt != cobalt;
}
