import 'dart:async';
import 'dart:js_interop';
import 'package:latlong2/latlong.dart';
import 'package:web/web.dart' as web;

Future<LatLng?> requestBrowserGpsPosition() {
  final completer = Completer<LatLng?>();
  try {
    web.window.navigator.geolocation.getCurrentPosition(
      ((web.GeolocationPosition pos) {
        if (!completer.isCompleted) {
          completer.complete(
            LatLng(pos.coords.latitude.toDouble(), pos.coords.longitude.toDouble()),
          );
        }
      }).toJS,
      ((web.GeolocationPositionError _) {
        if (!completer.isCompleted) {
          completer.complete(null);
        }
      }).toJS,
      web.PositionOptions(
        enableHighAccuracy: true,
        timeout: 8000,
        maximumAge: 30000,
      ),
    );
  } catch (_) {
    if (!completer.isCompleted) completer.complete(null);
  }
  return completer.future;
}
