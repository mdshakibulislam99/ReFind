import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../data/campus_data.dart';
import '../models/refind_models.dart';
import '../services/supabase_image_search_service.dart';
import '../state/refind_store.dart';
import '../theme/refind_theme.dart';
import 'item_media.dart';

/// Handover Verification Pass that the owner and finder can review together.
Future<void> showHandoverPassSheet(
  BuildContext context, {
  required ReFindStore store,
  required ItemReport report,
}) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    backgroundColor: context.palette.surface,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
    ),
    builder: (ctx) => _HandoverPassContent(store: store, reportId: report.id),
  );
}

class _HandoverPassContent extends StatelessWidget {
  final ReFindStore store;
  final String reportId;

  const _HandoverPassContent({required this.store, required this.reportId});

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: store,
      builder: (context, _) {
        final report = store.findById(reportId);
        if (report == null) return const SizedBox.shrink();

        final p = context.palette;
        final handoverLocation = suggestedHandoverLocation(report);
        final code =
            report.handoverCode ??
            'HND-${report.caseCode.split('-').last}-0000';
        final isApproved = report.claimStatus == ClaimStatus.approved;
        final isReunited = report.status == ReportStatus.reunited;
        final statusColor = isReunited
            ? p.reunited
            : (isApproved ? p.found : p.amber);
        final statusLabel = isReunited
            ? 'Returned & Closed'
            : (isApproved
                  ? 'Approved for Pickup'
                  : 'Pending Owner Confirmation');

        return SafeArea(
          child: SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(20, 12, 20, 24),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Center(
                  child: Container(
                    width: 40,
                    height: 4,
                    decoration: BoxDecoration(
                      color: p.borderStrong,
                      borderRadius: BorderRadius.circular(4),
                    ),
                  ),
                ),
                const SizedBox(height: 16),
                Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Handover Pass',
                            style: ReFindTypography.display(
                              context,
                              size: 25,
                              weight: FontWeight.w700,
                              letterSpacing: -0.65,
                            ),
                          ),
                          const SizedBox(height: 3),
                          Text(
                            '$statusLabel · ${report.caseCode}',
                            style: ReFindTypography.body(
                              context,
                              size: 13.5,
                              weight: FontWeight.w700,
                              color: statusColor,
                            ),
                          ),
                        ],
                      ),
                    ),
                    IconButton(
                      onPressed: () => Navigator.of(context).pop(),
                      icon: Icon(Icons.close_rounded, color: p.muted),
                    ),
                  ],
                ),
                const SizedBox(height: 16),

                // High-contrast Pickup Verification Ticket
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(18),
                  decoration: BoxDecoration(
                    color: p.subtle,
                    borderRadius: BorderRadius.circular(20),
                    border: Border.all(color: p.borderStrong),
                  ),
                  child: Column(
                    children: [
                      // Deterministic 9x9 verification matrix derived from code
                      Container(
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: Colors.white,
                          borderRadius: BorderRadius.circular(14),
                          border: Border.all(color: p.border),
                        ),
                        child: CustomPaint(
                          size: const Size(132, 132),
                          painter: _HandoverCodeMatrixPainter(code: code),
                        ),
                      ),
                      const SizedBox(height: 14),
                      Text(
                        code,
                        style: ReFindTypography.mono(
                          context,
                          size: 24,
                          weight: FontWeight.w700,
                          color: p.ink,
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        'Show this code in person at $handoverLocation',
                        textAlign: TextAlign.center,
                        style: ReFindTypography.body(
                          context,
                          size: 12.5,
                          color: p.muted,
                        ),
                      ),
                      const SizedBox(height: 12),
                      OutlinedButton.icon(
                        onPressed: () async {
                          await Clipboard.setData(ClipboardData(text: code));
                          if (!context.mounted) return;
                          ScaffoldMessenger.of(context).showSnackBar(
                            SnackBar(
                              behavior: SnackBarBehavior.floating,
                              shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(12),
                              ),
                              content: Text('Pickup code $code copied.'),
                            ),
                          );
                        },
                        icon: const Icon(Icons.copy_rounded, size: 16),
                        label: const Text('Copy pickup code'),
                        style: OutlinedButton.styleFrom(
                          foregroundColor: p.ink,
                          side: BorderSide(color: p.borderStrong),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(11),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),

                const SizedBox(height: 16),

                // Item Summary Row
                Row(
                  children: [
                    SizedBox(
                      width: 54,
                      child: ItemMedia(
                        photo: report.photos.isNotEmpty
                            ? report.photos.first
                            : null,
                        category: report.category,
                        colorValue: report.colorValue,
                        colorName: report.colorName,
                        aspectRatio: 1,
                        borderRadius: BorderRadius.circular(12),
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            report.title,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: ReFindTypography.body(
                              context,
                              size: 14.5,
                              weight: FontWeight.w600,
                            ),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            formatReportPlaceLabel(report),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: ReFindTypography.body(
                              context,
                              size: 12.5,
                              color: p.muted,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),

                const SizedBox(height: 16),
                Divider(height: 1, color: p.border),
                const SizedBox(height: 14),

                Text(
                  'Safe pickup checklist',
                  style: ReFindTypography.body(
                    context,
                    size: 13,
                    weight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: 8),
                _CheckLine(text: 'Meet at $handoverLocation.'),
                const SizedBox(height: 6),
                const _CheckLine(
                  text:
                      'Match the pickup code and student ID before handing over.',
                ),
                const SizedBox(height: 6),
                _CheckLine(
                  text: report.isMine
                      ? 'Tap Confirm Returned below so both sides get a clean receipt.'
                      : 'The report owner will confirm once the item is safely returned.',
                ),

                const SizedBox(height: 18),

                Row(
                  children: [
                    Expanded(
                      child: SizedBox(
                        height: 46,
                        child: OutlinedButton(
                          onPressed: () {
                            Navigator.of(context).pop();
                            store.jumpToMapLocation(report.lat, report.lng);
                          },
                          style: OutlinedButton.styleFrom(
                            foregroundColor: p.ink,
                            side: BorderSide(color: p.borderStrong),
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(12),
                            ),
                          ),
                          child: const Text('Report location on map'),
                        ),
                      ),
                    ),
                    if (!isReunited && report.isMine) ...[
                      const SizedBox(width: 10),
                      Expanded(
                        child: SizedBox(
                          height: 46,
                          child: FilledButton(
                            onPressed: () async {
                              store.resolveReport(
                                report.id,
                                resolutionNote:
                                    'Verified with pickup code $code at $handoverLocation.',
                              );
                              final updated = store.findById(report.id);
                              if (updated != null &&
                                  SupabaseImageSearchService
                                      .instance
                                      .isConfigured) {
                                try {
                                  final indexed =
                                      await SupabaseImageSearchService.instance
                                          .indexReport(updated);
                                  store.persistReportPhotoPaths(
                                    indexed.id,
                                    indexed.photos,
                                  );
                                } catch (error) {
                                  if (context.mounted) {
                                    ScaffoldMessenger.of(context).showSnackBar(
                                      SnackBar(
                                        content: Text(
                                          error is ReportPhotoIndexingException
                                              ? error.toString()
                                              : 'Cloud report sync failed: $error',
                                        ),
                                      ),
                                    );
                                  }
                                }
                              }
                              if (context.mounted) {
                                Navigator.of(context).pop();
                              }
                            },
                            style: FilledButton.styleFrom(
                              backgroundColor: p.reunited,
                              foregroundColor: Colors.white,
                              shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(12),
                              ),
                            ),
                            child: const Text('Confirm returned'),
                          ),
                        ),
                      ),
                    ],
                  ],
                ),
              ],
            ),
          ),
        );
      },
    );
  }
}

