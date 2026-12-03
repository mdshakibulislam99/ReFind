import 'dart:math' as math;
import 'dart:typed_data';
import 'dart:ui' as ui;
import 'package:flutter/services.dart';
import '../data/campus_data.dart';
import '../models/refind_models.dart';

/// Compact, deterministic computer-vision feature vector extracted directly
/// from an item photo's decoded RGBA pixels.
class VisualSignature {
  /// Stable cache key (asset path or content hash of uploaded bytes).
  final String key;

  /// Center-weighted 76-bin HSV + achromatic color histogram (L1-normalized).
  final Float64List colorHistogram;

  /// 2x2 spatial grid x 8 unsigned Sobel gradient orientation bins (32-dim, L2-normalized).
  final Float64List hogVector;

  /// 64-bit difference hash (dHash) of original and horizontally-flipped image.
  /// Stored as a JS-safe 64-element bit vector (0/1) so Web and Mobile match identically.
  final Uint8List dHash;
  final Uint8List dHashFlipped;

  /// 64-bit average hash (aHash) of original and horizontally-flipped image.
  final Uint8List aHash;
  final Uint8List aHashFlipped;

  /// 4x4 spatial cell normalized RGB + luminance signature (64 floats).
  final Float64List spatialGrid;
  final Float64List spatialGridFlipped;

  /// Top extracted foreground colors directly from image pixels.
  final List<Color> dominantColors;

  /// Nearest ReFind named color inferred from the foreground pixels.
  final String detectedColorName;

  /// Foreground aspect/edge density summary for human-readable explanation.
  final double edgeDensity;

  const VisualSignature({
    required this.key,
    required this.colorHistogram,
    required this.hogVector,
    required this.dHash,
    required this.dHashFlipped,
    required this.aHash,
    required this.aHashFlipped,
    required this.spatialGrid,
    required this.spatialGridFlipped,
    required this.dominantColors,
    required this.detectedColorName,
    required this.edgeDensity,
  });
}

/// Detailed pixel-to-pixel comparison result between two [VisualSignature]s.
class PixelMatchBreakdown {
  final int overallScore; // 0..100
  final int
  colorScore; // 0..100 (Bhattacharyya + cosine on HSV/achromatic hist)
  final int shapeScore; // 0..100 (Sobel HOG cosine similarity)
  final int structureScore; // 0..100 (dHash + aHash flip-invariant similarity)
  final int spatialScore; // 0..100 (4x4 spatial color layout similarity)
  final String explanation;
  final List<Color> queryPalette;
  final List<Color> candidatePalette;

  const PixelMatchBreakdown({
    required this.overallScore,
    required this.colorScore,
    required this.shapeScore,
    required this.structureScore,
    required this.spatialScore,
    required this.explanation,
    required this.queryPalette,
    required this.candidatePalette,
  });
}

/// Real on-device computer vision engine that decodes photo pixels via `dart:ui`
/// and computes multi-descriptor visual embeddings (Color Histogram + Sobel HOG
/// + Perceptual dHash/aHash + 4x4 Spatial Chromaticity Grid).
///
/// Works 100% offline on Web, Android, and iOS with zero external API keys.
class VisualFeatureEngine {
  static const int _sampleSize = 64;
  static const int _hueBins = 12;
  static const int _satBins = 3;
  static const int _valBins = 2;
  static const int _achromaticBins = 4; // black, dark gray, light gray, white
  static const int _totalColorBins =
      _hueBins * _satBins * _valBins + _achromaticBins; // 76

  static final Map<String, VisualSignature> _cache =
      <String, VisualSignature>{};

  /// Computes a fast deterministic key for an [ItemPhoto].
  static String photoKey(ItemPhoto photo) {
    if (photo.assetPath != null && photo.assetPath!.isNotEmpty) {
      return 'asset:${photo.assetPath}';
    }
    if (photo.remoteUrl != null && photo.remoteUrl!.isNotEmpty) {
      return 'remote:${photo.remoteUrl}';
    }
    if (photo.storagePath != null && photo.storagePath!.isNotEmpty) {
      return 'storage:${photo.storagePath}';
    }
    final b = photo.bytes;
    if (b == null || b.isEmpty) return 'empty';
    // FNV-1a 32-bit hash sampled across the buffer + exact byte length
    int hash = 0x811c9dc5;
    final step = math.max(1, b.length ~/ 2048);
    for (var i = 0; i < b.length; i += step) {
      hash ^= b[i];
      hash = (hash * 0x01000193) & 0xFFFFFFFF;
    }
    return 'mem:${b.length}:${hash.toRadixString(16)}';
  }

