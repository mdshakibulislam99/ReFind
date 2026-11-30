import 'package:flutter/material.dart';
import '../data/campus_data.dart';
import '../models/refind_models.dart';
import '../theme/refind_theme.dart';
import '../widgets/item_media.dart';

enum _StatusFilter { all, lost, found, reunited }

class DiscoverView extends StatefulWidget {
  final List<ItemReport> reports;
  final void Function(ReportType type) onOpenReportModal;
  final void Function(ItemReport report) onSelectReport;
  final void Function(ItemReport report) onMatchReport;

  const DiscoverView({
    super.key,
    required this.reports,
    required this.onOpenReportModal,
    required this.onSelectReport,
    required this.onMatchReport,
  });

  @override
  State<DiscoverView> createState() => _DiscoverViewState();
}

class _DiscoverViewState extends State<DiscoverView> {
  _StatusFilter _statusFilter = _StatusFilter.all;
  ItemCategory? _categoryFilter;
  String _buildingFilter = 'all';
  String _searchQuery = '';
  final _searchController = TextEditingController();

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  void _resetFilters() {
    setState(() {
      _statusFilter = _StatusFilter.all;
      _categoryFilter = null;
      _buildingFilter = 'all';
      _searchQuery = '';
      _searchController.clear();
    });
  }

  bool get _hasActiveFilters =>
      _statusFilter != _StatusFilter.all ||
      _categoryFilter != null ||
      _buildingFilter != 'all' ||
      _searchQuery.trim().isNotEmpty;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final reports = widget.reports;

    final openLost = reports
        .where((r) => r.type == ReportType.lost && r.status == ReportStatus.open)
        .length;
    final openFound = reports
        .where((r) => r.type == ReportType.found && r.status == ReportStatus.open)
        .length;
    final photoIndexed = reports.where((r) => r.photos.isNotEmpty).length;
    final reunited = reports.where((r) => r.status == ReportStatus.reunited).length;

    final q = _searchQuery.trim().toLowerCase();
    final filtered = reports.where((r) {
      if (_statusFilter == _StatusFilter.lost &&
          (r.type != ReportType.lost || r.status != ReportStatus.open)) {
        return false;
      }
      if (_statusFilter == _StatusFilter.found &&
          (r.type != ReportType.found || r.status != ReportStatus.open)) {
        return false;
      }
      if (_statusFilter == _StatusFilter.reunited && r.status != ReportStatus.reunited) {
        return false;
      }
      if (_categoryFilter != null && r.category != _categoryFilter) return false;
      if (_buildingFilter != 'all' && r.buildingId != _buildingFilter) return false;
      if (q.isNotEmpty) {
        final zone = getCampusZone(r.buildingId);
        final hay =
            '${r.title} ${r.caseCode} ${r.category.label} ${r.colorName} ${r.brand} ${r.description} ${r.locationNote} ${zone.name}'
                .toLowerCase();
        if (!hay.contains(q)) return false;
      }
      return true;
    }).toList();

    return LayoutBuilder(
      builder: (context, constraints) {
        final isWide = constraints.maxWidth >= 920;
        final isMedium = constraints.maxWidth >= 600;

        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // Focused Workspace Hero Band
            Container(
              padding: const EdgeInsets.only(bottom: 28),
              decoration: BoxDecoration(
                border: Border(bottom: BorderSide(color: p.border)),
              ),
              child: isWide
                  ? Row(
                      crossAxisAlignment: CrossAxisAlignment.end,
                      children: [
                        Expanded(flex: 7, child: _buildHeroCopy(context)),
                        const SizedBox(width: 32),
                        Expanded(
                          flex: 5,
                          child: Align(
                            alignment: Alignment.bottomRight,
                            child: _buildHeroActions(context),
                          ),
                        ),
                      ],
                    )
                  : Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        _buildHeroCopy(context),
                        const SizedBox(height: 20),
                        _buildHeroActions(context),
                      ],
                    ),
            ),

            const SizedBox(height: 24),

