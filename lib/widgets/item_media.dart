import 'package:flutter/material.dart';
import '../models/refind_models.dart';
import '../theme/refind_theme.dart';

class ItemMedia extends StatelessWidget {
  final ItemPhoto? photo;
  final ItemCategory category;
  final Color colorValue;
  final String colorName;
  final double aspectRatio;
  final BorderRadius? borderRadius;
  final bool useThumbnail;

  const ItemMedia({
    super.key,
    required this.photo,
    required this.category,
    required this.colorValue,
    required this.colorName,
    this.aspectRatio = 4 / 3,
    this.borderRadius,
    this.useThumbnail = false,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    Widget content;

    if (photo?.bytes != null) {
      content = Image.memory(
        photo!.bytes!,
        fit: BoxFit.cover,
        width: double.infinity,
        height: double.infinity,
        errorBuilder: (_, _, _) => _SchematicFallback(
          category: category,
          colorValue: colorValue,
          colorName: colorName,
        ),
      );
    } else if (photo?.assetPath != null) {
      content = Image.asset(
        photo!.assetPath!,
        fit: BoxFit.cover,
        width: double.infinity,
        height: double.infinity,
        errorBuilder: (_, _, _) => _SchematicFallback(
          category: category,
          colorValue: colorValue,
          colorName: colorName,
        ),
      );
    } else if (photo?.remoteUrl != null) {
      final imageUrl = useThumbnail
          ? photo!.thumbnailUrl ?? photo!.remoteUrl!
          : photo!.remoteUrl!;
      content = Image.network(
        imageUrl,
        fit: BoxFit.cover,
        width: double.infinity,
        height: double.infinity,
        frameBuilder: (context, child, frame, wasSynchronouslyLoaded) {
          if (wasSynchronouslyLoaded || frame != null) return child;
          return _PhotoLoadingPlaceholder(
            category: category,
            colorValue: colorValue,
            colorName: colorName,
          );
        },
        loadingBuilder: (context, child, loadingProgress) {
          if (loadingProgress == null) return child;
          final expectedBytes = loadingProgress.expectedTotalBytes;
          return _PhotoLoadingPlaceholder(
            category: category,
            colorValue: colorValue,
            colorName: colorName,
            progress: expectedBytes == null
                ? null
                : loadingProgress.cumulativeBytesLoaded / expectedBytes,
          );
        },
        errorBuilder: (_, _, _) => _SchematicFallback(
          category: category,
          colorValue: colorValue,
          colorName: colorName,
        ),
      );
    } else {
      content = _SchematicFallback(
        category: category,
        colorValue: colorValue,
        colorName: colorName,
      );
    }

    return ClipRRect(
      borderRadius: borderRadius ?? BorderRadius.zero,
      child: AspectRatio(
        aspectRatio: aspectRatio,
        child: Container(color: p.subtle, child: content),
      ),
    );
  }
}

class _PhotoLoadingPlaceholder extends StatelessWidget {
  final ItemCategory category;
  final Color colorValue;
  final String colorName;
  final double? progress;

  const _PhotoLoadingPlaceholder({
    required this.category,
    required this.colorValue,
    required this.colorName,
    this.progress,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return Stack(
      fit: StackFit.expand,
      children: [
        _SchematicFallback(
          category: category,
          colorValue: colorValue,
          colorName: colorName,
        ),
        Center(
          child: SizedBox(
            width: 24,
            height: 24,
            child: CircularProgressIndicator(
              strokeWidth: 2,
              value: progress,
              color: p.brand,
            ),
          ),
        ),
      ],
    );
  }
}

class _SchematicFallback extends StatelessWidget {
  final ItemCategory category;
  final Color colorValue;
  final String colorName;

