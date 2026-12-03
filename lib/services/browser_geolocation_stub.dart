import 'package:latlong2/latlong.dart';

Future<LatLng?> requestBrowserGpsPosition({
  void Function(String message)? onError,
}) async {
  onError?.call('Browser GPS is unavailable on this platform.');
  return null;
}

void Function()? watchBrowserGpsPosition({
  required void Function(LatLng position) onPosition,
  void Function(String message)? onError,
}) {
  onError?.call('Browser GPS is unavailable on this platform.');
  return null;
}
