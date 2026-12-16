import 'dart:async';
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import 'package:latlong2/latlong.dart';
import '../data/campus_data.dart';
import '../models/refind_models.dart';
import '../services/amap_geo_service.dart';
import '../services/visual_feature_engine.dart';
import '../services/supabase_image_search_service.dart';
import '../state/refind_store.dart';
import '../theme/refind_theme.dart';
import 'amap_canvas.dart';

Future<ItemReport?> showReportModal(
  BuildContext context, {
  required ReFindStore store,
  required ReportType initialType,
  ItemReport? editingReport,
}) {
  return showModalBottomSheet<ItemReport>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    backgroundColor: context.palette.surface,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
    ),
    builder: (context) => _ReportBottomSheet(
      store: store,
      initialType: editingReport?.type ?? initialType,
      editingReport: editingReport,
    ),
  );
}

class _ReportBottomSheet extends StatefulWidget {
  final ReFindStore store;
  final ReportType initialType;
  final ItemReport? editingReport;

  const _ReportBottomSheet({
    required this.store,
    required this.initialType,
    this.editingReport,
  });

  @override
  State<_ReportBottomSheet> createState() => _ReportBottomSheetState();
}

class _ReportBottomSheetState extends State<_ReportBottomSheet> {
  static const int _maxPhotoBytes = 6 * 1024 * 1024; // 6 MB guard

  final ImagePicker _picker = ImagePicker();
  int _step = 0;
  bool _submitting = false;

  late ReportType _type;
  ItemCategory _category = ItemCategory.drinkware;
  NamedColor _color = kItemColors.first;
  bool _userPickedColor = false;
  String _buildingId = 'central-library';
  LatLng _pickedLatLng = const LatLng(kCampusCenterLat, kCampusCenterLng);
  bool _hasPickedLocation = false;
  final AMapController _pickerMapController = AMapController();
  AMapStyle _pickerMapStyle = AMapStyle.standard;
  String _pickedPlaceLabel = 'Choose a location';
  int _hoursAgo = 2;
  DateTime? _preservedOccurredAt;

  final List<ItemPhoto> _photos = [];
  final _titleCtrl = TextEditingController();
  final _brandCtrl = TextEditingController();
  final _descCtrl = TextEditingController();
  final _locationNoteCtrl = TextEditingController();
  final _verifyCtrl = TextEditingController();
  String? _error;

  bool get _isEditing => widget.editingReport != null;

  @override
  void initState() {
    super.initState();
    final edit = widget.editingReport;
    if (edit != null) {
      _type = edit.type;
      _category = edit.category;
      _color = findNamedColor(edit.colorName);
      _buildingId = edit.buildingId;
      _pickedLatLng = LatLng(edit.lat, edit.lng);
      _hasPickedLocation = true;
      _pickedPlaceLabel = formatReportPlaceLabel(edit);
      _preservedOccurredAt = edit.occurredAt;
      final elapsedHours = DateTime.now().difference(edit.occurredAt).inHours;
      if (elapsedHours <= 1) {
        _hoursAgo = 1;
      } else if (elapsedHours <= 3) {
        _hoursAgo = 2;
      } else if (elapsedHours <= 10) {
        _hoursAgo = 6;
      } else {
        _hoursAgo = 24;
      }
      _photos.addAll(edit.photos);
      _titleCtrl.text = edit.title;
      _brandCtrl.text = edit.brand == 'Unbranded' ? '' : edit.brand;
      _descCtrl.text = edit.description;
      _locationNoteCtrl.text = edit.locationNote;
      _verifyCtrl.text = edit.verificationQuestion;
    } else {
      _type = widget.initialType;
    }
  }

  @override
  void dispose() {
    _pickerMapController.dispose();
    _titleCtrl.dispose();
    _brandCtrl.dispose();
    _descCtrl.dispose();
    _locationNoteCtrl.dispose();
    _verifyCtrl.dispose();
    super.dispose();
  }