  const _SchematicFallback({
    required this.category,
    required this.colorValue,
    required this.colorName,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return LayoutBuilder(
      builder: (context, constraints) {
        final minDim = constraints.biggest.shortestSide;
        final showCaption =
            constraints.maxHeight >= 115 && constraints.maxWidth >= 140;
        final iconSize = showCaption
            ? (minDim * 0.42).clamp(40.0, 68.0)
            : (minDim * 0.62).clamp(20.0, 48.0);

        return CustomPaint(
          painter: _DotGridPainter(p.muted.withValues(alpha: 0.14)),
          child: Center(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                SizedBox(
                  width: iconSize,
                  height: iconSize,
                  child: CustomPaint(
                    painter: _CategoryVectorPainter(
                      category: category,
                      strokeColor: p.isDark
                          ? Color.lerp(colorValue, Colors.white, 0.35)!
                          : colorValue,
                    ),
                  ),
                ),
                if (showCaption) ...[
                  const SizedBox(height: 8),
                  Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 10),
                    child: Text(
                      '$colorName ${category.label}',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: ReFindTypography.body(
                        context,
                        size: 11.5,
                        weight: FontWeight.w500,
                        color: p.muted,
                      ),
                    ),
                  ),
                ],
              ],
            ),
          ),
        );
      },
    );
  }
}

class _DotGridPainter extends CustomPainter {
  final Color dotColor;
  const _DotGridPainter(this.dotColor);

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()..color = dotColor;
    for (double x = 12; x < size.width; x += 18) {
      for (double y = 12; y < size.height; y += 18) {
        canvas.drawCircle(Offset(x, y), 0.9, paint);
      }
    }
  }

  @override
  bool shouldRepaint(covariant _DotGridPainter oldDelegate) =>
      oldDelegate.dotColor != dotColor;
}

class _CategoryVectorPainter extends CustomPainter {
  final ItemCategory category;
  final Color strokeColor;

  const _CategoryVectorPainter({
    required this.category,
    required this.strokeColor,
  });

