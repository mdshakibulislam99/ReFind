import 'package:flutter/material.dart';
import 'package:latlong2/latlong.dart';
import '../data/campus_data.dart';
import '../models/refind_models.dart';
import '../state/refind_store.dart';
import '../theme/refind_theme.dart';
import '../widgets/amap_canvas.dart';
import '../widgets/item_media.dart';

enum _StatusFilter { all, lost, found, reunited }

enum _SortOrder {
  recent('Recent'),
  newest('Latest post'),
  oldest('Oldest post'),
  title('A–Z');

  final String label;
  const _SortOrder(this.label);
}

class DiscoverView extends StatefulWidget {
  final ReFindStore store;
  final void Function(ReportType type) onOpenReportModal;
  final void Function(ItemReport report) onOpenDetail;
  final VoidCallback? onOpenDesks;

  const DiscoverView({
    super.key,
    required this.store,
    required this.onOpenReportModal,
    required this.onOpenDetail,
    this.onOpenDesks,
  });

  @override
  State<DiscoverView> createState() => _DiscoverViewState();
}

class _DiscoverViewState extends State<DiscoverView> {
  final TextEditingController _searchCtrl = TextEditingController();
  _StatusFilter _statusFilter = _StatusFilter.all;
  _SortOrder _sortOrder = _SortOrder.recent;
  ItemCategory? _categoryFilter;
  LatLng? _areaCenter;
  double _areaRadiusKm = 5;

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  List<ItemReport> get _filtered {
    final q = _searchCtrl.text.trim().toLowerCase();
    final matches = widget.store.reports.where((r) {
      if (r.flagged && !r.isMine) return false;
      if (_statusFilter == _StatusFilter.lost &&
          (r.type != ReportType.lost || r.status != ReportStatus.open)) {
        return false;
      }
      if (_statusFilter == _StatusFilter.found &&
          (r.type != ReportType.found || r.status != ReportStatus.open)) {
        return false;
      }
      if (_statusFilter == _StatusFilter.reunited &&
          r.status != ReportStatus.reunited) {
        return false;
      }
      if (_categoryFilter != null && r.category != _categoryFilter) {
        return false;
      }
      final areaCenter = _areaCenter;
      if (areaCenter != null &&
          geoDistanceMeters(
                r.lat,
                r.lng,
                areaCenter.latitude,
                areaCenter.longitude,
              ) >
              _areaRadiusKm * 1000) {
        return false;
      }
      if (q.isNotEmpty) {
        final hay =
            '${r.caseCode} ${r.title} ${r.brand} ${r.colorName} ${r.category.label} ${r.description} ${r.buildingId} ${r.locationNote} ${r.lat} ${r.lng}'
                .toLowerCase();
        if (!hay.contains(q)) return false;
      }
      return true;
    }).toList();

    switch (_sortOrder) {
      case _SortOrder.recent:
        break;
      case _SortOrder.newest:
        matches.sort((a, b) => b.createdAt.compareTo(a.createdAt));
      case _SortOrder.oldest:
        matches.sort((a, b) => a.createdAt.compareTo(b.createdAt));
      case _SortOrder.title:
        matches.sort(
          (a, b) => a.title.toLowerCase().compareTo(b.title.toLowerCase()),
        );
    }
    return matches;
  }

  ({ItemReport source, MatchCandidate topMatch})? _findTopMatch() {
    final openLost = widget.store.reports
        .where(
          (r) =>
              r.type == ReportType.lost &&
              r.status == ReportStatus.open &&
              !r.flagged,
        )
        .toList();
    final mineFirst = openLost.where((r) => r.isMine).toList();
    final pool = mineFirst.isNotEmpty ? mineFirst : openLost;

    ItemReport? bestSource;
    MatchCandidate? bestCand;

    for (final lost in pool) {
      final ranked = MatchEngine.rankCandidates(
        query: MatchQuerySpec.fromReport(
          lost,
          visitedRoute: widget.store.stopsForDay(lost.occurredAt),
        ),
        allReports: widget.store.reports,
        combinedMode: true,
      );
      if (ranked.isEmpty) continue;
      if (bestCand == null ||
          ranked.first.breakdown.combinedScore >
              bestCand.breakdown.combinedScore) {
        bestSource = lost;
        bestCand = ranked.first;
      }
    }
    if (bestSource == null || bestCand == null) return null;
    return (source: bestSource, topMatch: bestCand);
  }

