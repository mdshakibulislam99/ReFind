import 'package:flutter/material.dart';

class ReFindColors {
  // Light — Clean Modern Android Surface System
  static const lightCanvas = Color(0xFFF6F7F9);
  static const lightSurface = Color(0xFFFFFFFF);
  static const lightSurfaceSubtle = Color(0xFFF0F2F5);
  static const lightBorder = Color(0xFFE6E8EE);
  static const lightBorderStrong = Color(0xFFD2D6E0);
  static const lightInk = Color(0xFF111827);
  static const lightMuted = Color(0xFF6B7280);

  // Dark — Sleek OLED-Friendly Dark Mode
  static const darkCanvas = Color(0xFF0D0F14);
  static const darkSurface = Color(0xFF161922);
  static const darkSurfaceSubtle = Color(0xFF1E2330);
  static const darkBorder = Color(0xFF262C3B);
  static const darkBorderStrong = Color(0xFF363F54);
  static const darkInk = Color(0xFFF9FAFB);
  static const darkMuted = Color(0xFF9CA3AF);

  // Clean Brand & Semantic Accents (always paired with explicit text labels)
  static const brandLight = Color(0xFF2563EB);
  static const brandDark = Color(0xFF60A5FA);

  static const lostLight = Color(0xFFE11D48);
  static const lostDark = Color(0xFFFB7185);

  static const foundLight = Color(0xFF059669);
  static const foundDark = Color(0xFF34D399);

  static const reunitedLight = Color(0xFF16A34A);
  static const reunitedDark = Color(0xFF4ADE80);

  static const amberLight = Color(0xFFD97706);
  static const amberDark = Color(0xFFFBBF24);
}

class ReFindPalette {
  final bool isDark;
  const ReFindPalette(this.isDark);

  Color get canvas =>
      isDark ? ReFindColors.darkCanvas : ReFindColors.lightCanvas;
  Color get surface =>
      isDark ? ReFindColors.darkSurface : ReFindColors.lightSurface;
  Color get subtle =>
      isDark ? ReFindColors.darkSurfaceSubtle : ReFindColors.lightSurfaceSubtle;
  Color get border =>
      isDark ? ReFindColors.darkBorder : ReFindColors.lightBorder;
  Color get borderStrong =>
      isDark ? ReFindColors.darkBorderStrong : ReFindColors.lightBorderStrong;
  Color get ink => isDark ? ReFindColors.darkInk : ReFindColors.lightInk;
  Color get muted => isDark ? ReFindColors.darkMuted : ReFindColors.lightMuted;
  Color get brand =>
      isDark ? ReFindColors.brandDark : ReFindColors.brandLight;
  Color get lost => isDark ? ReFindColors.lostDark : ReFindColors.lostLight;
  Color get found => isDark ? ReFindColors.foundDark : ReFindColors.foundLight;
  Color get reunited =>
      isDark ? ReFindColors.reunitedDark : ReFindColors.reunitedLight;
  Color get amber => isDark ? ReFindColors.amberDark : ReFindColors.amberLight;
  Color get primaryButtonBg =>
      isDark ? ReFindColors.brandDark : ReFindColors.brandLight;
  Color get primaryButtonFg => isDark ? const Color(0xFF0A101F) : Colors.white;

  List<BoxShadow> get cardShadow => isDark
      ? const []
      : [
          BoxShadow(
            color: const Color(0xFF0F172A).withValues(alpha: 0.045),
            blurRadius: 16,
            offset: const Offset(0, 4),
          ),
        ];

  List<BoxShadow> get elevatedShadow => isDark
      ? [
          BoxShadow(
            color: Colors.black.withValues(alpha: 0.36),
            blurRadius: 20,
            offset: const Offset(0, 8),
          ),
        ]
      : [
          BoxShadow(
            color: const Color(0xFF0F172A).withValues(alpha: 0.08),
            blurRadius: 24,
            offset: const Offset(0, 8),
          ),
        ];
}

extension ReFindContextExt on BuildContext {
  ReFindPalette get palette =>
      ReFindPalette(Theme.of(this).brightness == Brightness.dark);
}

class ReFindTypography {
  static TextStyle display(
    BuildContext context, {
    double size = 22,
    FontWeight weight = FontWeight.w700,
    Color? color,
    double height = 1.18,
    double? letterSpacing,
  }) {
    return TextStyle(
      fontFamily: 'Outfit',
      fontSize: size,
      fontWeight: weight,
      height: height,
      letterSpacing: letterSpacing ?? (size >= 24 ? -0.5 : -0.25),
      color: color ?? context.palette.ink,
    );
  }

  static TextStyle body(
    BuildContext context, {
    double size = 14,
    FontWeight weight = FontWeight.w400,
    Color? color,
    double height = 1.45,
  }) {
    return TextStyle(
      fontFamily: 'PlusJakartaSans',
      fontSize: size,
      fontWeight: weight,
      height: height,
      color: color ?? context.palette.ink,
    );
  }

  static TextStyle mono(
    BuildContext context, {
    double size = 12,
    FontWeight weight = FontWeight.w500,
    Color? color,
  }) {
    return TextStyle(
      fontFamily: 'JetBrainsMono',
      fontSize: size,
      fontWeight: weight,
      fontFeatures: const [FontFeature.tabularFigures()],
      color: color ?? context.palette.ink,
    );
  }
}

/// Clean geometric finder logo mark for ReFind.
class ReFindMark extends StatelessWidget {
  final double size;
  final Color? color;
  final Color? accentColor;

