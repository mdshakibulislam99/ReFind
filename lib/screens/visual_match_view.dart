import 'dart:typed_data';
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import '../data/campus_data.dart';
import '../models/refind_models.dart';
import '../state/refind_store.dart';
import '../theme/refind_theme.dart';
import '../widgets/item_media.dart';

class VisualMatchView extends StatefulWidget {
  final ReFindStore store;
  final void Function(ItemReport report) onOpenDetail;

  const VisualMatchView({
    super.key,
    required this.store,
    required this.onOpenDetail,
  });

  @override
  State<VisualMatchView> createState() => _VisualMatchViewState();
}

class _VisualMatchViewState extends State<VisualMatchView> {
  final ImagePicker _picker = ImagePicker();
  String? _selectedReportId;
  String? _focusedCandidateId;
  bool _combinedMode = true;
  bool _showBenchmark = false;

  Uint8List? _customPhotoBytes;
  ItemCategory _customCategory = ItemCategory.drinkware;
  String _customColorName = 'Navy';
  String _customBuildingId = 'central-library';
  ReportType _customQueryType = ReportType.lost;

  @override
  void initState() {
    super.initState();
    _syncSelected();
  }

  @override
  void didUpdateWidget(covariant VisualMatchView oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.store.matchTargetReportId != null &&
        widget.store.matchTargetReportId != _selectedReportId &&
        _customPhotoBytes == null) {
      _selectedReportId = widget.store.matchTargetReportId;
      _focusedCandidateId = null;
    }
  }

  void _syncSelected() {
    final open = widget.store.reports
        .where((r) => r.status == ReportStatus.open)
        .toList();
    if (widget.store.matchTargetReportId != null &&
        open.any((r) => r.id == widget.store.matchTargetReportId)) {
      _selectedReportId = widget.store.matchTargetReportId;
    } else if (open.isNotEmpty) {
      _selectedReportId = open.first.id;
    }
  }

  Future<void> _pickPhoto(ImageSource source) async {
    try {
      final file = await _picker.pickImage(source: source, maxWidth: 1200);
      if (file == null) return;
      final bytes = await file.readAsBytes();
      if (!mounted) return;
      setState(() {
        _customPhotoBytes = bytes;
        _focusedCandidateId = null;
      });
    } catch (_) {
      // Camera or gallery cancelled
    }
  }

  Future<void> _openCasePickerSheet(List<ItemReport> openReports) async {
    final p = context.palette;
    final picked = await showModalBottomSheet<String>(
      context: context,
      backgroundColor: p.surface,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (context) => SafeArea(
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
                'Choose item to match',
                style: ReFindTypography.display(context, size: 19),
              ),
              const SizedBox(height: 12),
              Flexible(
                child: ListView.separated(
                  shrinkWrap: true,
                  itemCount: openReports.length,
                  separatorBuilder: (_, _) =>
                      Divider(height: 1, color: p.border),
                  itemBuilder: (context, idx) {
                    final r = openReports[idx];
                    final active = r.id == _selectedReportId;
                    return InkWell(
                      onTap: () => Navigator.of(context).pop(r.id),
                      child: Padding(
                        padding: const EdgeInsets.symmetric(vertical: 12),
                        child: Row(
                          children: [
                            SizedBox(
                              width: 44,
                              child: ItemMedia(
                                photo: r.photos.isNotEmpty
                                    ? r.photos.first
                                    : null,
                                category: r.category,
                                colorValue: r.colorValue,
                                colorName: r.colorName,
                                aspectRatio: 1,
                                borderRadius: BorderRadius.circular(9),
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
                                      size: 14,
                                      weight: FontWeight.w600,
                                    ),
                                  ),
                                  Text(
                                    '${r.type == ReportType.lost ? 'Lost' : 'Found'} · ${getCampusZone(r.buildingId).shortName} · ${r.caseCode}',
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
                            if (active)
                              Icon(
                                Icons.check_rounded,
                                size: 20,
                                color: p.brand,
                              ),
                          ],
                        ),
                      ),
                    );
                  },
                ),
              ),
            ],
          ),
        ),
      ),
    );

    if (picked != null && mounted) {
      setState(() {
        _customPhotoBytes = null;
        _selectedReportId = picked;
        _focusedCandidateId = null;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final openReports = widget.store.reports
        .where((r) => r.status == ReportStatus.open)
        .toList();

    ItemReport? activeReport;
    if (_selectedReportId != null) {
      for (final r in openReports) {
        if (r.id == _selectedReportId) {
          activeReport = r;
          break;
        }
      }
    }
    activeReport ??= openReports.isNotEmpty ? openReports.first : null;

    final isCustom = _customPhotoBytes != null;
    final zone = isCustom
        ? getCampusZone(_customBuildingId)
        : (activeReport != null
            ? getCampusZone(activeReport.buildingId)
            : kCampusZones.first);

    final querySpec = isCustom
        ? MatchQuerySpec(
            queryType: _customQueryType,
            title: '$_customColorName ${_customCategory.label} photo',
            category: _customCategory,
            colorName: _customColorName,
            buildingId: zone.id,
            x: zone.x,
            y: zone.y,
            occurredAt: DateTime.now().subtract(const Duration(hours: 2)),
            queryPhoto: ItemPhoto.memory(_customPhotoBytes),
          )
        : (activeReport != null
            ? MatchQuerySpec.fromReport(activeReport)
            : null);

    final candidates = querySpec == null
        ? const <MatchCandidate>[]
        : MatchEngine.rankCandidates(
            query: querySpec,
            allReports: widget.store.reports,
            combinedMode: _combinedMode,
          );

    MatchCandidate? focused;
    if (candidates.isNotEmpty) {
      focused = candidates.firstWhere(
        (c) => c.report.id == _focusedCandidateId,
        orElse: () => candidates.first,
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        // Clean Screen Header
        Text(
          'Visual Match',
          style: ReFindTypography.display(context, size: 24),
        ),
        const SizedBox(height: 4),
        Text(
          'Compare item photos, campus distance, and timing.',
          style: ReFindTypography.body(context, size: 13.5, color: p.muted),
        ),
        const SizedBox(height: 16),

        // Source Selector + Camera/Gallery Buttons
        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: p.surface,
            borderRadius: BorderRadius.circular(18),
            border: Border.all(color: p.border),
            boxShadow: p.cardShadow,
          ),
          child: Column(
            children: [
              // Tap to change active report
              InkWell(
                onTap: () => _openCasePickerSheet(openReports),
                borderRadius: BorderRadius.circular(12),
                child: Container(
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    color: p.subtle,
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Row(
                    children: [
                      Icon(
                        isCustom
                            ? Icons.photo_camera_outlined
                            : Icons.inventory_2_outlined,
                        size: 18,
                        color: p.brand,
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              isCustom
                                  ? 'Using uploaded photo'
                                  : (activeReport?.title ?? 'Select a report'),
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: ReFindTypography.body(
                                context,
                                size: 13.5,
                                weight: FontWeight.w600,
                              ),
                            ),
                            Text(
                              isCustom
                                  ? '${_customCategory.label} · $_customColorName · ${zone.shortName}'
                                  : '${activeReport?.caseCode ?? ''} · Tap to switch item',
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
                      Icon(
                        Icons.keyboard_arrow_down_rounded,
                        size: 20,
                        color: p.muted,
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 10),
              // Android Camera + Gallery Triggers
              Row(
                children: [
                  Expanded(
                    child: _SoftActionButton(
                      icon: Icons.photo_camera_outlined,
                      label: 'Camera',
                      onTap: () => _pickPhoto(ImageSource.camera),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: _SoftActionButton(
                      icon: Icons.photo_library_outlined,
                      label: 'Gallery',
                      onTap: () => _pickPhoto(ImageSource.gallery),
                    ),
                  ),
                  if (isCustom) ...[
                    const SizedBox(width: 8),
                    _SoftActionButton(
                      icon: Icons.close_rounded,
                      label: 'Reset',
                      onTap: () => setState(() => _customPhotoBytes = null),
                    ),
                  ],
                ],
              ),

              if (isCustom) ...[
                const SizedBox(height: 10),
                SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(
                    children: [
                      _InlineMenuTag<ReportType>(
                        label: _customQueryType == ReportType.lost
                            ? 'Find: Found'
                            : 'Find: Lost',
                        items: const [
                          (ReportType.lost, 'Search Found items'),
                          (ReportType.found, 'Search Lost items'),
                        ],
                        onSelected: (v) =>
                            setState(() => _customQueryType = v),
                      ),
                      const SizedBox(width: 8),
                      _InlineMenuTag<ItemCategory>(
                        label: _customCategory.label,
                        items: ItemCategory.values
                            .map((c) => (c, c.label))
                            .toList(),
                        onSelected: (v) =>
                            setState(() => _customCategory = v),
                      ),
                      const SizedBox(width: 8),
                      _InlineMenuTag<String>(
                        label: _customColorName,
                        items: kItemColors
                            .map((c) => (c.name, c.name))
                            .toList(),
                        onSelected: (v) =>
                            setState(() => _customColorName = v),
                      ),
                      const SizedBox(width: 8),
                      _InlineMenuTag<String>(
                        label: zone.shortName,
                        items: kCampusZones
                            .map((z) => (z.id, z.name))
                            .toList(),
                        onSelected: (v) =>
                            setState(() => _customBuildingId = v),
                      ),
                    ],
                  ),
                ),
              ],
            ],
          ),
        ),

        const SizedBox(height: 14),

        // Scoring Mode Switcher (Full-width clean mobile segmented bar)
        Container(
          padding: const EdgeInsets.all(4),
          decoration: BoxDecoration(
            color: p.subtle,
            borderRadius: BorderRadius.circular(13),
          ),
          child: Row(
            children: [
              Expanded(
                child: _SegmentItem(
                  label: 'Visual + Location',
                  active: _combinedMode,
                  onTap: () => setState(() => _combinedMode = true),
                ),
              ),
              Expanded(
                child: _SegmentItem(
                  label: 'Details Only',
                  active: !_combinedMode,
                  onTap: () => setState(() => _combinedMode = false),
                ),
              ),
            ],
          ),
        ),

        const SizedBox(height: 16),

        // Clean Unified Comparison Card (Matches Light/Dark Theme — No Jarring Black Box)
        if (focused != null && querySpec != null)
          _ComparisonCard(
            querySpec: querySpec,
            queryZone: zone,
            candidate: focused,
            combinedMode: _combinedMode,
            onVerifyClaim: () => widget.onOpenDetail(focused!.report),
          ),

        const SizedBox(height: 22),

        // Ranked Candidate List
        Row(
          children: [
            Expanded(
              child: Text(
                'Top candidates',
                style: ReFindTypography.display(context, size: 18),
              ),
            ),
            Text(
              '${candidates.length} found',
              style: ReFindTypography.body(context, size: 12.5, color: p.muted),
            ),
          ],
        ),
        const SizedBox(height: 10),

        Container(
          decoration: BoxDecoration(
            color: p.surface,
            borderRadius: BorderRadius.circular(18),
            border: Border.all(color: p.border),
            boxShadow: p.cardShadow,
          ),
          clipBehavior: Clip.antiAlias,
          child: Column(
            children: List.generate(candidates.length, (i) {
              final cand = candidates[i];
              final isFocused = focused?.report.id == cand.report.id;
              final score = _combinedMode
                  ? cand.breakdown.combinedScore
                  : cand.breakdown.contextScore;
              final scoreColor =
                  score >= 80 ? p.found : (score >= 60 ? p.brand : p.muted);

              return InkWell(
                onTap: () =>
                    setState(() => _focusedCandidateId = cand.report.id),
                child: Container(
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(
                    color: isFocused
                        ? p.brand.withValues(alpha: 0.06)
                        : Colors.transparent,
                    border: i > 0
                        ? Border(top: BorderSide(color: p.border))
                        : null,
                  ),
                  child: Row(
                    children: [
                      SizedBox(
                        width: 54,
                        child: ItemMedia(
                          photo: cand.report.photos.isNotEmpty
                              ? cand.report.photos.first
                              : null,
                          category: cand.report.category,
                          colorValue: cand.report.colorValue,
                          colorName: cand.report.colorName,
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
                              cand.report.title,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: ReFindTypography.body(
                                context,
                                size: 14,
                                weight: FontWeight.w600,
                              ),
                            ),
                            const SizedBox(height: 3),
                            Text(
                              '${getCampusZone(cand.report.buildingId).shortName} · ${cand.breakdown.distanceMeters}m · ${formatTimeDelta(cand.breakdown.timeDeltaHours)}',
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
                      const SizedBox(width: 10),
                      Column(
                        crossAxisAlignment: CrossAxisAlignment.end,
                        children: [
                          Text(
                            '$score%',
                            style: ReFindTypography.mono(
                              context,
                              size: 15,
                              weight: FontWeight.w600,
                              color: scoreColor,
                            ),
                          ),
                          Text(
                            '#${i + 1}',
                            style: ReFindTypography.mono(
                              context,
                              size: 11,
                              color: p.muted,
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              );
            }),
          ),
        ),

        const SizedBox(height: 18),

        // Collapsible Accuracy Benchmark Card (Clean, non-intrusive)
        Container(
          decoration: BoxDecoration(
            color: p.surface,
            borderRadius: BorderRadius.circular(18),
            border: Border.all(color: p.border),
          ),
          clipBehavior: Clip.antiAlias,
          child: Column(
            children: [
              InkWell(
                onTap: () => setState(() => _showBenchmark = !_showBenchmark),
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Row(
                    children: [
                      Icon(Icons.bar_chart_rounded, size: 20, color: p.brand),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'Matching accuracy benchmark',
                              style: ReFindTypography.body(
                                context,
                                size: 14,
                                weight: FontWeight.w600,
                              ),
                            ),
                            Text(
                              'Precision@1: 92% combined vs. 58% baseline',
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
                      Icon(
                        _showBenchmark
                            ? Icons.keyboard_arrow_up_rounded
                            : Icons.keyboard_arrow_down_rounded,
                        size: 20,
                        color: p.muted,
                      ),
                    ],
                  ),
                ),
              ),
              if (_showBenchmark)
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 4, 16, 18),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      SizedBox(
                        height: 180,
                        width: double.infinity,
                        child: CustomPaint(
                          painter: _BenchmarkBarPainter(
                            eval: kBenchmarkEvaluation,
                            baselineColor: p.borderStrong,
                            combinedColor: p.brand,
                            gridColor: p.border,
                            labelColor: p.ink,
                            mutedColor: p.muted,
                          ),
                        ),
                      ),
                      const SizedBox(height: 12),
                      ...kBenchmarkEvaluation.pairs.map((pair) {
                        return Container(
                          padding: const EdgeInsets.symmetric(vertical: 10),
                          decoration: BoxDecoration(
                            border: Border(top: BorderSide(color: p.border)),
                          ),
                          child: Row(
                            children: [
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      pair.lostItem,
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: ReFindTypography.body(
                                        context,
                                        size: 13,
                                        weight: FontWeight.w600,
                                      ),
                                    ),
                                    Text(
                                      pair.challenge,
                                      maxLines: 2,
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
                              const SizedBox(width: 12),
                              Text(
                                '#${pair.baselineRank}→#${pair.combinedRank}',
                                style: ReFindTypography.mono(
                                  context,
                                  size: 12,
                                  weight: FontWeight.w600,
                                  color: p.found,
                                ),
                              ),
                            ],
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
    );
  }
}

class _ComparisonCard extends StatelessWidget {
  final MatchQuerySpec querySpec;
  final CampusZone queryZone;
  final MatchCandidate candidate;
  final bool combinedMode;
  final VoidCallback onVerifyClaim;

  const _ComparisonCard({
    required this.querySpec,
    required this.queryZone,
    required this.candidate,
    required this.combinedMode,
    required this.onVerifyClaim,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final bd = candidate.breakdown;
    final score = combinedMode ? bd.combinedScore : bd.contextScore;
    final ringColor = score >= 80 ? p.found : (score >= 60 ? p.brand : p.amber);
    final candZone = getCampusZone(candidate.report.buildingId);

    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: p.surface,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: p.border),
        boxShadow: p.cardShadow,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // Side-by-side photos
          Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    ItemMedia(
                      photo: querySpec.queryPhoto,
                      category: querySpec.category ?? ItemCategory.accessories,
                      colorValue: findNamedColor(querySpec.colorName).color,
                      colorName: querySpec.colorName,
                      aspectRatio: 4 / 3,
                      borderRadius: BorderRadius.circular(13),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      'Your item · ${queryZone.shortName}',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: ReFindTypography.body(
                        context,
                        size: 12,
                        weight: FontWeight.w600,
                        color: p.muted,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    ItemMedia(
                      photo: candidate.report.photos.isNotEmpty
                          ? candidate.report.photos.first
                          : null,
                      category: candidate.report.category,
                      colorValue: candidate.report.colorValue,
                      colorName: candidate.report.colorName,
                      aspectRatio: 4 / 3,
                      borderRadius: BorderRadius.circular(13),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      'Match · ${candZone.shortName}',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: ReFindTypography.body(
                        context,
                        size: 12,
                        weight: FontWeight.w600,
                        color: p.found,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),

          const SizedBox(height: 16),

          // Score Ring + Key Signals Row
          Row(
            children: [
              MatchScoreRing(
                score: score,
                size: 74,
                trackColor: p.subtle,
                activeColor: ringColor,
                textColor: p.ink,
              ),
              const SizedBox(width: 16),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      candidate.report.title,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: ReFindTypography.display(
                        context,
                        size: 16.5,
                        weight: FontWeight.w600,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      '${bd.distanceMeters}m away · ${formatTimeDelta(bd.timeDeltaHours)} window${combinedMode && bd.visualScore != null ? ' · Visual ${bd.visualScore}%' : ''}',
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: ReFindTypography.body(
                        context,
                        size: 12.5,
                        color: p.muted,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),

          const SizedBox(height: 12),
          Text(
            bd.visualReasoning,
            style: ReFindTypography.body(
              context,
              size: 13,
              color: p.muted,
            ),
          ),

          const SizedBox(height: 14),
          SizedBox(
            width: double.infinity,
            height: 48,
            child: FilledButton(
              onPressed: onVerifyClaim,
              style: FilledButton.styleFrom(
                backgroundColor: p.primaryButtonBg,
                foregroundColor: p.primaryButtonFg,
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(13),
                ),
              ),
              child: Text(
                'Verify ownership & claim',
                style: ReFindTypography.body(
                  context,
                  size: 14,
                  weight: FontWeight.w600,
                  color: p.primaryButtonFg,
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _SoftActionButton extends StatelessWidget {
  final IconData icon;
  final String label;
  final VoidCallback onTap;

  const _SoftActionButton({
    required this.icon,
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
          color: p.subtle,
          borderRadius: BorderRadius.circular(12),
        ),
        child: Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Icon(icon, size: 17, color: p.ink),
            const SizedBox(width: 6),
            Flexible(
              child: Text(
                label,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: ReFindTypography.body(
                  context,
                  size: 13,
                  weight: FontWeight.w600,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _SegmentItem extends StatelessWidget {
  final String label;
  final bool active;
  final VoidCallback onTap;

  const _SegmentItem({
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
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 160),
        height: 40,
        alignment: Alignment.center,
        decoration: BoxDecoration(
          color: active ? p.surface : Colors.transparent,
          borderRadius: BorderRadius.circular(10),
          boxShadow: active && !p.isDark
              ? [
                  BoxShadow(
                    color: Colors.black.withValues(alpha: 0.06),
                    blurRadius: 6,
                    offset: const Offset(0, 2),
                  ),
                ]
              : null,
        ),
        child: Text(
          label,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: ReFindTypography.body(
            context,
            size: 13,
            weight: active ? FontWeight.w600 : FontWeight.w500,
            color: active ? p.ink : p.muted,
          ),
        ),
      ),
    );
  }
}

class _InlineMenuTag<T> extends StatelessWidget {
  final String label;
  final List<(T, String)> items;
  final ValueChanged<T> onSelected;

  const _InlineMenuTag({
    required this.label,
    required this.items,
    required this.onSelected,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return PopupMenuButton<T>(
      color: p.surface,
      onSelected: onSelected,
      itemBuilder: (context) => items
          .map(
            (e) => PopupMenuItem<T>(
              value: e.$1,
              child: Text(e.$2, style: ReFindTypography.body(context, size: 13.5)),
            ),
          )
          .toList(),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 7),
        decoration: BoxDecoration(
          color: p.subtle,
          borderRadius: BorderRadius.circular(10),
          border: Border.all(color: p.border),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              label,
              style: ReFindTypography.body(
                context,
                size: 12,
                weight: FontWeight.w600,
              ),
            ),
            const SizedBox(width: 4),
            Icon(Icons.keyboard_arrow_down_rounded, size: 15, color: p.muted),
          ],
        ),
      ),
    );
  }
}

class _BenchmarkBarPainter extends CustomPainter {
  final EvaluationSummary eval;
  final Color baselineColor;
  final Color combinedColor;
  final Color gridColor;
  final Color labelColor;
  final Color mutedColor;

  const _BenchmarkBarPainter({
    required this.eval,
    required this.baselineColor,
    required this.combinedColor,
    required this.gridColor,
    required this.labelColor,
    required this.mutedColor,
  });

  @override
  void paint(Canvas canvas, Size size) {
    final metrics = [
      ('P@1', eval.baselineP1, eval.combinedP1),
      ('P@3', eval.baselineP3, eval.combinedP3),
      ('R@3', eval.baselineR3, eval.combinedR3),
      ('MRR', eval.baselineMrr, eval.combinedMrr),
    ];

    const topPad = 20.0;
    const bottomPad = 26.0;
    final chartH = size.height - topPad - bottomPad;

    final gridPaint = Paint()
      ..color = gridColor
      ..strokeWidth = 1;
    canvas.drawLine(
      Offset(0, topPad + chartH),
      Offset(size.width, topPad + chartH),
      gridPaint,
    );

    final groupWidth = size.width / metrics.length;
    final barWidth = (groupWidth * 0.24).clamp(14.0, 32.0);
    const barGap = 6.0;

    for (var i = 0; i < metrics.length; i++) {
      final (title, baseVal, combVal) = metrics[i];
      final cx = groupWidth * i + groupWidth / 2;
      final baseH = chartH * baseVal;
      final combH = chartH * combVal;

      canvas.drawRRect(
        RRect.fromRectAndCorners(
          Rect.fromLTWH(
            cx - barWidth - barGap / 2,
            topPad + chartH - baseH,
            barWidth,
            baseH,
          ),
          topLeft: const Radius.circular(5),
          topRight: const Radius.circular(5),
        ),
        Paint()..color = baselineColor,
      );
      canvas.drawRRect(
        RRect.fromRectAndCorners(
          Rect.fromLTWH(
            cx + barGap / 2,
            topPad + chartH - combH,
            barWidth,
            combH,
          ),
          topLeft: const Radius.circular(5),
          topRight: const Radius.circular(5),
        ),
        Paint()..color = combinedColor,
      );

      _drawText(
        canvas,
        '${(combVal * 100).round()}%',
        Offset(cx + barWidth / 2 + barGap / 2, topPad + chartH - combH - 15),
        TextStyle(
          fontFamily: 'JetBrainsMono',
          fontSize: 10.5,
          fontWeight: FontWeight.w600,
          color: combinedColor,
        ),
      );
      _drawText(
        canvas,
        title,
        Offset(cx, topPad + chartH + 8),
        TextStyle(
          fontFamily: 'PlusJakartaSans',
          fontSize: 12,
          fontWeight: FontWeight.w600,
          color: labelColor,
        ),
      );
    }
  }

  void _drawText(Canvas canvas, String text, Offset centerTop, TextStyle style) {
    final tp = TextPainter(
      text: TextSpan(text: text, style: style),
      textDirection: TextDirection.ltr,
    )..layout();
    tp.paint(canvas, Offset(centerTop.dx - tp.width / 2, centerTop.dy));
  }

  @override
  bool shouldRepaint(covariant _BenchmarkBarPainter oldDelegate) =>
      oldDelegate.combinedColor != combinedColor;
}
