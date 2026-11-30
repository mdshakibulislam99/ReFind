import 'package:flutter/material.dart';

class ReFindColors {
  // Light palette — Civic Editorial Campus Utility
  static const lightCanvas = Color(0xFFF8F8F6);
  static const lightSurface = Color(0xFFFFFFFF);
  static const lightSurfaceSubtle = Color(0xFFF2F1EC);
  static const lightBorder = Color(0xFFE5E3DD);
  static const lightInk = Color(0xFF14181F);
  static const lightMuted = Color(0xFF575E6B);

  // Dark palette — Crisp High-Legibility Slate
  static const darkCanvas = Color(0xFF0D1117);
  static const darkSurface = Color(0xFF131820);
  static const darkSurfaceSubtle = Color(0xFF1A212C);
  static const darkBorder = Color(0xFF242C38);
  static const darkInk = Color(0xFFF8FAFC);
  static const darkMuted = Color(0xFF94A3B8);

  // Semantic accents (always paired with explicit text labels)
  static const cobaltLight = Color(0xFF1D4ED8);
  static const cobaltDark = Color(0xFF60A5FA);

  static const lostLight = Color(0xFFC23030);
  static const lostDark = Color(0xFFF87171);

  static const foundLight = Color(0xFF0F766E);
  static const foundDark = Color(0xFF2DD4BF);

  static const reunitedLight = Color(0xFF15803D);
  static const reunitedDark = Color(0xFF4ADE80);

  static const amberLight = Color(0xFFB45309);
  static const amberDark = Color(0xFFFBBF24);
}

class ReFindPalette {
  final bool isDark;
  const ReFindPalette(this.isDark);

  Color get canvas => isDark ? ReFindColors.darkCanvas : ReFindColors.lightCanvas;
  Color get surface => isDark ? ReFindColors.darkSurface : ReFindColors.lightSurface;
  Color get subtle => isDark ? ReFindColors.darkSurfaceSubtle : ReFindColors.lightSurfaceSubtle;
  Color get border => isDark ? ReFindColors.darkBorder : ReFindColors.lightBorder;
  Color get ink => isDark ? ReFindColors.darkInk : ReFindColors.lightInk;
  Color get muted => isDark ? ReFindColors.darkMuted : ReFindColors.lightMuted;
  Color get cobalt => isDark ? ReFindColors.cobaltDark : ReFindColors.cobaltLight;
  Color get lost => isDark ? ReFindColors.lostDark : ReFindColors.lostLight;
  Color get found => isDark ? ReFindColors.foundDark : ReFindColors.foundLight;
  Color get reunited => isDark ? ReFindColors.reunitedDark : ReFindColors.reunitedLight;
  Color get amber => isDark ? ReFindColors.amberDark : ReFindColors.amberLight;
  Color get primaryButtonBg => isDark ? ReFindColors.darkInk : ReFindColors.lightInk;
  Color get primaryButtonFg => isDark ? ReFindColors.darkCanvas : Colors.white;
}

extension ReFindContextExt on BuildContext {
  ReFindPalette get palette =>
      ReFindPalette(Theme.of(this).brightness == Brightness.dark);
}

class ReFindTypography {
  static TextStyle display(
    BuildContext context, {
    double size = 28,
    FontWeight weight = FontWeight.w700,
    Color? color,
    double height = 1.18,
  }) {
    return TextStyle(
      fontFamily: 'Bricolage Grotesque',
      fontSize: size,
      fontWeight: weight,
      height: height,
      letterSpacing: -0.4,
      color: color ?? context.palette.ink,
    );
  }

  static TextStyle body(
    BuildContext context, {
    double size = 14,
    FontWeight weight = FontWeight.w400,
    Color? color,
    double height = 1.5,
  }) {
    return TextStyle(
      fontFamily: 'Plus Jakarta Sans',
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
      fontFamily: 'JetBrains Mono',
      fontSize: size,
      fontWeight: weight,
      fontFeatures: const [FontFeature.tabularFigures()],
      color: color ?? context.palette.ink,
    );
  }
}

ThemeData buildReFindTheme(Brightness brightness) {
  final isDark = brightness == Brightness.dark;
  final p = ReFindPalette(isDark);

  return ThemeData(
    useMaterial3: true,
    brightness: brightness,
    fontFamily: 'Plus Jakarta Sans',
    scaffoldBackgroundColor: p.canvas,
    colorScheme: ColorScheme(
      brightness: brightness,
      primary: p.cobalt,
      onPrimary: isDark ? ReFindColors.darkCanvas : Colors.white,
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
      fillColor: isDark ? ReFindColors.darkCanvas : Colors.white,
      contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
      hintStyle: TextStyle(color: p.muted, fontSize: 13),
      labelStyle: TextStyle(color: p.muted, fontSize: 13),
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(12),
        borderSide: BorderSide(color: p.border),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(12),
        borderSide: BorderSide(color: p.border),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(12),
        borderSide: BorderSide(color: p.cobalt, width: 1.5),
      ),
    ),
  );
}
