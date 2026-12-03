import 'dart:async';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:latlong2/latlong.dart' hide Path;
import '../config/amap_config.dart';
import '../models/amap_types.dart';
import '../services/amap_geo_service.dart';
import '../theme/refind_theme.dart';
import 'amap_js_view_stub.dart'
    if (dart.library.js_interop) 'amap_js_view_web.dart';

export '../models/amap_types.dart';

LatLng _gcj02ToOsm(LatLng point) => AmapGeoService.gcj02ToWgs84(point);

LatLng _osmToGcj02(LatLng point) => AmapGeoService.wgs84ToGcj02(point);

class AMapController {
  final MapController flutterMapController = MapController();
  final AmapJsController jsController = AmapJsController();

  void moveTo(LatLng center, {double? zoom}) {
    if (kIsWeb && AmapConfig.hasWebKey) {
      jsController.moveTo(center, zoom: zoom);
    } else {
      final targetZoom = zoom ?? flutterMapController.camera.zoom;
      flutterMapController.move(_gcj02ToOsm(center), targetZoom);
    }
  }

  void zoomBy(double delta) {
    if (kIsWeb && AmapConfig.hasWebKey) {
      jsController.zoomBy(delta);
    } else {
      final cam = flutterMapController.camera;
      final nextZoom = (cam.zoom + delta).clamp(3.0, 18.5);
      flutterMapController.move(cam.center, nextZoom);
    }
  }

  Future<List<GeoPlaceResult>> searchPlaces(String query) async {
    if (kIsWeb && AmapConfig.hasWebKey) {
      final jsResults = await jsController.searchPlaces(query);
      if (jsResults.isNotEmpty) return jsResults;
    }
    return AmapGeoService.searchPlaces(query);
  }

  Future<String> reverseGeocode(LatLng point) async {
    if (kIsWeb && AmapConfig.hasWebKey) {
      final jsAddress = await jsController.reverseGeocode(point);
      if (jsAddress != null && jsAddress.trim().isNotEmpty) {
        return jsAddress.trim();
      }
    }
    return AmapGeoService.reverseGeocode(point);
  }

  Future<LatLng?> locateMe({void Function(String message)? onError}) {
    return AmapGeoService.getCurrentLocation(onError: onError);
  }

  void dispose() {
    flutterMapController.dispose();
  }
}

/// Web-safe TileProvider that uses Flutter's native browser image decoding
/// (`NetworkImage`) without custom CORS-preflight headers or AbortableRequest
/// stalls, guaranteeing crisp AMap tiles in Flutter Web preview and production.
class _WebSafeAmapTileProvider extends TileProvider {
  _WebSafeAmapTileProvider();

  @override
  ImageProvider getImage(TileCoordinates coordinates, TileLayer options) {
    final url = getTileUrl(coordinates, options);
    return NetworkImage(url);
  }
}

/// Real interactive AMap (高德地图) widget.
/// - On Web with `AMAP_WEB_KEY` configured: loads official AMap Web JS API v2.0
///   (`AMap.Map`, `AMap.PlaceSearch`, `AMap.Geocoder`, `AMap.Geolocation`).
/// - Without the key: uses OpenStreetMap tiles while keeping GPS, pins, and routes.
class AMapCanvas extends StatefulWidget {
  final LatLng initialCenter;
  final double initialZoom;
  final AMapStyle style;
  final List<AMapPin> pins;
  final List<LatLng> routePoints;
  final void Function(LatLng point)? onTap;
  final void Function(LatLng point)? onCurrentLocation;
  final void Function(LatLng point)? onLiveLocation;
  final void Function(String pinId)? onPinTap;
  final void Function(GeoPlaceResult place)? onPlaceSelected;
  final AMapController? controller;
  final bool showControls;
  final bool enableSearch;
  final String searchHint;
  final ValueChanged<AMapStyle>? onToggleStyle;

  const AMapCanvas({
    super.key,
    required this.initialCenter,
    this.initialZoom = 16.0,
    this.style = AMapStyle.standard,
    this.pins = const [],
    this.routePoints = const [],
    this.onTap,
    this.onCurrentLocation,
    this.onLiveLocation,
    this.onPinTap,
    this.onPlaceSelected,
    this.controller,
    this.showControls = true,
    this.enableSearch = false,
    this.searchHint = 'Search any place, street, or landmark…',
    this.onToggleStyle,
  });

  @override
  State<AMapCanvas> createState() => _AMapCanvasState();
}

