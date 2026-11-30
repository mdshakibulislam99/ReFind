import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import '../data/campus_data.dart';
import '../models/refind_models.dart';
import '../theme/refind_theme.dart';
import '../widgets/item_media.dart';

class VisualMatchView extends StatefulWidget {
  final List<ItemReport> reports;
  final String? initialReportId;
  final void Function(ItemReport report) onSelectReport;

  const VisualMatchView({
    super.key,
    required this.reports,
    required this.initialReportId,
    required this.onSelectReport,
  });

  @override
  State<VisualMatchView> createState() => _VisualMatchViewState();
}

class _VisualMatchViewState extends State<VisualMatchView> {
  final _picker = ImagePicker();
  bool _combinedMode = true;
  bool _useCustomPhoto = false;
  bool _showBenchmarkTable = false;

  late String _selectedReportId;
  ItemPhoto? _customPhoto;
  ReportType _customType = ReportType.lost;
  ItemCategory _customCategory = ItemCategory.drinkware;
  String _customColor = 'Navy';
  String _customBuildingId = 'central-library';
  final _customCuesController = TextEditingController();

  @override
  void initState() {
    super.initState();
    final open = widget.reports.where((r) => r.status == ReportStatus.open).toList();
    _selectedReportId = widget.initialReportId ?? (open.isNotEmpty ? open.first.id : '');
  }