            // Quiet 4-Column Tabular Metrics Strip
            Container(
              padding: const EdgeInsets.only(bottom: 24),
              decoration: BoxDecoration(
                border: Border(bottom: BorderSide(color: p.border)),
              ),
              child: isMedium
                  ? IntrinsicHeight(
                      child: Row(
                        children: [
                          Expanded(
                            child: _MetricCell(
                              label: 'Open Lost Reports',
                              value: '$openLost',
                              valueColor: p.lost,
                            ),
                          ),
                          VerticalDivider(color: p.border, width: 32),
                          Expanded(
                            child: _MetricCell(
                              label: 'Open Found Items',
                              value: '$openFound',
                              valueColor: p.found,
                            ),
                          ),
                          VerticalDivider(color: p.border, width: 32),
                          Expanded(
                            child: _MetricCell(
                              label: 'Photo-Indexed Cases',
                              value: '$photoIndexed',
                              valueColor: p.ink,
                            ),
                          ),
                          VerticalDivider(color: p.border, width: 32),
                          Expanded(
                            child: _MetricCell(
                              label: 'Verified Reunions',
                              value: '$reunited',
                              valueColor: p.reunited,
                            ),
                          ),
                        ],
                      ),
                    )
                  : Wrap(
                      spacing: 24,
                      runSpacing: 16,
                      children: [
                        SizedBox(
                          width: (constraints.maxWidth - 24) / 2,
                          child: _MetricCell(
                            label: 'Open Lost',
                            value: '$openLost',
                            valueColor: p.lost,
                          ),
                        ),
                        SizedBox(
                          width: (constraints.maxWidth - 24) / 2,
                          child: _MetricCell(
                            label: 'Open Found',
                            value: '$openFound',
                            valueColor: p.found,
                          ),
                        ),
                        SizedBox(
                          width: (constraints.maxWidth - 24) / 2,
                          child: _MetricCell(
                            label: 'Photo-Indexed',
                            value: '$photoIndexed',
                            valueColor: p.ink,
                          ),
                        ),
                        SizedBox(
                          width: (constraints.maxWidth - 24) / 2,
                          child: _MetricCell(
                            label: 'Reunited',
                            value: '$reunited',
                            valueColor: p.reunited,
                          ),
                        ),
                      ],
                    ),
            ),

            const SizedBox(height: 24),