  Future<void> _openAreaFilterSheet() async {
    final reports = widget.store.reports;
    final initialCenter =
        _areaCenter ??
        (reports.isNotEmpty
            ? LatLng(reports.first.lat, reports.first.lng)
            : const LatLng(kCampusCenterLat, kCampusCenterLng));
    final selection = await showModalBottomSheet<_AreaFilterSelection>(
      context: context,
      isScrollControlled: true,
      backgroundColor: context.palette.surface,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (context) => SizedBox(
        height: MediaQuery.sizeOf(context).height * 0.86,
        child: _AreaFilterSheet(
          initialCenter: initialCenter,
          selectedCenter: _areaCenter,
          initialRadiusKm: _areaRadiusKm,
          initialZoom: 12.0,
        ),
      ),
    );

    if (selection != null && mounted) {
      setState(() {
        _areaCenter = selection.center;
        _areaRadiusKm = selection.radiusKm;
      });
    }
  }

  Future<void> _openReportFilters({
    required int allCount,
    required int lostCount,
    required int foundCount,
    required int reunitedCount,
  }) async {
    final selection = await showModalBottomSheet<_ReportFilterSelection>(
      context: context,
      isScrollControlled: true,
      backgroundColor: context.palette.surface,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (context) => SizedBox(
        height: MediaQuery.sizeOf(context).height * 0.74,
        child: _ReportFilterSheet(
          initialStatus: _statusFilter,
          initialCategory: _categoryFilter,
          statusCounts: {
            _StatusFilter.all: allCount,
            _StatusFilter.lost: lostCount,
            _StatusFilter.found: foundCount,
            _StatusFilter.reunited: reunitedCount,
          },
        ),
      ),
    );

    if (selection != null && mounted) {
      if (selection.clearAll) {
        _clearFilters();
      } else {
        setState(() {
          _statusFilter = selection.status;
          _categoryFilter = selection.category;
        });
      }
    }
  }