  void _pickPoint(LatLng pt, {String? knownLabel}) {
    final nearest = nearestCampusZone(pt.latitude, pt.longitude);
    final dist = geoDistanceMeters(
      pt.latitude,
      pt.longitude,
      nearest.lat,
      nearest.lng,
    );
    setState(() {
      _pickedLatLng = pt;
      _hasPickedLocation = true;
      _buildingId = nearest.id;
      _pickedPlaceLabel =
          knownLabel ??
          (dist <= 260
              ? nearest.name
              : '${pt.latitude.toStringAsFixed(4)}, ${pt.longitude.toStringAsFixed(4)}');
    });
    if (knownLabel == null && dist > 260) {
      unawaited(_resolvePickedAddress(pt));
    }
  }

  String get _resolvedLocationNote {
    final place = _pickedPlaceLabel.trim();
    final detail = _locationNoteCtrl.text.trim();
    if (detail.isEmpty) return place;
    if (place.isEmpty || place == 'Choose a location') return detail;
    if (detail == place || detail.startsWith('$place · ')) return detail;
    return '$place · $detail';
  }

  Future<void> _resolvePickedAddress(LatLng pt) async {
    final addr = await _pickerMapController.reverseGeocode(pt);
    if (!mounted) return;
    if (_pickedLatLng == pt) {
      setState(() => _pickedPlaceLabel = addr);
    }
  }

  void _handleSearchSelect(GeoPlaceResult place) {
    final label = place.subtitle.isEmpty
        ? place.name
        : '${place.name}, ${place.subtitle}';
    _pickPoint(place.point, knownLabel: label);
  }

  Future<void> _pickPhoto(ImageSource source) async {
    if (_photos.length >= 4) {
      setState(() => _error = 'You can attach up to 4 photos per report.');
      return;
    }
    try {
      final file = await _picker.pickImage(
        source: source,
        maxWidth: 1200,
        imageQuality: 82,
      );
      if (file == null) return;
      final bytes = await file.readAsBytes();
      if (!mounted) return;
      if (bytes.length > _maxPhotoBytes) {
        setState(
          () =>
              _error = 'Photo is too large (max 6 MB). Choose a smaller image.',
        );
        return;
      }
      final photo = ItemPhoto.memory(bytes, label: file.name);
      setState(() {
        _error = null;
        _photos.add(photo);
      });
      // Extract real pixel signature in background to cache & auto-detect color
      unawaited(
        VisualFeatureEngine.extractFromPhoto(photo).then((sig) {
          if (!mounted || sig == null) return;
          if (!_userPickedColor && !_isEditing && _photos.length == 1) {
            setState(() => _color = findNamedColor(sig.detectedColorName));
          }
        }),
      );
    } catch (_) {
      if (!mounted) return;
      setState(
        () => _error = 'Unable to read photo from device. Please try again.',
      );
    }
  }