  @override
  void didUpdateWidget(covariant VisualMatchView oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.initialReportId != null &&
        widget.initialReportId != oldWidget.initialReportId) {
      setState(() {
        _useCustomPhoto = false;
        _selectedReportId = widget.initialReportId!;
      });
    }
  }

  @override
  void dispose() {
    _customCuesController.dispose();
    super.dispose();
  }

  Future<void> _pickCustomPhoto() async {
    final file = await _picker.pickImage(source: ImageSource.gallery, imageQuality: 84);
    if (file == null || !mounted) return;
    final bytes = await file.readAsBytes();
    if (!mounted) return;
    setState(() {
      _customPhoto = ItemPhoto.memory(bytes, label: file.name);
      _useCustomPhoto = true;
    });
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final openReports = widget.reports.where((r) => r.status == ReportStatus.open).toList();
    final selectedReport = openReports.isEmpty
        ? null
        : openReports.firstWhere(
            (r) => r.id == _selectedReportId,
            orElse: () => openReports.first,
          );

    final querySpec = (!_useCustomPhoto && selectedReport != null)
        ? MatchQuerySpec.fromReport(selectedReport)
        : MatchQuerySpec(
            queryType: _customType,
            title: _customCuesController.text.isEmpty
                ? '$_customColor ${_customCategory.label}'
                : _customCuesController.text,
            category: _customCategory,
            colorName: _customColor,
            description: _customCuesController.text,
            buildingId: _customBuildingId,
            x: getCampusZone(_customBuildingId).x,
            y: getCampusZone(_customBuildingId).y,
            occurredAt: DateTime.now(),
            queryPhoto: _customPhoto,
          );

    final candidates = MatchEngine.rankCandidates(
      query: querySpec,
      allReports: widget.reports,
      combinedMode: _combinedMode,
    );

    final oppositeLabel = querySpec.queryType == ReportType.lost ? 'Found' : 'Lost';

    return LayoutBuilder(
      builder: (context, constraints) {
        final isWide = constraints.maxWidth >= 920;

        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // Header + Mode Switcher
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
                          'Combined Image-and-Context Retrieval',
                          style: ReFindTypography.body(
                            context,
                            size: 12.5,
                            weight: FontWeight.w600,
                            color: p.muted,
                          ),
                        ),
                        const SizedBox(height: 6),
                        Text(
                          'Visual Match Studio',
                          style: ReFindTypography.display(context, size: 30),
                        ),
                        const SizedBox(height: 8),
                        Text(
                          'Compare a photograph and contextual clues against active opposite-type campus reports. Toggle Combined Visual+Context vs. Details-Only Baseline to inspect rank shifts.',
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
                        _ModeToggleChip(
                          label: 'Combined Visual + Context',
                          active: _combinedMode,
                          onTap: () => setState(() => _combinedMode = true),
                        ),
                        _ModeToggleChip(
                          label: 'Baseline (Details Only)',
                          active: !_combinedMode,
                          onTap: () => setState(() => _combinedMode = false),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),

            const SizedBox(height: 24),

            // 2-Column Workspace (Query Panel + Ranked Candidates)
            if (isWide)
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(
                    flex: 5,
                    child: _buildSourcePanel(context, openReports, selectedReport),
                  ),
                  const SizedBox(width: 28),
                  Expanded(
                    flex: 7,
                    child: _buildResultsColumn(context, candidates, oppositeLabel),
                  ),
                ],
              )
            else ...[
              _buildSourcePanel(context, openReports, selectedReport),
              const SizedBox(height: 24),
              _buildResultsColumn(context, candidates, oppositeLabel),
            ],

            const SizedBox(height: 40),

            // Evaluation & Benchmark Lab (PDF Section 5 & 6)
            _buildEvaluationSection(context, isWide),
          ],
        );
      },
    );
  }

  Widget _buildSourcePanel(
    BuildContext context,
    List<ItemReport> openReports,
    ItemReport? selectedReport,
  ) {
    final p = context.palette;

    return Container(
      padding: const EdgeInsets.all(22),
      decoration: BoxDecoration(
        color: p.surface,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: p.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text('Source Item', style: ReFindTypography.display(context, size: 17)),
              Container(
                padding: const EdgeInsets.all(3),
                decoration: BoxDecoration(
                  color: p.subtle,
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    _MiniSwitch(
                      label: 'From Case',
                      active: !_useCustomPhoto,
                      onTap: () => setState(() => _useCustomPhoto = false),
                    ),
                    _MiniSwitch(
                      label: 'Upload Photo',
                      active: _useCustomPhoto,
                      onTap: () => setState(() => _useCustomPhoto = true),
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 16),
          Divider(height: 1, color: p.border),
          const SizedBox(height: 18),

          if (!_useCustomPhoto) ...[
            Text(
              'Select an open campus report',
              style: ReFindTypography.body(context, size: 12, weight: FontWeight.w600, color: p.muted),
            ),
            const SizedBox(height: 8),
            DropdownButtonFormField<String>(
              value: selectedReport?.id,
              isExpanded: true,
              dropdownColor: p.surface,
              items: [
                for (final r in openReports)
                  DropdownMenuItem(
                    value: r.id,
                    child: Text(
                      '[${r.type == ReportType.lost ? 'Lost' : 'Found'}] ${r.caseCode} — ${r.title}',
                      overflow: TextOverflow.ellipsis,
                      style: ReFindTypography.body(context, size: 13),
                    ),
                  ),
              ],
              onChanged: (v) {
                if (v != null) setState(() => _selectedReportId = v);
              },
            ),
            if (selectedReport != null) ...[
              const SizedBox(height: 16),
              ItemMedia(
                photo: selectedReport.photos.isNotEmpty ? selectedReport.photos.first : null,
                category: selectedReport.category,
                colorValue: selectedReport.colorValue,
                colorName: selectedReport.colorName,
                borderRadius: BorderRadius.circular(12),
              ),
              const SizedBox(height: 14),
              RichText(
                text: TextSpan(
                  style: ReFindTypography.body(context, size: 12, color: p.muted),
                  children: [
                    TextSpan(
                      text: selectedReport.type == ReportType.lost ? 'Lost' : 'Found',
                      style: TextStyle(
                        color: selectedReport.type == ReportType.lost ? p.lost : p.found,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    TextSpan(
                      text:
                          ' · ${selectedReport.category.label} · ${selectedReport.colorName} · ${getCampusZone(selectedReport.buildingId).name}',
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 6),
              Text(
                selectedReport.title,
                style: ReFindTypography.display(context, size: 17),
              ),
              const SizedBox(height: 6),
              Text(
                selectedReport.description,
                style: ReFindTypography.body(context, size: 13, color: p.muted),
              ),
            ],
          ] else ...[
            // Upload Photo Box
            if (_customPhoto != null)
              Stack(
                children: [
                  ItemMedia(
                    photo: _customPhoto,
                    category: _customCategory,
                    colorValue: findNamedColor(_customColor).color,
                    colorName: _customColor,
                    borderRadius: BorderRadius.circular(12),
                  ),
                  Positioned(
                    top: 10,
                    right: 10,
                    child: IconButton(
                      onPressed: () => setState(() => _customPhoto = null),
                      style: IconButton.styleFrom(
                        backgroundColor: Colors.black.withValues(alpha: 0.72),
                        foregroundColor: Colors.white,
                      ),
                      icon: const Icon(Icons.close, size: 18),
                    ),
                  ),
                ],
              )
            else
              InkWell(
                borderRadius: BorderRadius.circular(14),
                onTap: _pickCustomPhoto,
                child: Container(
                  width: double.infinity,
                  padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 30),
                  decoration: BoxDecoration(
                    color: p.canvas,
                    borderRadius: BorderRadius.circular(14),
                    border: Border.all(color: p.border),
                  ),
                  child: Column(
                    children: [
                      Icon(Icons.add_photo_alternate_outlined, size: 28, color: p.muted),
                      const SizedBox(height: 8),
                      Text(
                        'Upload an item photograph',
                        style: ReFindTypography.body(context, size: 13.5, weight: FontWeight.w600),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        'JPG or PNG — compared with opposite-type campus reports',
                        textAlign: TextAlign.center,
                        style: ReFindTypography.body(context, size: 12, color: p.muted),
                      ),
                    ],
                  ),
                ),
              ),
            const SizedBox(height: 12),
            // Sample photo presets
            Wrap(
              spacing: 8,
              runSpacing: 8,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                Text(
                  'Try sample photo:',
                  style: ReFindTypography.body(context, size: 12, color: p.muted),
                ),
                for (final sample in const [
                  (
                    'Navy Bottle',
                    'assets/images/item_bottle_lost.jpg',
                    ItemCategory.drinkware,
                    'Navy',
                    ReportType.lost,
                    'central-library',
                    'matte stainless steel water bottle with white mountain sticker'
                  ),
                  (
                    'Backpack',
                    'assets/images/item_backpack_found.jpg',
                    ItemCategory.bags,
                    'Charcoal',
                    ReportType.found,
                    'student-union',
                    'charcoal canvas backpack with tan leather straps and brass carabiner'
                  ),
                  (
                    'Headphones',
                    'assets/images/item_headphones_lost.jpg',
                    ItemCategory.electronics,
                    'Black',
                    ReportType.lost,
                    'science-hall',
                    'matte black over-ear wireless headphones with silver hinges'
                  ),
                ])
                  OutlinedButton(
                    onPressed: () {
                      setState(() {
                        _customPhoto = ItemPhoto.asset(sample.$2, label: sample.$1);
                        _customCategory = sample.$3;
                        _customColor = sample.$4;
                        _customType = sample.$5;
                        _customBuildingId = sample.$6;
                        _customCuesController.text = sample.$7;
                      });
                    },
                    style: OutlinedButton.styleFrom(
                      side: BorderSide(color: p.border),
                      foregroundColor: p.ink,
                      minimumSize: const Size(0, 34),
                      padding: const EdgeInsets.symmetric(horizontal: 10),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                    ),
                    child: Text(sample.$1, style: const TextStyle(fontSize: 12)),
                  ),
              ],
            ),
            const SizedBox(height: 16),
            Row(
              children: [
                Expanded(
                  child: DropdownButtonFormField<ReportType>(
                    value: _customType,
                    decoration: const InputDecoration(labelText: 'My item was'),
                    items: const [
                      DropdownMenuItem(value: ReportType.lost, child: Text('Lost')),
                      DropdownMenuItem(value: ReportType.found, child: Text('Found')),
                    ],
                    onChanged: (v) {
                      if (v != null) setState(() => _customType = v);
                    },
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: DropdownButtonFormField<ItemCategory>(
                    value: _customCategory,
                    decoration: const InputDecoration(labelText: 'Category'),
                    items: [
                      for (final c in ItemCategory.values)
                        DropdownMenuItem(value: c, child: Text(c.label)),
                    ],
                    onChanged: (v) {
                      if (v != null) setState(() => _customCategory = v);
                    },
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),
            Row(
              children: [
                Expanded(
                  child: DropdownButtonFormField<String>(
                    value: _customColor,
                    decoration: const InputDecoration(labelText: 'Primary color'),
                    items: [
                      for (final c in kItemColors)
                        DropdownMenuItem(value: c.name, child: Text(c.name)),
                    ],
                    onChanged: (v) {
                      if (v != null) setState(() => _customColor = v);
                    },
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: DropdownButtonFormField<String>(
                    value: _customBuildingId,
                    decoration: const InputDecoration(labelText: 'Campus zone'),
                    items: [
                      for (final z in kCampusZones)
                        DropdownMenuItem(value: z.id, child: Text(z.shortName)),
                    ],
                    onChanged: (v) {
                      if (v != null) setState(() => _customBuildingId = v);
                    },
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _customCuesController,
              onChanged: (_) => setState(() {}),
              decoration: const InputDecoration(
                labelText: 'Distinctive visual cues',
                hintText: 'e.g. white mountain sticker, silver hinge, brass carabiner',
              ),
            ),
          ],

          const SizedBox(height: 18),
          Divider(height: 1, color: p.border),
          const SizedBox(height: 14),
          Text(
            'Ranked results are suggestions, not automatic proof of ownership. Always verify a private detail before arranging handover.',
            style: ReFindTypography.body(context, size: 11.5, color: p.muted),
          ),
        ],
      ),
    );
  }

  Widget _buildResultsColumn(
    BuildContext context,
    List<MatchCandidate> candidates,
    String oppositeLabel,
  ) {
    final p = context.palette;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Ranked $oppositeLabel Candidates',
                    style: ReFindTypography.display(context, size: 19),
                  ),
                  const SizedBox(height: 3),
                  Text(
                    _combinedMode
                        ? 'Weighted by visual feature similarity (55%) + campus context (45%).'
                        : 'Baseline scoring using category, color, campus distance, and time window only.',
                    style: ReFindTypography.body(context, size: 12.5, color: p.muted),
                  ),
                ],
              ),
            ),
            Text(
              '${candidates.length} checked',
              style: ReFindTypography.mono(context, size: 12, color: p.muted),
            ),
          ],
        ),
        const SizedBox(height: 16),

        if (candidates.isEmpty)
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(32),
            decoration: BoxDecoration(
              color: p.surface,
              borderRadius: BorderRadius.circular(18),
              border: Border.all(color: p.border),
            ),
            child: Text(
              'No open ${oppositeLabel.toLowerCase()} reports available to compare yet.',
              textAlign: TextAlign.center,
              style: ReFindTypography.body(context, size: 13.5, color: p.muted),
            ),
          )
        else
          for (final cand in candidates) ...[
            _CandidateCard(
              candidate: cand,
              combinedMode: _combinedMode,
              onInspect: () => widget.onSelectReport(cand.report),
            ),
            const SizedBox(height: 14),
          ],
      ],
    );
  }

  Widget _buildEvaluationSection(BuildContext context, bool isWide) {
    final p = context.palette;
    const eval = kBenchmarkEvaluation;

    return Container(
      padding: const EdgeInsets.only(top: 28),
      decoration: BoxDecoration(
        border: Border(top: BorderSide(color: p.border)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Wrap(
            spacing: 16,
            runSpacing: 12,
            alignment: WrapAlignment.spaceBetween,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Staged Campus Dataset Evaluation (${eval.totalPairs} Labeled Pairs)',
                    style: ReFindTypography.body(
                      context,
                      size: 12,
                      weight: FontWeight.w600,
                      color: p.muted,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    'Combined Image+Context vs. Details-Only Baseline',
                    style: ReFindTypography.display(context, size: 22),
                  ),
                ],
              ),
              OutlinedButton(
                onPressed: () => setState(() => _showBenchmarkTable = !_showBenchmarkTable),
                style: OutlinedButton.styleFrom(
                  side: BorderSide(color: p.border),
                  backgroundColor: p.surface,
                  foregroundColor: p.ink,
                  minimumSize: const Size(0, 40),
                  padding: const EdgeInsets.symmetric(horizontal: 16),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                ),
                child: Text(
                  _showBenchmarkTable ? 'Hide Pairwise Results' : 'Inspect Pairwise Results',
                  style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600),
                ),
              ),
            ],
          ),
          const SizedBox(height: 18),
          LayoutBuilder(
            builder: (context, c) {
              final cols = c.maxWidth >= 720 ? 4 : 2;
              final metrics = [
                ('Precision@1', '${(eval.combinedP1 * 100).round()}%', '${(eval.baselineP1 * 100).round()}%'),
                ('Precision@3', '${(eval.combinedP3 * 100).round()}%', '${(eval.baselineP3 * 100).round()}%'),
                ('Recall@3', '${(eval.combinedR3 * 100).round()}%', '${(eval.baselineR3 * 100).round()}%'),
                ('Mean Reciprocal Rank', eval.combinedMrr.toStringAsFixed(2), eval.baselineMrr.toStringAsFixed(2)),
              ];
              return Wrap(
                spacing: 14,
                runSpacing: 14,
                children: [
                  for (final m in metrics)
                    SizedBox(
                      width: (c.maxWidth - (cols - 1) * 14) / cols,
                      child: Container(
                        padding: const EdgeInsets.all(16),
                        decoration: BoxDecoration(
                          color: p.surface,
                          borderRadius: BorderRadius.circular(14),
                          border: Border.all(color: p.border),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(m.$1, style: ReFindTypography.body(context, size: 12, color: p.muted)),
                            const SizedBox(height: 8),
                            Row(
                              crossAxisAlignment: CrossAxisAlignment.baseline,
                              textBaseline: TextBaseline.alphabetic,
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Text(
                                  m.$2,
                                  style: ReFindTypography.mono(
                                    context,
                                    size: 22,
                                    weight: FontWeight.w700,
                                    color: p.found,
                                  ),
                                ),
                                Text(
                                  'vs ${m.$3}',
                                  style: ReFindTypography.mono(context, size: 11.5, color: p.muted),
                                ),
                              ],
                            ),
                          ],
                        ),
                      ),
                    ),
                ],
              );
            },
          ),
          if (_showBenchmarkTable) ...[
            const SizedBox(height: 18),
            Container(
              width: double.infinity,
              decoration: BoxDecoration(
                color: p.surface,
                borderRadius: BorderRadius.circular(16),
                border: Border.all(color: p.border),
              ),
              child: SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: DataTable(
                  headingRowHeight: 44,
                  dataRowMinHeight: 48,
                  dataRowMaxHeight: 62,
                  columns: const [
                    DataColumn(label: Text('Lost Report')),
                    DataColumn(label: Text('True Found Pair')),
                    DataColumn(label: Text('Evaluation Challenge')),
                    DataColumn(label: Text('Baseline'), numeric: true),
                    DataColumn(label: Text('Combined'), numeric: true),
                  ],
                  rows: [
                    for (final pair in eval.pairs)
                      DataRow(
                        cells: [
                          DataCell(
                            SizedBox(
                              width: 190,
                              child: Text(
                                pair.lostItem,
                                style: ReFindTypography.body(context, size: 12, weight: FontWeight.w600),
                              ),
                            ),
                          ),
                          DataCell(
                            SizedBox(
                              width: 210,
                              child: Text(
                                pair.foundItem,
                                style: ReFindTypography.body(context, size: 12),
                              ),
                            ),
                          ),
                          DataCell(
                            SizedBox(
                              width: 240,
                              child: Text(
                                pair.challenge,
                                style: ReFindTypography.body(context, size: 12, color: p.muted),
                              ),
                            ),
                          ),
                          DataCell(
                            Text(
                              '#${pair.baselineRank} (${pair.baselineScore}%)',
                              style: ReFindTypography.mono(context, size: 12, color: p.muted),
                            ),
                          ),
                          DataCell(
                            Text(
                              '#${pair.combinedRank} (${pair.combinedScore}%)',
                              style: ReFindTypography.mono(
                                context,
                                size: 12,
                                weight: FontWeight.w700,
                                color: p.found,
                              ),
                            ),
                          ),
                        ],
                      ),
                  ],
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _ModeToggleChip extends StatelessWidget {
  final String label;
  final bool active;
  final VoidCallback onTap;

  const _ModeToggleChip({
    required this.label,
    required this.active,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return InkWell(
      borderRadius: BorderRadius.circular(9),
      onTap: onTap,
      child: Container(
        constraints: const BoxConstraints(minHeight: 38),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
        decoration: BoxDecoration(
          color: active ? p.surface : Colors.transparent,
          borderRadius: BorderRadius.circular(9),
        ),
        child: Center(
          child: Text(
            label,
            style: ReFindTypography.body(
              context,
              size: 12.5,
              weight: FontWeight.w600,
              color: active ? p.ink : p.muted,
            ),
          ),
        ),
      ),
    );
  }
}

class _MiniSwitch extends StatelessWidget {
  final String label;
  final bool active;
  final VoidCallback onTap;

  const _MiniSwitch({
    required this.label,
    required this.active,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return InkWell(
      borderRadius: BorderRadius.circular(7),
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
        decoration: BoxDecoration(
          color: active ? p.surface : Colors.transparent,
          borderRadius: BorderRadius.circular(7),
        ),
        child: Text(
          label,
          style: ReFindTypography.body(
            context,
            size: 11.5,
            weight: FontWeight.w600,
            color: active ? p.ink : p.muted,
          ),
        ),
      ),
    );
  }
}

class _CandidateCard extends StatelessWidget {
  final MatchCandidate candidate;
  final bool combinedMode;
  final VoidCallback onInspect;

  const _CandidateCard({
    required this.candidate,
    required this.combinedMode,
    required this.onInspect,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final r = candidate.report;
    final b = candidate.breakdown;
    final zone = getCampusZone(r.buildingId);
    final score = combinedMode ? b.combinedScore : b.contextScore;
    final rankDelta = b.baselineRank - b.combinedRank;

    final strengthLabel = score >= 78
        ? 'Strong candidate'
        : score >= 55
        ? 'Moderate candidate'
        : 'Low likelihood';
    final strengthColor = score >= 78 ? p.found : (score >= 55 ? p.amber : p.muted);

    return LayoutBuilder(
      builder: (context, c) {
        final compact = c.maxWidth < 520;
        final mediaWidget = SizedBox(
          width: compact ? double.infinity : 152,
          child: ItemMedia(
            photo: r.photos.isNotEmpty ? r.photos.first : null,
            category: r.category,
            colorValue: r.colorValue,
            colorName: r.colorName,
            borderRadius: BorderRadius.circular(12),
          ),
        );

        final detailsWidget = Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              crossAxisAlignment: CrossAxisAlignment.baseline,
              textBaseline: TextBaseline.alphabetic,
              children: [
                Flexible(
                  child: Wrap(
                    spacing: 6,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      Text(
                        '#${b.combinedRank}',
                        style: ReFindTypography.mono(context, size: 12.5, weight: FontWeight.w700),
                      ),
                      Text('·', style: TextStyle(color: p.muted)),
                      Text(
                        strengthLabel,
                        style: ReFindTypography.body(
                          context,
                          size: 12,
                          weight: FontWeight.w700,
                          color: strengthColor,
                        ),
                      ),
                      if (combinedMode && rankDelta != 0) ...[
                        Text('·', style: TextStyle(color: p.muted)),
                        Text(
                          rankDelta > 0
                              ? '↑$rankDelta vs. baseline'
                              : '↓${rankDelta.abs()} vs. baseline',
                          style: ReFindTypography.mono(
                            context,
                            size: 11.5,
                            weight: FontWeight.w600,
                            color: rankDelta > 0 ? p.found : p.muted,
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
                Text(
                  '$score%',
                  style: ReFindTypography.mono(
                    context,
                    size: 20,
                    weight: FontWeight.w700,
                    color: p.ink,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 6),
            Text(r.title, style: ReFindTypography.display(context, size: 17)),
            const SizedBox(height: 4),
            Text(
              '${r.caseCode} · ${zone.name} · ${r.colorName} · ${formatRelativeTime(r.occurredAt)}',
              style: ReFindTypography.body(context, size: 12, color: p.muted),
            ),
            const SizedBox(height: 10),
            Text(
              combinedMode ? b.visualReasoning : b.contextSummary,
              style: ReFindTypography.body(context, size: 12.5),
            ),
            const SizedBox(height: 12),
            Divider(height: 1, color: p.border),
            const SizedBox(height: 10),
            Row(
              children: [
                Expanded(
                  child: _MiniStat(
                    label: 'Visual',
                    value: b.visualScore != null ? '${b.visualScore}%' : '—',
                  ),
                ),
                Expanded(
                  child: _MiniStat(label: 'Context', value: '${b.contextScore}%'),
                ),
                Expanded(
                  child: _MiniStat(label: 'Distance', value: '${b.distanceMeters}m'),
                ),
                Expanded(
                  child: _MiniStat(
                    label: 'Time Offset',
                    value: formatTimeDelta(b.timeDeltaHours),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),
            Align(
              alignment: Alignment.centerRight,
              child: OutlinedButton(
                onPressed: onInspect,
                style: OutlinedButton.styleFrom(
                  side: BorderSide(color: p.border),
                  foregroundColor: p.ink,
                  minimumSize: const Size(0, 38),
                  padding: const EdgeInsets.symmetric(horizontal: 14),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                ),
                child: const Text(
                  'Verify & Contact',
                  style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600),
                ),
              ),
            ),
          ],
        );

        return Container(
          padding: const EdgeInsets.all(18),
          decoration: BoxDecoration(
            color: p.surface,
            borderRadius: BorderRadius.circular(18),
            border: Border.all(color: p.border),
          ),
          child: compact
              ? Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    mediaWidget,
                    const SizedBox(height: 14),
                    detailsWidget,
                  ],
                )
              : Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    mediaWidget,
                    const SizedBox(width: 18),
                    Expanded(child: detailsWidget),
                  ],
                ),
        );
      },
    );
  }
}

class _MiniStat extends StatelessWidget {
  final String label;
  final String value;

  const _MiniStat({required this.label, required this.value});

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(label, style: ReFindTypography.body(context, size: 11, color: p.muted)),
        const SizedBox(height: 2),
        Text(value, style: ReFindTypography.mono(context, size: 12.5, weight: FontWeight.w600)),
      ],
    );
  }
}