class _CheckLine extends StatelessWidget {
  final String text;
  const _CheckLine({required this.text});

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(
          padding: const EdgeInsets.only(top: 2),
          child: Icon(
            Icons.check_circle_outline_rounded,
            size: 16,
            color: p.found,
          ),
        ),
        const SizedBox(width: 8),
        Expanded(
          child: Text(
            text,
            style: ReFindTypography.body(context, size: 12.5, color: p.muted),
          ),
        ),
      ],
    );
  }
}

/// Deterministic high-contrast visual verification matrix generated from the
/// handover code (finder patterns in 3 corners + code-derived bit grid).
class _HandoverCodeMatrixPainter extends CustomPainter {
  final String code;
  const _HandoverCodeMatrixPainter({required this.code});

  @override
  void paint(Canvas canvas, Size size) {
    const grid = 11;
    final cell = size.width / grid;
    final dark = Paint()..color = const Color(0xFF111827);

    void drawFinder(int ox, int oy) {
      for (var y = 0; y < 3; y++) {
        for (var x = 0; x < 3; x++) {
          final isBorder = x == 0 || y == 0 || x == 2 || y == 2;
          final isCenter = x == 1 && y == 1;
          if (isBorder || isCenter) {
            canvas.drawRect(
              Rect.fromLTWH((ox + x) * cell, (oy + y) * cell, cell, cell),
              dark,
            );
          }
        }
      }
    }

    drawFinder(0, 0);
    drawFinder(grid - 3, 0);
    drawFinder(0, grid - 3);

    int hash = 2166136261;
    for (final unit in code.codeUnits) {
      hash ^= unit;
      hash = (hash * 16777619) & 0xFFFFFFFF;
    }

    for (var y = 0; y < grid; y++) {
      for (var x = 0; x < grid; x++) {
        final inTopLeft = x < 4 && y < 4;
        final inTopRight = x >= grid - 4 && y < 4;
        final inBotLeft = x < 4 && y >= grid - 4;
        if (inTopLeft || inTopRight || inBotLeft) continue;

        final bitIdx = (y * grid + x) % 31;
        final mixed = (hash ^ (y * 73 + x * 31)) >> (bitIdx % 16);
        if ((mixed & 1) == 1) {
          canvas.drawRect(
            Rect.fromLTWH(x * cell + 0.5, y * cell + 0.5, cell - 1, cell - 1),
            dark,
          );
        }
      }
    }
  }

  @override
  bool shouldRepaint(covariant _HandoverCodeMatrixPainter oldDelegate) =>
      oldDelegate.code != code;
}