  Future<void> _next() async {
    if (_submitting) return;
    setState(() => _error = null);

    if (_step == 0) {
      final title = _titleCtrl.text.trim();
      if (title.length < 4) {
        setState(
          () => _error = 'Please enter an item title (at least 4 characters).',
        );
        return;
      }
      if (title.length > 120) {
        setState(() => _error = 'Item title must be 120 characters or fewer.');
        return;
      }
      if (_descCtrl.text.trim().length > 600) {
        setState(() => _error = 'Description must be 600 characters or fewer.');
        return;
      }
    }

    if (_step == 1 && !_hasPickedLocation) {
      setState(
        () => _error =
            'Choose a location by searching, tapping the map, or using the location button.',
      );
      return;
    }

    if (_step < 2) {
      setState(() => _step += 1);
      return;
    }

    final verifyText = _verifyCtrl.text.trim();
    if (verifyText.isNotEmpty && verifyText.length < 8) {
      setState(
        () => _error =
            'Verification question should be at least 8 characters (or leave blank to use default).',
      );
      return;
    }

    setState(() => _submitting = true);

    final description = _descCtrl.text.trim().isEmpty
        ? '${_color.name} ${_category.label.toLowerCase()} near $_pickedPlaceLabel.'
        : _descCtrl.text.trim();
    final occurredAt =
        _preservedOccurredAt ??
        DateTime.now().subtract(Duration(hours: _hoursAgo));

    ItemReport? result;
    if (_isEditing) {
      result = widget.store.updateReport(
        reportId: widget.editingReport!.id,
        type: _type,
        title: _titleCtrl.text,
        category: _category,
        color: _color,
        brand: _brandCtrl.text,
        description: description,
        photos: List<ItemPhoto>.from(_photos),
        buildingId: _buildingId,
        locationNote: _resolvedLocationNote,
        occurredAt: occurredAt,
        verificationQuestion: verifyText,
        lat: _pickedLatLng.latitude,
        lng: _pickedLatLng.longitude,
      );
    } else {
      result = widget.store.addReport(
        type: _type,
        title: _titleCtrl.text,
        category: _category,
        color: _color,
        brand: _brandCtrl.text,
        description: description,
        photos: List<ItemPhoto>.from(_photos),
        buildingId: _buildingId,
        locationNote: _resolvedLocationNote,
        occurredAt: occurredAt,
        verificationQuestion: verifyText,
        lat: _pickedLatLng.latitude,
        lng: _pickedLatLng.longitude,
      );
    }

    if (result != null && SupabaseImageSearchService.instance.isConfigured) {
      try {
        result = await SupabaseImageSearchService.instance.indexReport(
          result,
          onPhotosUploaded: (uploaded) {
            result = uploaded;
            widget.store.persistReportPhotoPaths(uploaded.id, uploaded.photos);
          },
        );
      } catch (error) {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              behavior: SnackBarBehavior.floating,
              content: Text(
                error is ReportPhotoIndexingException
                    ? error.toString()
                    : 'Cloud report save failed: $error',
              ),
            ),
          );
        }
      }
    }

    if (mounted) {
      Navigator.of(context).pop(result);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final titles = _isEditing
        ? ['Edit item details', 'Edit location', 'Edit ownership check']
        : ['Item details', 'Location & route', 'Ownership check'];

    return ConstrainedBox(
      constraints: BoxConstraints(
        maxHeight: MediaQuery.of(context).size.height * 0.92,
      ),
      child: Padding(
        padding: EdgeInsets.only(
          bottom: MediaQuery.of(context).viewInsets.bottom,
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const SizedBox(height: 10),
            Container(
              width: 40,
              height: 4,
              decoration: BoxDecoration(
                color: p.borderStrong,
                borderRadius: BorderRadius.circular(4),
              ),
            ),

            // Top Title Row
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 12, 12, 10),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          titles[_step],
                          style: ReFindTypography.display(context, size: 20),
                        ),
                        Text(
                          'Step ${_step + 1} of 3${_isEditing ? ' · ${widget.editingReport!.caseCode}' : ''}',
                          style: ReFindTypography.body(
                            context,
                            size: 12.5,
                            color: p.muted,
                          ),
                        ),
                      ],
                    ),
                  ),
                  IconButton(
                    onPressed: () => Navigator.of(context).pop(),
                    icon: Icon(Icons.close_rounded, color: p.muted),
                  ),
                ],
              ),
            ),

            // Clean 3-Segment Step Bar
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 20),
              child: Row(
                children: List.generate(3, (i) {
                  return Expanded(
                    child: Container(
                      height: 4,
                      margin: EdgeInsets.only(right: i < 2 ? 6 : 0),
                      decoration: BoxDecoration(
                        color: i <= _step ? p.brand : p.subtle,
                        borderRadius: BorderRadius.circular(4),
                      ),
                    ),
                  );
                }),
              ),
            ),
            const SizedBox(height: 12),

            Flexible(
              child: SingleChildScrollView(
                padding: const EdgeInsets.fromLTRB(20, 4, 20, 20),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    if (_error != null) ...[
                      Container(
                        width: double.infinity,
                        padding: const EdgeInsets.all(12),
                        margin: const EdgeInsets.only(bottom: 12),
                        decoration: BoxDecoration(
                          color: p.lost.withValues(alpha: 0.1),
                          borderRadius: BorderRadius.circular(12),
                        ),
                        child: Text(
                          _error!,
                          style: ReFindTypography.body(
                            context,
                            size: 13,
                            weight: FontWeight.w500,
                            color: p.lost,
                          ),
                        ),
                      ),
                    ],
                    if (_step == 0) _buildStep1(context),
                    if (_step == 1) _buildStep2(context),
                    if (_step == 2) _buildStep3(context),
                  ],
                ),
              ),
            ),

            // Sticky Thumb-Zone Bottom Bar
            Container(
              padding: const EdgeInsets.fromLTRB(20, 12, 20, 16),
              decoration: BoxDecoration(
                color: p.surface,
                border: Border(top: BorderSide(color: p.border)),
              ),
              child: SafeArea(
                top: false,
                child: Row(
                  children: [
                    if (_step > 0) ...[
                      SizedBox(
                        height: 48,
                        child: OutlinedButton(
                          onPressed: _submitting
                              ? null
                              : () => setState(() {
                                  _error = null;
                                  _step -= 1;
                                }),
                          style: OutlinedButton.styleFrom(
                            foregroundColor: p.ink,
                            side: BorderSide(color: p.borderStrong),
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(13),
                            ),
                          ),
                          child: const Text('Back'),
                        ),
                      ),
                      const SizedBox(width: 10),
                    ],
                    Expanded(
                      child: SizedBox(
                        height: 48,
                        child: FilledButton(
                          onPressed: _submitting ? null : _next,
                          style: FilledButton.styleFrom(
                            backgroundColor: p.primaryButtonBg,
                            foregroundColor: p.primaryButtonFg,
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(13),
                            ),
                          ),
                          child: _submitting
                              ? Row(
                                  mainAxisAlignment: MainAxisAlignment.center,
                                  children: [
                                    SizedBox(
                                      width: 16,
                                      height: 16,
                                      child: CircularProgressIndicator(
                                        strokeWidth: 2,
                                        color: p.primaryButtonFg,
                                      ),
                                    ),
                                    const SizedBox(width: 9),
                                    Text(
                                      SupabaseImageSearchService
                                              .instance
                                              .isConfigured
                                          ? 'Saving and indexing photos…'
                                          : 'Saving report…',
                                      style: ReFindTypography.body(
                                        context,
                                        size: 13,
                                        weight: FontWeight.w600,
                                        color: p.primaryButtonFg,
                                      ),
                                    ),
                                  ],
                                )
                              : Text(
                                  _step < 2
                                      ? 'Continue'
                                      : (_isEditing
                                            ? 'Save changes'
                                            : 'Post report'),
                                  style: ReFindTypography.body(
                                    context,
                                    size: 14.5,
                                    weight: FontWeight.w600,
                                    color: p.primaryButtonFg,
                                  ),
                                ),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildStep1(BuildContext context) {
    final p = context.palette;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        // Lost / Found Toggle
        Row(
          children: [
            Expanded(
              child: _TypeTile(
                label: 'Lost item',
                selected: _type == ReportType.lost,
                accent: p.lost,
                onTap: () => setState(() => _type = ReportType.lost),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: _TypeTile(
                label: 'Found item',
                selected: _type == ReportType.found,
                accent: p.found,
                onTap: () => setState(() => _type = ReportType.found),
              ),
            ),
          ],
        ),
        const SizedBox(height: 16),

        // Camera + Gallery Photo Strip
        Text(
          'Photos (optional, up to 4)',
          style: ReFindTypography.body(
            context,
            size: 13,
            weight: FontWeight.w600,
          ),
        ),
        const SizedBox(height: 8),
        Row(
          children: [
            Expanded(
              child: _PhotoSourceButton(
                icon: Icons.photo_camera_outlined,
                label: 'Take photo',
                onTap: () => _pickPhoto(ImageSource.camera),
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: _PhotoSourceButton(
                icon: Icons.photo_library_outlined,
                label: 'Gallery',
                onTap: () => _pickPhoto(ImageSource.gallery),
              ),
            ),
          ],
        ),
        if (_photos.isNotEmpty) ...[
          const SizedBox(height: 10),
          SizedBox(
            height: 74,
            child: ListView.separated(
              scrollDirection: Axis.horizontal,
              itemCount: _photos.length,
              separatorBuilder: (_, _) => const SizedBox(width: 8),
              itemBuilder: (context, idx) {
                final photo = _photos[idx];
                Widget preview;
                if (photo.bytes != null) {
                  preview = Image.memory(photo.bytes!, fit: BoxFit.cover);
                } else if (photo.assetPath != null) {
                  preview = Image.asset(photo.assetPath!, fit: BoxFit.cover);
                } else {
                  preview = Container(color: p.subtle);
                }

                return Stack(
                  children: [
                    ClipRRect(
                      borderRadius: BorderRadius.circular(11),
                      child: SizedBox(width: 74, height: 74, child: preview),
                    ),
                    Positioned(
                      right: 4,
                      top: 4,
                      child: GestureDetector(
                        onTap: () => setState(() => _photos.removeAt(idx)),
                        child: Container(
                          width: 22,
                          height: 22,
                          decoration: BoxDecoration(
                            color: Colors.black.withValues(alpha: 0.7),
                            shape: BoxShape.circle,
                          ),
                          child: const Icon(
                            Icons.close_rounded,
                            size: 13,
                            color: Colors.white,
                          ),
                        ),
                      ),
                    ),
                  ],
                );
              },
            ),
          ),
        ],

        const SizedBox(height: 16),
        TextField(
          controller: _titleCtrl,
          maxLength: 120,
          decoration: const InputDecoration(
            labelText: 'Item name',
            hintText: 'e.g. Matte navy water bottle',
            counterText: '',
          ),
        ),
        const SizedBox(height: 14),

        Text(
          'Category',
          style: ReFindTypography.body(
            context,
            size: 13,
            weight: FontWeight.w600,
          ),
        ),
        const SizedBox(height: 8),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: ItemCategory.values.map((cat) {
            final active = _category == cat;
            return InkWell(
              onTap: () => setState(() => _category = cat),
              borderRadius: BorderRadius.circular(10),
              child: Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 12,
                  vertical: 8,
                ),
                decoration: BoxDecoration(
                  color: active ? p.ink : p.subtle,
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Text(
                  cat.label,
                  style: ReFindTypography.body(
                    context,
                    size: 12.5,
                    weight: FontWeight.w600,
                    color: active ? p.canvas : p.ink,
                  ),
                ),
              ),
            );
          }).toList(),
        ),

        const SizedBox(height: 14),
        Text(
          'Color · ${_color.name}',
          style: ReFindTypography.body(
            context,
            size: 13,
            weight: FontWeight.w600,
          ),
        ),
        const SizedBox(height: 8),
        Wrap(
          spacing: 10,
          runSpacing: 10,
          children: kItemColors.map((named) {
            final active = _color.name == named.name;
            return GestureDetector(
              onTap: () => setState(() {
                _color = named;
                _userPickedColor = true;
              }),
              child: Container(
                width: 34,
                height: 34,
                decoration: BoxDecoration(
                  color: named.color,
                  shape: BoxShape.circle,
                  border: Border.all(
                    color: active ? p.brand : p.borderStrong,
                    width: active ? 3 : 1.2,
                  ),
                ),
                child: active
                    ? Icon(
                        Icons.check_rounded,
                        size: 16,
                        color: named.name == 'White'
                            ? Colors.black
                            : Colors.white,
                      )
                    : null,
              ),
            );
          }).toList(),
        ),

        const SizedBox(height: 14),
        TextField(
          controller: _brandCtrl,
          maxLength: 60,
          decoration: const InputDecoration(
            labelText: 'Brand (optional)',
            hintText: 'Sony, Hydro Flask, Herschel…',
            counterText: '',
          ),
        ),
        const SizedBox(height: 12),
        TextField(
          controller: _descCtrl,
          maxLines: 3,
          maxLength: 600,
          decoration: const InputDecoration(
            labelText: 'Description',
            hintText: 'Visible stickers, marks, or straps…',
          ),
        ),
      ],
    );
  }

  Widget _buildStep2(BuildContext context) {
    final p = context.palette;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          'Search any place or tap the map to pin where it was ${_type == ReportType.lost ? 'last seen' : 'found'}. Use GPS only when you tap the location button.',
          style: ReFindTypography.body(context, size: 13.5, color: p.muted),
        ),
        const SizedBox(height: 10),
        Container(
          height: 290,
          width: double.infinity,
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: p.border),
          ),
          clipBehavior: Clip.antiAlias,
          child: AMapCanvas(
            controller: _pickerMapController,
            initialCenter: _pickedLatLng,
            initialZoom: _hasPickedLocation ? 16.0 : 14.5,
            style: _pickerMapStyle,
            enableSearch: true,
            searchHint: 'Search any city, address, or landmark…',
            onToggleStyle: (next) => setState(() => _pickerMapStyle = next),
            onPlaceSelected: _handleSearchSelect,
            onTap: _pickPoint,
            onCurrentLocation: (point) =>
                _pickPoint(point, knownLabel: 'My location'),
            pins: _hasPickedLocation
                ? [
                    AMapPin(
                      id: 'picked-point',
                      point: _pickedLatLng,
                      color: _type == ReportType.lost ? p.lost : p.found,
                      label: _pickedPlaceLabel,
                      glyph: _type == ReportType.lost ? '!' : '✓',
                      selected: true,
                    ),
                  ]
                : const [],
          ),
        ),
        const SizedBox(height: 10),
        Text(
          _hasPickedLocation
              ? 'Selected location: $_pickedPlaceLabel'
              : 'No location selected yet. Search or tap the map to choose one.',
          style: ReFindTypography.body(
            context,
            size: 12.5,
            weight: FontWeight.w600,
            color: p.brand,
          ),
        ),
        const SizedBox(height: 14),
        TextField(
          controller: _locationNoteCtrl,
          maxLength: 140,
          decoration: const InputDecoration(
            labelText: 'Location details',
            hintText: 'Building, floor, room, landmark, etc.',
            counterText: '',
          ),
        ),
        const SizedBox(height: 14),
        Text(
          'When did this happen?',
          style: ReFindTypography.body(
            context,
            size: 13,
            weight: FontWeight.w600,
          ),
        ),
        const SizedBox(height: 8),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children:
              [
                (1, 'Within 1h'),
                (2, '2h ago'),
                (6, 'Earlier today'),
                (24, 'Yesterday'),
              ].map((e) {
                final active = _hoursAgo == e.$1;
                return InkWell(
                  onTap: () => setState(() {
                    _hoursAgo = e.$1;
                    _preservedOccurredAt = null;
                  }),
                  borderRadius: BorderRadius.circular(10),
                  child: Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 12,
                      vertical: 8,
                    ),
                    decoration: BoxDecoration(
                      color: active ? p.ink : p.subtle,
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: Text(
                      e.$2,
                      style: ReFindTypography.body(
                        context,
                        size: 12.5,
                        weight: FontWeight.w600,
                        color: active ? p.canvas : p.ink,
                      ),
                    ),
                  ),
                );
              }).toList(),
        ),
        if (_type == ReportType.lost) ...[
          const SizedBox(height: 14),
          Builder(
            builder: (context) {
              final targetDate =
                  _preservedOccurredAt ??
                  DateTime.now().subtract(Duration(hours: _hoursAgo));
              final dayStops = widget.store.stopsForDay(targetDate);
              final dayName = formatDayLabel(targetDate);
              return Container(
                width: double.infinity,
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: p.brand.withValues(alpha: 0.06),
                  borderRadius: BorderRadius.circular(13),
                  border: Border.all(color: p.brand.withValues(alpha: 0.2)),
                ),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Icon(Icons.route_rounded, size: 17, color: p.brand),
                    const SizedBox(width: 9),
                    Expanded(
                      child: Text(
                        dayStops.isNotEmpty
                            ? '$dayName\'s visited route (${dayStops.length} stops: ${dayStops.take(3).map((s) => s.label).join(' → ')}) will automatically match nearby found items along your path.'
                            : 'Log places you visited on the Map & Routes tab so ReFind can match found items anywhere along your $dayName path.',
                        style: ReFindTypography.body(
                          context,
                          size: 12,
                          color: p.ink,
                        ),
                      ),
                    ),
                  ],
                ),
              );
            },
          ),
        ],
      ],
    );
  }

  Widget _buildStep3(BuildContext context) {
    final p = context.palette;
    final quickQuestions = [
      'What engraving or mark is on the underside?',
      'Name one item stored inside the front pouch.',
      'What Bluetooth name appears when pairing?',
    ];

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          'Ask one private question only the real owner can answer before unlocking handover chat.',
          style: ReFindTypography.body(context, size: 13.5, color: p.muted),
        ),
        const SizedBox(height: 12),
        TextField(
          controller: _verifyCtrl,
          maxLines: 2,
          maxLength: 200,
          decoration: const InputDecoration(
            labelText: 'Verification question',
            hintText: 'e.g. What initials are scratched on the bottom?',
          ),
        ),
        const SizedBox(height: 10),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: quickQuestions.map((q) {
            return InkWell(
              onTap: () => setState(() => _verifyCtrl.text = q),
              borderRadius: BorderRadius.circular(10),
              child: Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 11,
                  vertical: 7,
                ),
                decoration: BoxDecoration(
                  color: p.subtle,
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Text(q, style: ReFindTypography.body(context, size: 12)),
              ),
            );
          }).toList(),
        ),
        const SizedBox(height: 16),
        Container(
          width: double.infinity,
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: p.brand.withValues(alpha: 0.08),
            borderRadius: BorderRadius.circular(14),
          ),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Icon(Icons.verified_user_outlined, size: 18, color: p.brand),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  'For safety, arrange handover in a public, staffed place agreed by both people. Your contact details stay private.',
                  style: ReFindTypography.body(
                    context,
                    size: 12.5,
                    color: p.ink,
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

class _TypeTile extends StatelessWidget {
  final String label;
  final bool selected;
  final Color accent;
  final VoidCallback onTap;

  const _TypeTile({
    required this.label,
    required this.selected,
    required this.accent,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(13),
      child: Container(
        height: 46,
        alignment: Alignment.center,
        decoration: BoxDecoration(
          color: selected ? accent.withValues(alpha: 0.12) : p.subtle,
          borderRadius: BorderRadius.circular(13),
          border: Border.all(
            color: selected ? accent : Colors.transparent,
            width: 1.5,
          ),
        ),
        child: Text(
          label,
          style: ReFindTypography.body(
            context,
            size: 13.5,
            weight: FontWeight.w600,
            color: selected ? accent : p.ink,
          ),
        ),
      ),
    );
  }
}

class _PhotoSourceButton extends StatelessWidget {
  final IconData icon;
  final String label;
  final VoidCallback onTap;

  const _PhotoSourceButton({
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
        decoration: BoxDecoration(
          color: p.subtle,
          borderRadius: BorderRadius.circular(12),
        ),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 10),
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
      ),
    );
  }
}
