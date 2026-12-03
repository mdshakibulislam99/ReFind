import 'dart:async';
import 'dart:js_interop';
import 'dart:js_interop_unsafe';
import 'dart:ui_web' as ui_web;

import 'package:flutter/material.dart';
import 'package:latlong2/latlong.dart';
import 'package:web/web.dart' as web;

import '../models/amap_types.dart';
import '../services/amap_geo_service.dart';

int _nextAmapViewId = 0;
Completer<void>? _amapScriptLoader;

Future<void> _ensureAmapJsLoaded({
  required String apiKey,
  required String securityCode,
}) {
  final existing = _amapScriptLoader;
  if (existing != null) return existing.future;

  final completer = Completer<void>();
  _amapScriptLoader = completer;

  if (securityCode.isNotEmpty) {
    final secObj = JSObject();
    secObj['securityJsCode'] = securityCode.toJS;
    globalContext['_AMapSecurityConfig'] = secObj;
  }

  final already = globalContext['AMap'];
  if (already != null && !already.isUndefinedOrNull) {
    completer.complete();
    return completer.future;
  }

  final script = web.document.createElement('script') as web.HTMLScriptElement
    ..type = 'text/javascript'
    ..async = true
    ..src =
        'https://webapi.amap.com/maps?v=2.0&key=${Uri.encodeQueryComponent(apiKey)}'
        '&plugin=AMap.PlaceSearch,AMap.Geolocation,AMap.Geocoder,AMap.Scale';

  script.onload = ((web.Event _) {
    if (!completer.isCompleted) completer.complete();
  }).toJS;
  script.onerror = ((web.Event _) {
    _amapScriptLoader = null;
    if (!completer.isCompleted) {
      completer.completeError(
        StateError('Unable to load AMap Web JS API v2.0. Check AMAP_WEB_KEY.'),
      );
    }
  }).toJS;

  web.document.head?.appendChild(script);
  return completer.future;
}

class AmapJsController {
  _OfficialAmapJsViewState? _state;

  void _attach(_OfficialAmapJsViewState state) => _state = state;
  void _detach(_OfficialAmapJsViewState state) {
    if (_state == state) _state = null;
  }

  void moveTo(LatLng center, {double? zoom}) =>
      _state?._moveTo(center, zoom: zoom);

  void zoomBy(double delta) => _state?._zoomBy(delta);

  Future<List<GeoPlaceResult>> searchPlaces(String query) =>
      _state?._searchPlaces(query) ?? Future.value(const []);

  Future<String?> reverseGeocode(LatLng point) =>
      _state?._reverseGeocode(point) ?? Future.value(null);

  Future<LatLng?> locateMe() => _state?._locateMe() ?? Future.value(null);
}

Widget? buildOfficialAmapJsView({
  required String apiKey,
  required String securityCode,
  required LatLng initialCenter,
  required double initialZoom,
  required AMapStyle style,
  required List<AMapPin> pins,
  required List<LatLng> routePoints,
  LatLng? userLocation,
  void Function(LatLng point)? onTap,
  void Function(String pinId)? onPinTap,
  AmapJsController? controller,
}) {
  return _OfficialAmapJsView(
    apiKey: apiKey,
    securityCode: securityCode,
    initialCenter: initialCenter,
    initialZoom: initialZoom,
    style: style,
    pins: pins,
    routePoints: routePoints,
    userLocation: userLocation,
    onTap: onTap,
    onPinTap: onPinTap,
    controller: controller,
  );
}

class _OfficialAmapJsView extends StatefulWidget {
  final String apiKey;
  final String securityCode;
  final LatLng initialCenter;
  final double initialZoom;
  final AMapStyle style;
  final List<AMapPin> pins;
  final List<LatLng> routePoints;
  final LatLng? userLocation;
  final void Function(LatLng point)? onTap;
  final void Function(String pinId)? onPinTap;
  final AmapJsController? controller;

  const _OfficialAmapJsView({
    required this.apiKey,
    required this.securityCode,
    required this.initialCenter,
    required this.initialZoom,
    required this.style,
    required this.pins,
    required this.routePoints,
    this.userLocation,
    this.onTap,
    this.onPinTap,
    this.controller,
  });