            // Search & Filter Controls
            Wrap(
              spacing: 12,
              runSpacing: 12,
              crossAxisAlignment: WrapCrossAlignment.center,
              alignment: WrapAlignment.spaceBetween,
              children: [
                SizedBox(
                  width: isWide ? 380 : constraints.maxWidth,
                  child: TextField(
                    controller: _searchController,
                    onChanged: (v) => setState(() => _searchQuery = v),
                    decoration: InputDecoration(
                      hintText: 'Search items, colors, buildings, or RF-2401…',
                      prefixIcon: Icon(Icons.search_rounded, size: 19, color: p.muted),
                      suffixIcon: _searchQuery.isNotEmpty
                          ? IconButton(
                              onPressed: () {
                                _searchController.clear();
                                setState(() => _searchQuery = '');
                              },
                              icon: Icon(Icons.close, size: 17, color: p.muted),
                            )
                          : null,
                    ),
                  ),
                ),
                Wrap(
                  spacing: 10,
                  runSpacing: 10,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: [
                    // Segmented status control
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
                            (_StatusFilter.all, 'All Cases'),
                            (_StatusFilter.lost, 'Lost'),
                            (_StatusFilter.found, 'Found'),
                            (_StatusFilter.reunited, 'Reunited'),
                          ])
                            _SegmentedButton(
                              label: item.$2,
                              selected: _statusFilter == item.$1,
                              onTap: () => setState(() => _statusFilter = item.$1),
                            ),
                        ],
                      ),
                    ),
                    // Building dropdown
                    Container(
                      height: 44,
                      padding: const EdgeInsets.symmetric(horizontal: 12),
                      decoration: BoxDecoration(
                        color: p.surface,
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(color: p.border),
                      ),
                      child: DropdownButtonHideUnderline(
                        child: DropdownButton<String>(
                          value: _buildingFilter,
                          dropdownColor: p.surface,
                          style: ReFindTypography.body(
                            context,
                            size: 12.5,
                            weight: FontWeight.w600,
                          ),
                          items: [
                            const DropdownMenuItem(
                              value: 'all',
                              child: Text('All Campus Locations'),
                            ),
                            for (final z in kCampusZones)
                              DropdownMenuItem(value: z.id, child: Text(z.name)),
                          ],
                          onChanged: (v) {
                            if (v != null) setState(() => _buildingFilter = v);
                          },
                        ),
                      ),
                    ),
                  ],
                ),
              ],
            ),

            const SizedBox(height: 14),

            // Category Filter Strip
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  _CategoryTabButton(
                    label: 'All',
                    selected: _categoryFilter == null,
                    onTap: () => setState(() => _categoryFilter = null),
                  ),
                  for (final cat in ItemCategory.values) ...[
                    const SizedBox(width: 8),
                    _CategoryTabButton(
                      label: cat.label,
                      selected: _categoryFilter == cat,
                      onTap: () => setState(() => _categoryFilter = cat),
                    ),
                  ],
                  if (_hasActiveFilters) ...[
                    const SizedBox(width: 14),
                    TextButton(
                      onPressed: _resetFilters,
                      child: Text(
                        'Reset filters',
                        style: ReFindTypography.body(
                          context,
                          size: 12.5,
                          weight: FontWeight.w600,
                          color: p.cobalt,
                        ),
                      ),
                    ),
                  ],
                ],
              ),
            ),

            const SizedBox(height: 22),

            // Count Header
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  'Showing ${filtered.length} of ${reports.length} campus cases',
                  style: ReFindTypography.mono(context, size: 12, color: p.muted),
                ),
                if (isMedium)
                  Text(
                    'Select any case to verify details or run visual matching',
                    style: ReFindTypography.body(context, size: 12, color: p.muted),
                  ),
              ],
            ),

            const SizedBox(height: 16),

            // Empty State or Responsive 3/2/1 Column Grid
            if (filtered.isEmpty)
              Container(
                width: double.infinity,
                padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 48),
                decoration: BoxDecoration(
                  color: p.surface,
                  borderRadius: BorderRadius.circular(18),
                  border: Border.all(color: p.border),
                ),
                child: Column(
                  children: [
                    Text(
                      'No matching campus reports found',
                      style: ReFindTypography.display(context, size: 20),
                    ),
                    const SizedBox(height: 8),
                    Text(
                      'Broaden your search filters or publish a new report so ReFind can match incoming items.',
                      textAlign: TextAlign.center,
                      style: ReFindTypography.body(context, size: 13.5, color: p.muted),
                    ),
                    const SizedBox(height: 20),
                    Wrap(
                      spacing: 10,
                      runSpacing: 10,
                      children: [
                        if (_hasActiveFilters)
                          OutlinedButton(
                            onPressed: _resetFilters,
                            style: OutlinedButton.styleFrom(
                              side: BorderSide(color: p.border),
                              foregroundColor: p.ink,
                              minimumSize: const Size(0, 44),
                              padding: const EdgeInsets.symmetric(horizontal: 18),
                              shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(12),
                              ),
                            ),
                            child: const Text('Clear filters'),
                          ),
                        FilledButton(
                          onPressed: () => widget.onOpenReportModal(ReportType.lost),
                          style: FilledButton.styleFrom(
                            backgroundColor: p.primaryButtonBg,
                            foregroundColor: p.primaryButtonFg,
                            minimumSize: const Size(0, 44),
                            padding: const EdgeInsets.symmetric(horizontal: 20),
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(12),
                            ),
                          ),
                          child: const Text('Report an item'),
                        ),
                      ],
                    ),
                  ],
                ),
              )
            else
              _CaseGrid(
                reports: filtered,
                columns: isWide ? 3 : (isMedium ? 2 : 1),
                onSelect: widget.onSelectReport,
                onMatch: widget.onMatchReport,
              ),
          ],
        );
      },
    );
  }

  Widget _buildHeroCopy(BuildContext context) {
    final p = context.palette;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          'University Campus Recovery Registry',
          style: ReFindTypography.body(
            context,
            size: 12.5,
            weight: FontWeight.w600,
            color: p.muted,
          ),
        ),
        const SizedBox(height: 8),
        Text(
          'Recover lost campus belongings through photo and context matching.',
          style: ReFindTypography.display(context, size: 32, height: 1.15),
        ),
        const SizedBox(height: 10),
        ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 580),
          child: Text(
            'Report a missing or found item once. ReFind compares photographs alongside category, campus proximity, and time window to surface the strongest candidates.',
            style: ReFindTypography.body(context, size: 14.5, color: p.muted),
          ),
        ),
      ],
    );
  }

  Widget _buildHeroActions(BuildContext context) {
    final p = context.palette;
    return Wrap(
      spacing: 12,
      runSpacing: 10,
      children: [
        FilledButton.icon(
          onPressed: () => widget.onOpenReportModal(ReportType.lost),
          style: FilledButton.styleFrom(
            backgroundColor: p.primaryButtonBg,
            foregroundColor: p.primaryButtonFg,
            minimumSize: const Size(0, 46),
            padding: const EdgeInsets.symmetric(horizontal: 20),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
          ),
          icon: const Icon(Icons.search_rounded, size: 18),
          label: const Text(
            'Report Lost Item',
            style: TextStyle(fontWeight: FontWeight.w600),
          ),
        ),
        OutlinedButton(
          onPressed: () => widget.onOpenReportModal(ReportType.found),
          style: OutlinedButton.styleFrom(
            foregroundColor: p.ink,
            backgroundColor: p.surface,
            side: BorderSide(color: p.border),
            minimumSize: const Size(0, 46),
            padding: const EdgeInsets.symmetric(horizontal: 20),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
          ),
          child: const Text(
            'Report Found Item',
            style: TextStyle(fontWeight: FontWeight.w600),
          ),
        ),
      ],
    );
  }
}