  static VisualSignature? getCached(ItemPhoto? photo) {
    if (photo == null) return null;
    return _cache[photoKey(photo)];
  }

  static void clearCache() => _cache.clear();

  /// Decodes an [ItemPhoto] (asset or uploaded bytes) and extracts its real
  /// pixel-based [VisualSignature]. Results are memoized by content key.
  static Future<VisualSignature?> extractFromPhoto(ItemPhoto? photo) async {
    if (photo == null) return null;
    final key = photoKey(photo);
    final hit = _cache[key];
    if (hit != null) return hit;

    Uint8List? encodedBytes = photo.bytes;
    if (encodedBytes == null && photo.assetPath != null) {
      try {
        final data = await rootBundle.load(photo.assetPath!);
        encodedBytes = data.buffer.asUint8List(
          data.offsetInBytes,
          data.lengthInBytes,
        );
      } catch (_) {
        return null;
      }
    }
    if (encodedBytes == null || encodedBytes.isEmpty) return null;

    final sig = await extractFromEncodedBytes(encodedBytes, key: key);
    if (sig != null) {
      _cache[key] = sig;
    }
    return sig;
  }

  /// Decodes compressed JPEG/PNG/WebP bytes to a 64x64 RGBA raster via `dart:ui`
  /// and extracts the [VisualSignature].
  static Future<VisualSignature?> extractFromEncodedBytes(
    Uint8List encodedBytes, {
    String? key,
  }) async {
    ui.Codec? codec;
    ui.Image? image;
    try {
      codec = await ui.instantiateImageCodec(
        encodedBytes,
        targetWidth: _sampleSize,
        targetHeight: _sampleSize,
      );
      final frame = await codec.getNextFrame();
      image = frame.image;
      final byteData = await image.toByteData(
        format: ui.ImageByteFormat.rawRgba,
      );
      if (byteData == null) return null;

      final rgba = byteData.buffer.asUint8List(
        byteData.offsetInBytes,
        byteData.lengthInBytes,
      );
      return extractFromRgba(
        rgba,
        width: image.width,
        height: image.height,
        key: key ?? 'rgba:${encodedBytes.length}',
      );
    } catch (_) {
      return null;
    } finally {
      image?.dispose();
      codec?.dispose();
    }
  }

