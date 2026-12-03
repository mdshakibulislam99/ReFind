import 'dart:async';
import 'dart:js_interop';
import 'package:latlong2/latlong.dart';
import 'package:web/web.dart' as web;

String _locationErrorMessage(int code) => switch (code) {
  1 => 'Location access is blocked. Allow location access in browser settings.',
  2 =>
    'Your device could not determine a location. Check device location services.',
  3 => 'GPS location timed out. Check device location services and retry.',
  _ => 'Unable to access your device location.',
};

Future<LatLng?> requestBrowserGpsPosition({
  void Function(String message)? onError,
}) {
  final completer = Completer<LatLng?>();
  try {
    web.window.navigator.geolocation.getCurrentPosition(
      ((web.GeolocationPosition pos) {
        if (!completer.isCompleted) {
          completer.complete(
            LatLng(
              pos.coords.latitude.toDouble(),
              pos.coords.longitude.toDouble(),
            ),
          );
        }
      }).toJS,
      ((web.GeolocationPositionError error) {
        onError?.call(_locationErrorMessage(error.code));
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
    onError?.call(
      'Browser GPS is unavailable. Use a secure connection and retry.',
    );
    if (!completer.isCompleted) completer.complete(null);
  }
  return completer.future;
}

void Function()? watchBrowserGpsPosition({
  required void Function(LatLng position) onPosition,
  void Function(String message)? onError,
}) {
  try {
    final watchId = web.window.navigator.geolocation.watchPosition(
      ((web.GeolocationPosition pos) {
        onPosition(
          LatLng(
            pos.coords.latitude.toDouble(),
            pos.coords.longitude.toDouble(),
          ),
        );
      }).toJS,
      ((web.GeolocationPositionError error) {
        onError?.call(_locationErrorMessage(error.code));
      }).toJS,
      web.PositionOptions(
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 5000,
      ),
    );
    return () => web.window.navigator.geolocation.clearWatch(watchId);
  } catch (_) {
    onError?.call(
      'Browser GPS is unavailable. Use a secure connection and retry.',
    );
    return null;
  }
}