class _AMapCanvasState extends State<AMapCanvas> {
  late final AMapController _internalController;
  final TextEditingController _searchCtrl = TextEditingController();
  final FocusNode _searchFocus = FocusNode();
  late final TileProvider _tileProvider = kIsWeb
      ? _WebSafeAmapTileProvider()
      : NetworkTileProvider(
          abortObsoleteRequests: false,
          cachingProvider: const DisabledMapCachingProvider(),
        );

  List<GeoPlaceResult> _searchResults = const [];
  bool _searching = false;
  bool _locating = false;
  LatLng? _userLocation;
  String? _statusMessage;
  Timer? _statusTimer;
  void Function()? _liveLocationCancel;

  AMapController get _ctrl => widget.controller ?? _internalController;
  bool get _useOfficialJsSdk => kIsWeb && AmapConfig.hasWebKey;

  @override
  void initState() {
    super.initState();
    _internalController = AMapController();
    if (kIsWeb) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        _liveLocationCancel = AmapGeoService.watchLiveLocation(
          onPosition: (position) {
            if (!mounted) return;
            setState(() => _userLocation = position);
            widget.onLiveLocation?.call(position);
          },
          onError: _showStatus,
        );
      });
    }
  }

  @override
  void dispose() {
    _liveLocationCancel?.call();
    _statusTimer?.cancel();
    _searchCtrl.dispose();
    _searchFocus.dispose();
    if (widget.controller == null) {
      _internalController.dispose();
    }
    super.dispose();
  }

  void _showStatus(String msg) {
    _statusTimer?.cancel();
    if (!mounted) return;
    setState(() => _statusMessage = msg);
    _statusTimer = Timer(const Duration(seconds: 3), () {
      if (mounted) setState(() => _statusMessage = null);
    });
  }

  Future<void> _runSearch() async {
    final q = _searchCtrl.text.trim();
    if (q.isEmpty) {
      setState(() => _searchResults = const []);
      return;
    }
    setState(() => _searching = true);
    final results = await _ctrl.searchPlaces(q);
    if (!mounted) return;
    setState(() {
      _searching = false;
      _searchResults = results;
    });
    if (results.isEmpty) {
      _showStatus('No matching places found for "$q".');
    }
  }

  void _selectSearchResult(GeoPlaceResult result) {
    _searchFocus.unfocus();
    setState(() {
      _searchResults = const [];
      _searchCtrl.text = result.name;
    });
    _ctrl.moveTo(result.point, zoom: 16.5);
    widget.onPlaceSelected?.call(result);
  }

  Future<void> _locateUser() async {
    if (_locating) return;
    setState(() => _locating = true);
    String? locationError;
    final pos = await _ctrl.locateMe(
      onError: (message) {
        locationError = message;
        _showStatus(message);
      },
    );
    if (!mounted) return;
    setState(() {
      _locating = false;
      if (pos != null) _userLocation = pos;
    });
    if (pos != null) {
      _ctrl.moveTo(pos, zoom: 16.5);
      if (widget.onCurrentLocation != null) {
        widget.onCurrentLocation!(pos);
      } else {
        widget.onTap?.call(pos);
      }
      _showStatus('Centered on your live GPS location.');
    } else {
      _showStatus(
        locationError ??
            'Location unavailable. Allow browser GPS access and retry.',
      );
    }
  }

  void _recenterCampus() {
    _ctrl.moveTo(widget.initialCenter, zoom: widget.initialZoom);
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;

    final Widget mapSurface;
    if (_useOfficialJsSdk) {
      mapSurface =
          buildOfficialAmapJsView(
            apiKey: AmapConfig.webKey,
            securityCode: AmapConfig.webSecurityCode,
            initialCenter: widget.initialCenter,
            initialZoom: widget.initialZoom,
            style: widget.style,
            pins: widget.pins,
            routePoints: widget.routePoints,
            userLocation: _userLocation,
            onTap: widget.onTap,
            onPinTap: widget.onPinTap,
            controller: _ctrl.jsController,
          ) ??
          _buildTileMap(context);
    } else {
      mapSurface = _buildTileMap(context);
    }

    return Stack(
      children: [
        Positioned.fill(child: mapSurface),

        // Floating Live Place Search Bar (Top Left)
        if (widget.enableSearch)
          Positioned(
            left: 12,
            top: 12,
            right: widget.showControls ? 60 : 12,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              mainAxisSize: MainAxisSize.min,
              children: [
                Material(
                  color: p.surface.withValues(alpha: 0.96),
                  elevation: 3,
                  shadowColor: Colors.black.withValues(alpha: 0.14),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(12),
                    side: BorderSide(color: p.border),
                  ),
                  child: Row(
                    children: [
                      const SizedBox(width: 10),
                      Icon(Icons.search_rounded, size: 18, color: p.muted),
                      const SizedBox(width: 6),
                      Expanded(
                        child: TextField(
                          controller: _searchCtrl,
                          focusNode: _searchFocus,
                          textInputAction: TextInputAction.search,
                          onSubmitted: (_) => _runSearch(),
                          style: ReFindTypography.body(context, size: 13),
                          decoration: InputDecoration(
                            hintText: widget.searchHint,
                            hintStyle: ReFindTypography.body(
                              context,
                              size: 12.5,
                              color: p.muted,
                            ),
                            isDense: true,
                            filled: false,
                            border: InputBorder.none,
                            enabledBorder: InputBorder.none,
                            focusedBorder: InputBorder.none,
                            contentPadding: const EdgeInsets.symmetric(
                              vertical: 10,
                            ),
                          ),
                        ),
                      ),
                      if (_searching)
                        const Padding(
                          padding: EdgeInsets.symmetric(horizontal: 10),
                          child: SizedBox(
                            width: 15,
                            height: 15,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          ),
                        )
                      else ...[
                        if (_searchCtrl.text.isNotEmpty)
                          IconButton(
                            visualDensity: VisualDensity.compact,
                            iconSize: 17,
                            tooltip: 'Clear search',
                            onPressed: () {
                              _searchCtrl.clear();
                              setState(() => _searchResults = const []);
                            },
                            icon: Icon(Icons.close_rounded, color: p.muted),
                          ),
                        IconButton(
                          visualDensity: VisualDensity.compact,
                          iconSize: 18,
                          tooltip: 'Search on AMap',
                          onPressed: _runSearch,
                          icon: Icon(
                            Icons.arrow_forward_rounded,
                            color: p.brand,
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
                if (_searchResults.isNotEmpty) ...[
                  const SizedBox(height: 6),
                  Material(
                    color: p.surface.withValues(alpha: 0.98),
                    elevation: 4,
                    shadowColor: Colors.black.withValues(alpha: 0.16),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(12),
                      side: BorderSide(color: p.border),
                    ),
                    clipBehavior: Clip.antiAlias,
                    child: ConstrainedBox(
                      constraints: const BoxConstraints(maxHeight: 200),
                      child: ListView.separated(
                        shrinkWrap: true,
                        padding: EdgeInsets.zero,
                        itemCount: _searchResults.length,
                        separatorBuilder: (_, _) =>
                            Divider(height: 1, color: p.border),
                        itemBuilder: (context, idx) {
                          final item = _searchResults[idx];
                          return InkWell(
                            onTap: () => _selectSearchResult(item),
                            child: Padding(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 12,
                                vertical: 9,
                              ),
                              child: Row(
                                children: [
                                  Icon(
                                    item.campusZoneId != null
                                        ? Icons.school_outlined
                                        : Icons.place_outlined,
                                    size: 16,
                                    color: p.brand,
                                  ),
                                  const SizedBox(width: 8),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                        Text(
                                          item.name,
                                          maxLines: 1,
                                          overflow: TextOverflow.ellipsis,
                                          style: ReFindTypography.body(
                                            context,
                                            size: 12.5,
                                            weight: FontWeight.w600,
                                          ),
                                        ),
                                        if (item.subtitle.isNotEmpty)
                                          Text(
                                            item.subtitle,
                                            maxLines: 1,
                                            overflow: TextOverflow.ellipsis,
                                            style: ReFindTypography.body(
                                              context,
                                              size: 11,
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
                  ),
                ],
              ],
            ),
          ),

        // Right-side Map Controls (Satellite, Zoom +/-, Live GPS, Recenter)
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
                  const SizedBox(height: 6),
                ],
                _MapControlButton(
                  icon: Icons.add_rounded,
                  tooltip: 'Zoom in',
                  onTap: () => _ctrl.zoomBy(1.0),
                ),
                const SizedBox(height: 6),
                _MapControlButton(
                  icon: Icons.remove_rounded,
                  tooltip: 'Zoom out',
                  onTap: () => _ctrl.zoomBy(-1.0),
                ),
                const SizedBox(height: 6),
                _MapControlButton(
                  icon: Icons.gps_fixed_rounded,
                  tooltip: 'Use my live GPS location',
                  loading: _locating,
                  highlight: _userLocation != null,
                  onTap: _locateUser,
                ),
                const SizedBox(height: 6),
                _MapControlButton(
                  icon: Icons.location_searching_rounded,
                  tooltip: 'Recenter map',
                  onTap: _recenterCampus,
                ),
              ],
            ),
          ),

        // Transient Toast Feedback inside Map
        if (_statusMessage != null)
          Positioned(
            left: 12,
            right: 12,
            bottom: 40,
            child: Center(
              child: Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 12,
                  vertical: 7,
                ),
                decoration: BoxDecoration(
                  color: p.ink.withValues(alpha: 0.9),
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Text(
                  _statusMessage!,
                  textAlign: TextAlign.center,
                  style: ReFindTypography.body(
                    context,
                    size: 12,
                    color: p.canvas,
                  ),
                ),
              ),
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
                color: p.surface.withValues(alpha: 0.92),
                borderRadius: BorderRadius.circular(7),
                border: Border.all(color: p.border),
              ),
              child: Text(
                _useOfficialJsSdk
                    ? 'AMap JS v2 · 高德地图'
                    : 'OpenStreetMap · Add AMap key for official tiles',
                style: ReFindTypography.mono(context, size: 10, color: p.muted),
              ),
            ),
          ),
        ),
      ],
    );
  }

  Widget _buildTileMap(BuildContext context) {
    final p = context.palette;

    final markers = <Marker>[
      ...widget.routePoints.asMap().entries.map((entry) {
        return Marker(
          point: _gcj02ToOsm(entry.value),
          width: 26,
          height: 26,
          child: Container(
            alignment: Alignment.center,
            decoration: BoxDecoration(
              color: p.brand,
              shape: BoxShape.circle,
              border: Border.all(color: Colors.white, width: 2.2),
              boxShadow: [
                BoxShadow(
                  color: p.brand.withValues(alpha: 0.35),
                  blurRadius: 6,
                ),
              ],
            ),
            child: Text(
              '${entry.key + 1}',
              style: ReFindTypography.mono(
                context,
                size: 11,
                weight: FontWeight.w600,
                color: Colors.white,
              ),
            ),
          ),
        );
      }),
      ...widget.pins.map((pin) {
        final circleSize = pin.selected ? 40.0 : 32.0;
        return Marker(
          point: _gcj02ToOsm(pin.point),
          width: 40.0,
          height: 40.0,
          child: Semantics(
            label: pin.label,
            button: true,
            child: GestureDetector(
              behavior: HitTestBehavior.opaque,
              onTap: () => widget.onPinTap?.call(pin.id),
              child: Center(
                child: AnimatedContainer(
                  duration: const Duration(milliseconds: 160),
                  width: circleSize,
                  height: circleSize,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    color: pin.color,
                    shape: BoxShape.circle,
                    border: Border.all(
                      color: Colors.white,
                      width: pin.selected ? 3 : 2,
                    ),
                    boxShadow: [
                      BoxShadow(
                        color: pin.color.withValues(alpha: 0.45),
                        blurRadius: pin.selected ? 12 : 6,
                        offset: const Offset(0, 2),
                      ),
                    ],
                  ),
                  child: Text(
                    pin.glyph,
                    style: TextStyle(
                      color: Colors.white,
                      fontWeight: FontWeight.w800,
                      fontSize: pin.selected ? 15 : 13,
                      height: 1,
                    ),
                  ),
                ),
              ),
            ),
          ),
        );
      }),
      if (_userLocation != null)
        Marker(
          point: _gcj02ToOsm(_userLocation!),
          width: 28,
          height: 28,
          child: Container(
            alignment: Alignment.center,
            decoration: BoxDecoration(
              color: const Color(0xFF2563EB).withValues(alpha: 0.22),
              shape: BoxShape.circle,
            ),
            child: Container(
              width: 14,
              height: 14,
              decoration: BoxDecoration(
                color: const Color(0xFF2563EB),
                shape: BoxShape.circle,
                border: Border.all(color: Colors.white, width: 2.5),
              ),
            ),
          ),
        ),
    ];

    return FlutterMap(
      mapController: _ctrl.flutterMapController,
      options: MapOptions(
        initialCenter: _gcj02ToOsm(widget.initialCenter),
        initialZoom: widget.initialZoom,
        minZoom: 3.0,
        maxZoom: 18.5,
        interactionOptions: InteractionOptions(
          flags:
              InteractiveFlag.drag |
              InteractiveFlag.pinchZoom |
              InteractiveFlag.doubleTapZoom |
              InteractiveFlag.flingAnimation |
              InteractiveFlag.scrollWheelZoom,
          cursorKeyboardRotationOptions:
              CursorKeyboardRotationOptions.disabled(),
        ),
        backgroundColor: p.isDark
            ? const Color(0xFF11151F)
            : const Color(0xFFECEFF4),
        onTap: widget.onTap == null
            ? null
            : (_, point) {
                if (_searchResults.isNotEmpty) {
                  setState(() => _searchResults = const []);
                }
                widget.onTap!(_osmToGcj02(point));
              },
      ),
      children: [
        if (widget.style == AMapStyle.standard)
          TileLayer(
            urlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
            tileProvider: _tileProvider,
            userAgentPackageName: 'com.refind.app',
            maxNativeZoom: 18,
            evictErrorTileStrategy: EvictErrorTileStrategy.notVisible,
          )
        else ...[
          TileLayer(
            urlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
            tileProvider: _tileProvider,
            userAgentPackageName: 'com.refind.app',
            maxNativeZoom: 18,
            evictErrorTileStrategy: EvictErrorTileStrategy.notVisible,
          ),
        ],
        if (widget.routePoints.length >= 2)
          _RoutePolylineLayer(
            points: widget.routePoints.map(_gcj02ToOsm).toList(),
            color: p.brand,
          ),
        if (markers.isNotEmpty) MarkerLayer(markers: markers),
      ],
    );
  }
}

class _RoutePolylineLayer extends StatelessWidget {
  final List<LatLng> points;
  final Color color;

  const _RoutePolylineLayer({required this.points, required this.color});

  @override
  Widget build(BuildContext context) {
    final camera = MapCamera.of(context);
    final offsets = points.map(camera.latLngToScreenOffset).toList();
    return IgnorePointer(
      child: RepaintBoundary(
        child: CustomPaint(
          size: Size.infinite,
          painter: _RoutePolylinePainter(offsets: offsets, color: color),
        ),
      ),
    );
  }
}

class _RoutePolylinePainter extends CustomPainter {
  final List<Offset> offsets;
  final Color color;

  const _RoutePolylinePainter({required this.offsets, required this.color});

  @override
  void paint(Canvas canvas, Size size) {
    if (offsets.length < 2) return;
    final path = Path()..moveTo(offsets.first.dx, offsets.first.dy);
    for (var i = 1; i < offsets.length; i++) {
      path.lineTo(offsets[i].dx, offsets[i].dy);
    }

    final haloPaint = Paint()
      ..color = color.withValues(alpha: 0.18)
      ..strokeWidth = 22
      ..style = PaintingStyle.stroke
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;

    final linePaint = Paint()
      ..color = color
      ..strokeWidth = 4
      ..style = PaintingStyle.stroke
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;

    canvas.drawPath(path, haloPaint);
    canvas.drawPath(path, linePaint);
  }

  @override
  bool shouldRepaint(covariant _RoutePolylinePainter oldDelegate) {
    if (oldDelegate.color != color ||
        oldDelegate.offsets.length != offsets.length) {
      return true;
    }
    for (var i = 0; i < offsets.length; i++) {
      if (oldDelegate.offsets[i] != offsets[i]) return true;
    }
    return false;
  }
}

class _MapControlButton extends StatelessWidget {
  final IconData icon;
  final String tooltip;
  final VoidCallback onTap;
  final bool loading;
  final bool highlight;

  const _MapControlButton({
    required this.icon,
    required this.tooltip,
    required this.onTap,
    this.loading = false,
    this.highlight = false,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return Semantics(
      label: tooltip,
      button: true,
      child: Material(
        color: p.surface.withValues(alpha: 0.96),
        elevation: 2,
        shadowColor: Colors.black.withValues(alpha: 0.14),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(11),
          side: BorderSide(color: highlight ? p.brand : p.border),
        ),
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(11),
          child: SizedBox(
            width: 38,
            height: 38,
            child: loading
                ? const Center(
                    child: SizedBox(
                      width: 16,
                      height: 16,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    ),
                  )
                : Icon(icon, size: 19, color: highlight ? p.brand : p.ink),
          ),
        ),
      ),
    );
  }
}