  /// Pure-Dart pixel feature extractor operating directly on raw RGBA bytes.
  /// Exposed for deterministic unit testing and cross-platform execution.
  static VisualSignature extractFromRgba(
    Uint8List rgba, {
    required int width,
    required int height,
    String key = 'rgba',
  }) {
    final totalPixels = width * height;
    if (totalPixels == 0 || rgba.length < totalPixels * 4) {
      return VisualSignature(
        key: key,
        colorHistogram: Float64List(_totalColorBins),
        hogVector: Float64List(32),
        dHash: Uint8List(64),
        dHashFlipped: Uint8List(64),
        aHash: Uint8List(64),
        aHashFlipped: Uint8List(64),
        spatialGrid: Float64List(64),
        spatialGridFlipped: Float64List(64),
        dominantColors: const [Color(0xFF4B5563)],
        detectedColorName: 'Charcoal',
        edgeDensity: 0,
      );
    }

    // 1. Estimate border background color (outer 3px frame) so table/wall
    // backgrounds don't overpower the foreground product in color matching.
    double bgR = 0, bgG = 0, bgB = 0;
    int bgCount = 0;
    for (var y = 0; y < height; y++) {
      for (var x = 0; x < width; x++) {
        if (x < 3 || x >= width - 3 || y < 3 || y >= height - 3) {
          final off = (y * width + x) * 4;
          if (rgba[off + 3] < 24) continue;
          bgR += rgba[off];
          bgG += rgba[off + 1];
          bgB += rgba[off + 2];
          bgCount++;
        }
      }
    }
    if (bgCount > 0) {
      bgR /= bgCount;
      bgG /= bgCount;
      bgB /= bgCount;
    }

    // 2. Luminance plane + Foreground-weighted HSV / Achromatic Color Histogram
    final luma = Float64List(totalPixels);
    final hist = Float64List(_totalColorBins);
    final binR = Float64List(_totalColorBins);
    final binG = Float64List(_totalColorBins);
    final binB = Float64List(_totalColorBins);
    final binWeight = Float64List(_totalColorBins);
    final fgBinWeight = Float64List(_totalColorBins);

    final cx = (width - 1) / 2.0;
    final cy = (height - 1) / 2.0;
    final maxDistSq = math.max(1.0, cx * cx + cy * cy);

    double histTotal = 0;

    for (var y = 0; y < height; y++) {
      final dy = (y - cy);
      for (var x = 0; x < width; x++) {
        final idx = y * width + x;
        final off = idx * 4;
        final r = rgba[off];
        final g = rgba[off + 1];
        final b = rgba[off + 2];
        final a = rgba[off + 3];

        luma[idx] = 0.299 * r + 0.587 * g + 0.114 * b;
        if (a < 24) continue;

        // Center-weighted Gaussian prior
        final dx = (x - cx);
        final normDistSq = (dx * dx + dy * dy) / maxDistSq;
        final spatialW = math.exp(-2.4 * normDistSq);

        // Background suppression: down-weight pixels matching the outer border
        final dr = r - bgR;
        final dg = g - bgG;
        final db = b - bgB;
        final bgDiff = math.sqrt(dr * dr + dg * dg + db * db);
        final isLikelyBg = bgCount > 0 && bgDiff < 28.0;
        final fgBoost = isLikelyBg ? 0.12 : 1.0;

        final w = spatialW * fgBoost;
        final bin = _colorBinIndex(r, g, b);
        hist[bin] += w;
        binR[bin] += r * w;
        binG[bin] += g * w;
        binB[bin] += b * w;
        binWeight[bin] += w;
        if (!isLikelyBg) {
          fgBinWeight[bin] += spatialW;
        }
        histTotal += w;
      }
    }

    if (histTotal > 0) {
      for (var i = 0; i < _totalColorBins; i++) {
        hist[i] /= histTotal;
      }
    }

    // Extract top-3 dominant foreground colors (prefer non-background bins)
    final hasForeground = fgBinWeight.any((v) => v > 0.5);
    final rankWeights = hasForeground ? fgBinWeight : binWeight;
    final sortedBins = List<int>.generate(_totalColorBins, (i) => i)
      ..sort((a, b) => rankWeights[b].compareTo(rankWeights[a]));
    final dominantColors = <Color>[];
    for (final bin in sortedBins) {
      if (binWeight[bin] <= 0 || dominantColors.length >= 3) break;
      final avgR = (binR[bin] / binWeight[bin]).round().clamp(0, 255);
      final avgG = (binG[bin] / binWeight[bin]).round().clamp(0, 255);
      final avgB = (binB[bin] / binWeight[bin]).round().clamp(0, 255);
      final candidate = Color.fromARGB(255, avgR, avgG, avgB);
      final tooClose = dominantColors.any(
        (existing) => _rgbDist(existing, candidate) < 38,
      );
      if (!tooClose) dominantColors.add(candidate);
    }
    if (dominantColors.isEmpty) {
      dominantColors.add(const Color(0xFF4B5563));
    }

    // Detect closest ReFind named color from primary foreground color
    final detectedColorName = _nearestNamedColor(dominantColors.first);

    // 2. 2x2 Spatial Sobel HOG (32-dim L2-normalized edge orientation descriptor)
    final hog = Float64List(32);
    double totalGradMag = 0;
    int gradCount = 0;
    final halfW = width / 2.0;
    final halfH = height / 2.0;

    for (var y = 1; y < height - 1; y++) {
      final cellY = y < halfH ? 0 : 1;
      for (var x = 1; x < width - 1; x++) {
        final cellX = x < halfW ? 0 : 1;
        final tl = luma[(y - 1) * width + (x - 1)];
        final tc = luma[(y - 1) * width + x];
        final tr = luma[(y - 1) * width + (x + 1)];
        final ml = luma[y * width + (x - 1)];
        final mr = luma[y * width + (x + 1)];
        final bl = luma[(y + 1) * width + (x - 1)];
        final bc = luma[(y + 1) * width + x];
        final br = luma[(y + 1) * width + (x + 1)];

        final gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
        final gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
        final mag = math.sqrt(gx * gx + gy * gy);
        totalGradMag += mag;
        gradCount++;

        if (mag < 6.0) continue;

        // Unsigned orientation in [0, pi)
        var angle = math.atan2(gy, gx);
        if (angle < 0) angle += math.pi;
        if (angle >= math.pi) angle -= math.pi;
        final orientBin = ((angle / math.pi) * 8).floor().clamp(0, 7);
        final cellIndex = cellY * 2 + cellX;
        hog[cellIndex * 8 + orientBin] += mag;
      }
    }

    double hogNormSq = 0;
    for (var i = 0; i < hog.length; i++) {
      hogNormSq += hog[i] * hog[i];
    }
    if (hogNormSq > 0) {
      final inv = 1.0 / math.sqrt(hogNormSq);
      for (var i = 0; i < hog.length; i++) {
        hog[i] *= inv;
      }
    }
    final edgeDensity = gradCount > 0
        ? (totalGradMag / (gradCount * 255.0)).clamp(0.0, 1.0)
        : 0.0;

    // 3. Perceptual dHash (9x8) + aHash (8x8) for original & flipped
    final grid9x8 = _downsampleLuma(luma, width, height, 9, 8);
    final grid8x8 = _downsampleLuma(luma, width, height, 8, 8);

    final dHash = _computeDHash(grid9x8, flipX: false);
    final dHashFlipped = _computeDHash(grid9x8, flipX: true);
    final aHash = _computeAHash(grid8x8, flipX: false);
    final aHashFlipped = _computeAHash(grid8x8, flipX: true);

    // 4. 4x4 Spatial Color Layout Grid (original & horizontally flipped)
    final spatial = _computeSpatialGrid(rgba, width, height, flipX: false);
    final spatialFlipped = _computeSpatialGrid(
      rgba,
      width,
      height,
      flipX: true,
    );

    return VisualSignature(
      key: key,
      colorHistogram: hist,
      hogVector: hog,
      dHash: dHash,
      dHashFlipped: dHashFlipped,
      aHash: aHash,
      aHashFlipped: aHashFlipped,
      spatialGrid: spatial,
      spatialGridFlipped: spatialFlipped,
      dominantColors: dominantColors,
      detectedColorName: detectedColorName,
      edgeDensity: edgeDensity,
    );
  }

