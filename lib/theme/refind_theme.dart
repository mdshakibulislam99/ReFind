import 'package:flutter/material.dart';

class ReFindColors {
  // Light — Clean Neutral Paper Canvas & Deep Slate Ink (60-30-10 Restraint)
  static const lightCanvas = Color(0xFFFAFAFB);
  static const lightSurface = Color(0xFFFFFFFF);
  static const lightSurfaceSubtle = Color(0xFFF3F4F6);
  static const lightBorder = Color(0xFFE5E7EB);
  static const lightBorderStrong = Color(0xFFD1D5DB);
  static const lightInk = Color(0xFF111827);
  static const lightMuted = Color(0xFF6B7280);

  // Dark — Deep Neutral Charcoal & Crisp Snow Ink
  static const darkCanvas = Color(0xFF0A0C10);
  static const darkSurface = Color(0xFF12161F);
  static const darkSurfaceSubtle = Color(0xFF1B2130);
  static const darkBorder = Color(0xFF232A3B);
  static const darkBorderStrong = Color(0xFF343E54);
  static const darkInk = Color(0xFFF9FAFB);
  static const darkMuted = Color(0xFF9CA3AF);

  // Refined Brand Cobalt & Calm Semantic Accents
  static const brandLight = Color(0xFF1D4ED8);
  static const brandDark = Color(0xFF60A5FA);
  static const brandDeepLight = Color(0xFF1E40AF);
  static const brandDeepDark = Color(0xFF3B82F6);

  static const lostLight = Color(0xFFDC2626);
  static const lostDark = Color(0xFFF87171);

  static const foundLight = Color(0xFF059669);
  static const foundDark = Color(0xFF34D399);

  static const reunitedLight = Color(0xFF15803D);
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
  Color get brandDeep =>
      isDark ? ReFindColors.brandDeepDark : ReFindColors.brandDeepLight;
  Color get lost => isDark ? ReFindColors.lostDark : ReFindColors.lostLight;
  Color get found => isDark ? ReFindColors.foundDark : ReFindColors.foundLight;
  Color get reunited =>
      isDark ? ReFindColors.reunitedDark : ReFindColors.reunitedLight;
  Color get amber => isDark ? ReFindColors.amberDark : ReFindColors.amberLight;
  Color get primaryButtonBg =>
      isDark ? ReFindColors.brandDark : ReFindColors.brandLight;
  Color get primaryButtonFg => isDark ? const Color(0xFF0A0C10) : Colors.white;

  /// Clean subtle dark-ink gradient reserved only for dark emphasis components.
  LinearGradient get focalGradient => isDark
      ? const LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [Color(0xFF152038), Color(0xFF1E3263)],
        )
      : const LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [Color(0xFF111827), Color(0xFF1F2937)],
        );

  LinearGradient get brandGradient => LinearGradient(
        begin: Alignment.topLeft,
        end: Alignment.bottomRight,
        colors: [brand, brandDeep],
      );

  /// Single subtle micro-shadow — clean hairline clarity without muddy halos.
  List<BoxShadow> get cardShadow => isDark
      ? const []
      : [
          BoxShadow(
            color: const Color(0xFF111827).withValues(alpha: 0.03),
            blurRadius: 10,
            offset: const Offset(0, 2),
          ),
        ];

  List<BoxShadow> get elevatedShadow => isDark
      ? [
          BoxShadow(
            color: Colors.black.withValues(alpha: 0.32),
            blurRadius: 16,
            offset: const Offset(0, 6),
          ),
        ]
      : [
          BoxShadow(
            color: const Color(0xFF111827).withValues(alpha: 0.06),
            blurRadius: 16,
            offset: const Offset(0, 4),
          ),
        ];
}

extension ReFindContextExt on BuildContext {
  ReFindPalette get palette =>
      ReFindPalette(Theme.of(this).brightness == Brightness.dark);
}

class ReFindTypography {
  /// Bold, tight-tracked Outfit page headline that scales gracefully on narrow phones.
  static TextStyle pageTitle(
    BuildContext context, {
    Color? color,
  }) {
    final width = MediaQuery.sizeOf(context).width;
    final size = width >= 860 ? 32.0 : (width < 300 ? 22.0 : 28.0);
    return display(
      context,
      size: size,
      weight: FontWeight.w700,
      height: 1.1,
      letterSpacing: size >= 28 ? -0.9 : -0.5,
      color: color,
    );
  }

  /// Authoritative section heading clearly separated from body text.
  static TextStyle sectionTitle(
    BuildContext context, {
    Color? color,
  }) {
    final width = MediaQuery.sizeOf(context).width;
    final size = width < 300 ? 17.5 : 20.0;
    return display(
      context,
      size: size,
      weight: FontWeight.w700,
      height: 1.18,
      letterSpacing: -0.45,
      color: color,
    );
  }