class _MetricCell extends StatelessWidget {
  final String label;
  final String value;
  final Color valueColor;

  const _MetricCell({
    required this.label,
    required this.value,
    required this.valueColor,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          label,
          style: ReFindTypography.body(context, size: 12, weight: FontWeight.w500, color: p.muted),
        ),
        const SizedBox(height: 4),
        Text(
          value,
          style: ReFindTypography.mono(
            context,
            size: 24,
            weight: FontWeight.w600,
            color: valueColor,
          ),
        ),
      ],
    );
  }
}

class _SegmentedButton extends StatelessWidget {
  final String label;
  final bool selected;
  final VoidCallback onTap;

  const _SegmentedButton({
    required this.label,
    required this.selected,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return InkWell(
      borderRadius: BorderRadius.circular(9),
      onTap: onTap,
      child: Container(
        constraints: const BoxConstraints(minHeight: 36),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
        decoration: BoxDecoration(
          color: selected ? p.surface : Colors.transparent,
          borderRadius: BorderRadius.circular(9),
          boxShadow: selected
              ? [
                  BoxShadow(
                    color: Colors.black.withValues(alpha: p.isDark ? 0.25 : 0.05),
                    blurRadius: 3,
                    offset: const Offset(0, 1),
                  ),
                ]
              : null,
        ),
        child: Center(
          child: Text(
            label,
            style: ReFindTypography.body(
              context,
              size: 12.5,
              weight: FontWeight.w600,
              color: selected ? p.ink : p.muted,
            ),
          ),
        ),
      ),
    );
  }
}

class _CategoryTabButton extends StatelessWidget {
  final String label;
  final bool selected;
  final VoidCallback onTap;

  const _CategoryTabButton({
    required this.label,
    required this.selected,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return InkWell(
      borderRadius: BorderRadius.circular(10),
      onTap: onTap,
      child: Container(
        constraints: const BoxConstraints(minHeight: 36),
        padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 7),
        decoration: BoxDecoration(
          color: selected ? p.primaryButtonBg : p.surface,
          borderRadius: BorderRadius.circular(10),
          border: Border.all(color: selected ? p.primaryButtonBg : p.border),
        ),
        child: Center(
          child: Text(
            label,
            style: ReFindTypography.body(
              context,
              size: 12.5,
              weight: FontWeight.w600,
              color: selected ? p.primaryButtonFg : p.muted,
            ),
          ),
        ),
      ),
    );
  }
}

class _CaseGrid extends StatelessWidget {
  final List<ItemReport> reports;
  final int columns;
  final void Function(ItemReport) onSelect;
  final void Function(ItemReport) onMatch;

  const _CaseGrid({
    required this.reports,
    required this.columns,
    required this.onSelect,
    required this.onMatch,
  });

