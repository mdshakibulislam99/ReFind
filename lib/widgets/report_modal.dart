import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import '../data/campus_data.dart';
import '../models/refind_models.dart';
import '../theme/refind_theme.dart';

class ReportModalResult {
  final ReportType type;
  final String title;
  final ItemCategory category;
  final NamedColor color;
  final String brand;
  final String description;
  final List<ItemPhoto> photos;
  final String buildingId;
  final String locationNote;
  final DateTime occurredAt;
  final String verificationQuestion;
  final List<String> routeZoneIds;
  final bool openMatchImmediately;

  const ReportModalResult({
    required this.type,
    required this.title,
    required this.category,
    required this.color,
    required this.brand,
    required this.description,
    required this.photos,
    required this.buildingId,
    required this.locationNote,
    required this.occurredAt,
    required this.verificationQuestion,
    required this.routeZoneIds,
    required this.openMatchImmediately,
  });
}

class ReportModal extends StatefulWidget {
  final ReportType initialType;
  final UserProfile user;

  const ReportModal({
    super.key,
    required this.initialType,
    required this.user,
  });

  @override
  State<ReportModal> createState() => _ReportModalState();
}

class _ReportModalState extends State<ReportModal> {
  final _picker = ImagePicker();
  int _step = 0;
  late ReportType _type;
  final List<ItemPhoto> _photos = [];

  final _titleCtrl = TextEditingController();
  ItemCategory _category = ItemCategory.drinkware;
  NamedColor _color = kItemColors.first;
  final _brandCtrl = TextEditingController();
  final _descCtrl = TextEditingController();

  String _buildingId = 'central-library';
  final _locationNoteCtrl = TextEditingController();
  int _hoursAgoOffset = 1;
  String? _routeDestId;

  final _verifyQuestionCtrl = TextEditingController();
  String? _error;

  @override
  void initState() {
    super.initState();
    _type = widget.initialType;
  }

  @override
  void dispose() {
    _titleCtrl.dispose();
    _brandCtrl.dispose();
    _descCtrl.dispose();
    _locationNoteCtrl.dispose();
    _verifyQuestionCtrl.dispose();
    super.dispose();
  }

  Future<void> _addPhotos() async {
    final picked = await _picker.pickMultiImage(imageQuality: 84, limit: 4);
    if (!mounted || picked.isEmpty) return;
    final slots = 4 - _photos.length;
    final toRead = picked.take(slots);
    final loaded = <ItemPhoto>[];
    for (final file in toRead) {
      final bytes = await file.readAsBytes();
      loaded.add(ItemPhoto.memory(bytes, label: file.name));
    }
    if (!mounted) return;
    setState(() {
      _photos.addAll(loaded);
      _error = null;
    });
  }

  void _nextStep() {
    setState(() => _error = null);
    if (_step == 0 && _titleCtrl.text.trim().isEmpty) {
      setState(() => _error = 'Please enter a concise item title before continuing.');
      return;
    }
    if (_step < 2) {
      setState(() => _step++);
    }
  }