  /// High-clarity card title that draws the eye immediately below media.
  static TextStyle cardTitle(
    BuildContext context, {
    Color? color,
    double? size,
  }) {
    final width = MediaQuery.sizeOf(context).width;
    final resolvedSize = size ?? (width < 300 ? 16.0 : 18.0);
    return display(
      context,
      size: resolvedSize,
      weight: FontWeight.w700,
      height: 1.22,
      letterSpacing: -0.35,
      color: color,
    );
  }

  static TextStyle display(
    BuildContext context, {
    double size = 22,
    FontWeight weight = FontWeight.w700,
    Color? color,
    double height = 1.16,
    double? letterSpacing,
  }) {
    return TextStyle(
      fontFamily: 'Outfit',
      fontSize: size,
      fontWeight: weight,
      height: height,
      letterSpacing: letterSpacing ??
          (size >= 26 ? -0.8 : (size >= 20 ? -0.45 : -0.25)),
      color: color ?? context.palette.ink,
    );
  }

  static TextStyle body(
    BuildContext context, {
    double size = 14.5,
    FontWeight weight = FontWeight.w400,
    Color? color,
    double height = 1.48,
    double? letterSpacing,
  }) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return TextStyle(
      fontFamily: 'PlusJakartaSans',
      fontSize: size,
      fontWeight: weight,
      height: height,
      letterSpacing: letterSpacing ?? (isDark ? 0.08 : 0.0),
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
      letterSpacing: -0.1,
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
      ..strokeWidth = w * 0.11
      ..strokeCap = StrokeCap.round;

    const inset = 0.13;
    const arm = 0.26;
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

    canvas.drawCircle(c, w * 0.17, Paint()..color = accent);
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
              stroke: size >= 64 ? 6.0 : 4.5,
            ),
            child: Center(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    '${(progress * 100).round()}%',
                    style: ReFindTypography.mono(
                      context,
                      size: size * 0.26,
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
                        color: textColor.withValues(alpha: 0.72),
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
  final double stroke;

  const _ScoreRingPainter({
    required this.progress,
    required this.trackColor,
    required this.activeColor,
    this.stroke = 5.5,
  });

  @override
  void paint(Canvas canvas, Size size) {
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
      oldDelegate.trackColor != trackColor ||
      oldDelegate.stroke != stroke;
}

ThemeData buildReFindTheme(Brightness brightness) {
  final isDark = brightness == Brightness.dark;
  final p = ReFindPalette(isDark);

  final textTheme = TextTheme(
    displayLarge: TextStyle(
      fontFamily: 'Outfit',
      fontSize: 34,
      fontWeight: FontWeight.w700,
      letterSpacing: -0.9,
      height: 1.1,
      color: p.ink,
    ),
    headlineMedium: TextStyle(
      fontFamily: 'Outfit',
      fontSize: 24,
      fontWeight: FontWeight.w700,
      letterSpacing: -0.55,
      height: 1.16,
      color: p.ink,
    ),
    titleLarge: TextStyle(
      fontFamily: 'Outfit',
      fontSize: 20,
      fontWeight: FontWeight.w700,
      letterSpacing: -0.4,
      height: 1.2,
      color: p.ink,
    ),
    titleMedium: TextStyle(
      fontFamily: 'Outfit',
      fontSize: 17,
      fontWeight: FontWeight.w600,
      letterSpacing: -0.25,
      height: 1.24,
      color: p.ink,
    ),
    bodyLarge: TextStyle(
      fontFamily: 'PlusJakartaSans',
      fontSize: 15,
      fontWeight: FontWeight.w400,
      height: 1.5,
      color: p.ink,
    ),
    bodyMedium: TextStyle(
      fontFamily: 'PlusJakartaSans',
      fontSize: 14,
      fontWeight: FontWeight.w400,
      height: 1.48,
      color: p.ink,
    ),
    labelLarge: TextStyle(
      fontFamily: 'PlusJakartaSans',
      fontSize: 14,
      fontWeight: FontWeight.w600,
      letterSpacing: -0.1,
      color: p.ink,
    ),
  );

  return ThemeData(
    useMaterial3: true,
    brightness: brightness,
    fontFamily: 'PlusJakartaSans',
    textTheme: textTheme,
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
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        textStyle: const TextStyle(
          fontFamily: 'PlusJakartaSans',
          fontSize: 14,
          fontWeight: FontWeight.w600,
          letterSpacing: -0.1,
        ),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        textStyle: const TextStyle(
          fontFamily: 'PlusJakartaSans',
          fontSize: 13.5,
          fontWeight: FontWeight.w600,
          letterSpacing: -0.1,
        ),
      ),
    ),
    textButtonTheme: TextButtonThemeData(
      style: TextButton.styleFrom(
        textStyle: const TextStyle(
          fontFamily: 'PlusJakartaSans',
          fontSize: 13.5,
          fontWeight: FontWeight.w600,
        ),
      ),
    ),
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
        fontWeight: FontWeight.w500,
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
        borderSide: BorderSide(color: p.brand, width: 1.6),
      ),
    ),
  );
}
