import 'dart:async';
import 'dart:typed_data';
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import 'package:latlong2/latlong.dart';
import '../data/campus_data.dart';
import '../models/refind_models.dart';
import '../services/visual_feature_engine.dart';
import '../services/supabase_image_search_service.dart';
import '../services/zhipu_vision_service.dart';
import '../state/refind_store.dart';
import '../theme/refind_theme.dart';
import '../widgets/amap_canvas.dart';
import '../widgets/auth_sheet.dart';
import '../widgets/item_media.dart';

enum _CustomSearchScope {
  all('All open'),
  found('Found only'),
  lost('Lost only');

  final String label;
  const _CustomSearchScope(this.label);
}

enum _PhotoAiSearchStatus { idle, awaitingArea, running, complete, failed }

enum _HubFilter {
  all('All'),
  mine('My reports'),
  lost('Lost'),
  found('Found');

  final String label;
  const _HubFilter(this.label);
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
  final TextEditingController _hubSearchCtrl = TextEditingController();
  final GlobalKey _comparisonAnchorKey = GlobalKey();

  String? _selectedReportId;
  String? _focusedCandidateId;
  _HubFilter _hubFilter = _HubFilter.all;
  bool _combinedMode = true;
  bool _showSignalBreakdown = false;
  bool _showBenchmark = false;

  Uint8List? _customPhotoBytes;
  VisualSignature? _customSignature;
  ItemCategory? _customCategory;
  String _customColorName = 'Navy';
  LatLng? _customSearchPoint;
  String? _customSearchAreaLabel;
  int _customAreaRadiusMeters = 800;
  String _customRouteDayKey = '__today__';
  _CustomSearchScope _customScope = _CustomSearchScope.all;

  final Map<String, VisualSignature> _reportSignatures = {};
  bool _extracting = false;

