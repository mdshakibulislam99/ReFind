import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:latlong2/latlong.dart';
import '../theme/refind_theme.dart';

enum AMapStyle { standard, satellite }

/// Live interactive AMap (AutoNavi / 高德地图) widget powered by real AMap tile servers.
/// Works identically in both Android APK builds and Flutter Web preview.
class AMapCanvas extends StatefulWidget {
  final LatLng initialCenter;
  final double initialZoom;
  final AMapStyle style;
  final List<Polyline> polylines;
  final List<CircleMarker> circles;
  final List<Marker> markers;
  final void Function(LatLng point)? onTap;
  final MapController? controller;
  final bool showControls;
  final ValueChanged<AMapStyle>? onToggleStyle;

  const AMapCanvas({
    super.key,
    required this.initialCenter,
    this.initialZoom = 16.0,
    this.style = AMapStyle.standard,
    this.polylines = const [],
    this.circles = const [],
    this.markers = const [],
    this.onTap,
    this.controller,
    this.showControls = true,
    this.onToggleStyle,
  });

  @override
  State<AMapCanvas> createState() => _AMapCanvasState();
}

class _AMapCanvasState extends State<AMapCanvas> {
  late final MapController _internalController;

  MapController get _mapController => widget.controller ?? _internalController;

  @override
  void initState() {
    super.initState();
    _internalController = MapController();
  }

  @override
  void dispose() {
    if (widget.controller == null) {
      _internalController.dispose();
    }
    super.dispose();
  }

  void _zoomBy(double delta) {
    final cam = _mapController.camera;
    final nextZoom = (cam.zoom + delta).clamp(13.0, 18.5);
    _mapController.move(cam.center, nextZoom);
  }

  void _recenter() {
    _mapController.move(widget.initialCenter, widget.initialZoom);
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;

    return Stack(
      children: [
        FlutterMap(
          mapController: _mapController,
          options: MapOptions(
            initialCenter: widget.initialCenter,
            initialZoom: widget.initialZoom,
            minZoom: 12.5,
            maxZoom: 18.5,
            interactionOptions: InteractionOptions(
              flags: InteractiveFlag.drag |
                  InteractiveFlag.pinchZoom |
                  InteractiveFlag.doubleTapZoom |
                  InteractiveFlag.flingAnimation,
              cursorKeyboardRotationOptions:
                  CursorKeyboardRotationOptions.disabled(),
            ),
            backgroundColor:
                p.isDark ? const Color(0xFF11151F) : const Color(0xFFECEFF4),
            onTap: widget.onTap == null
                ? null
                : (_, point) => widget.onTap!(point),
          ),
          children: [
            if (widget.style == AMapStyle.standard)
              TileLayer(
                urlTemplate:
                    'https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}',
                subdomains: const ['1', '2', '3', '4'],
                userAgentPackageName: 'com.refind.app',
                evictErrorTileStrategy: EvictErrorTileStrategy.notVisible,
                errorTileCallback: (_, _, _) {},
              )
            else ...[
              TileLayer(
                urlTemplate:
                    'https://webst0{s}.is.autonavi.com/appmaptile?style=6&x={x}&y={y}&z={z}',
                subdomains: const ['1', '2', '3', '4'],
                userAgentPackageName: 'com.refind.app',
                evictErrorTileStrategy: EvictErrorTileStrategy.notVisible,
                errorTileCallback: (_, _, _) {},
              ),
              TileLayer(
                urlTemplate:
                    'https://webst0{s}.is.autonavi.com/appmaptile?style=8&x={x}&y={y}&z={z}',
                subdomains: const ['1', '2', '3', '4'],
                userAgentPackageName: 'com.refind.app',
                evictErrorTileStrategy: EvictErrorTileStrategy.notVisible,
                errorTileCallback: (_, _, _) {},
              ),
            ],
            if (widget.circles.isNotEmpty)
              CircleLayer(circles: widget.circles),
            if (widget.polylines.isNotEmpty)
              PolylineLayer(polylines: widget.polylines),
            if (widget.markers.isNotEmpty)
              MarkerLayer(markers: widget.markers),
          ],
        ),

        // Right-side Map Controls (Layer toggle, Zoom +, Zoom -, Recenter)
        if (widget.showControls)
          Positioned(
            right: 12,
            top: 12,
            child: Column(
              children: [
                if (widget.onToggleStyle != null) ...[
                  _MapControlButton(
                    icon: widget.style == AMapStyle.standard
                        ? Icons.satellite_alt_rounded
                        : Icons.map_outlined,
                    tooltip: widget.style == AMapStyle.standard
                        ? 'Switch to AMap Satellite'
                        : 'Switch to AMap Standard',
                    onTap: () => widget.onToggleStyle!(
                      widget.style == AMapStyle.standard
                          ? AMapStyle.satellite
                          : AMapStyle.standard,
                    ),
                  ),
                  const SizedBox(height: 8),
                ],
                _MapControlButton(
                  icon: Icons.add_rounded,
                  tooltip: 'Zoom in',
                  onTap: () => _zoomBy(1.0),
                ),
                const SizedBox(height: 6),
                _MapControlButton(
                  icon: Icons.remove_rounded,
                  tooltip: 'Zoom out',
                  onTap: () => _zoomBy(-1.0),
                ),
                const SizedBox(height: 6),
                _MapControlButton(
                  icon: Icons.my_location_rounded,
                  tooltip: 'Recenter campus',
                  onTap: _recenter,
                ),
              ],
            ),
          ),

        // Clean AMap Attribution Tag (Bottom Left)
        Positioned(
          left: 10,
          bottom: 10,
          child: IgnorePointer(
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
              decoration: BoxDecoration(
                color: p.surface.withValues(alpha: 0.9),
                borderRadius: BorderRadius.circular(7),
                border: Border.all(color: p.border),
              ),
              child: Text(
                'AMap · 高德地图',
                style: ReFindTypography.mono(
                  context,
                  size: 10,
                  color: p.muted,
                ),
              ),
            ),
          ),
        ),
      ],
    );
  }
}

class _MapControlButton extends StatelessWidget {
  final IconData icon;
  final String tooltip;
  final VoidCallback onTap;

  const _MapControlButton({
    required this.icon,
    required this.tooltip,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return Semantics(
      label: tooltip,
      button: true,
      child: Material(
        color: p.surface.withValues(alpha: 0.95),
        elevation: 2,
        shadowColor: Colors.black.withValues(alpha: 0.14),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(11),
          side: BorderSide(color: p.border),
        ),
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(11),
          child: SizedBox(
            width: 38,
            height: 38,
            child: Icon(icon, size: 19, color: p.ink),
          ),
        ),
      ),
    );
  }
}
