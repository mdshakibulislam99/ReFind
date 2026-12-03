import 'package:flutter/material.dart';
import '../data/campus_data.dart';
import '../models/refind_models.dart';
import '../state/refind_store.dart';
import '../theme/refind_theme.dart';
import '../widgets/handover_pass_sheet.dart';
import '../widgets/item_media.dart';

/// Unified Activity & Notifications Center combining:
/// 1. Automatic match alerts (when new Found items match your Lost reports)
/// 2. Active claims, verification replies, and ready Pickup Passes
Future<void> showNotificationsSheet(
  BuildContext context, {
  required ReFindStore store,
  required void Function(ItemReport report) onOpenDetail,
}) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    backgroundColor: context.palette.surface,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
    ),
    builder: (ctx) => SizedBox(
      height: MediaQuery.of(ctx).size.height * 0.84,
      child: _NotificationsBody(store: store, onOpenDetail: onOpenDetail),
    ),
  );
}

class _NotificationsBody extends StatelessWidget {
  final ReFindStore store;
  final void Function(ItemReport report) onOpenDetail;

  const _NotificationsBody({required this.store, required this.onOpenDetail});

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: store,
      builder: (context, _) {
        final p = context.palette;
        final alerts = store.autoMatchAlerts;
        final activeClaims = store.reports
            .where(
              (r) =>
                  !r.flagged &&
                  r.status == ReportStatus.open &&
                  (r.claimStatus != ClaimStatus.none ||
                      r.messages.isNotEmpty ||
                      r.verifiedByCurrentUser),
            )
            .toList();

        return Column(
          children: [
            const SizedBox(height: 10),
            Container(
              width: 40,
              height: 4,
              decoration: BoxDecoration(
                color: p.borderStrong,
                borderRadius: BorderRadius.circular(4),
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 14, 12, 10),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Activity & Alerts',
                          style: ReFindTypography.display(
                            context,
                            size: 24,
                            weight: FontWeight.w700,
                            letterSpacing: -0.6,
                          ),
                        ),
                        const SizedBox(height: 3),
                        Text(
                          'Auto-matches for your lost items and active handover claims.',
                          style: ReFindTypography.body(
                            context,
                            size: 13.5,
                            color: p.muted,
                          ),
                        ),
                      ],
                    ),
                  ),
                  if (store.unreadAutoMatchCount > 0)
                    TextButton(
                      onPressed: store.markAllAlertsRead,
                      child: const Text('Mark read'),
                    ),
                  IconButton(
                    onPressed: () => Navigator.of(context).pop(),
                    icon: Icon(Icons.close_rounded, color: p.muted),
                  ),
                ],
              ),
            ),
            Divider(height: 1, color: p.border),
            Expanded(
              child: (alerts.isEmpty && activeClaims.isEmpty)
                  ? Center(
                      child: Padding(
                        padding: const EdgeInsets.all(28),
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Icon(
                              Icons.notifications_none_rounded,
                              size: 36,
                              color: p.muted,
                            ),
                            const SizedBox(height: 12),
                            Text(
                              'You are all caught up',
                              style: ReFindTypography.display(
                                context,
                                size: 18,
                              ),
                            ),
                            const SizedBox(height: 6),
                            Text(
                              'Whenever a newly found item matches one of your lost reports, or a claim updates, it appears right here.',
                              textAlign: TextAlign.center,
                              style: ReFindTypography.body(
                                context,
                                size: 13,
                                color: p.muted,
                              ),
                            ),
                          ],
                        ),
                      ),
                    )
                  : ListView(
                      padding: const EdgeInsets.fromLTRB(20, 14, 20, 24),
                      children: [
                        if (alerts.isNotEmpty) ...[
                          Text(
                            'Automatic Matches (${alerts.length})',
                            style: ReFindTypography.body(
                              context,
                              size: 13,
                              weight: FontWeight.w700,
                              color: p.muted,
                            ),
                          ),
                          const SizedBox(height: 8),
                          ...alerts.map((alert) {
                            final lost = store.findById(alert.lostReportId);
                            final found = store.findById(alert.foundReportId);
                            if (lost == null || found == null) {
                              return const SizedBox.shrink();
                            }
                            return Container(
                              margin: const EdgeInsets.only(bottom: 10),
                              decoration: BoxDecoration(
                                color: alert.isRead
                                    ? p.subtle
                                    : p.found.withValues(alpha: 0.08),
                                borderRadius: BorderRadius.circular(16),
                                border: Border.all(
                                  color: alert.isRead
                                      ? p.border
                                      : p.found.withValues(alpha: 0.35),
                                ),
                              ),
                              child: InkWell(
                                borderRadius: BorderRadius.circular(16),
                                onTap: () {
                                  Navigator.of(context).pop();
                                  store.jumpToMatchPair(lost.id, found.id);
                                },
                                child: Padding(
                                  padding: const EdgeInsets.all(12),
                                  child: Row(
                                    children: [
                                      SizedBox(
                                        width: 48,
                                        child: ItemMedia(
                                          photo: found.photos.isNotEmpty
                                              ? found.photos.first
                                              : null,
                                          category: found.category,
                                          colorValue: found.colorValue,
                                          colorName: found.colorName,
                                          aspectRatio: 1,
                                          borderRadius: BorderRadius.circular(
                                            10,
                                          ),
                                        ),
                                      ),
                                      const SizedBox(width: 12),
                                      Expanded(
                                        child: Column(
                                          crossAxisAlignment:
                                              CrossAxisAlignment.start,
                                          children: [
                                            Text(
                                              '${alert.score}% match · ${found.title}',
                                              maxLines: 1,
                                              overflow: TextOverflow.ellipsis,
                                              style: ReFindTypography.body(
                                                context,
                                                size: 13.5,
                                                weight: FontWeight.w700,
                                              ),
                                            ),
                                            const SizedBox(height: 2),
                                            Text(
                                              'For lost "${lost.title}" · ${alert.reason}',
                                              maxLines: 2,
                                              overflow: TextOverflow.ellipsis,
                                              style: ReFindTypography.body(
                                                context,
                                                size: 12,
                                                color: p.muted,
                                              ),
                                            ),
                                          ],
                                        ),
                                      ),
                                      IconButton(
                                        tooltip: 'Dismiss',
                                        onPressed: () =>
                                            store.dismissAlert(alert.id),
                                        icon: Icon(
                                          Icons.close_rounded,
                                          size: 18,
                                          color: p.muted,
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                              ),
                            );
                          }),
                          const SizedBox(height: 14),
                        ],
                        if (activeClaims.isNotEmpty) ...[
                          Text(
                            'Claims & Handovers (${activeClaims.length})',
                            style: ReFindTypography.body(
                              context,
                              size: 13,
                              weight: FontWeight.w700,
                              color: p.muted,
                            ),
                          ),
                          const SizedBox(height: 8),
                          ...activeClaims.map((r) {
                            final hasPass = r.handoverCode != null;
                            final statusText =
                                r.claimStatus == ClaimStatus.approved
                                ? 'Pickup approved · ${r.handoverCode}'
                                : (r.claimStatus == ClaimStatus.pending
                                      ? 'Claim awaiting review'
                                      : '${r.messages.length} handover messages');
                            return Container(
                              margin: const EdgeInsets.only(bottom: 10),
                              padding: const EdgeInsets.all(12),
                              decoration: BoxDecoration(
                                color: p.subtle,
                                borderRadius: BorderRadius.circular(16),
                                border: Border.all(color: p.border),
                              ),
                              child: Column(
                                children: [
                                  InkWell(
                                    onTap: () {
                                      Navigator.of(context).pop();
                                      onOpenDetail(r);
                                    },
                                    child: Row(
                                      children: [
                                        SizedBox(
                                          width: 48,
                                          child: ItemMedia(
                                            photo: r.photos.isNotEmpty
                                                ? r.photos.first
                                                : null,
                                            category: r.category,
                                            colorValue: r.colorValue,
                                            colorName: r.colorName,
                                            aspectRatio: 1,
                                            borderRadius: BorderRadius.circular(
                                              10,
                                            ),
                                          ),
                                        ),
                                        const SizedBox(width: 12),
                                        Expanded(
                                          child: Column(
                                            crossAxisAlignment:
                                                CrossAxisAlignment.start,
                                            children: [
                                              Text(
                                                r.title,
                                                maxLines: 1,
                                                overflow: TextOverflow.ellipsis,
                                                style: ReFindTypography.body(
                                                  context,
                                                  size: 13.5,
                                                  weight: FontWeight.w600,
                                                ),
                                              ),
                                              const SizedBox(height: 2),
                                              Text(
                                                '$statusText · ${formatReportPlaceLabel(r, short: true)}',
                                                maxLines: 1,
                                                overflow: TextOverflow.ellipsis,
                                                style: ReFindTypography.body(
                                                  context,
                                                  size: 12,
                                                  color: p.muted,
                                                ),
                                              ),
                                            ],
                                          ),
                                        ),
                                        Icon(
                                          Icons.chevron_right_rounded,
                                          size: 20,
                                          color: p.muted,
                                        ),
                                      ],
                                    ),
                                  ),
                                  if (hasPass) ...[
                                    const SizedBox(height: 10),
                                    SizedBox(
                                      width: double.infinity,
                                      height: 38,
                                      child: OutlinedButton.icon(
                                        onPressed: () {
                                          Navigator.of(context).pop();
                                          showHandoverPassSheet(
                                            context,
                                            store: store,
                                            report: r,
                                          );
                                        },
                                        icon: const Icon(
                                          Icons.qr_code_2_rounded,
                                          size: 17,
                                        ),
                                        label: Text(
                                          'Open Handover Pass (${r.handoverCode})',
                                        ),
                                        style: OutlinedButton.styleFrom(
                                          foregroundColor: p.ink,
                                          side: BorderSide(
                                            color: p.borderStrong,
                                          ),
                                          shape: RoundedRectangleBorder(
                                            borderRadius: BorderRadius.circular(
                                              10,
                                            ),
                                          ),
                                        ),
                                      ),
                                    ),
                                  ],
                                ],
                              ),
                            );
                          }),
                        ],
                      ],
                    ),
            ),
          ],
        );
      },
    );
  }
}