  final Map<String, ZhipuMatchVerdict> _aiVerdicts = {};
  String? _verifyingPairKey;
  String? _verifyError;
  String? _verifyErrorPairKey;
  _PhotoAiSearchStatus _photoAiSearchStatus = _PhotoAiSearchStatus.idle;
  Map<String, ZhipuMatchVerdict> _photoAiResults = {};
  List<String> _photoAiMatchedIds = [];
  List<ItemReport> _photoAiRemoteReports = [];
  Map<String, String> _photoAiResultGroups = {};
  Map<String, dynamic>? _photoAiQueryProfile;
  bool _photoAiUsedSupabaseIndex = false;
  String? _photoAiSearchError;
  int _photoAiSearchChecked = 0;
  int _photoAiSearchTotal = 0;
  int _photoAiSkippedNoPhoto = 0;
  int _photoAiSearchGeneration = 0;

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
    _hubSearchCtrl.dispose();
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
      final cloud = SupabaseImageSearchService.instance;
      if (cloud.isConfigured && !cloud.hasAuthenticatedUser) {
        final user = await showAuthSheet(
          context,
          store: widget.store,
          initialSignUp: true,
        );
        if (user == null || !mounted) return;
      }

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
            content: Text('Photo exceeds 6 MB. Please pick a smaller image.'),
          ),
        );
        return;
      }

      setState(() {
        _customPhotoBytes = bytes;
        _customSignature = null;
        _customCategory = null;
        _customScope = _CustomSearchScope.all;
        _selectedReportId = null;
        _focusedCandidateId = null;
        _extracting = true;
        _photoAiSearchStatus = _customSearchPoint == null
            ? _PhotoAiSearchStatus.awaitingArea
            : _PhotoAiSearchStatus.running;
        _photoAiResults = {};
        _photoAiMatchedIds = [];
        _photoAiRemoteReports = [];
        _photoAiResultGroups = {};
        _photoAiQueryProfile = null;
        _photoAiUsedSupabaseIndex = false;
        _photoAiSearchError = null;
        _photoAiSearchChecked = 0;
        _photoAiSearchTotal = 0;
        _photoAiSkippedNoPhoto = 0;
      });

      final photo = ItemPhoto.memory(bytes, label: file.name);
      final searchGeneration = ++_photoAiSearchGeneration;
      final searchReports = _openReportsForPhotoSearch();
      if (_customSearchPoint == null) {
        unawaited(_openPhotoRefineSheet(widget.store.visitedDays));
      } else {
        unawaited(
          _runAiPhotoSearch(
            queryPhoto: photo,
            candidates: searchReports,
            generation: searchGeneration,
          ),
        );
      }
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

  void _startReportMatch(ItemReport report, {String? focusCandidateId}) {
    widget.store.clearMatchTarget();
    setState(() {
      _clearPhotoAiSearch();
      _customPhotoBytes = null;
      _customSignature = null;
      _selectedReportId = report.id;
      _focusedCandidateId = focusCandidateId;
      _showSignalBreakdown = false;
    });
    unawaited(_ensureReportSignatures());
  }

  void _exitComparison() {
    widget.store.clearMatchTarget();
    setState(() {
      _clearPhotoAiSearch();
      _customPhotoBytes = null;
      _customSignature = null;
      _selectedReportId = null;
      _focusedCandidateId = null;
      _showSignalBreakdown = false;
    });
  }

  void _clearPhotoAiSearch({bool clearQueryProfile = true}) {
    _photoAiSearchGeneration++;
    _photoAiSearchStatus = _PhotoAiSearchStatus.idle;
    _photoAiResults = {};
    _photoAiMatchedIds = [];
    _photoAiRemoteReports = [];
    _photoAiResultGroups = {};
    if (clearQueryProfile) _photoAiQueryProfile = null;
    _photoAiUsedSupabaseIndex = false;
    _photoAiSearchError = null;
    _photoAiSearchChecked = 0;
    _photoAiSearchTotal = 0;
    _photoAiSkippedNoPhoto = 0;
  }

  DateTime? _customRouteSearchDay() {
    if (_customRouteDayKey == '__none__') return null;
    final visitedDays = widget.store.visitedDays;
    if (_customRouteDayKey == '__today__') {
      return visitedDays.isNotEmpty ? visitedDays.first : DateTime.now();
    }
    for (final day in visitedDays) {
      if (formatDayKey(day) == _customRouteDayKey) return day;
    }
    return null;
  }

  LatLng? _contextualSearchMapCenter() {
    final routeDay = _customRouteSearchDay();
    if (routeDay != null) {
      final stops = widget.store.stopsForDay(routeDay);
      if (stops.isNotEmpty) {
        final lastStop = stops.last;
        return LatLng(lastStop.lat, lastStop.lng);
      }
    }

    for (final report in widget.store.reports) {
      if (report.isMine) return LatLng(report.lat, report.lng);
    }
    return null;
  }

  List<ItemReport> _openReportsForPhotoSearch() {
    return widget.store.reports.where((report) {
      if (report.status != ReportStatus.open || report.flagged) return false;
      return switch (_customScope) {
        _CustomSearchScope.all => true,
        _CustomSearchScope.found => report.type == ReportType.found,
        _CustomSearchScope.lost => report.type == ReportType.lost,
      };
    }).toList();
  }

  Future<void> _runAiPhotoSearch({
    required ItemPhoto queryPhoto,
    required List<ItemReport> candidates,
    required int generation,
  }) async {
    if (!mounted || generation != _photoAiSearchGeneration) return;
    setState(() {
      _photoAiSearchStatus = _PhotoAiSearchStatus.running;
      _photoAiSearchTotal = 0;
      _photoAiSkippedNoPhoto = 0;
    });

    try {
      var photoCandidates = candidates
          .where((candidate) => candidate.photos.isNotEmpty)
          .toList();
      var skippedNoPhoto = candidates.length - photoCandidates.length;
      var usedSupabaseIndex = false;
      var resultGroups = <String, String>{};

      if (SupabaseImageSearchService.instance.isConfigured) {
        final queryBytes = queryPhoto.bytes;
        if (queryBytes == null || queryBytes.isEmpty) {
          throw const FormatException('Search photo has no image bytes.');
        }
        final searchPoint = _customSearchPoint;
        if (searchPoint == null) {
          throw const FormatException('Choose a search area on the map first.');
        }
        final routeDay = _customRouteSearchDay();
        final routeStops = routeDay == null
            ? const <VisitedRouteStop>[]
            : widget.store.stopsForDay(routeDay);
        final cloudResults = await SupabaseImageSearchService.instance
            .searchPhoto(
              photoBytes: queryBytes,
              lat: searchPoint.latitude,
              lng: searchPoint.longitude,
              areaRadiusMeters: _customAreaRadiusMeters,
              routeStops: routeStops,
              reportType: _customScope.name,
              queryProfile: _photoAiQueryProfile,
            );
        final cloudCandidates = [
          ...cloudResults.nearby,
          ...cloudResults.outsideAreaSuggestions,
        ];
        photoCandidates = cloudCandidates
            .where((candidate) => candidate.report.photos.isNotEmpty)
            .map((candidate) => candidate.report)
            .toList();
        skippedNoPhoto = cloudCandidates.length - photoCandidates.length;
        resultGroups = {
          for (final candidate in cloudCandidates)
            candidate.report.id: candidate.resultGroup,
        };
        usedSupabaseIndex = true;
        if (!mounted || generation != _photoAiSearchGeneration) return;
        setState(() {
          _photoAiRemoteReports = photoCandidates;
          _photoAiResultGroups = resultGroups;
          _photoAiQueryProfile = cloudResults.queryProfile;
          _photoAiUsedSupabaseIndex = true;
          _photoAiSearchTotal = cloudResults.checkedReports;
          _photoAiSkippedNoPhoto = skippedNoPhoto;
        });
      } else {
        if (!mounted || generation != _photoAiSearchGeneration) return;
        setState(() {
          _photoAiSearchTotal = photoCandidates.length;
          _photoAiSkippedNoPhoto = skippedNoPhoto;
        });
      }

      final matches = await ZhipuVisionService.searchCandidates(
        queryPhoto: queryPhoto,
        candidates: photoCandidates,
        queryTitle: 'Uploaded item photo',
        onProgress: (completed, _) {
          if (!mounted || generation != _photoAiSearchGeneration) return;
          setState(() => _photoAiSearchChecked = completed);
        },
        shouldCancel: () => !mounted || generation != _photoAiSearchGeneration,
      );
      if (!mounted || generation != _photoAiSearchGeneration) return;
      final orderedMatches = [...matches]
        ..sort((a, b) {
          final groupA = resultGroups[a.report.id] == 'outside_area' ? 1 : 0;
          final groupB = resultGroups[b.report.id] == 'outside_area' ? 1 : 0;
          if (usedSupabaseIndex && groupA != groupB) {
            return groupA.compareTo(groupB);
          }
          return b.verdict.confidence.compareTo(a.verdict.confidence);
        });
      final matchedIds = orderedMatches
          .map((match) => match.report.id)
          .toList();
      setState(() {
        _photoAiResults = {
          for (final match in orderedMatches) match.report.id: match.verdict,
        };
        _photoAiMatchedIds = matchedIds;
        _photoAiSearchChecked = photoCandidates.length;
        _photoAiSearchStatus = _PhotoAiSearchStatus.complete;
        _photoAiSearchError = null;
        _focusedCandidateId = matchedIds.isEmpty ? null : matchedIds.first;
      });
    } catch (error) {
      if (!mounted || generation != _photoAiSearchGeneration) return;
      setState(() {
        _photoAiSearchStatus = _PhotoAiSearchStatus.failed;
        _photoAiSearchError = error.toString();
        _focusedCandidateId = null;
      });
    }
  }

  void _focusCandidate(String candidateId, {bool scrollToCard = false}) {
    setState(() {
      _focusedCandidateId = candidateId;
    });
    if (scrollToCard) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        final ctx = _comparisonAnchorKey.currentContext;
        if (ctx != null) {
          unawaited(
            Scrollable.ensureVisible(
              ctx,
              duration: const Duration(milliseconds: 280),
              curve: Curves.easeOutCubic,
              alignment: 0.05,
            ),
          );
        }
      });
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
            'Cloud AI check is unavailable offline. Using on-device visual and route matching.';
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
        _verifyError =
            'Could not complete AI photo check right now. Try again.';
      });
    }
  }

  Future<void> _openCasePickerSheet(List<ItemReport> openReports) async {
    final p = context.palette;
    final sorted = [...openReports]
      ..sort((a, b) {
        if (a.isMine != b.isMine) return a.isMine ? -1 : 1;
        return b.occurredAt.compareTo(a.occurredAt);
      });

    final picked = await showModalBottomSheet<String>(
      context: context,
      backgroundColor: p.surface,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (context) => DraggableScrollableSheet(
        expand: false,
        initialChildSize: 0.62,
        minChildSize: 0.4,
        maxChildSize: 0.88,
        builder: (context, scrollCtrl) => SafeArea(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(20, 12, 20, 16),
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
                const SizedBox(height: 16),
                Text(
                  'Switch item to match',
                  style: ReFindTypography.display(context, size: 19),
                ),
                const SizedBox(height: 4),
                Text(
                  'Pick any open report to compare against other listings.',
                  style: ReFindTypography.body(
                    context,
                    size: 13,
                    color: p.muted,
                  ),
                ),
                const SizedBox(height: 14),
                Expanded(
                  child: ListView.separated(
                    controller: scrollCtrl,
                    itemCount: sorted.length,
                    separatorBuilder: (_, _) =>
                        Divider(height: 1, color: p.border),
                    itemBuilder: (context, idx) {
                      final r = sorted[idx];
                      final active = r.id == _selectedReportId;
                      return InkWell(
                        onTap: () => Navigator.of(context).pop(r.id),
                        child: Padding(
                          padding: const EdgeInsets.symmetric(vertical: 12),
                          child: Row(
                            children: [
                              SizedBox(
                                width: 46,
                                child: ItemMedia(
                                  photo: r.photos.isNotEmpty
                                      ? r.photos.first
                                      : null,
                                  category: r.category,
                                  colorValue: r.colorValue,
                                  colorName: r.colorName,
                                  aspectRatio: 1,
                                  borderRadius: BorderRadius.circular(10),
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
                                    const SizedBox(height: 2),
                                    Text(
                                      '${r.isMine ? 'Yours · ' : ''}${r.type == ReportType.lost ? 'Lost' : 'Found'} · ${formatReportPlaceLabel(r, short: true)}',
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
                                  Icons.check_circle_rounded,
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
      ),
    );

    if (picked != null && mounted) {
      setState(() {
        _clearPhotoAiSearch();
        _customPhotoBytes = null;
        _customSignature = null;
        _selectedReportId = picked;
        _focusedCandidateId = null;
        _showSignalBreakdown = false;
      });
      unawaited(_ensureReportSignatures());
    }
  }

  Future<void> _openPhotoRefineSheet(List<DateTime> visitedDays) async {
    final p = context.palette;
    var tempScope = _customScope;
    var tempCategory = _customCategory;
    var tempColor = _customColorName;
    var tempRouteKey = _customRouteDayKey;
    var tempSearchPoint = _customSearchPoint;
    var tempSearchAreaLabel = _customSearchAreaLabel;
    var tempRadius = _customAreaRadiusMeters;
    final mapController = AMapController();
    final contextualCenter = _contextualSearchMapCenter();

    final applied = await showModalBottomSheet<bool>(
      context: context,
      backgroundColor: p.surface,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (context) => StatefulBuilder(
        builder: (context, setSheetState) {
          void selectSearchPoint(LatLng point, {String? label}) {
            setSheetState(() {
              tempSearchPoint = point;
              tempSearchAreaLabel =
                  label ??
                  '${point.latitude.toStringAsFixed(4)}, ${point.longitude.toStringAsFixed(4)}';
            });
            if (label == null) {
              unawaited(
                mapController.reverseGeocode(point).then((resolvedLabel) {
                  if (tempSearchPoint == point) {
                    setSheetState(() => tempSearchAreaLabel = resolvedLabel);
                  }
                }),
              );
            }
          }

          return DraggableScrollableSheet(
            expand: false,
            initialChildSize: 0.72,
            minChildSize: 0.5,
            maxChildSize: 0.92,
            builder: (context, scrollCtrl) => SafeArea(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(20, 12, 20, 16),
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
                    const SizedBox(height: 16),
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            'Refine photo search',
                            style: ReFindTypography.display(context, size: 19),
                          ),
                        ),
                        TextButton(
                          onPressed: () {
                            setSheetState(() {
                              tempScope = _CustomSearchScope.all;
                              tempCategory = null;
                              tempColor =
                                  _customSignature?.detectedColorName ?? 'Navy';
                              tempRouteKey = '__today__';
                            });
                          },
                          child: const Text('Reset'),
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    Expanded(
                      child: ListView(
                        controller: scrollCtrl,
                        children: [
                          Text(
                            'Search area',
                            style: ReFindTypography.body(
                              context,
                              size: 13,
                              weight: FontWeight.w600,
                              color: p.muted,
                            ),
                          ),
                          const SizedBox(height: 4),
                          Text(
                            tempSearchAreaLabel ??
                                'Search a place, tap the map, or use GPS to choose where the item was lost or found.',
                            style: ReFindTypography.body(
                              context,
                              size: 12.5,
                              color: p.muted,
                            ),
                          ),
                          const SizedBox(height: 8),
                          SizedBox(
                            height: 240,
                            child: ClipRRect(
                              borderRadius: BorderRadius.circular(14),
                              child: AMapCanvas(
                                controller: mapController,
                                initialCenter:
                                    tempSearchPoint ??
                                    contextualCenter ??
                                    const LatLng(
                                      kCampusCenterLat,
                                      kCampusCenterLng,
                                    ),
                                initialZoom: tempSearchPoint != null
                                    ? 15.5
                                    : (contextualCenter != null ? 12 : 12.5),
                                enableSearch: true,
                                searchHint:
                                    'Search any city, address, or landmark…',
                                onTap: (point) => selectSearchPoint(point),
                                onCurrentLocation: (point) => selectSearchPoint(
                                  point,
                                  label: 'My location',
                                ),
                                onPlaceSelected: (place) => selectSearchPoint(
                                  place.point,
                                  label: place.name,
                                ),
                                pins: tempSearchPoint == null
                                    ? const []
                                    : [
                                        AMapPin(
                                          id: 'photo-search-area',
                                          point: tempSearchPoint!,
                                          color: p.brand,
                                          label:
                                              tempSearchAreaLabel ??
                                              'Search area',
                                          glyph: 'A',
                                          selected: true,
                                        ),
                                      ],
                              ),
                            ),
                          ),
                          const SizedBox(height: 12),
                          Text(
                            'Nearby search radius · ${tempRadius >= 1000 ? '${(tempRadius / 1000).toStringAsFixed(1)} km' : '${tempRadius} m'}',
                            style: ReFindTypography.body(
                              context,
                              size: 13,
                              weight: FontWeight.w600,
                              color: p.muted,
                            ),
                          ),
                          Slider(
                            min: 100,
                            max: 10000,
                            divisions: 99,
                            value: tempRadius.toDouble(),
                            label: tempRadius >= 1000
                                ? '${(tempRadius / 1000).toStringAsFixed(1)} km'
                                : '${tempRadius} m',
                            onChanged: (value) =>
                                setSheetState(() => tempRadius = value.round()),
                          ),
                          const SizedBox(height: 12),
                          Text(
                            'Look through',
                            style: ReFindTypography.body(
                              context,
                              size: 13,
                              weight: FontWeight.w600,
                              color: p.muted,
                            ),
                          ),
                          const SizedBox(height: 8),
                          Container(
                            padding: const EdgeInsets.all(4),
                            decoration: BoxDecoration(
                              color: p.subtle,
                              borderRadius: BorderRadius.circular(12),
                            ),
                            child: Row(
                              children: _CustomSearchScope.values.map((s) {
                                final active = s == tempScope;
                                return Expanded(
                                  child: _SegmentItem(
                                    label: s.label,
                                    active: active,
                                    onTap: () =>
                                        setSheetState(() => tempScope = s),
                                  ),
                                );
                              }).toList(),
                            ),
                          ),
                          const SizedBox(height: 18),
                          Text(
                            'Category',
                            style: ReFindTypography.body(
                              context,
                              size: 13,
                              weight: FontWeight.w600,
                              color: p.muted,
                            ),
                          ),
                          const SizedBox(height: 8),
                          Wrap(
                            spacing: 8,
                            runSpacing: 8,
                            children: [
                              _SelectableTile(
                                label: 'Any category',
                                active: tempCategory == null,
                                onTap: () =>
                                    setSheetState(() => tempCategory = null),
                              ),
                              ...ItemCategory.values.map(
                                (c) => _SelectableTile(
                                  label: c.label,
                                  active: tempCategory == c,
                                  onTap: () =>
                                      setSheetState(() => tempCategory = c),
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 18),
                          Text(
                            'Primary color',
                            style: ReFindTypography.body(
                              context,
                              size: 13,
                              weight: FontWeight.w600,
                              color: p.muted,
                            ),
                          ),
                          const SizedBox(height: 8),
                          Wrap(
                            spacing: 8,
                            runSpacing: 8,
                            children: kItemColors.map((c) {
                              final active = c.name == tempColor;
                              return _SelectableTile(
                                label: c.name,
                                leadingColor: c.color,
                                active: active,
                                onTap: () =>
                                    setSheetState(() => tempColor = c.name),
                              );
                            }).toList(),
                          ),
                          const SizedBox(height: 18),
                          Text(
                            'Visited route',
                            style: ReFindTypography.body(
                              context,
                              size: 13,
                              weight: FontWeight.w600,
                              color: p.muted,
                            ),
                          ),
                          const SizedBox(height: 8),
                          Wrap(
                            spacing: 8,
                            runSpacing: 8,
                            children: [
                              ...visitedDays.map((d) {
                                final key = formatDayKey(d);
                                final isToday =
                                    visitedDays.isNotEmpty &&
                                    d == visitedDays.first;
                                final active =
                                    tempRouteKey == key ||
                                    (tempRouteKey == '__today__' && isToday);
                                return _SelectableTile(
                                  label:
                                      '${formatDayLabel(d)} (${widget.store.stopsForDay(d).length} stops)',
                                  active: active,
                                  onTap: () =>
                                      setSheetState(() => tempRouteKey = key),
                                );
                              }),
                              _SelectableTile(
                                label: 'Ignore route',
                                active: tempRouteKey == '__none__',
                                onTap: () => setSheetState(
                                  () => tempRouteKey = '__none__',
                                ),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 12),
                    SizedBox(
                      width: double.infinity,
                      height: 48,
                      child: FilledButton(
                        onPressed: tempSearchPoint == null
                            ? null
                            : () => Navigator.of(context).pop(true),
                        style: FilledButton.styleFrom(
                          backgroundColor: p.primaryButtonBg,
                          foregroundColor: p.primaryButtonFg,
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(13),
                          ),
                        ),
                        child: Text(
                          'Apply filters',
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
              ),
            ),
          );
        },
      ),
    );
    mapController.dispose();

    if (applied == true && mounted) {
      setState(() {
        _customScope = tempScope;
        _customCategory = tempCategory;
        _customColorName = tempColor;
        _customRouteDayKey = tempRouteKey;
        _customSearchPoint = tempSearchPoint;
        _customSearchAreaLabel = tempSearchAreaLabel;
        _customAreaRadiusMeters = tempRadius;
        _focusedCandidateId = null;
      });
      final photoBytes = _customPhotoBytes;
      if (photoBytes != null) {
        setState(() => _clearPhotoAiSearch(clearQueryProfile: false));
        final searchGeneration = ++_photoAiSearchGeneration;
        unawaited(
          _runAiPhotoSearch(
            queryPhoto: ItemPhoto.memory(photoBytes),
            candidates: _openReportsForPhotoSearch(),
            generation: searchGeneration,
          ),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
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

    if (!isComparing) {
      return _buildMatchHub(
        context,
        openReports: openReports,
        autoAlerts: autoAlerts,
      );
    }

    return _buildComparisonStudio(
      context,
      openReports: openReports,
      activeReport: activeReport,
      isCustom: isCustom,
    );
  }

  // =========================================================================
  // STATE 1: MATCH HUB — Photo Studio + Auto-Matched Pairs + Pick to Match
  // =========================================================================
  Widget _buildMatchHub(
    BuildContext context, {
    required List<ItemReport> openReports,
    required List<AutoMatchAlert> autoAlerts,
  }) {
    final p = context.palette;
    final searchQuery = _hubSearchCtrl.text.trim().toLowerCase();

    final sortedReports = [...openReports]
      ..sort((a, b) {
        if (a.isMine != b.isMine) return a.isMine ? -1 : 1;
        return b.occurredAt.compareTo(a.occurredAt);
      });

    final filteredReports = sortedReports.where((r) {
      switch (_hubFilter) {
        case _HubFilter.all:
          break;
        case _HubFilter.mine:
          if (!r.isMine) return false;
        case _HubFilter.lost:
          if (r.type != ReportType.lost) return false;
        case _HubFilter.found:
          if (r.type != ReportType.found) return false;
      }
      if (searchQuery.isEmpty) return true;
      final hay =
          '${r.title} ${r.brand} ${r.colorName} ${r.category.label} ${formatReportPlaceLabel(r)} ${r.caseCode}'
              .toLowerCase();
      return hay.contains(searchQuery);
    }).toList();

    final validAlerts = autoAlerts.where((alert) {
      return widget.store.findById(alert.lostReportId) != null &&
          widget.store.findById(alert.foundReportId) != null;
    }).toList();

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text('Visual Match', style: ReFindTypography.pageTitle(context)),
        const SizedBox(height: 4),
        Text(
          'Uploading sends your photo and open report photos to BigModel. Local rankings are used only if AI search fails.',
          style: ReFindTypography.body(context, size: 14, color: p.muted),
        ),
        const SizedBox(height: 16),

        // 1. Clean Hero Photo Search Card
        Container(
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
              Row(
                children: [
                  Container(
                    width: 44,
                    height: 44,
                    decoration: BoxDecoration(
                      color: p.brand.withValues(alpha: 0.10),
                      borderRadius: BorderRadius.circular(13),
                    ),
                    child: Icon(
                      Icons.center_focus_strong_rounded,
                      size: 22,
                      color: p.brand,
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Search with a photo',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: ReFindTypography.display(
                            context,
                            size: 16.5,
                            weight: FontWeight.w600,
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          'BigModel checks open report photos first',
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
              const SizedBox(height: 14),
              Row(
                children: [
                  Expanded(
                    flex: 6,
                    child: SizedBox(
                      height: 46,
                      child: FilledButton(
                        onPressed: () => _pickPhoto(ImageSource.gallery),
                        style: FilledButton.styleFrom(
                          backgroundColor: p.primaryButtonBg,
                          foregroundColor: p.primaryButtonFg,
                          padding: const EdgeInsets.symmetric(horizontal: 12),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(13),
                          ),
                        ),
                        child: Row(
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: [
                            const Icon(Icons.photo_library_outlined, size: 18),
                            const SizedBox(width: 7),
                            Flexible(
                              child: Text(
                                'Upload photo',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: ReFindTypography.body(
                                  context,
                                  size: 13.5,
                                  weight: FontWeight.w600,
                                  color: p.primaryButtonFg,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    flex: 5,
                    child: SizedBox(
                      height: 46,
                      child: OutlinedButton(
                        onPressed: () => _pickPhoto(ImageSource.camera),
                        style: OutlinedButton.styleFrom(
                          foregroundColor: p.ink,
                          side: BorderSide(color: p.borderStrong),
                          padding: const EdgeInsets.symmetric(horizontal: 10),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(13),
                          ),
                        ),
                        child: Row(
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: [
                            Icon(
                              Icons.photo_camera_outlined,
                              size: 18,
                              color: p.ink,
                            ),
                            const SizedBox(width: 6),
                            Flexible(
                              child: Text(
                                'Camera',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: ReFindTypography.body(
                                  context,
                                  size: 13.5,
                                  weight: FontWeight.w600,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),

        // 2. Suggested Auto-Matched Pairs (when available)
        if (validAlerts.isNotEmpty) ...[
          const SizedBox(height: 22),
          Row(
            children: [
              Expanded(
                child: Text(
                  'Suggested matches',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: ReFindTypography.display(context, size: 17.5),
                ),
              ),
              Text(
                '${validAlerts.length} ready',
                style: ReFindTypography.body(
                  context,
                  size: 12.5,
                  weight: FontWeight.w600,
                  color: p.found,
                ),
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
              children: List.generate(validAlerts.take(3).length, (i) {
                final alert = validAlerts[i];
                final lost = widget.store.findById(alert.lostReportId)!;
                final found = widget.store.findById(alert.foundReportId)!;
                return InkWell(
                  onTap: () {
                    widget.store.jumpToMatchPair(lost.id, found.id);
                    _startReportMatch(lost, focusCandidateId: found.id);
                  },
                  child: Container(
                    padding: const EdgeInsets.fromLTRB(14, 12, 8, 12),
                    decoration: BoxDecoration(
                      color: alert.isRead
                          ? Colors.transparent
                          : p.found.withValues(alpha: 0.05),
                      border: i > 0
                          ? Border(top: BorderSide(color: p.border))
                          : null,
                    ),
                    child: Row(
                      children: [
                        // Paired thumbnail stack
                        SizedBox(
                          width: 68,
                          height: 44,
                          child: Stack(
                            clipBehavior: Clip.none,
                            children: [
                              Positioned(
                                left: 0,
                                top: 2,
                                width: 40,
                                height: 40,
                                child: ItemMedia(
                                  photo: lost.photos.isNotEmpty
                                      ? lost.photos.first
                                      : null,
                                  category: lost.category,
                                  colorValue: lost.colorValue,
                                  colorName: lost.colorName,
                                  aspectRatio: 1,
                                  borderRadius: BorderRadius.circular(10),
                                ),
                              ),
                              Positioned(
                                left: 26,
                                top: 2,
                                width: 40,
                                height: 40,
                                child: Container(
                                  decoration: BoxDecoration(
                                    borderRadius: BorderRadius.circular(11),
                                    border: Border.all(
                                      color: p.surface,
                                      width: 2,
                                    ),
                                  ),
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
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                '${alert.score}% match · ${found.title}',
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
                                'For "${lost.title}" · ${alert.reason}',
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
                        IconButton(
                          onPressed: () => widget.store.dismissAlert(alert.id),
                          constraints: const BoxConstraints(
                            minWidth: 44,
                            minHeight: 44,
                          ),
                          icon: Icon(
                            Icons.close_rounded,
                            size: 18,
                            color: p.muted,
                          ),
                        ),
                      ],
                    ),
                  ),
                );
              }),
            ),
          ),
        ],

        // 3. Pick Any Report to Compare (1-tap starts matching)
        const SizedBox(height: 22),
        Row(
          children: [
            Expanded(
              child: Text(
                'Compare a report',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: ReFindTypography.display(context, size: 17.5),
              ),
            ),
            Text(
              'Tap to match',
              style: ReFindTypography.body(context, size: 12, color: p.muted),
            ),
          ],
        ),
        const SizedBox(height: 10),

        // Clean Filter Tabs + Search
        Container(
          width: double.infinity,
          decoration: BoxDecoration(
            border: Border(bottom: BorderSide(color: p.border)),
          ),
          child: SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(
              children: _HubFilter.values.map((f) {
                final active = f == _hubFilter;
                return Padding(
                  padding: const EdgeInsets.only(right: 18),
                  child: _FilterChipTab(
                    label: f.label,
                    active: active,
                    onTap: () => setState(() => _hubFilter = f),
                  ),
                );
              }).toList(),
            ),
          ),
        ),
        const SizedBox(height: 12),
        TextField(
          controller: _hubSearchCtrl,
          onChanged: (_) => setState(() {}),
          decoration: InputDecoration(
            hintText: 'Filter by item name, color, or location...',
            prefixIcon: Icon(Icons.search_rounded, size: 20, color: p.muted),
            suffixIcon: _hubSearchCtrl.text.isNotEmpty
                ? IconButton(
                    onPressed: () => setState(() => _hubSearchCtrl.clear()),
                    icon: Icon(Icons.close_rounded, size: 18, color: p.muted),
                  )
                : null,
          ),
        ),
        const SizedBox(height: 12),

        if (filteredReports.isEmpty)
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(22),
            decoration: BoxDecoration(
              color: p.surface,
              borderRadius: BorderRadius.circular(18),
              border: Border.all(color: p.border),
            ),
            child: Text(
              'No open reports match that filter. Try clearing the search or upload a photo above.',
              style: ReFindTypography.body(context, size: 13.5, color: p.muted),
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
              children: List.generate(filteredReports.length, (i) {
                final item = filteredReports[i];
                final isFound = item.type == ReportType.found;

                return InkWell(
                  onTap: () => _startReportMatch(item),
                  child: Container(
                    padding: const EdgeInsets.fromLTRB(13, 12, 8, 12),
                    decoration: BoxDecoration(
                      border: i > 0
                          ? Border(top: BorderSide(color: p.border))
                          : null,
                    ),
                    child: Row(
                      children: [
                        SizedBox(
                          width: 52,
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
                                '${item.isMine ? 'Yours · ' : ''}${isFound ? 'Found' : 'Lost'} · ${formatRelativeTime(item.occurredAt)}',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: ReFindTypography.body(
                                  context,
                                  size: 11.5,
                                  weight: FontWeight.w700,
                                  color: item.isMine
                                      ? p.brand
                                      : (isFound ? p.found : p.lost),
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
                                '${formatReportPlaceLabel(item, short: true)} · ${item.colorName} ${item.category.label}',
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
                        IconButton(
                          tooltip: 'Item details',
                          onPressed: () => widget.onOpenDetail(item),
                          constraints: const BoxConstraints(
                            minWidth: 40,
                            minHeight: 44,
                          ),
                          icon: Icon(
                            Icons.info_outline_rounded,
                            size: 19,
                            color: p.muted,
                          ),
                        ),
                        Icon(
                          Icons.chevron_right_rounded,
                          size: 20,
                          color: p.brand,
                        ),
                      ],
                    ),
                  ),
                );
              }),
            ),
          ),
      ],
    );
  }

  // =========================================================================
  // STATE 2: ACTIVE MATCH STUDIO — Clean Source Strip + Hero Comparison + List
  // =========================================================================
  Widget _buildComparisonStudio(
    BuildContext context, {
    required List<ItemReport> openReports,
    required ItemReport? activeReport,
    required bool isCustom,
  }) {
    final p = context.palette;
    final customPoint = _customSearchPoint;
    final zone = isCustom
        ? (customPoint == null
              ? kCampusZones.first
              : nearestCampusZone(customPoint.latitude, customPoint.longitude))
        : (activeReport != null
              ? getCampusZone(activeReport.buildingId)
              : kCampusZones.first);
    final queryPlaceLabel = isCustom
        ? (_customSearchAreaLabel ?? 'Selected area')
        : (activeReport == null
              ? 'Selected area'
              : formatReportPlaceLabel(activeReport, short: true));

    final ReportType effectiveQueryType = isCustom
        ? (_customScope == _CustomSearchScope.lost
              ? ReportType.found
              : ReportType.lost)
        : (activeReport?.type ?? ReportType.lost);

    final visitedDays = widget.store.visitedDays;
    DateTime? selectedCustomDay;
    if (_customRouteDayKey == '__today__') {
      selectedCustomDay = visitedDays.isNotEmpty
          ? visitedDays.first
          : DateTime.now();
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
        ? (customPoint == null
              ? null
              : MatchQuerySpec(
                  queryType: effectiveQueryType,
                  title: _customCategory != null
                      ? '$_customColorName ${_customCategory!.label} photo'
                      : '$_customColorName item photo',
                  category: _customCategory,
                  colorName: _customColorName,
                  buildingId: zone.id,
                  x: zone.x,
                  y: zone.y,
                  lat: customPoint.latitude,
                  lng: customPoint.longitude,
                  occurredAt:
                      selectedCustomDay ??
                      DateTime.now().subtract(const Duration(hours: 2)),
                  visitedRoute: activeVisitedRoute,
                  queryPhoto: ItemPhoto.memory(_customPhotoBytes),
                ))
        : (activeReport != null
              ? MatchQuerySpec.fromReport(
                  activeReport,
                  visitedRoute: activeVisitedRoute,
                )
              : null);

    final VisualSignature? querySignature = isCustom
        ? _customSignature
        : (activeReport != null ? _reportSignatures[activeReport.id] : null);

    final aiSearchRunning =
        isCustom && _photoAiSearchStatus == _PhotoAiSearchStatus.running;
    final aiSearchAwaitingArea =
        isCustom && _photoAiSearchStatus == _PhotoAiSearchStatus.awaitingArea;
    final aiSearchComplete =
        isCustom && _photoAiSearchStatus == _PhotoAiSearchStatus.complete;
    final aiSearchFailed =
        isCustom && _photoAiSearchStatus == _PhotoAiSearchStatus.failed;
    final shouldShowLocalRanking =
        !isCustom ||
        aiSearchFailed ||
        (!SupabaseImageSearchService.instance.isConfigured &&
            _photoAiSearchStatus == _PhotoAiSearchStatus.idle);
    var candidates = <MatchCandidate>[];
    if (querySpec != null && shouldShowLocalRanking) {
      candidates = MatchEngine.rankCandidates(
        query: querySpec,
        allReports: widget.store.reports,
        combinedMode: _combinedMode,
        searchAllTypes: isCustom && _customScope == _CustomSearchScope.all,
        querySignature: querySignature,
        candidateSignatures: _reportSignatures,
      );
    } else if (querySpec != null && aiSearchComplete) {
      final allPhotoReports = <String, ItemReport>{
        for (final report in openReports) report.id: report,
        for (final report in _photoAiRemoteReports) report.id: report,
      }.values;
      final aiMatchedReports = allPhotoReports.where((report) {
        if (report.status != ReportStatus.open || report.flagged) return false;
        if (_photoAiResults[report.id]?.isSameItem != true) return false;
        return switch (_customScope) {
          _CustomSearchScope.all => true,
          _CustomSearchScope.found => report.type == ReportType.found,
          _CustomSearchScope.lost => report.type == ReportType.lost,
        };
      }).toList();
      final rankedAiMatches = MatchEngine.rankCandidates(
        query: querySpec,
        allReports: aiMatchedReports,
        combinedMode: _combinedMode,
        searchAllTypes: true,
        querySignature: querySignature,
        candidateSignatures: _reportSignatures,
      );
      final candidatesById = {
        for (final candidate in rankedAiMatches) candidate.report.id: candidate,
      };
      candidates = _photoAiMatchedIds
          .map((id) => candidatesById[id])
          .whereType<MatchCandidate>()
          .toList();
    }

    MatchCandidate? focused;
    var focusedRank = 1;
    if (candidates.isNotEmpty) {
      final idx = candidates.indexWhere(
        (c) => c.report.id == _focusedCandidateId,
      );
      if (idx >= 0) {
        focused = candidates[idx];
        focusedRank = idx + 1;
      } else {
        focused = candidates.first;
        focusedRank = 1;
      }
    }

    final activeFilterCount = isCustom
        ? (_customScope != _CustomSearchScope.all ? 1 : 0) +
              (_customCategory != null ? 1 : 0) +
              (_customRouteDayKey == '__none__' ? 1 : 0) +
              (_customSearchPoint != null ? 1 : 0)
        : 0;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        // Header with Back / Reset button
        Row(
          children: [
            InkWell(
              onTap: _exitComparison,
              borderRadius: BorderRadius.circular(12),
              child: Container(
                height: 40,
                padding: const EdgeInsets.symmetric(horizontal: 10),
                decoration: BoxDecoration(
                  color: p.subtle,
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(Icons.arrow_back_rounded, size: 18, color: p.ink),
                    const SizedBox(width: 4),
                    Text(
                      'All',
                      style: ReFindTypography.body(
                        context,
                        size: 13,
                        weight: FontWeight.w600,
                      ),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Text(
                'Visual Match',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: ReFindTypography.display(
                  context,
                  size: MediaQuery.sizeOf(context).width < 300 ? 17 : 20,
                  weight: FontWeight.w700,
                ),
              ),
            ),
            if (MediaQuery.sizeOf(context).width < 320)
              IconButton(
                tooltip: 'New photo',
                onPressed: () => _pickPhoto(ImageSource.gallery),
                constraints: const BoxConstraints(minWidth: 40, minHeight: 40),
                icon: Icon(
                  Icons.add_photo_alternate_outlined,
                  size: 20,
                  color: p.brand,
                ),
              )
            else
              TextButton.icon(
                onPressed: () => _pickPhoto(ImageSource.gallery),
                icon: const Icon(Icons.add_photo_alternate_outlined, size: 17),
                label: const Text('New photo'),
                style: TextButton.styleFrom(
                  minimumSize: const Size(44, 40),
                  padding: const EdgeInsets.symmetric(horizontal: 10),
                ),
              ),
          ],
        ),
        const SizedBox(height: 12),

        // Compact Active Query Strip (No nested boxes!)
        Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            color: p.surface,
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: p.border),
          ),
          child: Row(
            children: [
              SizedBox(
                width: 48,
                child: ItemMedia(
                  photo: querySpec?.queryPhoto,
                  category: querySpec?.category ?? ItemCategory.accessories,
                  colorValue: findNamedColor(
                    querySpec?.colorName ?? 'Navy',
                  ).color,
                  colorName: querySpec?.colorName ?? 'Navy',
                  aspectRatio: 1,
                  borderRadius: BorderRadius.circular(10),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      isCustom
                          ? 'Photo search · $_customColorName'
                          : (activeReport?.title ?? ''),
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
                      isCustom
                          ? '${_customScope.label} · ${_customCategory?.label ?? 'Any category'} · ${_customSearchAreaLabel ?? 'Choose area'}'
                          : '${activeReport!.type == ReportType.lost ? 'Lost' : 'Found'} · ${formatReportPlaceLabel(activeReport, short: true)} · ${activeVisitedRoute.isNotEmpty ? '${activeVisitedRoute.length} route stops' : 'Direct area'}',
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
              if (isCustom)
                SizedBox(
                  height: 40,
                  child: OutlinedButton.icon(
                    onPressed: () => _openPhotoRefineSheet(visitedDays),
                    icon: const Icon(Icons.tune_rounded, size: 16),
                    label: Text(
                      activeFilterCount > 0
                          ? 'Filter ($activeFilterCount)'
                          : 'Filter',
                    ),
                    style: OutlinedButton.styleFrom(
                      foregroundColor: p.ink,
                      side: BorderSide(color: p.borderStrong),
                      padding: const EdgeInsets.symmetric(horizontal: 10),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(11),
                      ),
                    ),
                  ),
                )
              else
                SizedBox(
                  height: 40,
                  child: OutlinedButton(
                    onPressed: () => _openCasePickerSheet(openReports),
                    style: OutlinedButton.styleFrom(
                      foregroundColor: p.ink,
                      side: BorderSide(color: p.borderStrong),
                      padding: const EdgeInsets.symmetric(horizontal: 12),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(11),
                      ),
                    ),
                    child: const Text('Switch'),
                  ),
                ),
            ],
          ),
        ),

        // Quick Candidate Strip (only when 2+ candidates exist)
        if (candidates.length > 1) ...[
          const SizedBox(height: 12),
          SizedBox(
            height: 60,
            child: ListView.separated(
              scrollDirection: Axis.horizontal,
              itemCount: candidates.length.clamp(0, 8),
              separatorBuilder: (_, _) => const SizedBox(width: 8),
              itemBuilder: (context, idx) {
                final cand = candidates[idx];
                final selected = focused?.report.id == cand.report.id;
                final aiVerdict = aiSearchComplete
                    ? _photoAiResults[cand.report.id]
                    : null;
                final s = aiSearchComplete
                    ? (aiVerdict?.confidence ?? 0)
                    : (_combinedMode
                          ? cand.breakdown.combinedScore
                          : cand.breakdown.contextScore);
                return InkWell(
                  onTap: () => _focusCandidate(cand.report.id),
                  borderRadius: BorderRadius.circular(13),
                  child: Container(
                    width: 150,
                    padding: const EdgeInsets.all(8),
                    decoration: BoxDecoration(
                      color: selected
                          ? p.brand.withValues(alpha: 0.10)
                          : p.surface,
                      borderRadius: BorderRadius.circular(13),
                      border: Border.all(
                        color: selected ? p.brand : p.border,
                        width: selected ? 1.4 : 1,
                      ),
                    ),
                    child: Row(
                      children: [
                        SizedBox(
                          width: 40,
                          child: ItemMedia(
                            photo: cand.report.photos.isNotEmpty
                                ? cand.report.photos.first
                                : null,
                            category: cand.report.category,
                            colorValue: cand.report.colorValue,
                            colorName: cand.report.colorName,
                            aspectRatio: 1,
                            borderRadius: BorderRadius.circular(8),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Column(
                            mainAxisAlignment: MainAxisAlignment.center,
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                aiSearchComplete
                                    ? '#${idx + 1} · AI $s%'
                                    : '#${idx + 1} · $s%',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: ReFindTypography.mono(
                                  context,
                                  size: 12,
                                  weight: FontWeight.w700,
                                  color: selected ? p.brand : p.ink,
                                ),
                              ),
                              Text(
                                cand.report.title,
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
                      ],
                    ),
                  ),
                );
              },
            ),
          ),
        ],

        if (aiSearchAwaitingArea) ...[
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: p.brand.withValues(alpha: 0.06),
              borderRadius: BorderRadius.circular(13),
              border: Border.all(color: p.border),
            ),
            child: Text(
              'Choose any search area on the map to compare nearby reports and global suggestions. GPS is used only when you tap the location button.',
              style: ReFindTypography.body(context, size: 12.5, color: p.ink),
            ),
          ),
          const SizedBox(height: 12),
        ],
        if (aiSearchFailed) ...[
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: p.amber.withValues(alpha: 0.10),
              borderRadius: BorderRadius.circular(13),
              border: Border.all(color: p.amber.withValues(alpha: 0.35)),
            ),
            child: Text(
              'BigModel search failed; showing local fallback rankings instead. ${_photoAiSearchError ?? ''}',
              style: ReFindTypography.body(context, size: 12.5, color: p.ink),
            ),
          ),
          const SizedBox(height: 12),
        ],
        if (aiSearchComplete &&
            candidates.isNotEmpty &&
            _photoAiSkippedNoPhoto > 0) ...[
          Text(
            '$_photoAiSkippedNoPhoto open reports had no photo and could not be checked by AI.',
            style: ReFindTypography.body(context, size: 12, color: p.muted),
          ),
          const SizedBox(height: 10),
        ],
        if (aiSearchComplete && _photoAiUsedSupabaseIndex) ...[
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: p.brand.withValues(alpha: 0.06),
              borderRadius: BorderRadius.circular(13),
              border: Border.all(color: p.border),
            ),
            child: Text(
              '${_photoAiMatchedIds.where((id) => _photoAiResultGroups[id] == 'nearby').length} nearby/route matches · ${_photoAiMatchedIds.where((id) => _photoAiResultGroups[id] == 'outside_area').length} outside-area suggestions. The indexed shortlist is not exhaustive.',
              style: ReFindTypography.body(context, size: 12, color: p.muted),
            ),
          ),
          const SizedBox(height: 10),
        ],

        const SizedBox(height: 14),

        // Hero Side-by-Side Comparison Card
        if (focused != null && querySpec != null)
          Builder(
            key: _comparisonAnchorKey,
            builder: (context) {
              final pairKey = _pairKeyFor(querySpec, focused!.report);
              final qPhoto = querySpec.queryPhoto;
              final cPhoto = focused.report.photos.isNotEmpty
                  ? focused.report.photos.first
                  : null;
              final cachedVerdict = aiSearchComplete
                  ? _photoAiResults[focused.report.id]
                  : (aiSearchFailed
                        ? null
                        : (_aiVerdicts[pairKey] ??
                              ZhipuVisionService.getCached(qPhoto, cPhoto)));
              return _ComparisonCard(
                querySpec: querySpec,
                queryPlaceLabel: queryPlaceLabel,
                candidate: focused,
                candidateRank: focusedRank,
                combinedMode: _combinedMode,
                isAiFirstResult: aiSearchComplete,
                showSignalBreakdown: _showSignalBreakdown,
                aiConfigured: ZhipuVisionService.isConfigured,
                onToggleSignalBreakdown: () => setState(
                  () => _showSignalBreakdown = !_showSignalBreakdown,
                ),
                aiVerdict: cachedVerdict,
                isVerifyingAi: _verifyingPairKey == pairKey,
                aiVerifyError: _verifyErrorPairKey == pairKey
                    ? _verifyError
                    : null,
                isPublicCloudListing: _photoAiRemoteReports.any(
                  (report) => report.id == focused!.report.id,
                ),
                onDeepVerify:
                    (qPhoto != null &&
                        cPhoto != null &&
                        ZhipuVisionService.isConfigured)
                    ? () => _runDeepVerify(querySpec, focused!.report)
                    : null,
                onOpenReport: () => widget.onOpenDetail(focused!.report),
              );
            },
          )
        else
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(22),
            decoration: BoxDecoration(
              color: p.surface,
              borderRadius: BorderRadius.circular(18),
              border: Border.all(color: p.border),
            ),
            child: Text(
              aiSearchAwaitingArea
                  ? 'Select an area on the map to start the AI search.'
                  : aiSearchRunning
                  ? _photoAiUsedSupabaseIndex
                        ? 'BigModel is checking the indexed shortlist ($_photoAiSearchChecked of $_photoAiSearchTotal reports)…'
                        : 'BigModel is checking $_photoAiSearchTotal open reports with photos. Checked $_photoAiSearchChecked of $_photoAiSearchTotal…'
                  : aiSearchComplete
                  ? _photoAiSearchTotal == 0
                        ? _photoAiUsedSupabaseIndex
                              ? 'No indexed report candidates were retrieved for the selected area or global suggestions. Existing local reports are not included until indexed.'
                              : 'Nothing found. There were no open report photos available for AI comparison.${_photoAiSkippedNoPhoto > 0 ? ' ${_photoAiSkippedNoPhoto} open reports had no photo and could not be checked.' : ''}'
                        : _photoAiMatchedIds.isNotEmpty
                        ? 'AI found matches, but none are included in the current report-type filter. Try “All open”.'
                        : _photoAiUsedSupabaseIndex
                        ? 'No confirmed match among the $_photoAiSearchTotal indexed shortlist reports checked. This search is not exhaustive; some reports may not be indexed or may not rank in the shortlist.'
                        : 'Nothing found. BigModel checked $_photoAiSearchTotal open reports with photos and found no match.${_photoAiSkippedNoPhoto > 0 ? ' ${_photoAiSkippedNoPhoto} open reports had no photo and could not be checked.' : ''}'
                  : 'No open reports match your current filters. Try widening the category or route.',
              style: ReFindTypography.body(context, size: 13.5, color: p.muted),
            ),
          ),

        const SizedBox(height: 22),

        // Ranked Candidate List + Contextual Scoring Mode Toggle
        if (!aiSearchRunning &&
            !aiSearchAwaitingArea &&
            !(aiSearchComplete && candidates.isEmpty)) ...[
          Row(
            children: [
              Expanded(
                child: Text(
                  aiSearchComplete
                      ? 'AI matches'
                      : aiSearchFailed
                      ? 'Local fallback rankings'
                      : 'Top matches',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: ReFindTypography.display(context, size: 17.5),
                ),
              ),
              Text(
                '${candidates.length} ${aiSearchComplete ? 'found' : 'ranked'}',
                style: ReFindTypography.body(
                  context,
                  size: 12.5,
                  color: p.muted,
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),

          if (!aiSearchComplete)
            Container(
              padding: const EdgeInsets.all(4),
              decoration: BoxDecoration(
                color: p.subtle,
                borderRadius: BorderRadius.circular(12),
              ),
              child: Row(
                children: [
                  Expanded(
                    child: _SegmentItem(
                      label: 'Visual + Route',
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
          const SizedBox(height: 10),

          if (candidates.isEmpty)
            const SizedBox.shrink()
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
                  final resultGroup = _photoAiResultGroups[cand.report.id];
                  final previousGroup = i == 0
                      ? null
                      : _photoAiResultGroups[candidates[i - 1].report.id];
                  final showGroupHeading =
                      aiSearchComplete &&
                      _photoAiUsedSupabaseIndex &&
                      resultGroup != null &&
                      resultGroup != previousGroup;
                  final aiVerdict = aiSearchComplete
                      ? _photoAiResults[cand.report.id]
                      : null;
                  final score = aiSearchComplete
                      ? (aiVerdict?.confidence ?? 0)
                      : (_combinedMode
                            ? cand.breakdown.combinedScore
                            : cand.breakdown.contextScore);
                  final scoreColor = aiSearchComplete
                      ? p.found
                      : (score >= 80
                            ? p.found
                            : (score >= 60 ? p.brand : p.muted));

                  return Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      if (showGroupHeading)
                        Padding(
                          padding: const EdgeInsets.fromLTRB(13, 12, 13, 4),
                          child: Text(
                            resultGroup == 'outside_area'
                                ? 'SIMILAR ITEMS OUTSIDE YOUR AREA'
                                : 'NEAR YOUR LOST AREA OR VISITED ROUTE',
                            style: ReFindTypography.mono(
                              context,
                              size: 10,
                              weight: FontWeight.w700,
                              color: p.muted,
                            ),
                          ),
                        ),
                      InkWell(
                        onTap: () =>
                            _focusCandidate(cand.report.id, scrollToCard: true),
                        child: Container(
                          padding: const EdgeInsets.all(13),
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
                                width: 50,
                                child: ItemMedia(
                                  photo: cand.report.photos.isNotEmpty
                                      ? cand.report.photos.first
                                      : null,
                                  category: cand.report.category,
                                  colorValue: cand.report.colorValue,
                                  colorName: cand.report.colorName,
                                  aspectRatio: 1,
                                  borderRadius: BorderRadius.circular(10),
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
                                      aiSearchComplete
                                          ? 'BigModel · ${aiVerdict?.verdict ?? 'Possible match'}'
                                          : '${cand.breakdown.pixelMatched ? 'Visual ${cand.breakdown.visualScore}%' : 'Details'} · ${cand.breakdown.matchedAlongRoute ? '${cand.breakdown.routeDistanceMeters}m from route' : '${formatReportPlaceLabel(cand.report, short: true)} · ${cand.breakdown.distanceMeters}m'}',
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: ReFindTypography.body(
                                        context,
                                        size: 12,
                                        color:
                                            aiSearchComplete ||
                                                cand.breakdown.matchedAlongRoute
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
                                      weight: FontWeight.w700,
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
                      ),
                    ],
                  );
                }),
              ),
            ),
        ],

        const SizedBox(height: 18),

        // Understated Collapsible Benchmark Card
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
                  padding: const EdgeInsets.all(15),
                  child: Row(
                    children: [
                      Icon(Icons.bar_chart_rounded, size: 20, color: p.brand),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'Why Visual + Route works better',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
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
                        height: 170,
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
  final String queryPlaceLabel;
  final MatchCandidate candidate;
  final int candidateRank;
  final bool combinedMode;
  final bool isAiFirstResult;
  final bool showSignalBreakdown;
  final bool aiConfigured;
  final VoidCallback onToggleSignalBreakdown;
  final ZhipuMatchVerdict? aiVerdict;
  final bool isVerifyingAi;
  final String? aiVerifyError;
  final bool isPublicCloudListing;
  final VoidCallback? onDeepVerify;
  final VoidCallback onOpenReport;

  const _ComparisonCard({
    required this.querySpec,
    required this.queryPlaceLabel,
    required this.candidate,
    required this.candidateRank,
    required this.combinedMode,
    required this.isAiFirstResult,
    required this.showSignalBreakdown,
    required this.aiConfigured,
    required this.onToggleSignalBreakdown,
    required this.aiVerdict,
    required this.isVerifyingAi,
    required this.aiVerifyError,
    this.isPublicCloudListing = false,
    required this.onDeepVerify,
    required this.onOpenReport,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final bd = candidate.breakdown;
    final score = isAiFirstResult
        ? (aiVerdict?.confidence ?? 0)
        : (combinedMode ? bd.combinedScore : bd.contextScore);
    final ringColor = isAiFirstResult
        ? p.found
        : (score >= 80 ? p.found : (score >= 60 ? p.brand : p.amber));
    final verdictWord = isAiFirstResult
        ? 'BigModel · ${aiVerdict?.verdict ?? 'Possible match'}'
        : (bd.pixelMatched ? 'Visual similarity ranking' : 'Context ranking');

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
          // Side-by-Side Photo Duel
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
                            'Yours · $queryPlaceLabel',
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
              const SizedBox(width: 10),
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
                            '#$candidateRank · ${formatReportPlaceLabel(candidate.report, short: true)}',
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

          // Score Ring + Candidate Title + Concise Signal Line
          Row(
            crossAxisAlignment: CrossAxisAlignment.center,
            children: [
              MatchScoreRing(
                score: score,
                size: 68,
                trackColor: p.subtle,
                activeColor: ringColor,
                textColor: p.ink,
              ),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      verdictWord,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: ReFindTypography.body(
                        context,
                        size: 12,
                        weight: FontWeight.w700,
                        color: ringColor,
                      ),
                    ),
                    const SizedBox(height: 2),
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
                      '${bd.matchedAlongRoute ? '${bd.routeDistanceMeters}m from route' : '${bd.distanceMeters}m away'} · ${formatTimeDelta(bd.timeDeltaHours)}',
                      maxLines: 1,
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

          if (!isAiFirstResult && bd.matchedAlongRoute) ...[
            const SizedBox(height: 12),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 8),
              decoration: BoxDecoration(
                color: p.brand.withValues(alpha: 0.10),
                borderRadius: BorderRadius.circular(11),
              ),
              child: Row(
                children: [
                  Icon(Icons.route_rounded, size: 15, color: p.brand),
                  const SizedBox(width: 7),
                  Expanded(
                    child: Text(
                      'Along your visited route near ${bd.matchedRouteStopLabel ?? formatReportPlaceLabel(candidate.report, short: true)}',
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: ReFindTypography.body(
                        context,
                        size: 12,
                        weight: FontWeight.w600,
                        color: p.brand,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ],

          if (!isAiFirstResult) ...[
            const SizedBox(height: 12),
            Text(
              bd.visualReasoning,
              style: ReFindTypography.body(context, size: 13, color: p.muted),
            ),
          ],
          if (!aiConfigured && aiVerdict == null) ...[
            const SizedBox(height: 10),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(11),
              decoration: BoxDecoration(
                color: p.subtle,
                borderRadius: BorderRadius.circular(12),
              ),
              child: Text(
                'BigModel photo search is unavailable. Add ZHIPU_API_KEY to your local .env and launch with `dart run tool/run_dev.dart`. These local rankings are a fallback, not AI confidence.',
                style: ReFindTypography.body(context, size: 12, color: p.muted),
              ),
            ),
          ],

          // Progressive Disclosure: Pixel & Feature Signal Breakdown
          if (!isAiFirstResult && combinedMode && bd.pixelMatched) ...[
            const SizedBox(height: 12),
            InkWell(
              onTap: onToggleSignalBreakdown,
              borderRadius: BorderRadius.circular(12),
              child: Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 12,
                  vertical: 10,
                ),
                decoration: BoxDecoration(
                  color: p.subtle,
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Column(
                  children: [
                    Row(
                      children: [
                        Icon(
                          Icons.auto_awesome_mosaic_outlined,
                          size: 16,
                          color: p.brand,
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            'Visual breakdown · ${bd.visualScore ?? score}% image match',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: ReFindTypography.body(
                              context,
                              size: 12.5,
                              weight: FontWeight.w600,
                            ),
                          ),
                        ),
                        Icon(
                          showSignalBreakdown
                              ? Icons.keyboard_arrow_up_rounded
                              : Icons.keyboard_arrow_down_rounded,
                          size: 18,
                          color: p.muted,
                        ),
                      ],
                    ),
                    if (showSignalBreakdown) ...[
                      const SizedBox(height: 10),
                      _MetricBar(
                        label: 'Color match',
                        value: bd.colorSimScore ?? 0,
                        color: p.brand,
                      ),
                      const SizedBox(height: 6),
                      _MetricBar(
                        label: 'Shape outline',
                        value: bd.shapeSimScore ?? 0,
                        color: p.found,
                      ),
                      const SizedBox(height: 6),
                      _MetricBar(
                        label: 'Layout',
                        value: bd.spatialSimScore ?? 0,
                        color: p.reunited,
                      ),
                    ],
                  ],
                ),
              ),
            ),
          ],

          // Stage-2 Zhipu AI Vision Verification Result
          if (aiVerdict != null) ...[
            const SizedBox(height: 12),
            _AiVerdictPanel(verdict: aiVerdict!),
          ] else if (aiVerifyError != null) ...[
            const SizedBox(height: 12),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(11),
              decoration: BoxDecoration(
                color: p.subtle,
                borderRadius: BorderRadius.circular(12),
              ),
              child: Text(
                aiVerifyError!,
                style: ReFindTypography.body(context, size: 12, color: p.muted),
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
                            ? 'Comparing photos with AI...'
                            : 'Verify photo details with AI',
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

          const SizedBox(height: 12),
          SizedBox(
            width: double.infinity,
            height: 48,
            child: FilledButton(
              onPressed: onOpenReport,
              style: FilledButton.styleFrom(
                backgroundColor: p.primaryButtonBg,
                foregroundColor: p.primaryButtonFg,
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(13),
                ),
              ),
              child: Text(
                candidate.report.type == ReportType.found
                    ? 'Start claim or chat'
                    : isPublicCloudListing
                    ? 'View public listing'
                    : 'View report details',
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
                  'AI Check · ${verdict.verdict}',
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
            style: ReFindTypography.body(context, size: 12.5, color: p.ink),
          ),
          if (verdict.matchingFeatures.isNotEmpty) ...[
            const SizedBox(height: 6),
            Text(
              'Matched: ${verdict.matchingFeatures.join(' · ')}',
              style: ReFindTypography.body(context, size: 11.5, color: p.found),
            ),
          ],
          if (verdict.differences.isNotEmpty) ...[
            const SizedBox(height: 4),
            Text(
              'Differences: ${verdict.differences.join(' · ')}',
              style: ReFindTypography.body(context, size: 11.5, color: p.muted),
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
        Flexible(
          flex: 4,
          child: Align(
            alignment: Alignment.centerLeft,
            child: Text(
              label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: ReFindTypography.body(context, size: 11.5, color: p.muted),
            ),
          ),
        ),
        const SizedBox(width: 8),
        Expanded(
          flex: 5,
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

class _SelectableTile extends StatelessWidget {
  final String label;
  final Color? leadingColor;
  final bool active;
  final VoidCallback onTap;

  const _SelectableTile({
    required this.label,
    this.leadingColor,
    required this.active,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(11),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
        decoration: BoxDecoration(
          color: active ? p.brand.withValues(alpha: 0.10) : p.subtle,
          borderRadius: BorderRadius.circular(11),
          border: Border.all(color: active ? p.brand : p.border),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (leadingColor != null) ...[
              Container(
                width: 11,
                height: 11,
                decoration: BoxDecoration(
                  color: leadingColor,
                  shape: BoxShape.circle,
                  border: Border.all(color: p.borderStrong, width: 0.7),
                ),
              ),
              const SizedBox(width: 6),
            ],
            Text(
              label,
              style: ReFindTypography.body(
                context,
                size: 12.5,
                weight: active ? FontWeight.w700 : FontWeight.w500,
                color: active ? p.brand : p.ink,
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
      borderRadius: BorderRadius.circular(9),
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 160),
        height: 38,
        alignment: Alignment.center,
        decoration: BoxDecoration(
          color: active ? p.surface : Colors.transparent,
          borderRadius: BorderRadius.circular(9),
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

  void _drawText(
    Canvas canvas,
    String text,
    Offset centerTop,
    TextStyle style,
  ) {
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
