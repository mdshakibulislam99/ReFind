import 'dart:async';
import 'dart:typed_data';
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import '../data/campus_data.dart';
import '../models/refind_models.dart';
import '../services/visual_feature_engine.dart';
import '../services/zhipu_vision_service.dart';
import '../state/refind_store.dart';
import '../theme/refind_theme.dart';
import '../widgets/item_media.dart';

enum _CustomSearchScope {
  all('All open items'),
  found('Found items'),
  lost('Lost items');

  final String label;
  const _CustomSearchScope(this.label);
}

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
  final TextEditingController _browseSearchCtrl = TextEditingController();
  String? _selectedReportId;
  String? _focusedCandidateId;
  ReportType? _browseTypeFilter;
  bool _combinedMode = true;
  bool _showBenchmark = false;

  Uint8List? _customPhotoBytes;
  VisualSignature? _customSignature;
  ItemCategory? _customCategory; // null = Any category (pure visual search)
  String _customColorName = 'Navy';
  String _customBuildingId = 'central-library';
  String _customRouteDayKey = '__today__'; // '__today__', '__none__', or YYYY-MM-DD
  _CustomSearchScope _customScope = _CustomSearchScope.all;

  final Map<String, VisualSignature> _reportSignatures = {};
  bool _extracting = false;

  final Map<String, ZhipuMatchVerdict> _aiVerdicts = {};
  String? _verifyingPairKey;
  String? _verifyError;
  String? _verifyErrorPairKey;

  @override
  void initState() {
    super.initState();
    _syncSelected();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) unawaited(_ensureReportSignatures());
    });
  }

  @override
  void dispose() {
    _browseSearchCtrl.dispose();
    super.dispose();
  }

  @override
  void didUpdateWidget(covariant VisualMatchView oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.store.matchTargetReportId != null &&
        (widget.store.matchTargetReportId != _selectedReportId ||
            widget.store.matchFocusedCandidateId != _focusedCandidateId) &&
        _customPhotoBytes == null) {
      _selectedReportId = widget.store.matchTargetReportId;
      _focusedCandidateId = widget.store.matchFocusedCandidateId;
    }
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) unawaited(_ensureReportSignatures());
    });
  }

  void _syncSelected() {
    final open = widget.store.reports
        .where((r) => r.status == ReportStatus.open && !r.flagged)
        .toList();
    if (widget.store.matchTargetReportId != null &&
        open.any((r) => r.id == widget.store.matchTargetReportId)) {
      _selectedReportId = widget.store.matchTargetReportId;
      _focusedCandidateId = widget.store.matchFocusedCandidateId;
    } else {
      // Default to browsing all items + instant photo search (no lost report needed).
      _selectedReportId = null;
      _focusedCandidateId = null;
    }
  }

  Future<void> _ensureReportSignatures() async {
    if (_extracting) return;
    final openWithPhotos = widget.store.reports.where(
      (r) => r.status == ReportStatus.open && !r.flagged && r.photos.isNotEmpty,
    );
    final missing = <ItemReport>[];
    for (final r in openWithPhotos) {
      final cached = VisualFeatureEngine.getCached(r.photos.first);
      if (cached != null) {
        _reportSignatures[r.id] = cached;
      } else if (!_reportSignatures.containsKey(r.id)) {
        missing.add(r);
      }
    }
    if (missing.isEmpty) return;

    if (mounted) setState(() => _extracting = true);
    try {
      for (final r in missing) {
        final sig = await VisualFeatureEngine.extractFromPhoto(r.photos.first);
        if (sig != null) {
          _reportSignatures[r.id] = sig;
        }
      }
    } finally {
      if (mounted) {
        setState(() => _extracting = false);
      }
    }
  }

  Future<void> _pickPhoto(ImageSource source) async {
    try {
      final file = await _picker.pickImage(
        source: source,
        maxWidth: 1200,
        imageQuality: 85,
      );
      if (file == null) return;
      final bytes = await file.readAsBytes();
      if (!mounted) return;
      if (bytes.length > 6 * 1024 * 1024) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            behavior: SnackBarBehavior.floating,
            content:
                Text('Photo exceeds 6 MB limit. Please pick a smaller image.'),
          ),
        );
        return;
      }

      setState(() {
        _customPhotoBytes = bytes;
        _customSignature = null;
        _customCategory = null; // Search across all categories by image pixels
        _customScope = _CustomSearchScope.all;
        _focusedCandidateId = null;
        _extracting = true;
      });

      final photo = ItemPhoto.memory(bytes, label: file.name);
      final sig = await VisualFeatureEngine.extractFromPhoto(photo);
      await _ensureReportSignatures();
      if (!mounted) return;
      setState(() {
        _customSignature = sig;
        if (sig != null) {
          _customColorName = sig.detectedColorName;
        }
        _extracting = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() => _extracting = false);
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          behavior: SnackBarBehavior.floating,
          content: Text('Unable to load photo from device.'),
        ),
      );
    }
  }

  String _pairKeyFor(MatchQuerySpec query, ItemReport candidate) {
    final qKey = query.queryPhoto != null
        ? VisualFeatureEngine.photoKey(query.queryPhoto!)
        : query.title;
    final cKey = candidate.photos.isNotEmpty
        ? VisualFeatureEngine.photoKey(candidate.photos.first)
        : candidate.id;
    return '$qKey::$cKey';
  }

  Future<void> _runDeepVerify(
    MatchQuerySpec querySpec,
    ItemReport candidate,
  ) async {
    final qPhoto = querySpec.queryPhoto;
    final cPhoto = candidate.photos.isNotEmpty ? candidate.photos.first : null;
    if (qPhoto == null || cPhoto == null) return;

    final pairKey = _pairKeyFor(querySpec, candidate);
    if (_verifyingPairKey == pairKey) return;

    if (!ZhipuVisionService.isConfigured) {
      setState(() {
        _verifyErrorPairKey = pairKey;
        _verifyError =
            'Add ZHIPU_API_KEY to .env and launch with `dart run tool/run_dev.dart` to enable free GLM-4V-Flash verification.';
      });
      return;
    }

    setState(() {
      _verifyingPairKey = pairKey;
      _verifyError = null;
      _verifyErrorPairKey = null;
    });

    try {
      final verdict = await ZhipuVisionService.verifyMatch(
        queryPhoto: qPhoto,
        candidatePhoto: cPhoto,
        queryTitle: querySpec.title,
        candidateTitle: candidate.title,
      );
      if (!mounted) return;
      setState(() {
        _aiVerdicts[pairKey] = verdict;
        _verifyingPairKey = null;
      });
    } on ZhipuVisionException catch (e) {
      if (!mounted) return;
      setState(() {
        _verifyingPairKey = null;
        _verifyErrorPairKey = pairKey;
        _verifyError = e.message;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _verifyingPairKey = null;
        _verifyErrorPairKey = pairKey;
        _verifyError = 'Unable to complete AI visual verification right now.';
      });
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
                                    '${r.type == ReportType.lost ? 'Lost' : 'Found'} · ${getCampusZone(r.buildingId).shortName} · ${r.photos.isNotEmpty ? 'Has photo' : 'Text only'}',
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
        _customSignature = null;
        _selectedReportId = picked;
        _focusedCandidateId = null;
      });
      unawaited(_ensureReportSignatures());
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final openReports = widget.store.reports
        .where((r) => r.status == ReportStatus.open && !r.flagged)
        .toList();
    final autoAlerts = widget.store.autoMatchAlerts;

    ItemReport? activeReport;
    if (_selectedReportId != null) {
      for (final r in openReports) {
        if (r.id == _selectedReportId) {
          activeReport = r;
          break;
        }
      }
    }

    final isCustom = _customPhotoBytes != null;
    final isComparing = isCustom || activeReport != null;

    final zone = isCustom
        ? getCampusZone(_customBuildingId)
        : (activeReport != null
            ? getCampusZone(activeReport.buildingId)
            : kCampusZones.first);

    final ReportType effectiveQueryType = isCustom
        ? (_customScope == _CustomSearchScope.lost
            ? ReportType.found
            : ReportType.lost)
        : (activeReport?.type ?? ReportType.lost);

    final visitedDays = widget.store.visitedDays;
    DateTime? selectedCustomDay;
    if (_customRouteDayKey == '__today__') {
      selectedCustomDay = visitedDays.isNotEmpty ? visitedDays.first : DateTime.now();
    } else if (_customRouteDayKey != '__none__') {
      for (final d in visitedDays) {
        if (formatDayKey(d) == _customRouteDayKey) {
          selectedCustomDay = d;
          break;
        }
      }
    }

    final List<VisitedRouteStop> activeVisitedRoute = isCustom
        ? (selectedCustomDay != null
            ? widget.store.stopsForDay(selectedCustomDay)
            : const [])
        : (activeReport != null
            ? widget.store.stopsForDay(activeReport.occurredAt)
            : const []);

    final querySpec = isCustom
        ? MatchQuerySpec(
            queryType: effectiveQueryType,
            title: _customCategory != null
                ? '$_customColorName ${_customCategory!.label} photo'
                : '$_customColorName product photo',
            category: _customCategory,
            colorName: _customColorName,
            buildingId: zone.id,
            x: zone.x,
            y: zone.y,
            lat: zone.lat,
            lng: zone.lng,
            occurredAt: selectedCustomDay ??
                DateTime.now().subtract(const Duration(hours: 2)),
            visitedRoute: activeVisitedRoute,
            queryPhoto: ItemPhoto.memory(_customPhotoBytes),
          )
        : (activeReport != null
            ? MatchQuerySpec.fromReport(
                activeReport,
                visitedRoute: activeVisitedRoute,
              )
            : null);

    final VisualSignature? querySignature = isCustom
        ? _customSignature
        : (activeReport != null ? _reportSignatures[activeReport.id] : null);

    final candidates = querySpec == null
        ? const <MatchCandidate>[]
        : MatchEngine.rankCandidates(
            query: querySpec,
            allReports: widget.store.reports,
            combinedMode: _combinedMode,
            searchAllTypes: isCustom && _customScope == _CustomSearchScope.all,
            querySignature: querySignature,
            candidateSignatures: _reportSignatures,
          );

    MatchCandidate? focused;
    if (candidates.isNotEmpty) {
      focused = candidates.firstWhere(
        (c) => c.report.id == _focusedCandidateId,
        orElse: () => candidates.first,
      );
    }

    // Filtered list for default Browse All mode
    final searchQuery = _browseSearchCtrl.text.trim().toLowerCase();
    final filteredBrowseReports = openReports.where((r) {
      if (_browseTypeFilter != null && r.type != _browseTypeFilter) {
        return false;
      }
      if (searchQuery.isEmpty) return true;
      final z = getCampusZone(r.buildingId);
      final hay =
          '${r.title} ${r.brand} ${r.colorName} ${r.category.label} ${r.locationNote} ${z.name} ${r.caseCode}'
              .toLowerCase();
      return hay.contains(searchQuery);
    }).toList();

    final foundCount =
        openReports.where((r) => r.type == ReportType.found).length;
    final lostCount =
        openReports.where((r) => r.type == ReportType.lost).length;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        // Bold Editorial Screen Header
        Text(
          'Visual Match',
          style: ReFindTypography.pageTitle(context),
        ),
        const SizedBox(height: 6),
        Text(
          'Browse all open items or upload a photo to find matches instantly — combined with the places you visited.',
          style: ReFindTypography.body(context, size: 14.5, color: p.muted),
        ),
        const SizedBox(height: 18),

        // Instant Image Search + Optional Report Comparison Card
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
              // Active Mode Banner / Report Switcher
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
                            : (activeReport != null
                                ? Icons.inventory_2_outlined
                                : Icons.image_search_rounded),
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
                                  ? 'Searching by photo · Detected $_customColorName'
                                  : (activeReport != null
                                      ? activeReport.title
                                      : 'Upload any photo to search instantly'),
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
                                  ? '${_customScope.label} · ${_customCategory?.label ?? 'Any category'} · ${zone.shortName}'
                                  : (activeReport != null
                                      ? '${activeReport.caseCode} · Tap to switch report'
                                      : 'Or tap here to compare against a posted report'),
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
                        _extracting
                            ? Icons.auto_awesome_mosaic_outlined
                            : Icons.keyboard_arrow_down_rounded,
                        size: 20,
                        color: _extracting ? p.brand : p.muted,
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 12),
              // Prominent Upload Photo CTA + Secondary Camera & Reset Triggers
              Row(
                children: [
                  Expanded(
                    flex: 6,
                    child: SizedBox(
                      height: 44,
                      child: FilledButton(
                        onPressed: () => _pickPhoto(ImageSource.gallery),
                        style: FilledButton.styleFrom(
                          backgroundColor: p.primaryButtonBg,
                          foregroundColor: p.primaryButtonFg,
                          padding: const EdgeInsets.symmetric(horizontal: 10),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(12),
                          ),
                        ),
                        child: const Row(
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: [
                            Icon(Icons.photo_library_outlined, size: 17),
                            SizedBox(width: 6),
                            Flexible(
                              child: Text(
                                'Upload photo',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    flex: 5,
                    child: _SoftActionButton(
                      icon: Icons.photo_camera_outlined,
                      label: 'Camera',
                      onTap: () => _pickPhoto(ImageSource.camera),
                    ),
                  ),
                  if (isComparing) ...[
                    const SizedBox(width: 8),
                    _SoftActionButton(
                      icon: Icons.close_rounded,
                      label: 'All',
                      compact: true,
                      onTap: () {
                        widget.store.clearMatchTarget();
                        setState(() {
                          _customPhotoBytes = null;
                          _customSignature = null;
                          _selectedReportId = null;
                          _focusedCandidateId = null;
                        });
                      },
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
                      _InlineMenuTag<_CustomSearchScope>(
                        label: _customScope.label,
                        items: _CustomSearchScope.values
                            .map((s) => (s, s.label))
                            .toList(),
                        onSelected: (v) => setState(() => _customScope = v),
                      ),
                      const SizedBox(width: 8),
                      _InlineMenuTag<String>(
                        label: _customCategory?.label ?? 'Any category',
                        items: [
                          ('__any__', 'Any category (Pure visual)'),
                          ...ItemCategory.values.map((c) => (c.name, c.label)),
                        ],
                        onSelected: (v) => setState(() {
                          _customCategory = v == '__any__'
                              ? null
                              : ItemCategory.fromName(v);
                        }),
                      ),
                      const SizedBox(width: 8),
                      _InlineMenuTag<String>(
                        label: 'Color: $_customColorName',
                        items: kItemColors
                            .map((c) => (c.name, c.name))
                            .toList(),
                        onSelected: (v) =>
                            setState(() => _customColorName = v),
                      ),
                      const SizedBox(width: 8),
                      _InlineMenuTag<String>(
                        label: selectedCustomDay != null
                            ? 'Route: ${formatDayLabel(selectedCustomDay)}'
                            : 'Route: Any location',
                        items: [
                          ...visitedDays.map(
                            (d) => (
                              formatDayKey(d),
                              '${formatDayLabel(d)} route (${widget.store.stopsForDay(d).length} stops)',
                            ),
                          ),
                          ('__none__', 'Any location (ignore route)'),
                        ],
                        onSelected: (v) =>
                            setState(() => _customRouteDayKey = v),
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

        // Auto-Match Alerts for User's Lost Applications
        if (autoAlerts.isNotEmpty) ...[
          const SizedBox(height: 14),
          Container(
            decoration: BoxDecoration(
              color: p.surface,
              borderRadius: BorderRadius.circular(18),
              border: Border.all(color: p.found.withValues(alpha: 0.35)),
              boxShadow: p.cardShadow,
            ),
            clipBehavior: Clip.antiAlias,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(14, 12, 14, 8),
                  child: Row(
                    children: [
                      Icon(
                        Icons.notifications_active_outlined,
                        size: 17,
                        color: p.found,
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          'Auto-matched for your lost reports (${autoAlerts.length})',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: ReFindTypography.body(
                            context,
                            size: 13,
                            weight: FontWeight.w700,
                            color: p.ink,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
                ...autoAlerts.take(3).map((alert) {
                  final lost = widget.store.findById(alert.lostReportId);
                  final found = widget.store.findById(alert.foundReportId);
                  if (lost == null || found == null) {
                    return const SizedBox.shrink();
                  }
                  return InkWell(
                    onTap: () {
                      widget.store.jumpToMatchPair(lost.id, found.id);
                      setState(() {
                        _customPhotoBytes = null;
                        _customSignature = null;
                        _selectedReportId = lost.id;
                        _focusedCandidateId = found.id;
                      });
                    },
                    child: Container(
                      padding: const EdgeInsets.fromLTRB(14, 10, 8, 10),
                      decoration: BoxDecoration(
                        color: alert.isRead
                            ? Colors.transparent
                            : p.found.withValues(alpha: 0.06),
                        border: Border(top: BorderSide(color: p.border)),
                      ),
                      child: Row(
                        children: [
                          SizedBox(
                            width: 42,
                            child: ItemMedia(
                              photo: found.photos.isNotEmpty
                                  ? found.photos.first
                                  : null,
                              category: found.category,
                              colorValue: found.colorValue,
                              colorName: found.colorName,
                              aspectRatio: 1,
                              borderRadius: BorderRadius.circular(9),
                            ),
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  '${alert.score}% · ${found.title}',
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: ReFindTypography.body(
                                    context,
                                    size: 13,
                                    weight: FontWeight.w600,
                                  ),
                                ),
                                Text(
                                  'Matches lost "${lost.title}" · ${alert.reason}',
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
                            tooltip: 'Dismiss',
                            onPressed: () => widget.store.dismissAlert(alert.id),
                            icon: Icon(
                              Icons.close_rounded,
                              size: 17,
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
          ),
        ],

        if (!isComparing) ...[
          const SizedBox(height: 16),
          // Default Mode: Browse ALL Open Campus Items
          TextField(
            controller: _browseSearchCtrl,
            onChanged: (_) => setState(() {}),
            decoration: InputDecoration(
              hintText: 'Search all lost & found items...',
              prefixIcon: Icon(Icons.search_rounded, size: 20, color: p.muted),
              suffixIcon: _browseSearchCtrl.text.isNotEmpty
                  ? IconButton(
                      onPressed: () => setState(() => _browseSearchCtrl.clear()),
                      icon: Icon(Icons.close_rounded, size: 18, color: p.muted),
                    )
                  : null,
            ),
          ),
          const SizedBox(height: 12),
          Container(
            width: double.infinity,
            decoration: BoxDecoration(
              border: Border(bottom: BorderSide(color: p.border)),
            ),
            child: SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  _FilterChipTab(
                    label: 'All (${openReports.length})',
                    active: _browseTypeFilter == null,
                    onTap: () => setState(() => _browseTypeFilter = null),
                  ),
                  const SizedBox(width: 18),
                  _FilterChipTab(
                    label: 'Found ($foundCount)',
                    active: _browseTypeFilter == ReportType.found,
                    onTap: () =>
                        setState(() => _browseTypeFilter = ReportType.found),
                  ),
                  const SizedBox(width: 18),
                  _FilterChipTab(
                    label: 'Lost ($lostCount)',
                    active: _browseTypeFilter == ReportType.lost,
                    onTap: () =>
                        setState(() => _browseTypeFilter = ReportType.lost),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 14),
          Row(
            children: [
              Expanded(
                child: Text(
                  'All open items',
                  style: ReFindTypography.display(context, size: 18),
                ),
              ),
              Text(
                '${filteredBrowseReports.length} listed',
                style: ReFindTypography.body(
                  context,
                  size: 12.5,
                  color: p.muted,
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          if (filteredBrowseReports.isEmpty)
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(22),
              decoration: BoxDecoration(
                color: p.surface,
                borderRadius: BorderRadius.circular(18),
                border: Border.all(color: p.border),
              ),
              child: Text(
                'No items match that filter. Try clearing the search or upload a photo above.',
                style: ReFindTypography.body(
                  context,
                  size: 13.5,
                  color: p.muted,
                ),
              ),
            )
          else
            Container(
              decoration: BoxDecoration(
                color: p.surface,
                borderRadius: BorderRadius.circular(18),
                border: Border.all(color: p.border),
                boxShadow: p.cardShadow,
              ),
              clipBehavior: Clip.antiAlias,
              child: Column(
                children: List.generate(filteredBrowseReports.length, (i) {
                  final item = filteredBrowseReports[i];
                  final itemZone = getCampusZone(item.buildingId);
                  final isFound = item.type == ReportType.found;
                  return InkWell(
                    onTap: () => widget.onOpenDetail(item),
                    child: Container(
                      padding: const EdgeInsets.all(13),
                      decoration: BoxDecoration(
                        border: i > 0
                            ? Border(top: BorderSide(color: p.border))
                            : null,
                      ),
                      child: Row(
                        children: [
                          SizedBox(
                            width: 56,
                            child: ItemMedia(
                              photo: item.photos.isNotEmpty
                                  ? item.photos.first
                                  : null,
                              category: item.category,
                              colorValue: item.colorValue,
                              colorName: item.colorName,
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
                                  '${isFound ? 'Found' : 'Lost'} · ${item.caseCode} · ${formatRelativeTime(item.occurredAt)}',
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: ReFindTypography.body(
                                    context,
                                    size: 11.5,
                                    weight: FontWeight.w700,
                                    color: isFound ? p.found : p.lost,
                                  ),
                                ),
                                const SizedBox(height: 2),
                                Text(
                                  item.title,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: ReFindTypography.body(
                                    context,
                                    size: 14,
                                    weight: FontWeight.w600,
                                  ),
                                ),
                                const SizedBox(height: 2),
                                Text(
                                  '${itemZone.shortName} · ${item.colorName} ${item.category.label}',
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
                          const SizedBox(width: 6),
                          IconButton(
                            tooltip: 'Find visual matches',
                            onPressed: () {
                              setState(() {
                                _customPhotoBytes = null;
                                _customSignature = null;
                                _selectedReportId = item.id;
                                _focusedCandidateId = null;
                              });
                              unawaited(_ensureReportSignatures());
                            },
                            icon: Icon(
                              Icons.center_focus_strong_outlined,
                              size: 20,
                              color: p.brand,
                            ),
                          ),
                        ],
                      ),
                    ),
                  );
                }),
              ),
            ),
        ] else ...[
          const SizedBox(height: 14),

          // Scoring Mode Switcher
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
                    label: 'Image + Location',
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

          // Unified Side-by-Side Pixel Comparison Card
          if (focused != null && querySpec != null)
            Builder(
              builder: (context) {
                final pairKey = _pairKeyFor(querySpec, focused!.report);
                final qPhoto = querySpec.queryPhoto;
                final cPhoto = focused.report.photos.isNotEmpty
                    ? focused.report.photos.first
                    : null;
                final cachedVerdict = _aiVerdicts[pairKey] ??
                    ZhipuVisionService.getCached(qPhoto, cPhoto);
                return _ComparisonCard(
                  querySpec: querySpec,
                  queryZone: zone,
                  candidate: focused,
                  combinedMode: _combinedMode,
                  aiVerdict: cachedVerdict,
                  isVerifyingAi: _verifyingPairKey == pairKey,
                  aiVerifyError:
                      _verifyErrorPairKey == pairKey ? _verifyError : null,
                  onDeepVerify: (qPhoto != null && cPhoto != null)
                      ? () => _runDeepVerify(querySpec, focused!.report)
                      : null,
                  onVerifyClaim: () => widget.onOpenDetail(focused!.report),
                );
              },
            ),

          const SizedBox(height: 22),

          // Ranked Candidate List
          Row(
            children: [
              Expanded(
                child: Text(
                  'Top matches',
                  style: ReFindTypography.display(context, size: 18),
                ),
              ),
              Text(
                '${candidates.length} ranked',
                style: ReFindTypography.body(
                  context,
                  size: 12.5,
                  color: p.muted,
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),

          if (candidates.isEmpty)
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(22),
              decoration: BoxDecoration(
                color: p.surface,
                borderRadius: BorderRadius.circular(18),
                border: Border.all(color: p.border),
              ),
              child: Text(
                'No open reports available to compare yet. New listings along your route will be matched automatically.',
                style: ReFindTypography.body(
                  context,
                  size: 13.5,
                  color: p.muted,
                ),
              ),
            )
          else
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
                                  '${cand.breakdown.pixelMatched ? 'Pixel ${cand.breakdown.visualScore}%' : 'Text only'} · ${cand.breakdown.matchedAlongRoute ? '${cand.breakdown.routeDistanceMeters}m from route (${cand.breakdown.matchedRouteStopLabel})' : '${formatReportPlaceLabel(cand.report, short: true)} · ${cand.breakdown.distanceMeters}m'}',
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: ReFindTypography.body(
                                    context,
                                    size: 12,
                                    color: cand.breakdown.matchedAlongRoute
                                        ? p.brand
                                        : p.muted,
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
        ],

        const SizedBox(height: 18),

        // Collapsible Accuracy Benchmark Card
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
  final ZhipuMatchVerdict? aiVerdict;
  final bool isVerifyingAi;
  final String? aiVerifyError;
  final VoidCallback? onDeepVerify;
  final VoidCallback onVerifyClaim;

  const _ComparisonCard({
    required this.querySpec,
    required this.queryZone,
    required this.candidate,
    required this.combinedMode,
    required this.aiVerdict,
    required this.isVerifyingAi,
    required this.aiVerifyError,
    required this.onDeepVerify,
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
          // Side-by-side photos + extracted foreground color palettes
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
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            'Query · ${queryZone.shortName}',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: ReFindTypography.body(
                              context,
                              size: 12,
                              weight: FontWeight.w600,
                              color: p.muted,
                            ),
                          ),
                        ),
                        if (bd.queryPalette.isNotEmpty)
                          _PaletteDots(colors: bd.queryPalette),
                      ],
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
                    Row(
                      children: [
                        Expanded(
                          child: Text(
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
                        ),
                        if (bd.candidatePalette.isNotEmpty)
                          _PaletteDots(colors: bd.candidatePalette),
                      ],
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
                      '${bd.matchedAlongRoute ? '${bd.routeDistanceMeters}m from your route' : '${bd.distanceMeters}m away'} · ${formatTimeDelta(bd.timeDeltaHours)} window${combinedMode && bd.visualScore != null ? ' · Image ${bd.visualScore}%' : ''}',
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: ReFindTypography.body(
                        context,
                        size: 12.5,
                        color: p.muted,
                      ),
                    ),
                    if (bd.matchedAlongRoute) ...[
                      const SizedBox(height: 4),
                      Row(
                        children: [
                          Icon(Icons.route_rounded, size: 13.5, color: p.brand),
                          const SizedBox(width: 4),
                          Expanded(
                            child: Text(
                              'Matched along your visited route near ${bd.matchedRouteStopLabel ?? formatReportPlaceLabel(candidate.report, short: true)}',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: ReFindTypography.body(
                                context,
                                size: 11.5,
                                weight: FontWeight.w600,
                                color: p.brand,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ],
                  ],
                ),
              ),
            ],
          ),

          // Real Computer Vision Feature Breakdown (when both photos analyzed)
          if (combinedMode && bd.pixelMatched) ...[
            const SizedBox(height: 14),
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: p.subtle,
                borderRadius: BorderRadius.circular(13),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Icon(
                        Icons.auto_awesome_mosaic_outlined,
                        size: 15,
                        color: p.brand,
                      ),
                      const SizedBox(width: 6),
                      Expanded(
                        child: Text(
                          'Pixel-level image analysis',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: ReFindTypography.body(
                            context,
                            size: 12,
                            weight: FontWeight.w700,
                            color: p.ink,
                          ),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 10),
                  _MetricBar(
                    label: 'Color histogram',
                    value: bd.colorSimScore ?? 0,
                    color: p.brand,
                  ),
                  const SizedBox(height: 6),
                  _MetricBar(
                    label: 'Edge shape (HOG)',
                    value: bd.shapeSimScore ?? 0,
                    color: p.found,
                  ),
                  const SizedBox(height: 6),
                  _MetricBar(
                    label: 'Spatial layout',
                    value: bd.spatialSimScore ?? 0,
                    color: p.reunited,
                  ),
                ],
              ),
            ),
          ],

          const SizedBox(height: 12),
          Text(
            bd.visualReasoning,
            style: ReFindTypography.body(
              context,
              size: 13,
              color: p.muted,
            ),
          ),

          // Stage-2 Zhipu AI Vision Verification Result
          if (aiVerdict != null) ...[
            const SizedBox(height: 14),
            _AiVerdictPanel(verdict: aiVerdict!),
          ] else if (aiVerifyError != null) ...[
            const SizedBox(height: 12),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(11),
              decoration: BoxDecoration(
                color: p.subtle,
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: p.border),
              ),
              child: Text(
                aiVerifyError!,
                style: ReFindTypography.body(
                  context,
                  size: 12,
                  color: p.muted,
                ),
              ),
            ),
          ],

          if (onDeepVerify != null && aiVerdict == null) ...[
            const SizedBox(height: 12),
            SizedBox(
              width: double.infinity,
              height: 44,
              child: OutlinedButton(
                onPressed: isVerifyingAi ? null : onDeepVerify,
                style: OutlinedButton.styleFrom(
                  side: BorderSide(color: p.borderStrong),
                  padding: const EdgeInsets.symmetric(horizontal: 12),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(13),
                  ),
                ),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    Icon(
                      Icons.auto_awesome_outlined,
                      size: 17,
                      color: isVerifyingAi ? p.muted : p.brand,
                    ),
                    const SizedBox(width: 8),
                    Flexible(
                      child: Text(
                        isVerifyingAi
                            ? 'Verifying with GLM-4V-Flash...'
                            : 'Deep AI Verify (GLM-4V-Flash)',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: ReFindTypography.body(
                          context,
                          size: 13.5,
                          weight: FontWeight.w600,
                          color: isVerifyingAi ? p.muted : p.ink,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ],

          const SizedBox(height: 10),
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

class _AiVerdictPanel extends StatelessWidget {
  final ZhipuMatchVerdict verdict;
  const _AiVerdictPanel({required this.verdict});

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final accent = verdict.isSameItem
        ? p.found
        : (verdict.confidence >= 55 ? p.amber : p.lost);

    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: accent.withValues(alpha: 0.08),
        borderRadius: BorderRadius.circular(13),
        border: Border.all(color: accent.withValues(alpha: 0.35)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(Icons.auto_awesome_outlined, size: 15, color: accent),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  'AI Verdict · ${verdict.verdict}',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: ReFindTypography.body(
                    context,
                    size: 12.5,
                    weight: FontWeight.w700,
                    color: p.ink,
                  ),
                ),
              ),
              Text(
                '${verdict.confidence}%',
                style: ReFindTypography.mono(
                  context,
                  size: 12.5,
                  weight: FontWeight.w600,
                  color: accent,
                ),
              ),
            ],
          ),
          const SizedBox(height: 6),
          Text(
            verdict.reasoning,
            style: ReFindTypography.body(
              context,
              size: 12.5,
              color: p.ink,
            ),
          ),
          if (verdict.matchingFeatures.isNotEmpty) ...[
            const SizedBox(height: 6),
            Text(
              'Matched: ${verdict.matchingFeatures.join(' · ')}',
              style: ReFindTypography.body(
                context,
                size: 11.5,
                color: p.found,
              ),
            ),
          ],
          if (verdict.differences.isNotEmpty) ...[
            const SizedBox(height: 4),
            Text(
              'Differences: ${verdict.differences.join(' · ')}',
              style: ReFindTypography.body(
                context,
                size: 11.5,
                color: p.muted,
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _PaletteDots extends StatelessWidget {
  final List<Color> colors;
  const _PaletteDots({required this.colors});

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: colors.take(3).map((c) {
        return Container(
          width: 10,
          height: 10,
          margin: const EdgeInsets.only(left: 3),
          decoration: BoxDecoration(
            color: c,
            shape: BoxShape.circle,
            border: Border.all(color: p.borderStrong, width: 0.8),
          ),
        );
      }).toList(),
    );
  }
}

class _MetricBar extends StatelessWidget {
  final String label;
  final int value;
  final Color color;

  const _MetricBar({
    required this.label,
    required this.value,
    required this.color,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return Row(
      children: [
        SizedBox(
          width: 108,
          child: Text(
            label,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: ReFindTypography.body(
              context,
              size: 11.5,
              color: p.muted,
            ),
          ),
        ),
        Expanded(
          child: ClipRRect(
            borderRadius: BorderRadius.circular(4),
            child: LinearProgressIndicator(
              value: (value / 100.0).clamp(0.0, 1.0),
              minHeight: 6,
              backgroundColor: p.border,
              valueColor: AlwaysStoppedAnimation<Color>(color),
            ),
          ),
        ),
        const SizedBox(width: 8),
        SizedBox(
          width: 34,
          child: Text(
            '$value%',
            textAlign: TextAlign.right,
            style: ReFindTypography.mono(
              context,
              size: 11.5,
              weight: FontWeight.w600,
              color: p.ink,
            ),
          ),
        ),
      ],
    );
  }
}

class _SoftActionButton extends StatelessWidget {
  final IconData icon;
  final String label;
  final bool compact;
  final VoidCallback onTap;

  const _SoftActionButton({
    required this.icon,
    required this.label,
    this.compact = false,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final labelText = Text(
      label,
      maxLines: 1,
      overflow: TextOverflow.ellipsis,
      style: ReFindTypography.body(
        context,
        size: 13,
        weight: FontWeight.w600,
      ),
    );
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(12),
      child: Container(
        height: 44,
        padding: EdgeInsets.symmetric(horizontal: compact ? 10 : 12),
        decoration: BoxDecoration(
          color: p.subtle,
          borderRadius: BorderRadius.circular(12),
        ),
        child: Row(
          mainAxisSize: compact ? MainAxisSize.min : MainAxisSize.max,
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Icon(icon, size: 17, color: p.ink),
            SizedBox(width: compact ? 4 : 6),
            if (compact) labelText else Flexible(child: labelText),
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
              child: Text(
                e.$2,
                style: ReFindTypography.body(context, size: 13.5),
              ),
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

class _FilterChipTab extends StatelessWidget {
  final String label;
  final bool active;
  final VoidCallback onTap;

  const _FilterChipTab({
    required this.label,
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
        child: Text(
          label,
          style: ReFindTypography.body(
            context,
            size: 13.5,
            weight: active ? FontWeight.w700 : FontWeight.w500,
            color: active ? p.ink : p.muted,
          ),
        ),
      ),
    );
  }
}