  void _clearFilters() {
    setState(() {
      _searchCtrl.clear();
      _statusFilter = _StatusFilter.all;
      _categoryFilter = null;
      _areaCenter = null;
      _areaRadiusKm = 5;
    });
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final reports = widget.store.reports
        .where((r) => !r.flagged || r.isMine)
        .toList();
    final openLostCount = reports
        .where(
          (r) => r.type == ReportType.lost && r.status == ReportStatus.open,
        )
        .length;
    final openFoundCount = reports
        .where(
          (r) => r.type == ReportType.found && r.status == ReportStatus.open,
        )
        .length;
    final reunitedCount = reports
        .where((r) => r.status == ReportStatus.reunited)
        .length;
    final filtered = _filtered;
    final topMatch = _findTopMatch();
    final selectedFilterCount =
        (_statusFilter == _StatusFilter.all ? 0 : 1) +
        (_categoryFilter == null ? 0 : 1);

    return LayoutBuilder(
      builder: (context, constraints) {
        final w = constraints.maxWidth;
        final cols = w >= 960 ? 3 : (w >= 620 ? 2 : 1);
        const gap = 14.0;

        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // 1. Clean Single-Row Search Bar + Map Area Filter
            Row(
              children: [
                Expanded(
                  child: Container(
                    height: 46,
                    decoration: BoxDecoration(
                      color: p.surface,
                      borderRadius: BorderRadius.circular(13),
                      border: Border.all(color: p.border),
                    ),
                    child: Row(
                      children: [
                        const SizedBox(width: 12),
                        Icon(Icons.search_rounded, size: 19, color: p.muted),
                        const SizedBox(width: 8),
                        Expanded(
                          child: TextField(
                            controller: _searchCtrl,
                            onChanged: (_) => setState(() {}),
                            style: ReFindTypography.body(context, size: 14),
                            decoration: InputDecoration(
                              hintText: 'Search item, color, or place...',
                              hintStyle: ReFindTypography.body(
                                context,
                                size: 14,
                                color: p.muted,
                              ),
                              border: InputBorder.none,
                              enabledBorder: InputBorder.none,
                              focusedBorder: InputBorder.none,
                              filled: false,
                              isDense: true,
                              contentPadding: const EdgeInsets.symmetric(
                                vertical: 10,
                              ),
                            ),
                          ),
                        ),
                        if (_searchCtrl.text.isNotEmpty)
                          IconButton(
                            tooltip: 'Clear search',
                            onPressed: () {
                              _searchCtrl.clear();
                              setState(() {});
                            },
                            icon: Icon(
                              Icons.close_rounded,
                              size: 18,
                              color: p.muted,
                            ),
                          )
                        else
                          IconButton(
                            tooltip: 'Search by photo',
                            onPressed: () =>
                                widget.store.setActiveTab(NavTab.match),
                            icon: Icon(
                              Icons.photo_camera_outlined,
                              size: 19,
                              color: p.muted,
                            ),
                          ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                Tooltip(
                  message: 'Choose an area on the map',
                  child: InkWell(
                    onTap: _openAreaFilterSheet,
                    borderRadius: BorderRadius.circular(13),
                    child: Container(
                      height: 46,
                      width: w < 320 ? 46 : 76,
                      decoration: BoxDecoration(
                        color: _areaCenter != null ? p.ink : p.surface,
                        borderRadius: BorderRadius.circular(13),
                        border: Border.all(
                          color: _areaCenter != null ? p.ink : p.border,
                        ),
                      ),
                      child: w < 320
                          ? Icon(
                              Icons.map_outlined,
                              size: 19,
                              color: _areaCenter != null ? p.canvas : p.ink,
                            )
                          : Row(
                              mainAxisAlignment: MainAxisAlignment.center,
                              children: [
                                Icon(
                                  Icons.map_outlined,
                                  size: 18,
                                  color: _areaCenter != null ? p.canvas : p.ink,
                                ),
                                const SizedBox(width: 5),
                                Text(
                                  'Map',
                                  style: ReFindTypography.body(
                                    context,
                                    size: 13,
                                    weight: FontWeight.w600,
                                    color: _areaCenter != null
                                        ? p.canvas
                                        : p.ink,
                                  ),
                                ),
                              ],
                            ),
                    ),
                  ),
                ),
              ],
            ),

            const SizedBox(height: 10),

            // 2. Clean, Full-Label Quick Actions (Zero Truncation, Zero Pastel Boxes)
            Row(
              children: [
                Expanded(
                  child: _CleanActionButton(
                    icon: Icons.add_circle_outline_rounded,
                    accent: p.lost,
                    label: w < 290 ? 'Lost' : 'Report lost',
                    onTap: () => widget.onOpenReportModal(ReportType.lost),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: _CleanActionButton(
                    icon: Icons.check_circle_outline_rounded,
                    accent: p.found,
                    label: w < 290 ? 'Found' : 'Report found',
                    onTap: () => widget.onOpenReportModal(ReportType.found),
                  ),
                ),
              ],
            ),

            // 3. Calm, Readable Top-Match Strip (No Loud Gradient Box, No Cut-Off Title)
            if (topMatch != null) ...[
              const SizedBox(height: 10),
              InkWell(
                onTap: () => widget.store.jumpToMatch(topMatch.source),
                borderRadius: BorderRadius.circular(14),
                child: Container(
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    color: p.surface,
                    borderRadius: BorderRadius.circular(14),
                    border: Border.all(color: p.border),
                  ),
                  child: Row(
                    children: [
                      SizedBox(
                        width: 44,
                        child: ItemMedia(
                          photo: topMatch.topMatch.report.photos.isNotEmpty
                              ? topMatch.topMatch.report.photos.first
                              : null,
                          category: topMatch.topMatch.report.category,
                          colorValue: topMatch.topMatch.report.colorValue,
                          colorName: topMatch.topMatch.report.colorName,
                          aspectRatio: 1,
                          borderRadius: BorderRadius.circular(9),
                          useThumbnail: true,
                        ),
                      ),
                      const SizedBox(width: 11),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              '${topMatch.topMatch.breakdown.combinedScore}% match · ${formatReportPlaceLabel(topMatch.topMatch.report, short: true)} · ${topMatch.topMatch.breakdown.matchedAlongRoute ? '${topMatch.topMatch.breakdown.routeDistanceMeters}m from route' : '${topMatch.topMatch.breakdown.distanceMeters}m'}',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: ReFindTypography.body(
                                context,
                                size: 11.5,
                                weight: FontWeight.w700,
                                color: p.brand,
                              ),
                            ),
                            const SizedBox(height: 2),
                            Text(
                              topMatch.topMatch.report.title,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: ReFindTypography.body(
                                context,
                                size: 13.5,
                                weight: FontWeight.w600,
                                color: p.ink,
                              ),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(width: 6),
                      Icon(
                        Icons.chevron_right_rounded,
                        size: 20,
                        color: p.muted,
                      ),
                    ],
                  ),
                ),
              ),
            ],

            const SizedBox(height: 14),

            // Feed utilities keep filters available without two horizontal rows.
            Row(
              children: [
                Expanded(
                  child: Text(
                    _areaCenter != null
                        ? 'Within ${_areaRadiusKm.toStringAsFixed(0)} km · ${filtered.length} ${filtered.length == 1 ? 'item' : 'items'}'
                        : '${filtered.length} ${filtered.length == 1 ? 'item' : 'items'}',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: ReFindTypography.display(
                      context,
                      size: 16,
                      weight: FontWeight.w700,
                      color: p.ink,
                    ),
                  ),
                ),
                if (widget.onOpenDesks != null) ...[
                  Tooltip(
                    message: 'Campus Safe Desks',
                    child: InkWell(
                      onTap: widget.onOpenDesks!,
                      borderRadius: BorderRadius.circular(8),
                      child: Padding(
                        padding: EdgeInsets.symmetric(
                          horizontal: w < 390 ? 0 : 8,
                          vertical: 5,
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: w >= 390
                              ? [
                                  Icon(
                                    Icons.verified_user_outlined,
                                    size: 14,
                                    color: p.found,
                                  ),
                                  const SizedBox(width: 4),
                                  Text(
                                    'Safe desks',
                                    style: ReFindTypography.body(
                                      context,
                                      size: 12.5,
                                      weight: FontWeight.w600,
                                      color: p.muted,
                                    ),
                                  ),
                                ]
                              : w >= 320
                              ? [
                                  Text(
                                    'Safe desks',
                                    style: ReFindTypography.body(
                                      context,
                                      size: 12,
                                      weight: FontWeight.w600,
                                      color: p.muted,
                                    ),
                                  ),
                                ]
                              : [
                                  Icon(
                                    Icons.verified_user_outlined,
                                    size: 14,
                                    color: p.found,
                                  ),
                                ],
                        ),
                      ),
                    ),
                  ),
                ],
                Tooltip(
                  message: 'Filter reports',
                  child: InkWell(
                    onTap: () => _openReportFilters(
                      allCount: reports.length,
                      lostCount: openLostCount,
                      foundCount: openFoundCount,
                      reunitedCount: reunitedCount,
                    ),
                    borderRadius: BorderRadius.circular(8),
                    child: Padding(
                      padding: EdgeInsets.symmetric(
                        horizontal: w < 390 ? 4 : 7,
                        vertical: 5,
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(
                            Icons.tune_rounded,
                            size: 15,
                            color: selectedFilterCount > 0 ? p.brand : p.muted,
                          ),
                          if (w >= 320) ...[
                            const SizedBox(width: 4),
                            Text(
                              selectedFilterCount == 0
                                  ? 'Filter'
                                  : 'Filter $selectedFilterCount',
                              style: ReFindTypography.body(
                                context,
                                size: 12.5,
                                weight: FontWeight.w600,
                                color: selectedFilterCount > 0
                                    ? p.brand
                                    : p.ink,
                              ),
                            ),
                          ],
                        ],
                      ),
                    ),
                  ),
                ),
                PopupMenuButton<_SortOrder>(
                  tooltip: 'Sort listings',
                  color: p.surface,
                  onSelected: (next) => setState(() => _sortOrder = next),
                  itemBuilder: (ctx) => _SortOrder.values
                      .map(
                        (opt) => PopupMenuItem<_SortOrder>(
                          value: opt,
                          child: Row(
                            children: [
                              Expanded(child: Text(opt.label)),
                              if (_sortOrder == opt)
                                Icon(
                                  Icons.check_rounded,
                                  size: 16,
                                  color: p.brand,
                                ),
                            ],
                          ),
                        ),
                      )
                      .toList(),
                  child: Padding(
                    padding: EdgeInsets.symmetric(
                      horizontal: w < 390 ? 4 : 6,
                      vertical: 5,
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(
                          w >= 390 ? _sortOrder.label : 'Sort',
                          style: ReFindTypography.body(
                            context,
                            size: 12.5,
                            weight: FontWeight.w600,
                            color: p.ink,
                          ),
                        ),
                        const SizedBox(width: 2),
                        Icon(
                          Icons.keyboard_arrow_down_rounded,
                          size: 16,
                          color: p.muted,
                        ),
                      ],
                    ),
                  ),
                ),
              ],
            ),

            const SizedBox(height: 10),

            if (filtered.isEmpty)
              Container(
                width: double.infinity,
                padding: const EdgeInsets.symmetric(
                  horizontal: 20,
                  vertical: 40,
                ),
                decoration: BoxDecoration(
                  color: p.surface,
                  borderRadius: BorderRadius.circular(16),
                  border: Border.all(color: p.border),
                ),
                child: Column(
                  children: [
                    Icon(Icons.search_off_rounded, size: 30, color: p.muted),
                    const SizedBox(height: 12),
                    Text(
                      'No matching items',
                      style: ReFindTypography.display(context, size: 18),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      'Try clearing your filters or post a lost report so ReFind watches new finds for you.',
                      textAlign: TextAlign.center,
                      style: ReFindTypography.body(
                        context,
                        size: 13.5,
                        color: p.muted,
                      ),
                    ),
                    const SizedBox(height: 16),
                    FilledButton(
                      onPressed: _clearFilters,
                      style: FilledButton.styleFrom(
                        backgroundColor: p.primaryButtonBg,
                        foregroundColor: p.primaryButtonFg,
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(11),
                        ),
                      ),
                      child: const Text('Clear filters'),
                    ),
                  ],
                ),
              )
            else
              Wrap(
                spacing: gap,
                runSpacing: gap,
                children: filtered.map((report) {
                  final cardWidth = (w - gap * (cols - 1)) / cols;
                  return SizedBox(
                    width: cardWidth,
                    child: _MobileItemCard(
                      report: report,
                      isSaved: widget.store.isSaved(report.id),
                      onToggleSave: () => widget.store.toggleSaved(report.id),
                      onTap: () => widget.onOpenDetail(report),
                      onMatch: () => widget.store.jumpToMatch(report),
                    ),
                  );
                }).toList(),
              ),
          ],
        );
      },
    );
  }
}