  /// Compares two pixel-extracted [VisualSignature]s and returns an itemized
  /// similarity breakdown (Color Histogram + Sobel HOG + Perceptual Hash +
  /// 4x4 Spatial Layout).
  static PixelMatchBreakdown compare(
    VisualSignature query,
    VisualSignature candidate,
  ) {
    // 1. Color similarity: Bhattacharyya coefficient + cosine on 76-bin histogram
    double bhatta = 0;
    for (var i = 0; i < _totalColorBins; i++) {
      bhatta += math.sqrt(
        query.colorHistogram[i] * candidate.colorHistogram[i],
      );
    }
    final colorCos = _cosineSimilarity(
      query.colorHistogram,
      candidate.colorHistogram,
    );
    final rawColor = (0.65 * bhatta + 0.35 * colorCos).clamp(0.0, 1.0);

    // 2. Shape/edge similarity: 32-dim Sobel HOG cosine similarity
    final rawShape = _cosineSimilarity(
      query.hogVector,
      candidate.hogVector,
    ).clamp(0.0, 1.0);

    // 3. Perceptual hash structure similarity (orientation flip-invariant)
    final dSimOrig = _hashSimilarity(query.dHash, candidate.dHash);
    final dSimFlip = _hashSimilarity(query.dHash, candidate.dHashFlipped);
    final aSimOrig = _hashSimilarity(query.aHash, candidate.aHash);
    final aSimFlip = _hashSimilarity(query.aHash, candidate.aHashFlipped);
    final rawStructure =
        (0.55 * math.max(dSimOrig, dSimFlip) +
                0.45 * math.max(aSimOrig, aSimFlip))
            .clamp(0.0, 1.0);

    // 4. 4x4 Spatial layout similarity (orientation flip-invariant)
    final spOrig = _spatialSimilarity(query.spatialGrid, candidate.spatialGrid);
    final spFlip = _spatialSimilarity(
      query.spatialGrid,
      candidate.spatialGridFlipped,
    );
    final rawSpatial = math.max(spOrig, spFlip).clamp(0.0, 1.0);

    // Weighted fusion with calibration curve so identical/near-identical photos
    // score 85-99% and unrelated items score 15-52%.
    final linear =
        0.38 * rawColor +
        0.32 * rawShape +
        0.15 * rawStructure +
        0.15 * rawSpatial;

    // Penalize strong disagreement when both color and shape are weak
    final calibrated = (rawColor < 0.35 && rawShape < 0.55)
        ? linear * 0.78
        : linear;

    final overall = (calibrated * 100).round().clamp(5, 99);
    final colorPct = (rawColor * 100).round().clamp(0, 100);
    final shapePct = (rawShape * 100).round().clamp(0, 100);
    final structurePct = (rawStructure * 100).round().clamp(0, 100);
    final spatialPct = (rawSpatial * 100).round().clamp(0, 100);

    final String explanation;
    if (overall >= 82) {
      explanation =
          'High image similarity: color distribution ($colorPct%), edge geometry ($shapePct%), and spatial layout ($spatialPct%) align closely. This does not confirm item identity.';
    } else if (overall >= 62) {
      explanation =
          'Moderate image similarity: $colorPct% color similarity and $shapePct% shape alignment. Confirm item identity using private details.';
    } else if (colorPct >= 65 && shapePct < 55) {
      explanation =
          'Similar color tones ($colorPct%), but edge geometry ($shapePct%) and spatial structure ($spatialPct%) are weak.';
    } else if (shapePct >= 70 && colorPct < 45) {
      explanation =
          'Similar silhouette ($shapePct% shape similarity), but surface color profile ($colorPct%) differs substantially.';
    } else {
      explanation =
          'Low pixel correspondence across color ($colorPct%), edge shape ($shapePct%), and layout ($spatialPct%).';
    }

    return PixelMatchBreakdown(
      overallScore: overall,
      colorScore: colorPct,
      shapeScore: shapePct,
      structureScore: structurePct,
      spatialScore: spatialPct,
      explanation: explanation,
      queryPalette: query.dominantColors,
      candidatePalette: candidate.dominantColors,
    );
  }

