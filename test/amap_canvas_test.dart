import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:latlong2/latlong.dart';
import 'package:refind/services/amap_geo_service.dart';
import 'package:refind/widgets/amap_canvas.dart';

void main() {
  testWidgets('OSM fallback aligns GCJ-02 campus pins with WGS-84 tiles', (
    tester,
  ) async {
    const campusPoint = LatLng(32.113519, 118.930872);
    final osmPoint = AmapGeoService.gcj02ToWgs84(campusPoint);
    final controller = AMapController();
    tester.view.physicalSize = const Size(600, 400);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    addTearDown(controller.dispose);

    await tester.pumpWidget(
      MaterialApp(
        home: SizedBox(
          width: 600,
          height: 400,
          child: AMapCanvas(
            controller: controller,
            initialCenter: campusPoint,
            pins: const [
              AMapPin(
                id: 'campus-pin',
                point: campusPoint,
                color: Colors.red,
                label: 'Campus',
                glyph: '!',
              ),
            ],
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    final center = controller.flutterMapController.camera.center;
    expect(center.latitude, closeTo(osmPoint.latitude, 0.00001));
    expect(center.longitude, closeTo(osmPoint.longitude, 0.00001));

    final markerLayer = tester.widget<MarkerLayer>(find.byType(MarkerLayer));
    expect(
      markerLayer.markers.single.point.latitude,
      closeTo(osmPoint.latitude, 0.00001),
    );
    expect(
      markerLayer.markers.single.point.longitude,
      closeTo(osmPoint.longitude, 0.00001),
    );
  });
}