class _CleanActionButton extends StatelessWidget {
  final IconData icon;
  final Color accent;
  final String label;
  final VoidCallback onTap;

  const _CleanActionButton({
    required this.icon,
    required this.accent,
    required this.label,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(12),
      child: Container(
        height: 44,
        padding: const EdgeInsets.symmetric(horizontal: 12),
        decoration: BoxDecoration(
          color: p.surface,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: p.border),
        ),
        child: Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Icon(icon, size: 17, color: accent),
            const SizedBox(width: 7),
            Flexible(
              child: Text(
                label,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: ReFindTypography.body(
                  context,
                  size: 13.5,
                  weight: FontWeight.w600,
                  color: p.ink,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _ReportFilterSelection {
  final _StatusFilter status;
  final ItemCategory? category;
  final bool clearAll;

  const _ReportFilterSelection({
    required this.status,
    required this.category,
    this.clearAll = false,
  });
}

class _ReportFilterSheet extends StatefulWidget {
  final _StatusFilter initialStatus;
  final ItemCategory? initialCategory;
  final Map<_StatusFilter, int> statusCounts;

  const _ReportFilterSheet({
    required this.initialStatus,
    required this.initialCategory,
    required this.statusCounts,
  });

  @override
  State<_ReportFilterSheet> createState() => _ReportFilterSheetState();
}

class _ReportFilterSheetState extends State<_ReportFilterSheet> {
  late _StatusFilter _status = widget.initialStatus;
  late ItemCategory? _category = widget.initialCategory;

  String _statusLabel(_StatusFilter status) => switch (status) {
    _StatusFilter.all => 'All',
    _StatusFilter.lost => 'Lost',
    _StatusFilter.found => 'Found',
    _StatusFilter.reunited => 'Reunited',
  };

  void _apply() {
    Navigator.of(
      context,
    ).pop(_ReportFilterSelection(status: _status, category: _category));
  }

  void _clear() {
    Navigator.of(context).pop(
      const _ReportFilterSelection(
        status: _StatusFilter.all,
        category: null,
        clearAll: true,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;

    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(20, 18, 20, 12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    'Filter reports',
                    style: ReFindTypography.display(
                      context,
                      size: 20,
                      weight: FontWeight.w700,
                      color: p.ink,
                    ),
                  ),
                ),
                IconButton(
                  tooltip: 'Close filters',
                  onPressed: () => Navigator.of(context).pop(),
                  icon: const Icon(Icons.close_rounded),
                ),
              ],
            ),
            const SizedBox(height: 8),
            Expanded(
              child: SingleChildScrollView(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Status',
                      style: ReFindTypography.body(
                        context,
                        size: 14,
                        weight: FontWeight.w700,
                        color: p.ink,
                      ),
                    ),
                    const SizedBox(height: 10),
                    Wrap(
                      spacing: 8,
                      runSpacing: 4,
                      children: _StatusFilter.values.map((status) {
                        final count = widget.statusCounts[status] ?? 0;
                        return ChoiceChip(
                          label: Text('${_statusLabel(status)} ($count)'),
                          selected: _status == status,
                          onSelected: (_) => setState(() => _status = status),
                        );
                      }).toList(),
                    ),
                    const SizedBox(height: 22),
                    Text(
                      'Category',
                      style: ReFindTypography.body(
                        context,
                        size: 14,
                        weight: FontWeight.w700,
                        color: p.ink,
                      ),
                    ),
                    const SizedBox(height: 10),
                    Wrap(
                      spacing: 8,
                      runSpacing: 4,
                      children: [
                        ChoiceChip(
                          label: const Text('All categories'),
                          selected: _category == null,
                          onSelected: (_) => setState(() => _category = null),
                        ),
                        ...ItemCategory.values.map(
                          (category) => ChoiceChip(
                            label: Text(category.label),
                            selected: _category == category,
                            onSelected: (_) =>
                                setState(() => _category = category),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 12),
            Wrap(
              alignment: WrapAlignment.spaceBetween,
              spacing: 8,
              runSpacing: 4,
              children: [
                TextButton(
                  onPressed: _clear,
                  child: const Text('Clear filters'),
                ),
                FilledButton(
                  onPressed: _apply,
                  child: const Text('Show results'),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class _MobileItemCard extends StatelessWidget {
  final ItemReport report;
  final bool isSaved;
  final VoidCallback onToggleSave;
  final VoidCallback onTap;
  final VoidCallback onMatch;

  const _MobileItemCard({
    required this.report,
    required this.isSaved,
    required this.onToggleSave,
    required this.onTap,
    required this.onMatch,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final isReunited = report.status == ReportStatus.reunited;
    final statusLabel = isReunited
        ? 'Reunited'
        : (report.type == ReportType.lost ? 'Lost' : 'Found');
    final statusColor = isReunited
        ? p.reunited
        : (report.type == ReportType.lost ? p.lost : p.found);

    return Container(
      decoration: BoxDecoration(
        color: p.surface,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: p.border),
        boxShadow: p.cardShadow,
      ),
      clipBehavior: Clip.antiAlias,
      child: Material(
        color: Colors.transparent,
        child: InkWell(
          onTap: onTap,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              // Clean Edge-to-Edge Photo
              ItemMedia(
                photo: report.photos.isNotEmpty ? report.photos.first : null,
                category: report.category,
                colorValue: report.colorValue,
                colorName: report.colorName,
                aspectRatio: 16 / 9,
                useThumbnail: true,
              ),

              Padding(
                padding: const EdgeInsets.fromLTRB(14, 11, 14, 12),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    // Unboxed Metadata Kicker
                    Row(
                      children: [
                        Text(
                          statusLabel,
                          style: ReFindTypography.body(
                            context,
                            size: 12,
                            weight: FontWeight.w700,
                            color: statusColor,
                          ),
                        ),
                        Expanded(
                          child: Text(
                            ' · ${report.category.label} · '
                            'Posted ${formatRelativeTime(report.createdAt)}',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: ReFindTypography.body(
                              context,
                              size: 12,
                              color: p.muted,
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Text(
                          report.caseCode,
                          style: ReFindTypography.mono(
                            context,
                            size: 11.5,
                            color: p.muted,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 4),

                    // Crisp Title
                    Text(
                      report.title,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: ReFindTypography.cardTitle(context, size: 16.5),
                    ),
                    const SizedBox(height: 8),

                    // Location + Subtle Actions
                    Row(
                      children: [
                        Icon(Icons.place_outlined, size: 14.5, color: p.muted),
                        const SizedBox(width: 4),
                        Expanded(
                          child: Text(
                            formatReportPlaceLabel(report),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: ReFindTypography.body(
                              context,
                              size: 12.5,
                              color: p.muted,
                            ),
                          ),
                        ),
                        if (!isReunited) ...[
                          const SizedBox(width: 4),
                          InkWell(
                            onTap: report.type == ReportType.found
                                ? onTap
                                : onMatch,
                            borderRadius: BorderRadius.circular(8),
                            child: Tooltip(
                              message: report.type == ReportType.found
                                  ? 'Open this found report to claim or chat'
                                  : 'Find a match',
                              child: Padding(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 8,
                                  vertical: 4,
                                ),
                                child: Text(
                                  report.type == ReportType.found
                                      ? 'Claim'
                                      : 'Match',
                                  style: ReFindTypography.body(
                                    context,
                                    size: 12.5,
                                    weight: FontWeight.w600,
                                    color: p.brand,
                                  ),
                                ),
                              ),
                            ),
                          ),
                        ],
                        InkWell(
                          onTap: onToggleSave,
                          borderRadius: BorderRadius.circular(8),
                          child: Tooltip(
                            message: isSaved
                                ? 'Remove from saved items'
                                : 'Save item',
                            child: Padding(
                              padding: const EdgeInsets.all(4),
                              child: Icon(
                                isSaved
                                    ? Icons.bookmark_rounded
                                    : Icons.bookmark_border_rounded,
                                size: 18,
                                color: isSaved ? p.brand : p.muted,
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
      ),
    );
  }
}

class _AreaFilterSelection {
  final LatLng? center;
  final double radiusKm;

  const _AreaFilterSelection({required this.center, required this.radiusKm});
}

class _AreaFilterSheet extends StatefulWidget {
  final LatLng initialCenter;
  final LatLng? selectedCenter;
  final double initialRadiusKm;
  final double initialZoom;

  const _AreaFilterSheet({
    required this.initialCenter,
    required this.selectedCenter,
    required this.initialRadiusKm,
    required this.initialZoom,
  });

  @override
  State<_AreaFilterSheet> createState() => _AreaFilterSheetState();
}

class _AreaFilterSheetState extends State<_AreaFilterSheet> {
  late LatLng? _center = widget.selectedCenter;
  late double _radiusKm = widget.initialRadiusKm;

  void _selectPoint(LatLng point) => setState(() => _center = point);

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(18, 12, 18, 16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Center(
              child: Container(
                width: 40,
                height: 4,
                decoration: BoxDecoration(
                  color: p.borderStrong,
                  borderRadius: BorderRadius.circular(4),
                ),
              ),
            ),
            const SizedBox(height: 14),
            Text(
              'Choose an area',
              style: ReFindTypography.display(context, size: 20),
            ),
            const SizedBox(height: 4),
            Text(
              'Search for a place, tap the map, or use GPS.',
              style: ReFindTypography.body(context, size: 13, color: p.muted),
            ),
            const SizedBox(height: 12),
            Expanded(
              child: ClipRRect(
                borderRadius: BorderRadius.circular(16),
                child: AMapCanvas(
                  initialCenter: widget.initialCenter,
                  initialZoom: widget.initialZoom,
                  enableSearch: true,
                  searchHint: 'Search city, address or place…',
                  pins: [
                    if (_center != null)
                      AMapPin(
                        id: 'area-center',
                        point: _center!,
                        color: p.brand,
                        label: 'Search center',
                        glyph: 'A',
                        selected: true,
                      ),
                  ],
                  onTap: _selectPoint,
                  onCurrentLocation: _selectPoint,
                  onPlaceSelected: (place) => _selectPoint(place.point),
                ),
              ),
            ),
            const SizedBox(height: 10),
            Row(
              children: [
                Expanded(
                  child: Text(
                    _center == null
                        ? 'Select a point on the map'
                        : '${_center!.latitude.toStringAsFixed(4)}, ${_center!.longitude.toStringAsFixed(4)}',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: ReFindTypography.body(
                      context,
                      size: 12,
                      color: p.muted,
                    ),
                  ),
                ),
                Text(
                  'Within ${_radiusKm.toStringAsFixed(0)} km',
                  style: ReFindTypography.body(
                    context,
                    size: 13,
                    weight: FontWeight.w600,
                  ),
                ),
              ],
            ),
            Slider(
              value: _radiusKm,
              min: 1,
              max: 50,
              divisions: 49,
              label: '${_radiusKm.toStringAsFixed(0)} km',
              onChanged: (value) => setState(() => _radiusKm = value),
            ),
            Row(
              children: [
                TextButton(
                  onPressed: () => Navigator.of(context).pop(
                    _AreaFilterSelection(center: null, radiusKm: _radiusKm),
                  ),
                  child: const Text('Clear area'),
                ),
                const Spacer(),
                FilledButton(
                  onPressed: _center == null
                      ? null
                      : () => Navigator.of(context).pop(
                          _AreaFilterSelection(
                            center: _center,
                            radiusKm: _radiusKm,
                          ),
                        ),
                  child: const Text('Apply area'),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