  @override
  State<_OfficialAmapJsView> createState() => _OfficialAmapJsViewState();
}

class _OfficialAmapJsViewState extends State<_OfficialAmapJsView> {
  late final String _viewType = 'refind-official-amap-${_nextAmapViewId++}';
  JSObject? _map;
  JSObject? _satelliteLayer;
  JSObject? _roadNetLayer;
  final List<JSObject> _overlays = [];
  LatLng? _pendingCenter;
  double? _pendingZoom;
  String? _loadError;
  bool _ready = false;

  @override
  void initState() {
    super.initState();
    widget.controller?._attach(this);
    ui_web.platformViewRegistry.registerViewFactory(_viewType, (int _) {
      final container = web.document.createElement('div') as web.HTMLDivElement
        ..id = '$_viewType-container'
        ..style.width = '100%'
        ..style.height = '100%'
        ..style.position = 'relative';
      unawaited(_initMap(container));
      return container;
    });
  }

  @override
  void didUpdateWidget(covariant _OfficialAmapJsView oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.controller != widget.controller) {
      oldWidget.controller?._detach(this);
      widget.controller?._attach(this);
    }
    if (_ready) {
      if (oldWidget.style != widget.style) {
        _syncMapStyle();
      }
      _syncOverlays();
    }
  }

  @override
  void dispose() {
    widget.controller?._detach(this);
    try {
      _map?.callMethodVarArgs<JSAny?>('destroy'.toJS, const []);
    } catch (_) {}
    _map = null;
    super.dispose();
  }

  Future<void> _initMap(web.HTMLDivElement container) async {
    try {
      await _ensureAmapJsLoaded(
        apiKey: widget.apiKey,
        securityCode: widget.securityCode,
      );
      if (!mounted) return;

      final amap = globalContext['AMap'] as JSObject;
      final mapCtor = amap['Map'] as JSFunction;
      final options = JSObject()
        ..['zoom'] = widget.initialZoom.toJS
        ..['center'] = [
          widget.initialCenter.longitude.toJS,
          widget.initialCenter.latitude.toJS,
        ].toJS
        ..['resizeEnable'] = true.toJS
        ..['viewMode'] = '2D'.toJS;

      final map = mapCtor.callAsConstructor<JSObject>(container, options);
      _map = map;

      // Add official AMap Scale bar
      final scaleCtor = amap['Scale'] as JSFunction?;
      if (scaleCtor != null) {
        final scale = scaleCtor.callAsConstructor<JSObject>();
        map.callMethodVarArgs<JSAny?>('addControl'.toJS, [scale]);
      }

      // Prepare Satellite + RoadNet layers
      final tileLayerNs = amap['TileLayer'] as JSObject?;
      if (tileLayerNs != null) {
        final satCtor = tileLayerNs['Satellite'] as JSFunction?;
        final roadCtor = tileLayerNs['RoadNet'] as JSFunction?;
        if (satCtor != null)
          _satelliteLayer = satCtor.callAsConstructor<JSObject>();
        if (roadCtor != null)
          _roadNetLayer = roadCtor.callAsConstructor<JSObject>();
      }

      // Click listener
      map.callMethodVarArgs<JSAny?>('on'.toJS, [
        'click'.toJS,
        ((JSObject event) {
          final callback = widget.onTap;
          if (callback == null) return;
          final lnglat = event['lnglat'] as JSObject?;
          if (lnglat == null) return;
          final lng = (lnglat.callMethodVarArgs<JSNumber>(
            'getLng'.toJS,
            const [],
          )).toDartDouble;
          final lat = (lnglat.callMethodVarArgs<JSNumber>(
            'getLat'.toJS,
            const [],
          )).toDartDouble;
          callback(LatLng(lat, lng));
        }).toJS,
      ]);

      _ready = true;
      _syncMapStyle();
      _syncOverlays();
      final pendingCenter = _pendingCenter;
      if (pendingCenter != null) {
        _pendingCenter = null;
        _moveTo(pendingCenter, zoom: _pendingZoom);
        _pendingZoom = null;
      }
      if (mounted) setState(() {});
    } catch (e) {
      if (mounted) setState(() => _loadError = e.toString());
    }
  }

  void _syncMapStyle() {
    final map = _map;
    if (map == null) return;
    final layers = <JSAny?>[];
    if (widget.style == AMapStyle.satellite) {
      if (_satelliteLayer != null) layers.add(_satelliteLayer);
      if (_roadNetLayer != null) layers.add(_roadNetLayer);
    } else {
      final amap = globalContext['AMap'] as JSObject;
      final createDefault = amap['createDefaultLayer'] as JSFunction?;
      if (createDefault != null) {
        layers.add(createDefault.callAsFunction());
      }
    }
    if (layers.isNotEmpty) {
      map.callMethodVarArgs<JSAny?>('setLayers'.toJS, [layers.toJS]);
    }
  }

  void _syncOverlays() {
    final map = _map;
    if (map == null) return;
    final amap = globalContext['AMap'] as JSObject;

    if (_overlays.isNotEmpty) {
      map.callMethodVarArgs<JSAny?>('remove'.toJS, [_overlays.toJS]);
      _overlays.clear();
    }

    // 1. Walking route polylines
    if (widget.routePoints.length >= 2) {
      final polyCtor = amap['Polyline'] as JSFunction;
      final path = widget.routePoints
          .map((pt) => [pt.longitude.toJS, pt.latitude.toJS].toJS)
          .toList()
          .toJS;

      final halo = polyCtor.callAsConstructor<JSObject>(
        JSObject()
          ..['path'] = path
          ..['strokeColor'] = '#4F46E5'.toJS
          ..['strokeOpacity'] = 0.2.toJS
          ..['strokeWeight'] = 18.toJS
          ..['lineJoin'] = 'round'.toJS
          ..['lineCap'] = 'round'.toJS,
      );
      final line = polyCtor.callAsConstructor<JSObject>(
        JSObject()
          ..['path'] = path
          ..['strokeColor'] = '#4F46E5'.toJS
          ..['strokeOpacity'] = 0.95.toJS
          ..['strokeWeight'] = 4.toJS
          ..['lineJoin'] = 'round'.toJS
          ..['lineCap'] = 'round'.toJS,
      );
      _overlays.addAll([halo, line]);
    }

    final markerCtor = amap['Marker'] as JSFunction;
    final pixelCtor = amap['Pixel'] as JSFunction;

    // 2. Numbered route waypoints
    for (var i = 0; i < widget.routePoints.length; i++) {
      final pt = widget.routePoints[i];
      final html =
          '<div style="width:24px;height:24px;border-radius:50%;background:#4F46E5;'
          'color:#fff;font:600 11px monospace;display:flex;align-items:center;'
          'justify-content:center;border:2px solid #fff;'
          'box-shadow:0 2px 6px rgba(79,70,229,0.45);">${i + 1}</div>';
      final marker = markerCtor.callAsConstructor<JSObject>(
        JSObject()
          ..['position'] = [pt.longitude.toJS, pt.latitude.toJS].toJS
          ..['content'] = html.toJS
          ..['offset'] = pixelCtor.callAsConstructor<JSObject>(
            (-12).toJS,
            (-12).toJS,
          )
          ..['zIndex'] = 110.toJS,
      );
      _overlays.add(marker);
    }

    // 3. Item Pins (Lost / Found / Custom)
    for (final pin in widget.pins) {
      final hex =
          '#${pin.color.toARGB32().toRadixString(16).padLeft(8, '0').substring(2)}';
      final size = pin.selected ? 38 : 30;
      final border = pin.selected ? 3 : 2;
      final glyph = pin.glyph;
      final html =
          '<div title="${_escapeHtml(pin.label)}" style="width:${size}px;height:${size}px;'
          'border-radius:50%;background:$hex;color:#fff;font:700 ${pin.selected ? 15 : 13}px sans-serif;'
          'display:flex;align-items:center;justify-content:center;cursor:pointer;'
          'border:${border}px solid #fff;box-shadow:0 3px 10px rgba(0,0,0,0.28);">$glyph</div>';
      final marker = markerCtor.callAsConstructor<JSObject>(
        JSObject()
          ..['position'] = [
            pin.point.longitude.toJS,
            pin.point.latitude.toJS,
          ].toJS
          ..['content'] = html.toJS
          ..['offset'] = pixelCtor.callAsConstructor<JSObject>(
            (-size / 2).toJS,
            (-size / 2).toJS,
          )
          ..['zIndex'] = (pin.selected ? 140 : 120).toJS,
      );
      if (widget.onPinTap != null) {
        final pinId = pin.id;
        marker.callMethodVarArgs<JSAny?>('on'.toJS, [
          'click'.toJS,
          ((JSAny? _) => widget.onPinTap?.call(pinId)).toJS,
        ]);
      }
      _overlays.add(marker);
    }

    // 4. Live User GPS Blue Dot
    final userLoc = widget.userLocation;
    if (userLoc != null) {
      const gpsHtml =
          '<div style="width:18px;height:18px;border-radius:50%;background:#2563EB;'
          'border:3px solid #fff;box-shadow:0 0 0 6px rgba(37,99,235,0.24);"></div>';
      final marker = markerCtor.callAsConstructor<JSObject>(
        JSObject()
          ..['position'] = [userLoc.longitude.toJS, userLoc.latitude.toJS].toJS
          ..['content'] = gpsHtml.toJS
          ..['offset'] = pixelCtor.callAsConstructor<JSObject>(
            (-9).toJS,
            (-9).toJS,
          )
          ..['zIndex'] = 150.toJS,
      );
      _overlays.add(marker);
    }

    if (_overlays.isNotEmpty) {
      map.callMethodVarArgs<JSAny?>('add'.toJS, [_overlays.toJS]);
    }
  }

  void _moveTo(LatLng center, {double? zoom}) {
    final map = _map;
    if (map == null) {
      _pendingCenter = center;
      _pendingZoom = zoom;
      return;
    }
    if (zoom != null) {
      map.callMethodVarArgs<JSAny?>('setZoomAndCenter'.toJS, [
        zoom.toJS,
        [center.longitude.toJS, center.latitude.toJS].toJS,
      ]);
    } else {
      map.callMethodVarArgs<JSAny?>('setCenter'.toJS, [
        [center.longitude.toJS, center.latitude.toJS].toJS,
      ]);
    }
  }

  void _zoomBy(double delta) {
    final map = _map;
    if (map == null) return;
    final current = (map.callMethodVarArgs<JSNumber>(
      'getZoom'.toJS,
      const [],
    )).toDartDouble;
    final next = (current + delta).clamp(3.0, 20.0);
    map.callMethodVarArgs<JSAny?>('setZoom'.toJS, [next.toJS]);
  }

  Future<List<GeoPlaceResult>> _searchPlaces(String query) async {
    if (!_ready || query.trim().isEmpty) return const [];
    final completer = Completer<List<GeoPlaceResult>>();
    try {
      final amap = globalContext['AMap'] as JSObject;
      final placeSearchCtor = amap['PlaceSearch'] as JSFunction;
      final searcher = placeSearchCtor.callAsConstructor<JSObject>(
        JSObject()..['pageSize'] = 6.toJS,
      );
      searcher.callMethodVarArgs<JSAny?>('search'.toJS, [
        query.trim().toJS,
        ((JSString status, JSAny? result) {
          if (completer.isCompleted) return;
          if (status.toDart != 'complete' ||
              result == null ||
              result.isUndefinedOrNull) {
            completer.complete(const []);
            return;
          }
          final out = <GeoPlaceResult>[];
          try {
            final resObj = result as JSObject;
            final poiList = resObj['poiList'] as JSObject?;
            final pois = poiList?['pois'] as JSArray?;
            if (pois != null) {
              for (var i = 0; i < pois.length; i++) {
                final poi = pois[i] as JSObject?;
                final loc = poi?['location'] as JSObject?;
                if (poi == null || loc == null) continue;
                final lng = (loc.callMethodVarArgs<JSNumber>(
                  'getLng'.toJS,
                  const [],
                )).toDartDouble;
                final lat = (loc.callMethodVarArgs<JSNumber>(
                  'getLat'.toJS,
                  const [],
                )).toDartDouble;
                final name = (poi['name'] as JSString?)?.toDart ?? query;
                final addr = (poi['address'] as JSString?)?.toDart ?? '';
                final city = (poi['cityname'] as JSString?)?.toDart ?? '';
                out.add(
                  GeoPlaceResult(
                    name: name,
                    subtitle: [
                      addr,
                      city,
                    ].where((s) => s.isNotEmpty).join(' · '),
                    point: LatLng(lat, lng),
                  ),
                );
              }
            }
          } catch (_) {}
          completer.complete(out);
        }).toJS,
      ]);
    } catch (_) {
      if (!completer.isCompleted) completer.complete(const []);
    }
    return completer.future.timeout(
      const Duration(seconds: 6),
      onTimeout: () => const [],
    );
  }

  Future<String?> _reverseGeocode(LatLng point) async {
    if (!_ready) return null;
    final completer = Completer<String?>();
    try {
      final amap = globalContext['AMap'] as JSObject;
      final geocoderCtor = amap['Geocoder'] as JSFunction;
      final geocoder = geocoderCtor.callAsConstructor<JSObject>(
        JSObject()..['radius'] = 500.toJS,
      );
      geocoder.callMethodVarArgs<JSAny?>('getAddress'.toJS, [
        [point.longitude.toJS, point.latitude.toJS].toJS,
        ((JSString status, JSAny? result) {
          if (completer.isCompleted) return;
          if (status.toDart != 'complete' ||
              result == null ||
              result.isUndefinedOrNull) {
            completer.complete(null);
            return;
          }
          try {
            final resObj = result as JSObject;
            final regeo = resObj['regeocode'] as JSObject?;
            final formatted = (regeo?['formattedAddress'] as JSString?)?.toDart;
            completer.complete(formatted);
          } catch (_) {
            completer.complete(null);
          }
        }).toJS,
      ]);
    } catch (_) {
      if (!completer.isCompleted) completer.complete(null);
    }
    return completer.future.timeout(
      const Duration(seconds: 5),
      onTimeout: () => null,
    );
  }

  Future<LatLng?> _locateMe() async {
    if (!_ready) return null;
    final completer = Completer<LatLng?>();
    try {
      final amap = globalContext['AMap'] as JSObject;
      final geoCtor = amap['Geolocation'] as JSFunction;
      final geo = geoCtor.callAsConstructor<JSObject>(
        JSObject()
          ..['enableHighAccuracy'] = true.toJS
          ..['timeout'] = 8000.toJS,
      );
      geo.callMethodVarArgs<JSAny?>('getCurrentPosition'.toJS, [
        ((JSString status, JSAny? result) {
          if (completer.isCompleted) return;
          if (status.toDart != 'complete' ||
              result == null ||
              result.isUndefinedOrNull) {
            completer.complete(null);
            return;
          }
          try {
            final resObj = result as JSObject;
            final pos = resObj['position'] as JSObject?;
            if (pos == null) {
              completer.complete(null);
              return;
            }
            final lng = (pos.callMethodVarArgs<JSNumber>(
              'getLng'.toJS,
              const [],
            )).toDartDouble;
            final lat = (pos.callMethodVarArgs<JSNumber>(
              'getLat'.toJS,
              const [],
            )).toDartDouble;
            completer.complete(LatLng(lat, lng));
          } catch (_) {
            completer.complete(null);
          }
        }).toJS,
      ]);
    } catch (_) {
      if (!completer.isCompleted) completer.complete(null);
    }
    final amapPos = await completer.future.timeout(
      const Duration(seconds: 8),
      onTimeout: () => null,
    );
    return amapPos ?? await AmapGeoService.getCurrentLocation();
  }

  String _escapeHtml(String raw) => raw
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;');

  @override
  Widget build(BuildContext context) {
    if (_loadError != null) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Text(
            _loadError!,
            textAlign: TextAlign.center,
            style: const TextStyle(fontSize: 12.5),
          ),
        ),
      );
    }
    return HtmlElementView(viewType: _viewType);
  }
}