  const ReFindMark({
    super.key,
    this.size = 24,
    this.color,
    this.accentColor,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return SizedBox(
      width: size,
      height: size,
      child: CustomPaint(
        painter: _ReFindMarkPainter(
          ink: color ?? p.ink,
          accent: accentColor ?? p.brand,
        ),
      ),
    );
  }
}

class _ReFindMarkPainter extends CustomPainter {
  final Color ink;
  final Color accent;
  const _ReFindMarkPainter({required this.ink, required this.accent});

  @override
  void paint(Canvas canvas, Size size) {
    final w = size.width;
    final h = size.height;
    final c = Offset(w * 0.5, h * 0.5);

    final frame = Paint()
      ..color = ink
      ..style = PaintingStyle.stroke
      ..strokeWidth = w * 0.1
      ..strokeCap = StrokeCap.round;

    const inset = 0.14;
    const arm = 0.25;
    final l = w * inset;
    final r = w * (1 - inset);
    final t = h * inset;
    final b = h * (1 - inset);
    final a = w * arm;

    canvas.drawPath(
      Path()
        ..moveTo(l, t + a)
        ..lineTo(l, t)
        ..lineTo(l + a, t),
      frame,
    );
    canvas.drawPath(
      Path()
        ..moveTo(r - a, t)
        ..lineTo(r, t)
        ..lineTo(r, t + a),
      frame,
    );
    canvas.drawPath(
      Path()
        ..moveTo(l, b - a)
        ..lineTo(l, b)
        ..lineTo(l + a, b),
      frame,
    );
    canvas.drawPath(
      Path()
        ..moveTo(r - a, b)
        ..lineTo(r, b)
        ..lineTo(r, b - a),
      frame,
    );

    canvas.drawCircle(c, w * 0.16, Paint()..color = accent);
  }

  @override
  bool shouldRepaint(covariant _ReFindMarkPainter oldDelegate) =>
      oldDelegate.ink != ink || oldDelegate.accent != accent;
}

/// Smooth radial progress ring for match scores.
class MatchScoreRing extends StatelessWidget {
  final int score;
  final double size;
  final Color trackColor;
  final Color activeColor;
  final Color textColor;
  final String? caption;

  const MatchScoreRing({
    super.key,
    required this.score,
    this.size = 76,
    required this.trackColor,
    required this.activeColor,
    required this.textColor,
    this.caption,
  });

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: size,
      height: size,
      child: TweenAnimationBuilder<double>(
        tween: Tween(begin: 0, end: score / 100.0),
        duration: const Duration(milliseconds: 460),
        curve: Curves.easeOutCubic,
        builder: (context, progress, _) {
          return CustomPaint(
            painter: _ScoreRingPainter(
              progress: progress.clamp(0.0, 1.0),
              trackColor: trackColor,
              activeColor: activeColor,
            ),
            child: Center(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    '${(progress * 100).round()}%',
                    style: ReFindTypography.mono(
                      context,
                      size: size * 0.25,
                      weight: FontWeight.w600,
                      color: textColor,
                    ),
                  ),
                  if (caption != null)
                    Text(
                      caption!,
                      style: ReFindTypography.body(
                        context,
                        size: 9.5,
                        weight: FontWeight.w600,
                        color: textColor.withValues(alpha: 0.65),
                        height: 1.1,
                      ),
                    ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }
}

class _ScoreRingPainter extends CustomPainter {
  final double progress;
  final Color trackColor;
  final Color activeColor;

  const _ScoreRingPainter({
    required this.progress,
    required this.trackColor,
    required this.activeColor,
  });

  @override
  void paint(Canvas canvas, Size size) {
    const stroke = 5.5;
    final rect = Offset(stroke / 2, stroke / 2) &
        Size(size.width - stroke, size.height - stroke);

    canvas.drawArc(
      rect,
      0,
      6.2831853,
      false,
      Paint()
        ..color = trackColor
        ..style = PaintingStyle.stroke
        ..strokeWidth = stroke,
    );

    canvas.drawArc(
      rect,
      -1.5707963,
      6.2831853 * progress,
      false,
      Paint()
        ..color = activeColor
        ..style = PaintingStyle.stroke
        ..strokeWidth = stroke
        ..strokeCap = StrokeCap.round,
    );
  }

  @override
  bool shouldRepaint(covariant _ScoreRingPainter oldDelegate) =>
      oldDelegate.progress != progress ||
      oldDelegate.activeColor != activeColor ||
      oldDelegate.trackColor != trackColor;
}

ThemeData buildReFindTheme(Brightness brightness) {
  final isDark = brightness == Brightness.dark;
  final p = ReFindPalette(isDark);

  return ThemeData(
    useMaterial3: true,
    brightness: brightness,
    fontFamily: 'PlusJakartaSans',
    scaffoldBackgroundColor: p.canvas,
    splashFactory: InkSparkle.splashFactory,
    colorScheme: ColorScheme(
      brightness: brightness,
      primary: p.brand,
      onPrimary: Colors.white,
      secondary: p.found,
      onSecondary: Colors.white,
      error: p.lost,
      onError: Colors.white,
      surface: p.surface,
      onSurface: p.ink,
    ),
    dividerColor: p.border,
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: p.subtle,
      contentPadding: const EdgeInsets.symmetric(horizontal: 15, vertical: 14),
      hintStyle: TextStyle(
        color: p.muted,
        fontSize: 14,
        fontFamily: 'PlusJakartaSans',
      ),
      labelStyle: TextStyle(
        color: p.muted,
        fontSize: 13.5,
        fontFamily: 'PlusJakartaSans',
      ),
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(14),
        borderSide: BorderSide.none,
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(14),
        borderSide: BorderSide(color: p.border),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(14),
        borderSide: BorderSide(color: p.brand, width: 1.5),
      ),
    ),
  );
}