  @override
  void paint(Canvas canvas, Size size) {
    final w = size.width;
    final h = size.height;
    final stroke = Paint()
      ..color = strokeColor
      ..style = PaintingStyle.stroke
      ..strokeWidth = 2.2
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;
    final fill = Paint()
      ..color = strokeColor.withValues(alpha: 0.12)
      ..style = PaintingStyle.fill;

    switch (category) {
      case ItemCategory.drinkware:
        final body = RRect.fromRectAndRadius(
          Rect.fromLTWH(w * 0.32, h * 0.24, w * 0.36, h * 0.64),
          const Radius.circular(8),
        );
        canvas.drawRRect(body, fill);
        canvas.drawRRect(body, stroke);
        canvas.drawRRect(
          RRect.fromRectAndRadius(
            Rect.fromLTWH(w * 0.38, h * 0.14, w * 0.24, h * 0.10),
            const Radius.circular(3),
          ),
          stroke,
        );
        final peak = Path()
          ..moveTo(w * 0.40, h * 0.72)
          ..lineTo(w * 0.48, h * 0.61)
          ..lineTo(w * 0.54, h * 0.68)
          ..lineTo(w * 0.60, h * 0.62)
          ..lineTo(w * 0.65, h * 0.72);
        canvas.drawPath(peak, stroke..strokeWidth = 1.6);
      case ItemCategory.electronics:
        final arch = Path()
          ..moveTo(w * 0.20, h * 0.56)
          ..arcToPoint(
            Offset(w * 0.80, h * 0.56),
            radius: Radius.circular(w * 0.30),
          );
        canvas.drawPath(arch, stroke);
        final leftCup = RRect.fromRectAndRadius(
          Rect.fromLTWH(w * 0.14, h * 0.52, w * 0.16, h * 0.30),
          const Radius.circular(7),
        );
        final rightCup = RRect.fromRectAndRadius(
          Rect.fromLTWH(w * 0.70, h * 0.52, w * 0.16, h * 0.30),
          const Radius.circular(7),
        );
        canvas.drawRRect(leftCup, fill);
        canvas.drawRRect(rightCup, fill);
        canvas.drawRRect(leftCup, stroke);
        canvas.drawRRect(rightCup, stroke);
      case ItemCategory.bags:
        final pack = RRect.fromRectAndRadius(
          Rect.fromLTWH(w * 0.22, h * 0.26, w * 0.56, h * 0.60),
          const Radius.circular(11),
        );
        canvas.drawRRect(pack, fill);
        canvas.drawRRect(pack, stroke);
        final pocket = RRect.fromRectAndRadius(
          Rect.fromLTWH(w * 0.32, h * 0.54, w * 0.36, h * 0.22),
          const Radius.circular(5),
        );
        canvas.drawRRect(pocket, stroke);
        canvas.drawArc(
          Rect.fromLTWH(w * 0.36, h * 0.13, w * 0.28, h * 0.24),
          3.14,
          3.14,
          false,
          stroke,
        );
      case ItemCategory.keysAndIds:
        canvas.drawCircle(Offset(w * 0.38, h * 0.38), w * 0.16, fill);
        canvas.drawCircle(Offset(w * 0.38, h * 0.38), w * 0.16, stroke);
        canvas.drawCircle(Offset(w * 0.38, h * 0.38), w * 0.05, stroke);
        canvas.drawLine(
          Offset(w * 0.49, h * 0.49),
          Offset(w * 0.80, h * 0.80),
          stroke,
        );
        canvas.drawLine(
          Offset(w * 0.68, h * 0.68),
          Offset(w * 0.76, h * 0.60),
          stroke,
        );
        canvas.drawLine(
          Offset(w * 0.60, h * 0.60),
          Offset(w * 0.67, h * 0.53),
          stroke,
        );
      case ItemCategory.umbrellas:
        final canopy = Path()
          ..moveTo(w * 0.16, h * 0.52)
          ..arcToPoint(
            Offset(w * 0.84, h * 0.52),
            radius: Radius.circular(w * 0.34),
          )
          ..close();
        canvas.drawPath(canopy, fill);
        canvas.drawPath(canopy, stroke);
        final handle = Path()
          ..moveTo(w * 0.50, h * 0.16)
          ..lineTo(w * 0.50, h * 0.78)
          ..arcToPoint(
            Offset(w * 0.66, h * 0.78),
            radius: Radius.circular(w * 0.08),
            clockwise: false,
          );
        canvas.drawPath(handle, stroke);
      case ItemCategory.wallets:
        final rect = RRect.fromRectAndRadius(
          Rect.fromLTWH(w * 0.16, h * 0.28, w * 0.68, h * 0.46),
          const Radius.circular(8),
        );
        canvas.drawRRect(rect, fill);
        canvas.drawRRect(rect, stroke);
        canvas.drawLine(
          Offset(w * 0.16, h * 0.40),
          Offset(w * 0.84, h * 0.40),
          stroke,
        );
        canvas.drawRRect(
          RRect.fromRectAndRadius(
            Rect.fromLTWH(w * 0.60, h * 0.48, w * 0.24, h * 0.14),
            const Radius.circular(4),
          ),
          stroke,
        );
      case ItemCategory.accessories:
        final box = RRect.fromRectAndRadius(
          Rect.fromLTWH(w * 0.22, h * 0.22, w * 0.56, h * 0.56),
          const Radius.circular(11),
        );
        canvas.drawRRect(box, fill);
        canvas.drawRRect(box, stroke);
        canvas.drawLine(
          Offset(w * 0.38, h * 0.50),
          Offset(w * 0.62, h * 0.50),
          stroke,
        );
        canvas.drawLine(
          Offset(w * 0.50, h * 0.38),
          Offset(w * 0.50, h * 0.62),
          stroke,
        );
    }
  }

  @override
  bool shouldRepaint(covariant _CategoryVectorPainter oldDelegate) =>
      oldDelegate.category != category ||
      oldDelegate.strokeColor != strokeColor;
}