  @override
  Widget build(BuildContext context) {
    final rows = <Widget>[];
    for (var i = 0; i < reports.length; i += columns) {
      final chunk = reports.sublist(
        i,
        i + columns > reports.length ? reports.length : i + columns,
      );
      rows.add(
        Padding(
          padding: const EdgeInsets.only(bottom: 20),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              for (var j = 0; j < columns; j++) ...[
                if (j > 0) const SizedBox(width: 20),
                Expanded(
                  child: j < chunk.length
                      ? _CaseCard(
                          report: chunk[j],
                          onSelect: () => onSelect(chunk[j]),
                          onMatch: () => onMatch(chunk[j]),
                        )
                      : const SizedBox.shrink(),
                ),
              ],
            ],
          ),
        ),
      );
    }
    return Column(children: rows);
  }
}

class _CaseCard extends StatelessWidget {
  final ItemReport report;
  final VoidCallback onSelect;
  final VoidCallback onMatch;

  const _CaseCard({
    required this.report,
    required this.onSelect,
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

    return Container(
      decoration: BoxDecoration(
        color: p.surface,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: p.border),
      ),
      clipBehavior: Clip.antiAlias,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          InkWell(
            onTap: onSelect,
            child: ItemMedia(
              photo: report.photos.isNotEmpty ? report.photos.first : null,
              category: report.category,
              colorValue: report.colorValue,
              colorName: report.colorName,
            ),
          ),
          Padding(
            padding: const EdgeInsets.all(18),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                // Unboxed Inline Metadata Row (Zero-Pill Discipline)
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Flexible(
                      child: RichText(
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        text: TextSpan(
                          style: ReFindTypography.body(context, size: 12, color: p.muted),
                          children: [
                            TextSpan(
                              text: statusLabel,
                              style: TextStyle(
                                color: statusColor,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                            const TextSpan(text: ' · '),
                            TextSpan(text: report.category.label),
                            const TextSpan(text: ' · '),
                            TextSpan(text: formatRelativeTime(report.occurredAt)),
                          ],
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Text(
                      report.caseCode,
                      style: ReFindTypography.mono(context, size: 11.5, color: p.muted),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                InkWell(
                  onTap: onSelect,
                  child: Text(
                    report.title,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: ReFindTypography.display(context, size: 17.5, height: 1.25),
                  ),
                ),
                const SizedBox(height: 6),
                Text(
                  report.description,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: ReFindTypography.body(context, size: 13, color: p.muted),
                ),
                const SizedBox(height: 14),
                Row(
                  children: [
                    Icon(Icons.location_on_outlined, size: 15, color: p.muted),
                    const SizedBox(width: 4),
                    Expanded(
                      child: Text(
                        zone.name,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: ReFindTypography.body(context, size: 12, color: p.muted),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Container(
                      width: 10,
                      height: 10,
                      decoration: BoxDecoration(
                        color: report.colorValue,
                        shape: BoxShape.circle,
                        border: Border.all(
                          color: p.ink.withValues(alpha: 0.2),
                          width: 1,
                        ),
                      ),
                    ),
                    const SizedBox(width: 5),
                    Text(
                      report.colorName,
                      style: ReFindTypography.body(context, size: 12, color: p.muted),
                    ),
                  ],
                ),
                const SizedBox(height: 14),
                Divider(height: 1, color: p.border),
                const SizedBox(height: 12),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    TextButton(
                      onPressed: onSelect,
                      style: TextButton.styleFrom(
                        padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 8),
                        minimumSize: const Size(0, 38),
                        foregroundColor: p.ink,
                      ),
                      child: const Text(
                        'Inspect Case',
                        style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600),
                      ),
                    ),
                    if (!isReunited)
                      InkWell(
                        borderRadius: BorderRadius.circular(10),
                        onTap: onMatch,
                        child: Container(
                          constraints: const BoxConstraints(minHeight: 38),
                          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
                          decoration: BoxDecoration(
                            color: p.subtle,
                            borderRadius: BorderRadius.circular(10),
                          ),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Icon(Icons.auto_awesome_outlined, size: 15, color: p.cobalt),
                              const SizedBox(width: 6),
                              Text(
                                'Find Matches',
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
                      )
                    else
                      Text(
                        'Returned safely',
                        style: ReFindTypography.body(
                          context,
                          size: 12,
                          weight: FontWeight.w600,
                          color: p.reunited,
                        ),
                      ),
                  ],
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