  static int _colorBinIndex(int r, int g, int b) {
    final rf = r / 255.0;
    final gf = g / 255.0;
    final bf = b / 255.0;
    final maxC = math.max(rf, math.max(gf, bf));
    final minC = math.min(rf, math.min(gf, bf));
    final delta = maxC - minC;
    final sat = maxC == 0 ? 0.0 : delta / maxC;
    final val = maxC;

    // Achromatic pixels (black, charcoal, silver, white) go to dedicated bins
    if (sat < 0.14 || val < 0.13) {
      final aIdx = (val * _achromaticBins).floor().clamp(
        0,
        _achromaticBins - 1,
      );
      return _hueBins * _satBins * _valBins + aIdx;
    }

    double hue = 0;
    if (delta > 0) {
      if (maxC == rf) {
        hue = 60.0 * (((gf - bf) / delta) % 6);
      } else if (maxC == gf) {
        hue = 60.0 * (((bf - rf) / delta) + 2);
      } else {
        hue = 60.0 * (((rf - gf) / delta) + 4);
      }
      if (hue < 0) hue += 360.0;
    }

    final hBin = ((hue / 360.0) * _hueBins).floor().clamp(0, _hueBins - 1);
    final sBin = (((sat - 0.14) / 0.86) * _satBins).floor().clamp(
      0,
      _satBins - 1,
    );
    final vBin = (((val - 0.13) / 0.87) * _valBins).floor().clamp(
      0,
      _valBins - 1,
    );
    return (hBin * _satBins + sBin) * _valBins + vBin;
  }

  static Float64List _downsampleLuma(
    Float64List luma,
    int srcW,
    int srcH,
    int dstW,
    int dstH,
  ) {
    final out = Float64List(dstW * dstH);
    for (var dy = 0; dy < dstH; dy++) {
      final y0 = (dy * srcH / dstH).floor();
      final y1 = math.max(y0 + 1, ((dy + 1) * srcH / dstH).floor());
      for (var dx = 0; dx < dstW; dx++) {
        final x0 = (dx * srcW / dstW).floor();
        final x1 = math.max(x0 + 1, ((dx + 1) * srcW / dstW).floor());
        double sum = 0;
        int count = 0;
        for (var y = y0; y < y1 && y < srcH; y++) {
          for (var x = x0; x < x1 && x < srcW; x++) {
            sum += luma[y * srcW + x];
            count++;
          }
        }
        out[dy * dstW + dx] = count > 0 ? sum / count : 0;
      }
    }
    return out;
  }

