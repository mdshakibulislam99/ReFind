import 'package:flutter/material.dart';
import '../data/campus_data.dart';
import '../models/refind_models.dart';
import '../state/refind_store.dart';
import '../theme/refind_theme.dart';
import '../widgets/item_media.dart';

enum _StatusFilter { all, lost, found, reunited }

enum _SortOrder {
  recent('Recent'),
  newest('Latest event'),
  oldest('Oldest'),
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
  String? _buildingFilter;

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
      if (_buildingFilter != null && r.buildingId != _buildingFilter) {
        return false;
      }
      if (q.isNotEmpty) {
        final zone = getCampusZone(r.buildingId);
        final hay =
            '${r.caseCode} ${r.title} ${r.brand} ${r.colorName} ${r.category.label} ${r.description} ${zone.name} ${r.locationNote}'
                .toLowerCase();
        if (!hay.contains(q)) return false;
      }
      return true;
    }).toList();

    switch (_sortOrder) {
      case _SortOrder.recent:
        break;
      case _SortOrder.newest:
        matches.sort((a, b) => b.occurredAt.compareTo(a.occurredAt));
      case _SortOrder.oldest:
        matches.sort((a, b) => a.occurredAt.compareTo(b.occurredAt));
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
        query: MatchQuerySpec.fromReport(lost),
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

  Future<void> _openBuildingFilterSheet() async {
    final p = context.palette;
    final picked = await showModalBottomSheet<String>(
      context: context,
      backgroundColor: p.surface,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (context) {
        return SafeArea(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(20, 12, 20, 16),
            child: Column(
              mainAxisSize: MainAxisSize.min,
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
                const SizedBox(height: 16),
                Text(
                  'Filter by campus building',
                  style: ReFindTypography.display(context, size: 19),
                ),
                const SizedBox(height: 12),
                Flexible(
                  child: ListView(
                    shrinkWrap: true,
                    children: [
                      _BuildingOptionRow(
                        name: 'All campus buildings',
                        subtitle: 'Show listings across the entire campus',
                        selected: _buildingFilter == null,
                        onTap: () => Navigator.of(context).pop('__all__'),
                      ),
                      ...kCampusZones.map(
                        (z) => _BuildingOptionRow(
                          name: z.name,
                          subtitle: z.description,
                          selected: _buildingFilter == z.id,
                          onTap: () => Navigator.of(context).pop(z.id),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );

    if (picked != null && mounted) {
      setState(() => _buildingFilter = picked == '__all__' ? null : picked);
    }
  }

  void _clearFilters() {
    setState(() {
      _searchCtrl.clear();
      _statusFilter = _StatusFilter.all;
      _categoryFilter = null;
      _buildingFilter = null;
    });
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final reports = widget.store.reports
        .where((r) => !r.flagged || r.isMine)
        .toList();
    final openLostCount = reports
        .where((r) => r.type == ReportType.lost && r.status == ReportStatus.open)
        .length;
    final openFoundCount = reports
        .where((r) => r.type == ReportType.found && r.status == ReportStatus.open)
        .length;
    final reunitedCount =
        reports.where((r) => r.status == ReportStatus.reunited).length;
    final filtered = _filtered;
    final topMatch = _findTopMatch();
    final hasFilters = _searchCtrl.text.trim().isNotEmpty ||
        _statusFilter != _StatusFilter.all ||
        _categoryFilter != null ||
        _buildingFilter != null;

    return LayoutBuilder(
      builder: (context, constraints) {
        final w = constraints.maxWidth;
        final cols = w >= 960 ? 3 : (w >= 620 ? 2 : 1);
        const gap = 14.0;

        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // Clean Mobile Search Bar + Building Filter Trigger
            Row(
              children: [
                Expanded(
                  child: Container(
                    height: 46,
                    decoration: BoxDecoration(
                      color: p.surface,
                      borderRadius: BorderRadius.circular(14),
                      border: Border.all(color: p.border),
                      boxShadow: p.cardShadow,
                    ),
                    child: Row(
                      children: [
                        const SizedBox(width: 12),
                        Icon(Icons.search_rounded, size: 20, color: p.muted),
                        const SizedBox(width: 10),
                        Expanded(
                          child: TextField(
                            controller: _searchCtrl,
                            onChanged: (_) => setState(() {}),
                            style: ReFindTypography.body(context, size: 14.5),
                            decoration: InputDecoration(
                              hintText: 'Search lost or found items…',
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
                              contentPadding:
                                  const EdgeInsets.symmetric(vertical: 10),
                            ),
                          ),
                        ),
                        if (_searchCtrl.text.isNotEmpty)
                          IconButton(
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
                              color: p.brand,
                            ),
                          ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                InkWell(
                  onTap: _openBuildingFilterSheet,
                  borderRadius: BorderRadius.circular(14),
                  child: Container(
                    height: 46,
                    width: 46,
                    decoration: BoxDecoration(
                      color: _buildingFilter != null ? p.brand : p.surface,
                      borderRadius: BorderRadius.circular(14),
                      border: Border.all(
                        color: _buildingFilter != null ? p.brand : p.border,
                      ),
                      boxShadow: p.cardShadow,
                    ),
                    child: Icon(
                      Icons.tune_rounded,
                      size: 20,
                      color: _buildingFilter != null ? Colors.white : p.ink,
                    ),
                  ),
                ),
              ],
            ),

            const SizedBox(height: 10),

            // 2-Tile Quick Mobile Action Row (Adapts on ultra-narrow screens)
            if (w >= 300)
              Row(
                children: [
                  Expanded(
                    child: _QuickActionTile(
                      icon: Icons.search_off_rounded,
                      iconColor: p.lost,
                      title: 'I lost something',
                      subtitle: 'Post & find matches',
                      onTap: () => widget.onOpenReportModal(ReportType.lost),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: _QuickActionTile(
                      icon: Icons.volunteer_activism_outlined,
                      iconColor: p.found,
                      title: 'I found an item',
                      subtitle: 'Return safely on campus',
                      onTap: () => widget.onOpenReportModal(ReportType.found),
                    ),
                  ),
                ],
              )
            else
              Column(
                children: [
                  _QuickActionTile(
                    icon: Icons.search_off_rounded,
                    iconColor: p.lost,
                    title: 'I lost something',
                    subtitle: 'Post & find matches',
                    onTap: () => widget.onOpenReportModal(ReportType.lost),
                  ),
                  const SizedBox(height: 8),
                  _QuickActionTile(
                    icon: Icons.volunteer_activism_outlined,
                    iconColor: p.found,
                    title: 'I found an item',
                    subtitle: 'Return safely on campus',
                    onTap: () => widget.onOpenReportModal(ReportType.found),
                  ),
                ],
              ),

            const SizedBox(height: 8),

            // Secondary Quick Entry Strip: Instant Photo Search & Safe Campus Desks
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  _QuickUtilityLink(
                    icon: Icons.photo_camera_outlined,
                    label: 'Photo search',
                    accent: p.brand,
                    onTap: () => widget.store.setActiveTab(NavTab.match),
                  ),
                  if (widget.onOpenDesks != null) ...[
                    const SizedBox(width: 8),
                    _QuickUtilityLink(
                      icon: Icons.verified_user_outlined,
                      label: 'Safe desks',
                      accent: p.found,
                      onTap: widget.onOpenDesks!,
                    ),
                  ],
                  if (widget.store.savedReports.isNotEmpty) ...[
                    const SizedBox(width: 8),
                    _QuickUtilityLink(
                      icon: Icons.bookmark_rounded,
                      label: 'Saved (${widget.store.savedReports.length})',
                      accent: p.ink,
                      onTap: () => widget.store.setActiveTab(NavTab.cases),
                    ),
                  ],
                ],
              ),
            ),

            // Subtle High-Confidence Match Suggestion Card (Clean, Light/Dark unified)
            if (topMatch != null) ...[
              const SizedBox(height: 10),
              InkWell(
                onTap: () => widget.store.jumpToMatch(topMatch.source),
                borderRadius: BorderRadius.circular(16),
                child: Container(
                  padding: const EdgeInsets.all(11),
                  decoration: BoxDecoration(
                    color: p.surface,
                    borderRadius: BorderRadius.circular(16),
                    border: Border.all(color: p.brand.withValues(alpha: 0.28)),
                    boxShadow: p.cardShadow,
                  ),
                  child: Row(
                    children: [
                      SizedBox(
                        width: 52,
                        child: ItemMedia(
                          photo: topMatch.topMatch.report.photos.isNotEmpty
                              ? topMatch.topMatch.report.photos.first
                              : null,
                          category: topMatch.topMatch.report.category,
                          colorValue: topMatch.topMatch.report.colorValue,
                          colorName: topMatch.topMatch.report.colorName,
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
                              '${topMatch.topMatch.breakdown.combinedScore}% match for ${topMatch.source.title}',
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
                              '${getCampusZone(topMatch.topMatch.report.buildingId).name} · ${topMatch.topMatch.breakdown.distanceMeters}m away',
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
                      const SizedBox(width: 8),
                      Icon(
                        Icons.chevron_right_rounded,
                        size: 20,
                        color: p.brand,
                      ),
                    ],
                  ),
                ),
              ),
            ],

            const SizedBox(height: 12),

            // Horizontally Scrollable Status Filter Tabs (Guaranteed Zero Overflow)
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  _FilterTab(
                    label: 'All',
                    count: reports.length,
                    active: _statusFilter == _StatusFilter.all,
                    onTap: () =>
                        setState(() => _statusFilter = _StatusFilter.all),
                  ),
                  const SizedBox(width: 8),
                  _FilterTab(
                    label: 'Lost',
                    count: openLostCount,
                    active: _statusFilter == _StatusFilter.lost,
                    onTap: () =>
                        setState(() => _statusFilter = _StatusFilter.lost),
                  ),
                  const SizedBox(width: 8),
                  _FilterTab(
                    label: 'Found',
                    count: openFoundCount,
                    active: _statusFilter == _StatusFilter.found,
                    onTap: () =>
                        setState(() => _statusFilter = _StatusFilter.found),
                  ),
                  const SizedBox(width: 8),
                  _FilterTab(
                    label: 'Reunited',
                    count: reunitedCount,
                    active: _statusFilter == _StatusFilter.reunited,
                    onTap: () =>
                        setState(() => _statusFilter = _StatusFilter.reunited),
                  ),
                ],
              ),
            ),

            const SizedBox(height: 8),

            // Horizontally Scrollable Category Strip
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  _CategoryTab(
                    label: 'All items',
                    active: _categoryFilter == null,
                    onTap: () => setState(() => _categoryFilter = null),
                  ),
                  ...ItemCategory.values.map(
                    (cat) => Padding(
                      padding: const EdgeInsets.only(left: 6),
                      child: _CategoryTab(
                        label: cat.label,
                        active: _categoryFilter == cat,
                        onTap: () => setState(() => _categoryFilter = cat),
                      ),
                    ),
                  ),
                ],
              ),
            ),

            const SizedBox(height: 12),

            // Clean Feed Header Row (Overflow-safe with Expanded)
            Row(
              children: [
                Expanded(
                  child: Text(
                    _buildingFilter != null
                        ? '${getCampusZone(_buildingFilter!).shortName} · ${filtered.length} ${filtered.length == 1 ? 'item' : 'items'}'
                        : '${filtered.length} campus ${filtered.length == 1 ? 'item' : 'items'}',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: ReFindTypography.body(
                      context,
                      size: 13,
                      weight: FontWeight.w600,
                      color: p.muted,
                    ),
                  ),
                ),
                if (hasFilters)
                  InkWell(
                    onTap: _clearFilters,
                    borderRadius: BorderRadius.circular(8),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 8,
                        vertical: 4,
                      ),
                      child: Text(
                        'Reset',
                        style: ReFindTypography.body(
                          context,
                          size: 13,
                          weight: FontWeight.w600,
                          color: p.brand,
                        ),
                      ),
                    ),
                  ),
                const SizedBox(width: 4),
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
                  child: Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 9,
                      vertical: 5,
                    ),
                    decoration: BoxDecoration(
                      color: p.surface,
                      borderRadius: BorderRadius.circular(9),
                      border: Border.all(color: p.border),
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(Icons.sort_rounded, size: 14, color: p.muted),
                        const SizedBox(width: 4),
                        Text(
                          _sortOrder.label,
                          style: ReFindTypography.body(
                            context,
                            size: 12,
                            weight: FontWeight.w600,
                            color: p.ink,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ],
            ),

            const SizedBox(height: 12),

            if (filtered.isEmpty)
              Container(
                width: double.infinity,
                padding:
                    const EdgeInsets.symmetric(horizontal: 20, vertical: 40),
                decoration: BoxDecoration(
                  color: p.surface,
                  borderRadius: BorderRadius.circular(18),
                  border: Border.all(color: p.border),
                ),
                child: Column(
                  children: [
                    Icon(Icons.search_off_rounded, size: 32, color: p.muted),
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
                          borderRadius: BorderRadius.circular(12),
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

class _QuickActionTile extends StatelessWidget {
  final IconData icon;
  final Color iconColor;
  final String title;
  final String subtitle;
  final VoidCallback onTap;

  const _QuickActionTile({
    required this.icon,
    required this.iconColor,
    required this.title,
    required this.subtitle,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(16),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
        decoration: BoxDecoration(
          color: p.surface,
          borderRadius: BorderRadius.circular(15),
          border: Border.all(color: p.border),
          boxShadow: p.cardShadow,
        ),
        child: LayoutBuilder(
          builder: (context, tileBox) {
            final compact = tileBox.maxWidth < 115;
            final iconBadge = Container(
              width: 36,
              height: 36,
              decoration: BoxDecoration(
                color: iconColor.withValues(alpha: 0.11),
                borderRadius: BorderRadius.circular(11),
              ),
              child: Icon(icon, size: 18, color: iconColor),
            );
            final textBlock = Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  title,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: ReFindTypography.body(
                    context,
                    size: 13.5,
                    weight: FontWeight.w600,
                  ),
                ),
                Text(
                  subtitle,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: ReFindTypography.body(
                    context,
                    size: 11.5,
                    color: p.muted,
                  ),
                ),
              ],
            );

            if (compact) {
              return Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  iconBadge,
                  const SizedBox(height: 8),
                  textBlock,
                ],
              );
            }

            return Row(
              children: [
                iconBadge,
                const SizedBox(width: 10),
                Expanded(child: textBlock),
              ],
            );
          },
        ),
      ),
    );
  }
}

class _QuickUtilityLink extends StatelessWidget {
  final IconData icon;
  final String label;
  final Color accent;
  final VoidCallback onTap;

  const _QuickUtilityLink({
    required this.icon,
    required this.label,
    required this.accent,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(12),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 7),
        decoration: BoxDecoration(
          color: p.surface,
          borderRadius: BorderRadius.circular(11),
          border: Border.all(color: p.border),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, size: 15, color: accent),
            const SizedBox(width: 6),
            Text(
              label,
              style: ReFindTypography.body(
                context,
                size: 12.5,
                weight: FontWeight.w600,
                color: p.ink,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _FilterTab extends StatelessWidget {
  final String label;
  final int count;
  final bool active;
  final VoidCallback onTap;

  const _FilterTab({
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
      borderRadius: BorderRadius.circular(12),
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 160),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
        decoration: BoxDecoration(
          color: active ? p.ink : p.surface,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: active ? p.ink : p.border),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              label,
              style: ReFindTypography.body(
                context,
                size: 13,
                weight: FontWeight.w600,
                color: active ? p.canvas : p.ink,
              ),
            ),
            const SizedBox(width: 6),
            Text(
              '$count',
              style: ReFindTypography.mono(
                context,
                size: 11.5,
                color: active ? p.canvas.withValues(alpha: 0.72) : p.muted,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _CategoryTab extends StatelessWidget {
  final String label;
  final bool active;
  final VoidCallback onTap;

  const _CategoryTab({
    required this.label,
    required this.active,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(10),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
        decoration: BoxDecoration(
          color: active ? p.brand.withValues(alpha: 0.12) : Colors.transparent,
          borderRadius: BorderRadius.circular(10),
        ),
        child: Text(
          label,
          style: ReFindTypography.body(
            context,
            size: 12.5,
            weight: active ? FontWeight.w600 : FontWeight.w500,
            color: active ? p.brand : p.muted,
          ),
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
    final zone = getCampusZone(report.buildingId);
    final isReunited = report.status == ReportStatus.reunited;
    final statusLabel = isReunited
        ? 'Reunited'
        : (report.type == ReportType.lost ? 'Lost' : 'Found');
    final statusColor = isReunited
        ? p.reunited
        : (report.type == ReportType.lost ? p.lost : p.found);

    return Material(
      color: p.surface,
      borderRadius: BorderRadius.circular(18),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Container(
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(18),
            border: Border.all(color: p.border),
          ),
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
              ),

              Padding(
                padding: const EdgeInsets.fromLTRB(14, 10, 14, 12),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    // Overflow-Proof Metadata Line
                    Row(
                      children: [
                        Text(
                          statusLabel,
                          style: ReFindTypography.body(
                            context,
                            size: 12.5,
                            weight: FontWeight.w700,
                            color: statusColor,
                          ),
                        ),
                        Expanded(
                          child: Text(
                            ' · ${report.category.label} · ${formatRelativeTime(report.occurredAt)}',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: ReFindTypography.body(
                              context,
                              size: 12.5,
                              color: p.muted,
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Text(
                          report.caseCode,
                          style: ReFindTypography.mono(
                            context,
                            size: 11,
                            color: p.muted,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 6),

                    // Clean Item Title
                    Text(
                      report.title,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: ReFindTypography.display(
                        context,
                        size: 16.5,
                        weight: FontWeight.w600,
                        height: 1.24,
                      ),
                    ),
                    const SizedBox(height: 8),

                    // Location + Match Trigger
                    Row(
                      children: [
                        Icon(
                          Icons.place_outlined,
                          size: 15,
                          color: p.muted,
                        ),
                        const SizedBox(width: 4),
                        Expanded(
                          child: Text(
                            zone.name,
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
                            onTap: onMatch,
                            borderRadius: BorderRadius.circular(8),
                            child: Padding(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 8,
                                vertical: 4,
                              ),
                              child: Text(
                                'Match',
                                style: ReFindTypography.body(
                                  context,
                                  size: 12.5,
                                  weight: FontWeight.w600,
                                  color: p.brand,
                                ),
                              ),
                            ),
                          ),
                        ],
                        InkWell(
                          onTap: onToggleSave,
                          borderRadius: BorderRadius.circular(8),
                          child: Padding(
                            padding: const EdgeInsets.all(5),
                            child: Icon(
                              isSaved
                                  ? Icons.bookmark_rounded
                                  : Icons.bookmark_border_rounded,
                              size: 18,
                              color: isSaved ? p.brand : p.muted,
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

class _BuildingOptionRow extends StatelessWidget {
  final String name;
  final String subtitle;
  final bool selected;
  final VoidCallback onTap;

  const _BuildingOptionRow({
    required this.name,
    required this.subtitle,
    required this.selected,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(12),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 12),
        child: Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    name,
                    style: ReFindTypography.body(
                      context,
                      size: 14.5,
                      weight: selected ? FontWeight.w600 : FontWeight.w500,
                      color: selected ? p.brand : p.ink,
                    ),
                  ),
                  Text(
                    subtitle,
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
            if (selected) Icon(Icons.check_rounded, size: 20, color: p.brand),
          ],
        ),
      ),
    );
  }
}