  void _publish({required bool openMatchImmediately}) {
    final occurredAt = DateTime.now().subtract(Duration(hours: _hoursAgoOffset));
    Navigator.of(context).pop(
      ReportModalResult(
        type: _type,
        title: _titleCtrl.text.trim(),
        category: _category,
        color: _color,
        brand: _brandCtrl.text.trim(),
        description: _descCtrl.text.trim(),
        photos: List.unmodifiable(_photos),
        buildingId: _buildingId,
        locationNote: _locationNoteCtrl.text.trim(),
        occurredAt: occurredAt,
        verificationQuestion: _verifyQuestionCtrl.text.trim(),
        routeZoneIds: _routeDestId != null ? [_buildingId, _routeDestId!] : const [],
        openMatchImmediately: openMatchImmediately,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final stepTitles = const ['1. Photo & Details', '2. Campus Location', '3. Privacy & Review'];

    return Dialog(
      backgroundColor: p.surface,
      surfaceTintColor: Colors.transparent,
      insetPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 24),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(20),
        side: BorderSide(color: p.border),
      ),
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 640, maxHeight: 740),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            // Modal Header
            Padding(
              padding: const EdgeInsets.fromLTRB(22, 18, 14, 14),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Step ${_step + 1} of 3 · ${stepTitles[_step].substring(3)}',
                        style: ReFindTypography.mono(context, size: 11.5, color: p.muted),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        _type == ReportType.lost ? 'Report a Lost Item' : 'Report a Found Item',
                        style: ReFindTypography.display(context, size: 20),
                      ),
                    ],
                  ),
                  IconButton(
                    onPressed: () => Navigator.of(context).pop(),
                    icon: Icon(Icons.close, color: p.muted),
                  ),
                ],
              ),
            ),

            // Step Progress Tabs
            Container(
              decoration: BoxDecoration(
                color: p.canvas,
                border: Border.symmetric(horizontal: BorderSide(color: p.border)),
              ),
              child: Row(
                children: [
                  for (var i = 0; i < stepTitles.length; i++)
                    Expanded(
                      child: InkWell(
                        onTap: i < _step ? () => setState(() => _step = i) : null,
                        child: Container(
                          padding: const EdgeInsets.symmetric(vertical: 11, horizontal: 6),
                          decoration: BoxDecoration(
                            border: Border(
                              bottom: BorderSide(
                                width: 2,
                                color: i == _step ? p.cobalt : Colors.transparent,
                              ),
                            ),
                          ),
                          child: Text(
                            stepTitles[i],
                            textAlign: TextAlign.center,
                            overflow: TextOverflow.ellipsis,
                            style: ReFindTypography.body(
                              context,
                              size: 12,
                              weight: FontWeight.w600,
                              color: i == _step
                                  ? p.cobalt
                                  : (i < _step ? p.ink : p.muted),
                            ),
                          ),
                        ),
                      ),
                    ),
                ],
              ),
            ),

            // Body
            Flexible(
              child: SingleChildScrollView(
                padding: const EdgeInsets.all(22),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    if (_error != null) ...[
                      Container(
                        width: double.infinity,
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: p.lost.withValues(alpha: 0.08),
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(color: p.lost.withValues(alpha: 0.35)),
                        ),
                        child: Text(
                          _error!,
                          style: ReFindTypography.body(context, size: 12.5, color: p.lost),
                        ),
                      ),
                      const SizedBox(height: 16),
                    ],

                    if (_step == 0) _buildStep0(context),
                    if (_step == 1) _buildStep1(context),
                    if (_step == 2) _buildStep2(context),
                  ],
                ),
              ),
            ),

            // Footer Actions
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 22, vertical: 14),
              decoration: BoxDecoration(
                color: p.canvas,
                border: Border(top: BorderSide(color: p.border)),
                borderRadius: const BorderRadius.vertical(bottom: Radius.circular(20)),
              ),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  if (_step > 0)
                    OutlinedButton(
                      onPressed: () => setState(() => _step--),
                      style: OutlinedButton.styleFrom(
                        side: BorderSide(color: p.border),
                        foregroundColor: p.ink,
                        minimumSize: const Size(0, 42),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                      ),
                      child: const Text('Back'),
                    )
                  else
                    TextButton(
                      onPressed: () => Navigator.of(context).pop(),
                      child: Text('Cancel', style: TextStyle(color: p.muted)),
                    ),
                  if (_step < 2)
                    FilledButton(
                      onPressed: _nextStep,
                      style: FilledButton.styleFrom(
                        backgroundColor: p.primaryButtonBg,
                        foregroundColor: p.primaryButtonFg,
                        minimumSize: const Size(0, 44),
                        padding: const EdgeInsets.symmetric(horizontal: 22),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(11)),
                      ),
                      child: const Text('Continue'),
                    )
                  else
                    Wrap(
                      spacing: 8,
                      children: [
                        OutlinedButton(
                          onPressed: () => _publish(openMatchImmediately: false),
                          style: OutlinedButton.styleFrom(
                            side: BorderSide(color: p.border),
                            foregroundColor: p.ink,
                            minimumSize: const Size(0, 44),
                            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(11)),
                          ),
                          child: const Text('Publish Only'),
                        ),
                        FilledButton(
                          onPressed: () => _publish(openMatchImmediately: true),
                          style: FilledButton.styleFrom(
                            backgroundColor: p.cobalt,
                            foregroundColor: Colors.white,
                            minimumSize: const Size(0, 44),
                            padding: const EdgeInsets.symmetric(horizontal: 18),
                            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(11)),
                          ),
                          child: const Text('Publish & Find Matches'),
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
  }

  Widget _buildStep0(BuildContext context) {
    final p = context.palette;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Expanded(
              child: _TypeChoiceCard(
                title: 'I Lost an Item',
                subtitle: 'Search against Found reports',
                selected: _type == ReportType.lost,
                accentColor: p.lost,
                onTap: () => setState(() => _type = ReportType.lost),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: _TypeChoiceCard(
                title: 'I Found an Item',
                subtitle: 'Help return it to its owner',
                selected: _type == ReportType.found,
                accentColor: p.found,
                onTap: () => setState(() => _type = ReportType.found),
              ),
            ),
          ],
        ),
        const SizedBox(height: 18),

        // Multi-Photo Picker
        Text(
          'Photographs (${_photos.length}/4)',
          style: ReFindTypography.body(context, size: 12.5, weight: FontWeight.w600),
        ),
        const SizedBox(height: 8),
        Wrap(
          spacing: 10,
          runSpacing: 10,
          children: [
            for (var i = 0; i < _photos.length; i++)
              Stack(
                children: [
                  ClipRRect(
                    borderRadius: BorderRadius.circular(12),
                    child: _photos[i].bytes != null
                        ? Image.memory(
                            _photos[i].bytes!,
                            width: 104,
                            height: 80,
                            fit: BoxFit.cover,
                          )
                        : Image.asset(
                            _photos[i].assetPath!,
                            width: 104,
                            height: 80,
                            fit: BoxFit.cover,
                          ),
                  ),
                  Positioned(
                    top: 4,
                    right: 4,
                    child: InkWell(
                      onTap: () => setState(() => _photos.removeAt(i)),
                      child: Container(
                        width: 24,
                        height: 24,
                        decoration: BoxDecoration(
                          color: Colors.black.withValues(alpha: 0.72),
                          borderRadius: BorderRadius.circular(6),
                        ),
                        child: const Icon(Icons.close, size: 14, color: Colors.white),
                      ),
                    ),
                  ),
                ],
              ),
            if (_photos.length < 4)
              InkWell(
                borderRadius: BorderRadius.circular(12),
                onTap: _addPhotos,
                child: Container(
                  width: 112,
                  height: 80,
                  decoration: BoxDecoration(
                    color: p.canvas,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: p.border),
                  ),
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      Icon(Icons.add_a_photo_outlined, size: 20, color: p.muted),
                      const SizedBox(height: 4),
                      Text(
                        'Add Photo',
                        style: ReFindTypography.body(context, size: 11.5, color: p.muted),
                      ),
                    ],
                  ),
                ),
              ),
          ],
        ),
        const SizedBox(height: 18),

        TextField(
          controller: _titleCtrl,
          decoration: const InputDecoration(
            labelText: 'Item Title *',
            hintText: 'e.g. Matte navy stainless water bottle with sticker',
          ),
        ),
        const SizedBox(height: 14),
        Row(
          children: [
            Expanded(
              child: DropdownButtonFormField<ItemCategory>(
                value: _category,
                decoration: const InputDecoration(labelText: 'Category'),
                items: [
                  for (final c in ItemCategory.values)
                    DropdownMenuItem(value: c, child: Text(c.label)),
                ],
                onChanged: (v) {
                  if (v != null) setState(() => _category = v);
                },
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: DropdownButtonFormField<NamedColor>(
                value: _color,
                decoration: const InputDecoration(labelText: 'Primary Color'),
                items: [
                  for (final c in kItemColors)
                    DropdownMenuItem(value: c, child: Text(c.name)),
                ],
                onChanged: (v) {
                  if (v != null) setState(() => _color = v);
                },
              ),
            ),
          ],
        ),
        const SizedBox(height: 14),
        TextField(
          controller: _brandCtrl,
          decoration: const InputDecoration(
            labelText: 'Brand (optional)',
            hintText: 'e.g. Sony, Herschel, Hydro Flask',
          ),
        ),
        const SizedBox(height: 14),
        TextField(
          controller: _descCtrl,
          maxLines: 3,
          decoration: const InputDecoration(
            labelText: 'Public Description',
            hintText:
                'Describe visible traits (stickers, material, straps). Keep one private detail for Step 3 verification.',
          ),
        ),
      ],
    );
  }

  Widget _buildStep1(BuildContext context) {
    final p = context.palette;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          'Select Approximate Campus Zone *',
          style: ReFindTypography.body(context, size: 13, weight: FontWeight.w600),
        ),
        const SizedBox(height: 4),
        Text(
          'Uses approximate building zones to protect privacy while ranking nearby candidates.',
          style: ReFindTypography.body(context, size: 12, color: p.muted),
        ),
        const SizedBox(height: 12),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            for (final z in kCampusZones)
              InkWell(
                borderRadius: BorderRadius.circular(11),
                onTap: () => setState(() => _buildingId = z.id),
                child: Container(
                  width: 134,
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
                  decoration: BoxDecoration(
                    color: _buildingId == z.id ? p.cobalt.withValues(alpha: 0.1) : p.canvas,
                    borderRadius: BorderRadius.circular(11),
                    border: Border.all(
                      color: _buildingId == z.id ? p.cobalt : p.border,
                      width: _buildingId == z.id ? 1.5 : 1,
                    ),
                  ),
                  child: Row(
                    children: [
                      Icon(
                        Icons.location_on_outlined,
                        size: 15,
                        color: _buildingId == z.id ? p.cobalt : p.muted,
                      ),
                      const SizedBox(width: 6),
                      Expanded(
                        child: Text(
                          z.shortName,
                          overflow: TextOverflow.ellipsis,
                          style: ReFindTypography.body(
                            context,
                            size: 12,
                            weight: FontWeight.w600,
                            color: _buildingId == z.id ? p.cobalt : p.ink,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
          ],
        ),
        const SizedBox(height: 18),
        TextField(
          controller: _locationNoteCtrl,
          decoration: const InputDecoration(
            labelText: 'Specific Room or Landmark',
            hintText: 'e.g. 2nd floor reading desk, south wooden bench',
          ),
        ),
        const SizedBox(height: 14),
        DropdownButtonFormField<int>(
          value: _hoursAgoOffset,
          decoration: const InputDecoration(labelText: 'Approximate Time Window'),
          items: const [
            DropdownMenuItem(value: 0, child: Text('Just now (within 30 min)')),
            DropdownMenuItem(value: 1, child: Text('About 1 hour ago')),
            DropdownMenuItem(value: 3, child: Text('About 3 hours ago')),
            DropdownMenuItem(value: 6, child: Text('Earlier today (6h ago)')),
            DropdownMenuItem(value: 24, child: Text('Yesterday (~24h ago)')),
          ],
          onChanged: (v) {
            if (v != null) setState(() => _hoursAgoOffset = v);
          },
        ),
        if (_type == ReportType.lost) ...[
          const SizedBox(height: 14),
          DropdownButtonFormField<String?>(
            value: _routeDestId,
            decoration: const InputDecoration(
              labelText: 'Optional Walking Route Destination',
            ),
            items: [
              const DropdownMenuItem(value: null, child: Text('No additional route destination')),
              for (final z in kCampusZones.where((z) => z.id != _buildingId))
                DropdownMenuItem(value: z.id, child: Text('Walked toward ${z.name}')),
            ],
            onChanged: (v) => setState(() => _routeDestId = v),
          ),
        ],
      ],
    );
  }

  Widget _buildStep2(BuildContext context) {
    final p = context.palette;
    final zone = getCampusZone(_buildingId);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Container(
          width: double.infinity,
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            color: p.canvas,
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: p.border),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Icon(Icons.shield_outlined, size: 17, color: p.found),
                  const SizedBox(width: 6),
                  Text(
                    'Ownership Verification Gate',
                    style: ReFindTypography.body(
                      context,
                      size: 13,
                      weight: FontWeight.w700,
                      color: p.found,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 6),
              Text(
                'Ask a question only the real owner or finder would know. Claimants must answer this before unlocking handover chat.',
                style: ReFindTypography.body(context, size: 12, color: p.muted),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _verifyQuestionCtrl,
                decoration: const InputDecoration(
                  hintText: 'e.g. What engraving or sticker is on the underside? Or what is inside?',
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 18),
        Container(
          width: double.infinity,
          padding: const EdgeInsets.all(18),
          decoration: BoxDecoration(
            color: p.surface,
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: p.border),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                '${_type == ReportType.lost ? 'Lost' : 'Found'} · ${_category.label} · ${_color.name} · ${_brandCtrl.text.trim().isEmpty ? 'Unbranded' : _brandCtrl.text.trim()}',
                style: ReFindTypography.body(
                  context,
                  size: 12,
                  weight: FontWeight.w600,
                  color: _type == ReportType.lost ? p.lost : p.found,
                ),
              ),
              const SizedBox(height: 6),
              Text(_titleCtrl.text.trim(), style: ReFindTypography.display(context, size: 18)),
              const SizedBox(height: 4),
              Text(
                '${zone.name}${_locationNoteCtrl.text.trim().isNotEmpty ? ' — ${_locationNoteCtrl.text.trim()}' : ''}',
                style: ReFindTypography.body(context, size: 12.5, color: p.muted),
              ),
              if (_descCtrl.text.trim().isNotEmpty) ...[
                const SizedBox(height: 10),
                Text(
                  _descCtrl.text.trim(),
                  style: ReFindTypography.body(context, size: 13),
                ),
              ],
              const SizedBox(height: 12),
              Divider(height: 1, color: p.border),
              const SizedBox(height: 10),
              Text(
                'Publishing as ${widget.user.name} (${widget.user.studentId}) · ${_photos.length} photo(s)',
                style: ReFindTypography.mono(context, size: 11.5, color: p.muted),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

class _TypeChoiceCard extends StatelessWidget {
  final String title;
  final String subtitle;
  final bool selected;
  final Color accentColor;
  final VoidCallback onTap;

  const _TypeChoiceCard({
    required this.title,
    required this.subtitle,
    required this.selected,
    required this.accentColor,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return InkWell(
      borderRadius: BorderRadius.circular(12),
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: selected ? accentColor.withValues(alpha: 0.08) : p.canvas,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(
            color: selected ? accentColor : p.border,
            width: selected ? 1.5 : 1,
          ),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              title,
              style: ReFindTypography.body(
                context,
                size: 13.5,
                weight: FontWeight.w700,
                color: selected ? accentColor : p.ink,
              ),
            ),
            const SizedBox(height: 2),
            Text(
              subtitle,
              style: ReFindTypography.body(context, size: 11.5, color: p.muted),
            ),
          ],
        ),
      ),
    );
  }
}