  static Uint8List _computeDHash(Float64List grid9x8, {required bool flipX}) {
    final bits = Uint8List(64);
    int bit = 0;
    for (var y = 0; y < 8; y++) {
      for (var x = 0; x < 8; x++) {
        final lx = flipX ? (8 - x) : x;
        final rx = flipX ? (7 - x) : (x + 1);
        final left = grid9x8[y * 9 + lx];
        final right = grid9x8[y * 9 + rx];
        bits[bit] = left > right ? 1 : 0;
        bit++;
      }
    }
    return bits;
  }

  static Uint8List _computeAHash(Float64List grid8x8, {required bool flipX}) {
    double sum = 0;
    for (var i = 0; i < 64; i++) {
      sum += grid8x8[i];
    }
    final avg = sum / 64.0;
    final bits = Uint8List(64);
    int bit = 0;
    for (var y = 0; y < 8; y++) {
      for (var x = 0; x < 8; x++) {
        final sx = flipX ? (7 - x) : x;
        bits[bit] = grid8x8[y * 8 + sx] >= avg ? 1 : 0;
        bit++;
      }
    }
    return bits;
  }

  static Float64List _computeSpatialGrid(
    Uint8List rgba,
    int srcW,
    int srcH, {
    required bool flipX,
  }) {
    // 4x4 grid, 4 features per cell: normalized r, g, b, luma (64 total)
    const cells = 4;
    final out = Float64List(cells * cells * 4);
    for (var cy = 0; cy < cells; cy++) {
      final y0 = (cy * srcH / cells).floor();
      final y1 = math.max(y0 + 1, ((cy + 1) * srcH / cells).floor());
      for (var cx = 0; cx < cells; cx++) {
        final targetCx = flipX ? (cells - 1 - cx) : cx;
        final x0 = (cx * srcW / cells).floor();
        final x1 = math.max(x0 + 1, ((cx + 1) * srcW / cells).floor());
        double sr = 0, sg = 0, sb = 0, sl = 0;
        int count = 0;
        for (var y = y0; y < y1 && y < srcH; y++) {
          for (var x = x0; x < x1 && x < srcW; x++) {
            final off = (y * srcW + x) * 4;
            final r = rgba[off] / 255.0;
            final g = rgba[off + 1] / 255.0;
            final b = rgba[off + 2] / 255.0;
            sr += r;
            sg += g;
            sb += b;
            sl += 0.299 * r + 0.587 * g + 0.114 * b;
            count++;
          }
        }
        final base = (cy * cells + targetCx) * 4;
        if (count > 0) {
          out[base] = sr / count;
          out[base + 1] = sg / count;
          out[base + 2] = sb / count;
          out[base + 3] = sl / count;
        }
      }
    }
    return out;
  }

  static double _cosineSimilarity(Float64List a, Float64List b) {
    double dot = 0, na = 0, nb = 0;
    for (var i = 0; i < a.length; i++) {
      dot += a[i] * b[i];
      na += a[i] * a[i];
      nb += b[i] * b[i];
    }
    if (na == 0 || nb == 0) return 0;
    return (dot / (math.sqrt(na) * math.sqrt(nb))).clamp(0.0, 1.0);
  }

  static double _hashSimilarity(Uint8List a, Uint8List b) {
    final len = math.min(a.length, b.length);
    if (len == 0) return 0;
    int matches = 0;
    for (var i = 0; i < len; i++) {
      if (a[i] == b[i]) matches++;
    }
    return (matches / len).clamp(0.0, 1.0);
  }

  static double _spatialSimilarity(Float64List a, Float64List b) {
    double sumAbs = 0;
    for (var i = 0; i < a.length; i++) {
      sumAbs += (a[i] - b[i]).abs();
    }
    final meanDiff = sumAbs / a.length;
    return (1.0 - meanDiff * 1.9).clamp(0.0, 1.0);
  }

  static double _rgbDist(Color a, Color b) {
    final dr = ((a.r - b.r) * 255).abs();
    final dg = ((a.g - b.g) * 255).abs();
    final db = ((a.b - b.b) * 255).abs();
    return math.sqrt(dr * dr + dg * dg + db * db);
  }

  static String _nearestNamedColor(Color c) {
    NamedColor best = kItemColors.first;
    double bestDist = _rgbDist(c, best.color);
    for (final named in kItemColors.skip(1)) {
      final d = _rgbDist(c, named.color);
      if (d < bestDist) {
        best = named;
        bestDist = d;
      }
    }
    return best.name;
  }
}
