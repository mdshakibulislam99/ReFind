import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:image_picker/image_picker.dart';
import 'package:latlong2/latlong.dart';
import '../data/campus_data.dart';
import '../models/refind_models.dart';
import '../state/refind_store.dart';
import '../theme/refind_theme.dart';
import 'amap_canvas.dart';

Future<ItemReport?> showReportModal(
  BuildContext context, {
  required ReFindStore store,
  required ReportType initialType,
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
      initialType: initialType,
    ),
  );
}

class _ReportBottomSheet extends StatefulWidget {
  final ReFindStore store;
  final ReportType initialType;

  const _ReportBottomSheet({
    required this.store,
    required this.initialType,
  });

  @override
  State<_ReportBottomSheet> createState() => _ReportBottomSheetState();
}

class _ReportBottomSheetState extends State<_ReportBottomSheet> {
  final ImagePicker _picker = ImagePicker();
  int _step = 0;

  late ReportType _type;
  ItemCategory _category = ItemCategory.drinkware;
  NamedColor _color = kItemColors.first;
  String _buildingId = 'central-library';
  LatLng _pickedLatLng = LatLng(
    getCampusZone('central-library').lat,
    getCampusZone('central-library').lng,
  );
  int _hoursAgo = 2;

  final List<ItemPhoto> _photos = [];
  final _titleCtrl = TextEditingController();
  final _brandCtrl = TextEditingController();
  final _descCtrl = TextEditingController();
  final _locationNoteCtrl = TextEditingController();
  final _verifyCtrl = TextEditingController();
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
    _verifyCtrl.dispose();
    super.dispose();
  }

  Future<void> _pickPhoto(ImageSource source) async {
    if (_photos.length >= 4) return;
    try {
      final file = await _picker.pickImage(source: source, maxWidth: 1200);
      if (file == null) return;
      final bytes = await file.readAsBytes();
      if (!mounted) return;
      setState(() {
        _photos.add(ItemPhoto.memory(bytes, label: file.name));
      });
    } catch (_) {
      // Cancelled or unavailable
    }
  }

  void _next() {
    setState(() => _error = null);
    if (_step == 0 && _titleCtrl.text.trim().length < 4) {
      setState(() => _error = 'Please enter an item title (at least 4 characters).');
      return;
    }
    if (_step < 2) {
      setState(() => _step += 1);
    } else {
      final created = widget.store.addReport(
        type: _type,
        title: _titleCtrl.text,
        category: _category,
        color: _color,
        brand: _brandCtrl.text,
        description: _descCtrl.text.trim().isEmpty
            ? '${_color.name} ${_category.label.toLowerCase()} near ${getCampusZone(_buildingId).name}.'
            : _descCtrl.text,
        photos: List<ItemPhoto>.from(_photos),
        buildingId: _buildingId,
        locationNote: _locationNoteCtrl.text,
        occurredAt: DateTime.now().subtract(Duration(hours: _hoursAgo)),
        verificationQuestion: _verifyCtrl.text,
        lat: _pickedLatLng.latitude,
        lng: _pickedLatLng.longitude,
      );
      Navigator.of(context).pop(created);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final titles = ['Item details', 'Campus location', 'Ownership check'];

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
                          'Step ${_step + 1} of 3',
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
                          onPressed: () => setState(() => _step -= 1),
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
                          onPressed: _next,
                          style: FilledButton.styleFrom(
                            backgroundColor: p.primaryButtonBg,
                            foregroundColor: p.primaryButtonFg,
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(13),
                            ),
                          ),
                          child: Text(
                            _step < 2 ? 'Continue' : 'Post report',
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

        // Android Camera + Gallery Photo Strip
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
                return Stack(
                  children: [
                    ClipRRect(
                      borderRadius: BorderRadius.circular(11),
                      child: SizedBox(
                        width: 74,
                        height: 74,
                        child: _photos[idx].bytes != null
                            ? Image.memory(
                                _photos[idx].bytes!,
                                fit: BoxFit.cover,
                              )
                            : Container(color: p.subtle),
                      ),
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
          decoration: const InputDecoration(
            labelText: 'Item name',
            hintText: 'e.g. Matte navy water bottle',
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
                padding:
                    const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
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
              onTap: () => setState(() => _color = named),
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
          decoration: const InputDecoration(
            labelText: 'Brand (optional)',
            hintText: 'Sony, Hydro Flask, Herschel…',
          ),
        ),
        const SizedBox(height: 12),
        TextField(
          controller: _descCtrl,
          maxLines: 3,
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
    final zone = getCampusZone(_buildingId);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          'Tap on AMap to pin where it was ${_type == ReportType.lost ? 'last seen' : 'found'}',
          style: ReFindTypography.body(context, size: 13.5, color: p.muted),
        ),
        const SizedBox(height: 10),
        Container(
          height: 230,
          width: double.infinity,
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: p.border),
          ),
          clipBehavior: Clip.antiAlias,
          child: AMapCanvas(
            initialCenter: _pickedLatLng,
            initialZoom: 16.0,
            onTap: (pt) {
              final nearest = nearestCampusZone(pt.latitude, pt.longitude);
              setState(() {
                _pickedLatLng = pt;
                _buildingId = nearest.id;
              });
            },
            markers: [
              Marker(
                point: _pickedLatLng,
                width: 38,
                height: 38,
                child: Icon(
                  Icons.location_on_rounded,
                  size: 36,
                  color: _type == ReportType.lost ? p.lost : p.found,
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 10),
        Text(
          'Pinned near ${zone.name} (${_pickedLatLng.latitude.toStringAsFixed(4)}, ${_pickedLatLng.longitude.toStringAsFixed(4)})',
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
          decoration: const InputDecoration(
            labelText: 'Floor, room, or bench',
            hintText: 'e.g. 2nd floor east tables',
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
          children: [
            (1, 'Within 1h'),
            (2, '2h ago'),
            (6, 'Earlier today'),
            (24, 'Yesterday'),
          ].map((e) {
            final active = _hoursAgo == e.$1;
            return InkWell(
              onTap: () => setState(() => _hoursAgo = e.$1),
              borderRadius: BorderRadius.circular(10),
              child: Container(
                padding:
                    const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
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
                padding:
                    const EdgeInsets.symmetric(horizontal: 11, vertical: 7),
                decoration: BoxDecoration(
                  color: p.subtle,
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Text(
                  q,
                  style: ReFindTypography.body(context, size: 12),
                ),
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
                  'Your email and student ID stay private. Handovers are guided to staffed campus desks like ${getCampusZone(_buildingId).safeHandoverDesk ?? 'Central Library Desk'}.',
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
