import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../data/campus_data.dart';
import '../models/refind_models.dart';
import '../services/supabase_image_search_service.dart';
import '../state/refind_store.dart';
import '../theme/refind_theme.dart';
import 'handover_pass_sheet.dart';
import 'item_media.dart';
import 'report_modal.dart';

Future<void> showCaseDetailSheet(
  BuildContext context, {
  required ReFindStore store,
  required String reportId,
  required Future<UserProfile?> Function() onRequireAccount,
}) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    backgroundColor: context.palette.surface,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
    ),
    builder: (context) => SizedBox(
      height: MediaQuery.of(context).size.height * 0.92,
      child: _CaseDetailBody(
        store: store,
        reportId: reportId,
        onRequireAccount: onRequireAccount,
      ),
    ),
  );
}

class _CaseDetailBody extends StatefulWidget {
  final ReFindStore store;
  final String reportId;
  final Future<UserProfile?> Function() onRequireAccount;

  const _CaseDetailBody({
    required this.store,
    required this.reportId,
    required this.onRequireAccount,
  });

  @override
  State<_CaseDetailBody> createState() => _CaseDetailBodyState();
}

class _CaseDetailBodyState extends State<_CaseDetailBody> {
  int _photoIndex = 0;
  final _verifyCtrl = TextEditingController();
  final _msgCtrl = TextEditingController();
  String? _selectedDesk;
  String? _verifyError;

  @override
  void dispose() {
    _verifyCtrl.dispose();
    _msgCtrl.dispose();
    super.dispose();
  }

  void _showToast(String text) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        behavior: SnackBarBehavior.floating,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
        content: Text(text),
      ),
    );
  }

  Future<void> _requireAccount() async {
    await widget.onRequireAccount();
    if (mounted) setState(() {});
  }

  Future<void> _copySummary(ItemReport report) async {
    final coordinates = report.isMine
        ? '\nCoordinates: ${report.lat.toStringAsFixed(5)}, ${report.lng.toStringAsFixed(5)}'
        : '';
    final summary =
        '[${report.caseCode}] ${report.type == ReportType.lost ? 'LOST' : 'FOUND'}: '
        '${report.title} (${report.category.label}, ${report.colorName})\n'
        'Location: ${formatReportPlaceLabel(report)}$coordinates';
    await Clipboard.setData(ClipboardData(text: summary));
    _showToast('Case summary copied to clipboard.');
  }

  Future<void> _confirmDelete(ItemReport report) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Delete report?'),
        content: Text(
          'Remove ${report.caseCode} (${report.title}) from ReFind? This cannot be undone.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(ctx).pop(true),
            style: FilledButton.styleFrom(
              backgroundColor: context.palette.lost,
              foregroundColor: Colors.white,
            ),
            child: const Text('Delete'),
          ),
        ],
      ),
    );
    if (confirmed == true && mounted) {
      final cloud = SupabaseImageSearchService.instance;
      if (cloud.isConfigured) {
        try {
          await cloud.deleteReport(report.id);
        } catch (error) {
          if (mounted) {
            _showToast('Cloud deletion failed; report was kept: $error');
          }
          return;
        }
      }
      widget.store.deleteReport(report.id);
      if (!mounted) return;
      Navigator.of(context).pop();
      _showToast('${report.caseCode} removed.');
    }
  }

  Future<void> _confirmResolve(ItemReport report) async {
    final noteCtrl = TextEditingController(
      text:
          'Ownership verified and safely returned at ${suggestedHandoverLocation(report)}.',
    );
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Mark as reunited?'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'Confirm this item has been returned to its rightful owner.',
            ),
            const SizedBox(height: 12),
            TextField(
              controller: noteCtrl,
              maxLines: 2,
              decoration: const InputDecoration(labelText: 'Handover note'),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(ctx).pop(true),
            style: FilledButton.styleFrom(
              backgroundColor: context.palette.reunited,
              foregroundColor: Colors.white,
            ),
            child: const Text('Confirm reunited'),
          ),
        ],
      ),
    );
    final note = noteCtrl.text;
    noteCtrl.dispose();
    if (confirmed == true && mounted) {
      widget.store.resolveReport(report.id, resolutionNote: note);
      await _syncCloudReport(report.id);
      if (!mounted) return;
      _showToast('${report.caseCode} marked reunited.');
    }
  }

  Future<void> _syncCloudReport(String reportId) async {
    if (!SupabaseImageSearchService.instance.isConfigured) return;
    final report = widget.store.findById(reportId);
    if (report == null) return;
    try {
      final indexed = await SupabaseImageSearchService.instance.indexReport(
        report,
      );
      widget.store.persistReportPhotoPaths(indexed.id, indexed.photos);
    } catch (error) {
      if (mounted) {
        _showToast(
          error is ReportPhotoIndexingException
              ? error.toString()
              : 'Cloud report sync failed: $error',
        );
      }
    }
  }

  Future<void> _openFlagDialog(ItemReport report) async {
    final reasons = [
      'Duplicate or spam listing',
      'Incorrect location',
      'Inappropriate or unsafe content',
    ];
    String selected = reasons.first;

    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialogState) => AlertDialog(
          title: const Text('Report listing'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: reasons
                .map(
                  (reason) => ListTile(
                    dense: true,
                    contentPadding: EdgeInsets.zero,
                    leading: Icon(
                      selected == reason
                          ? Icons.radio_button_checked_rounded
                          : Icons.radio_button_off_rounded,
                      size: 20,
                      color: selected == reason
                          ? context.palette.brand
                          : context.palette.muted,
                    ),
                    title: Text(reason),
                    onTap: () => setDialogState(() => selected = reason),
                  ),
                )
                .toList(),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(ctx).pop(false),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () => Navigator.of(ctx).pop(true),
              style: FilledButton.styleFrom(
                backgroundColor: context.palette.lost,
                foregroundColor: Colors.white,
              ),
              child: const Text('Submit flag'),
            ),
          ],
        ),
      ),
    );

    if (confirmed == true && mounted) {
      widget.store.flagReport(report.id, reason: selected);
      await _syncCloudReport(report.id);
      if (!mounted) return;
      Navigator.of(context).pop();
      _showToast('Listing flagged and hidden from your feed.');
    }
  }

  Future<void> _editReport(ItemReport report) async {
    final updated = await showReportModal(
      context,
      store: widget.store,
      initialType: report.type,
      editingReport: report,
    );
    if (updated != null && mounted) {
      _showToast('${updated.caseCode} updated.');
    }
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: widget.store,
      builder: (context, _) {
        final report = widget.store.findById(widget.reportId);
        if (report == null) return const SizedBox.shrink();

        final p = context.palette;
        final placeLabel = formatReportPlaceLabel(report);
        final locationLabel = report.isMine
            ? '$placeLabel (${report.lat.toStringAsFixed(5)}, ${report.lng.toStringAsFixed(5)})'
            : placeLabel;
        final zone = getCampusZone(report.buildingId);
        final isReunited = report.status == ReportStatus.reunited;
        final supportsHandover = report.type == ReportType.found;
        final unlocked =
            supportsHandover &&
            (report.isMine || report.verifiedByCurrentUser || isReunited);
        final isInKnownCampusArea =
            geoDistanceMeters(report.lat, report.lng, zone.lat, zone.lng) <=
            1000;
        final safeDesks = isInKnownCampusArea
            ? kCampusZones
                  .where((z) => z.safeHandoverDesk != null)
                  .map((z) => z.safeHandoverDesk!)
                  .take(4)
                  .toList()
            : const <String>[];

        return Padding(
          padding: EdgeInsets.only(
            bottom: MediaQuery.of(context).viewInsets.bottom,
          ),
          child: Column(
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

              // Compact Sheet Header with Overflow Actions
              Padding(
                padding: const EdgeInsets.fromLTRB(20, 10, 8, 10),
                child: Row(
                  children: [
                    Text(
                      isReunited
                          ? 'Reunited'
                          : (report.type == ReportType.lost ? 'Lost' : 'Found'),
                      style: ReFindTypography.body(
                        context,
                        size: 13,
                        weight: FontWeight.w700,
                        color: isReunited
                            ? p.reunited
                            : (report.type == ReportType.lost
                                  ? p.lost
                                  : p.found),
                      ),
                    ),
                    Expanded(
                      child: Text(
                        ' · ${report.caseCode}',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: ReFindTypography.body(
                          context,
                          size: 12.5,
                          color: p.muted,
                        ),
                      ),
                    ),
                    IconButton(
                      tooltip: widget.store.isSaved(report.id)
                          ? 'Remove from watchlist'
                          : 'Save to watchlist',
                      onPressed: () {
                        final wasSaved = widget.store.isSaved(report.id);
                        widget.store.toggleSaved(report.id);
                        _showToast(
                          wasSaved
                              ? 'Removed from watchlist.'
                              : 'Saved to your watchlist.',
                        );
                      },
                      icon: Icon(
                        widget.store.isSaved(report.id)
                            ? Icons.bookmark_rounded
                            : Icons.bookmark_border_rounded,
                        size: 20,
                        color: widget.store.isSaved(report.id)
                            ? p.brand
                            : p.muted,
                      ),
                    ),
                    PopupMenuButton<String>(
                      tooltip: 'Case actions',
                      color: p.surface,
                      icon: Icon(Icons.more_horiz_rounded, color: p.muted),
                      onSelected: (action) {
                        if (action == 'copy') {
                          _copySummary(report);
                        } else if (action == 'edit') {
                          _editReport(report);
                        } else if (action == 'delete') {
                          _confirmDelete(report);
                        } else if (action == 'flag') {
                          _openFlagDialog(report);
                        }
                      },
                      itemBuilder: (ctx) => [
                        const PopupMenuItem(
                          value: 'copy',
                          child: Row(
                            children: [
                              Icon(Icons.copy_rounded, size: 18),
                              SizedBox(width: 10),
                              Text('Copy case summary'),
                            ],
                          ),
                        ),
                        if (report.isMine && !isReunited)
                          const PopupMenuItem(
                            value: 'edit',
                            child: Row(
                              children: [
                                Icon(Icons.edit_outlined, size: 18),
                                SizedBox(width: 10),
                                Text('Edit report'),
                              ],
                            ),
                          ),
                        if (report.isMine)
                          PopupMenuItem(
                            value: 'delete',
                            child: Row(
                              children: [
                                Icon(
                                  Icons.delete_outline_rounded,
                                  size: 18,
                                  color: p.lost,
                                ),
                                const SizedBox(width: 10),
                                Text(
                                  'Delete report',
                                  style: TextStyle(color: p.lost),
                                ),
                              ],
                            ),
                          )
                        else
                          PopupMenuItem(
                            value: 'flag',
                            child: Row(
                              children: [
                                Icon(
                                  Icons.flag_outlined,
                                  size: 18,
                                  color: p.lost,
                                ),
                                const SizedBox(width: 10),
                                Text(
                                  'Report listing',
                                  style: TextStyle(color: p.lost),
                                ),
                              ],
                            ),
                          ),
                      ],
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
                child: SingleChildScrollView(
                  padding: const EdgeInsets.fromLTRB(20, 16, 20, 24),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      // Swipeable Photo Carousel
                      if (report.photos.length > 1) ...[
                        AspectRatio(
                          aspectRatio: 16 / 10,
                          child: ClipRRect(
                            borderRadius: BorderRadius.circular(16),
                            child: PageView.builder(
                              itemCount: report.photos.length,
                              onPageChanged: (idx) =>
                                  setState(() => _photoIndex = idx),
                              itemBuilder: (context, idx) => ItemMedia(
                                photo: report.photos[idx],
                                category: report.category,
                                colorValue: report.colorValue,
                                colorName: report.colorName,
                                aspectRatio: 16 / 10,
                              ),
                            ),
                          ),
                        ),
                        const SizedBox(height: 8),
                        Row(
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: List.generate(report.photos.length, (i) {
                            return Container(
                              width: i == _photoIndex ? 16 : 6,
                              height: 6,
                              margin: const EdgeInsets.symmetric(horizontal: 3),
                              decoration: BoxDecoration(
                                color: i == _photoIndex
                                    ? p.brand
                                    : p.borderStrong,
                                borderRadius: BorderRadius.circular(4),
                              ),
                            );
                          }),
                        ),
                      ] else
                        ItemMedia(
                          photo: report.photos.isNotEmpty
                              ? report.photos.first
                              : null,
                          category: report.category,
                          colorValue: report.colorValue,
                          colorName: report.colorName,
                          aspectRatio: 16 / 10,
                          borderRadius: BorderRadius.circular(16),
                        ),

                      const SizedBox(height: 16),
                      Text(
                        report.title,
                        style: ReFindTypography.display(
                          context,
                          size: 25,
                          weight: FontWeight.w700,
                          height: 1.14,
                          letterSpacing: -0.6,
                        ),
                      ),
                      const SizedBox(height: 8),
                      Text(
                        report.description,
                        style: ReFindTypography.body(
                          context,
                          size: 14.5,
                          color: p.muted,
                        ),
                      ),

                      const SizedBox(height: 16),
                      Container(
                        width: double.infinity,
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: p.subtle,
                          borderRadius: BorderRadius.circular(12),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            _ReportTimestamp(
                              icon: Icons.schedule_rounded,
                              label:
                                  'Posted ${formatDateTime(report.createdAt)} '
                                  '(${formatRelativeTime(report.createdAt)})',
                            ),
                            const SizedBox(height: 8),
                            _ReportTimestamp(
                              icon: Icons.event_outlined,
                              label:
                                  '${report.type == ReportType.lost ? 'Lost' : 'Found'} '
                                  '${formatDateTime(report.occurredAt)}',
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 16),

                      // Clean Native Key-Value Spec Rows
                      Container(
                        decoration: BoxDecoration(
                          color: p.subtle,
                          borderRadius: BorderRadius.circular(14),
                        ),
                        child: Column(
                          children: [
                            _SpecRow(
                              icon: Icons.place_outlined,
                              label: 'Location',
                              value: locationLabel,
                            ),
                            Divider(height: 1, color: p.border),
                            _SpecRow(
                              icon: Icons.category_outlined,
                              label: 'Details',
                              value:
                                  '${report.category.label} · ${report.colorName} · ${report.brand}',
                            ),
                            Divider(height: 1, color: p.border),
                            _SpecRow(
                              icon: Icons.person_outline_rounded,
                              label: 'Posted by',
                              value: report.isMine
                                  ? '${report.reporterName} (You)'
                                  : report.reporterName,
                            ),
                          ],
                        ),
                      ),

                      const SizedBox(height: 14),

                      // Action Row
                      if (!isReunited)
                        Row(
                          children: [
                            Expanded(
                              child: SizedBox(
                                height: 44,
                                child: OutlinedButton.icon(
                                  onPressed: () {
                                    Navigator.of(context).pop();
                                    widget.store.jumpToMatch(report);
                                  },
                                  icon: const Icon(
                                    Icons.center_focus_strong_outlined,
                                    size: 18,
                                  ),
                                  label: const Text('Visual match'),
                                  style: OutlinedButton.styleFrom(
                                    foregroundColor: p.brand,
                                    side: BorderSide(color: p.borderStrong),
                                    shape: RoundedRectangleBorder(
                                      borderRadius: BorderRadius.circular(12),
                                    ),
                                  ),
                                ),
                              ),
                            ),
                            if (unlocked && report.isMine) ...[
                              const SizedBox(width: 10),
                              Expanded(
                                child: SizedBox(
                                  height: 44,
                                  child: FilledButton(
                                    onPressed: () => _confirmResolve(report),
                                    style: FilledButton.styleFrom(
                                      backgroundColor: p.reunited,
                                      foregroundColor: Colors.white,
                                      shape: RoundedRectangleBorder(
                                        borderRadius: BorderRadius.circular(12),
                                      ),
                                    ),
                                    child: const Text('Mark reunited'),
                                  ),
                                ),
                              ),
                            ],
                          ],
                        )
                      else
                        Container(
                          width: double.infinity,
                          padding: const EdgeInsets.all(14),
                          decoration: BoxDecoration(
                            color: p.reunited.withValues(alpha: 0.1),
                            borderRadius: BorderRadius.circular(13),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                report.resolutionNote ??
                                    'Verified and safely returned.',
                                style: ReFindTypography.body(
                                  context,
                                  size: 13.5,
                                  weight: FontWeight.w500,
                                  color: p.reunited,
                                ),
                              ),
                              if (report.isMine) ...[
                                const SizedBox(height: 10),
                                OutlinedButton.icon(
                                  onPressed: () {
                                    widget.store.reopenReport(report.id);
                                    unawaited(_syncCloudReport(report.id));
                                    _showToast('${report.caseCode} reopened.');
                                  },
                                  icon: const Icon(
                                    Icons.refresh_rounded,
                                    size: 16,
                                  ),
                                  label: const Text('Reopen case'),
                                  style: OutlinedButton.styleFrom(
                                    foregroundColor: p.ink,
                                    side: BorderSide(color: p.borderStrong),
                                    shape: RoundedRectangleBorder(
                                      borderRadius: BorderRadius.circular(10),
                                    ),
                                  ),
                                ),
                              ],
                            ],
                          ),
                        ),

                      // Handover Code / Claim Review Card
                      if (supportsHandover &&
                          !isReunited &&
                          (report.handoverCode != null ||
                              report.claimStatus != ClaimStatus.none)) ...[
                        const SizedBox(height: 14),
                        Container(
                          width: double.infinity,
                          padding: const EdgeInsets.all(14),
                          decoration: BoxDecoration(
                            color: report.claimStatus == ClaimStatus.approved
                                ? p.found.withValues(alpha: 0.09)
                                : p.brand.withValues(alpha: 0.08),
                            borderRadius: BorderRadius.circular(14),
                            border: Border.all(
                              color: report.claimStatus == ClaimStatus.approved
                                  ? p.found.withValues(alpha: 0.35)
                                  : p.brand.withValues(alpha: 0.25),
                            ),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                children: [
                                  Icon(
                                    report.claimStatus == ClaimStatus.approved
                                        ? Icons.verified_rounded
                                        : Icons.pending_actions_rounded,
                                    size: 18,
                                    color:
                                        report.claimStatus ==
                                            ClaimStatus.approved
                                        ? p.found
                                        : p.brand,
                                  ),
                                  const SizedBox(width: 8),
                                  Expanded(
                                    child: Text(
                                      report.claimStatus == ClaimStatus.approved
                                          ? 'Claim approved · Ready for safe handover'
                                          : 'Verification submitted · Pending confirmation',
                                      style: ReFindTypography.body(
                                        context,
                                        size: 13,
                                        weight: FontWeight.w700,
                                        color:
                                            report.claimStatus ==
                                                ClaimStatus.approved
                                            ? p.found
                                            : p.brand,
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                              if (report.handoverCode != null) ...[
                                const SizedBox(height: 8),
                                Row(
                                  children: [
                                    Text(
                                      'Pickup code: ',
                                      style: ReFindTypography.body(
                                        context,
                                        size: 12.5,
                                        color: p.muted,
                                      ),
                                    ),
                                    Text(
                                      report.handoverCode!,
                                      style: ReFindTypography.mono(
                                        context,
                                        size: 13,
                                        weight: FontWeight.w700,
                                        color: p.ink,
                                      ),
                                    ),
                                    const Spacer(),
                                    InkWell(
                                      onTap: () async {
                                        await Clipboard.setData(
                                          ClipboardData(
                                            text: report.handoverCode!,
                                          ),
                                        );
                                        _showToast('Pickup code copied.');
                                      },
                                      borderRadius: BorderRadius.circular(6),
                                      child: Padding(
                                        padding: const EdgeInsets.symmetric(
                                          horizontal: 6,
                                          vertical: 3,
                                        ),
                                        child: Text(
                                          'Copy',
                                          style: ReFindTypography.body(
                                            context,
                                            size: 12,
                                            weight: FontWeight.w600,
                                            color: p.brand,
                                          ),
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 10),
                                SizedBox(
                                  width: double.infinity,
                                  height: 40,
                                  child: FilledButton.icon(
                                    onPressed: () => showHandoverPassSheet(
                                      context,
                                      store: widget.store,
                                      report: report,
                                    ),
                                    icon: const Icon(
                                      Icons.qr_code_2_rounded,
                                      size: 18,
                                    ),
                                    label: const Text('Open Handover Pass'),
                                    style: FilledButton.styleFrom(
                                      backgroundColor: p.primaryButtonBg,
                                      foregroundColor: p.primaryButtonFg,
                                      shape: RoundedRectangleBorder(
                                        borderRadius: BorderRadius.circular(10),
                                      ),
                                    ),
                                  ),
                                ),
                              ],
                              if (report.isMine &&
                                  report.claimStatus ==
                                      ClaimStatus.pending) ...[
                                const SizedBox(height: 10),
                                Row(
                                  children: [
                                    Expanded(
                                      child: SizedBox(
                                        height: 38,
                                        child: FilledButton(
                                          onPressed: () {
                                            widget.store.approveClaim(
                                              report.id,
                                            );
                                            _showToast(
                                              'Claim approved with pickup code.',
                                            );
                                          },
                                          style: FilledButton.styleFrom(
                                            backgroundColor: p.found,
                                            foregroundColor: Colors.white,
                                            shape: RoundedRectangleBorder(
                                              borderRadius:
                                                  BorderRadius.circular(10),
                                            ),
                                          ),
                                          child: const Text('Approve claim'),
                                        ),
                                      ),
                                    ),
                                    const SizedBox(width: 8),
                                    Expanded(
                                      child: SizedBox(
                                        height: 38,
                                        child: OutlinedButton(
                                          onPressed: () {
                                            widget.store.rejectClaim(report.id);
                                            _showToast(
                                              'Requested clearer verification detail.',
                                            );
                                          },
                                          style: OutlinedButton.styleFrom(
                                            foregroundColor: p.ink,
                                            side: BorderSide(
                                              color: p.borderStrong,
                                            ),
                                            shape: RoundedRectangleBorder(
                                              borderRadius:
                                                  BorderRadius.circular(10),
                                            ),
                                          ),
                                          child: const Text('Request detail'),
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                              ],
                            ],
                          ),
                        ),
                      ],

                      const SizedBox(height: 22),

                      // Verification Gate or Handover Chat (Unified Light/Dark Theme)
                      if (supportsHandover &&
                          !unlocked &&
                          !widget.store.isSignedIn)
                        Container(
                          padding: const EdgeInsets.all(16),
                          decoration: BoxDecoration(
                            color: p.subtle,
                            borderRadius: BorderRadius.circular(16),
                            border: Border.all(color: p.border),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                'Sign in to claim this item',
                                style: ReFindTypography.body(
                                  context,
                                  size: 14,
                                  weight: FontWeight.w700,
                                ),
                              ),
                              const SizedBox(height: 8),
                              Text(
                                'Create an account or sign in to submit ownership details and contact the finder.',
                                style: ReFindTypography.body(
                                  context,
                                  size: 13,
                                  color: p.muted,
                                ),
                              ),
                              const SizedBox(height: 12),
                              SizedBox(
                                width: double.infinity,
                                height: 44,
                                child: FilledButton(
                                  onPressed: _requireAccount,
                                  child: const Text(
                                    'Create account or sign in',
                                  ),
                                ),
                              ),
                            ],
                          ),
                        )
                      else if (supportsHandover && !unlocked)
                        Container(
                          padding: const EdgeInsets.all(16),
                          decoration: BoxDecoration(
                            color: p.subtle,
                            borderRadius: BorderRadius.circular(16),
                            border: Border.all(color: p.border),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                children: [
                                  Icon(
                                    Icons.lock_outline_rounded,
                                    size: 18,
                                    color: p.brand,
                                  ),
                                  const SizedBox(width: 8),
                                  Expanded(
                                    child: Text(
                                      'Verify ownership to chat',
                                      style: ReFindTypography.body(
                                        context,
                                        size: 14,
                                        weight: FontWeight.w700,
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 8),
                              Text(
                                report.verificationQuestion,
                                style: ReFindTypography.body(
                                  context,
                                  size: 13.5,
                                ),
                              ),
                              const SizedBox(height: 12),
                              TextField(
                                controller: _verifyCtrl,
                                onChanged: (_) {
                                  if (_verifyError != null) {
                                    setState(() => _verifyError = null);
                                  }
                                },
                                decoration: InputDecoration(
                                  fillColor: p.surface,
                                  hintText: 'Write your private detail…',
                                  errorText: _verifyError,
                                ),
                              ),
                              const SizedBox(height: 10),
                              SizedBox(
                                width: double.infinity,
                                height: 46,
                                child: FilledButton(
                                  onPressed: () {
                                    final answer = _verifyCtrl.text.trim();
                                    if (answer.length < 6) {
                                      setState(
                                        () => _verifyError =
                                            'Please provide a specific detail (at least 6 characters).',
                                      );
                                      return;
                                    }
                                    widget.store.sendMessage(
                                      reportId: report.id,
                                      text: answer,
                                      isVerificationAnswer: true,
                                    );
                                    _verifyCtrl.clear();
                                    setState(() => _verifyError = null);
                                  },
                                  style: FilledButton.styleFrom(
                                    backgroundColor: p.primaryButtonBg,
                                    foregroundColor: p.primaryButtonFg,
                                    shape: RoundedRectangleBorder(
                                      borderRadius: BorderRadius.circular(12),
                                    ),
                                  ),
                                  child: const Text('Submit & unlock chat'),
                                ),
                              ),
                            ],
                          ),
                        )
                      else if (unlocked) ...[
                        Text(
                          'Safe handover chat',
                          style: ReFindTypography.sectionTitle(context),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          'Meet at ${suggestedHandoverLocation(report)}.',
                          style: ReFindTypography.body(
                            context,
                            size: 12.5,
                            color: p.muted,
                          ),
                        ),
                        const SizedBox(height: 12),

                        if (report.messages.isEmpty)
                          Padding(
                            padding: const EdgeInsets.only(bottom: 12),
                            child: Text(
                              'No messages yet. Suggest a safe public meetup place and say hi.',
                              style: ReFindTypography.body(
                                context,
                                size: 13,
                                color: p.muted,
                              ),
                            ),
                          )
                        else
                          ...report.messages.map((m) {
                            final isMe =
                                m.senderId == widget.store.user.studentId;
                            return Align(
                              alignment: isMe
                                  ? Alignment.centerRight
                                  : Alignment.centerLeft,
                              child: Container(
                                constraints: const BoxConstraints(
                                  maxWidth: 320,
                                ),
                                margin: const EdgeInsets.only(bottom: 8),
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 14,
                                  vertical: 10,
                                ),
                                decoration: BoxDecoration(
                                  color: isMe ? p.brand : p.subtle,
                                  borderRadius: BorderRadius.circular(16),
                                ),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    if (m.isVerificationAnswer) ...[
                                      Text(
                                        'VERIFICATION ANSWER',
                                        style: ReFindTypography.mono(
                                          context,
                                          size: 10,
                                          weight: FontWeight.w700,
                                          color: isMe
                                              ? Colors.white.withValues(
                                                  alpha: 0.8,
                                                )
                                              : p.brand,
                                        ),
                                      ),
                                      const SizedBox(height: 3),
                                    ],
                                    Text(
                                      m.text,
                                      style: ReFindTypography.body(
                                        context,
                                        size: 13.5,
                                        color: isMe ? Colors.white : p.ink,
                                      ),
                                    ),
                                    if (m.suggestedMeetup != null) ...[
                                      const SizedBox(height: 4),
                                      Text(
                                        'Meetup: ${m.suggestedMeetup}',
                                        style: ReFindTypography.body(
                                          context,
                                          size: 11.5,
                                          weight: FontWeight.w600,
                                          color: isMe
                                              ? Colors.white.withValues(
                                                  alpha: 0.85,
                                                )
                                              : p.found,
                                        ),
                                      ),
                                    ],
                                    const SizedBox(height: 2),
                                    Text(
                                      '${m.senderName} · ${formatRelativeTime(m.timestamp)}',
                                      style: ReFindTypography.body(
                                        context,
                                        size: 10.5,
                                        color: isMe
                                            ? Colors.white.withValues(
                                                alpha: 0.72,
                                              )
                                            : p.muted,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            );
                          }),

                        if (!isReunited) ...[
                          if (safeDesks.isNotEmpty) ...[
                            const SizedBox(height: 8),
                            SingleChildScrollView(
                              scrollDirection: Axis.horizontal,
                              child: Row(
                                children: safeDesks.map((desk) {
                                  final active = _selectedDesk == desk;
                                  return Padding(
                                    padding: const EdgeInsets.only(right: 8),
                                    child: InkWell(
                                      onTap: () => setState(
                                        () => _selectedDesk = active
                                            ? null
                                            : desk,
                                      ),
                                      borderRadius: BorderRadius.circular(10),
                                      child: Container(
                                        padding: const EdgeInsets.symmetric(
                                          horizontal: 11,
                                          vertical: 7,
                                        ),
                                        decoration: BoxDecoration(
                                          color: active ? p.brand : p.subtle,
                                          borderRadius: BorderRadius.circular(
                                            10,
                                          ),
                                        ),
                                        child: Text(
                                          desk,
                                          style: ReFindTypography.body(
                                            context,
                                            size: 12,
                                            weight: FontWeight.w500,
                                            color: active
                                                ? Colors.white
                                                : p.ink,
                                          ),
                                        ),
                                      ),
                                    ),
                                  );
                                }).toList(),
                              ),
                            ),
                            const SizedBox(height: 10),
                          ],
                          Row(
                            children: [
                              Expanded(
                                child: TextField(
                                  controller: _msgCtrl,
                                  textInputAction: TextInputAction.send,
                                  onSubmitted: (_) {
                                    if (_msgCtrl.text.trim().isEmpty) return;
                                    widget.store.sendMessage(
                                      reportId: report.id,
                                      text: _msgCtrl.text,
                                      suggestedMeetup: _selectedDesk,
                                    );
                                    _msgCtrl.clear();
                                    setState(() => _selectedDesk = null);
                                  },
                                  decoration: const InputDecoration(
                                    hintText: 'Message for handover…',
                                  ),
                                ),
                              ),
                              const SizedBox(width: 8),
                              SizedBox(
                                height: 48,
                                width: 48,
                                child: FilledButton(
                                  onPressed: () {
                                    if (_msgCtrl.text.trim().isEmpty) return;
                                    widget.store.sendMessage(
                                      reportId: report.id,
                                      text: _msgCtrl.text,
                                      suggestedMeetup: _selectedDesk,
                                    );
                                    _msgCtrl.clear();
                                    setState(() => _selectedDesk = null);
                                  },
                                  style: FilledButton.styleFrom(
                                    padding: EdgeInsets.zero,
                                    backgroundColor: p.primaryButtonBg,
                                    foregroundColor: p.primaryButtonFg,
                                    shape: RoundedRectangleBorder(
                                      borderRadius: BorderRadius.circular(13),
                                    ),
                                  ),
                                  child: const Icon(
                                    Icons.send_rounded,
                                    size: 19,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ],
                      ] else
                        Padding(
                          padding: const EdgeInsets.symmetric(vertical: 16),
                          child: Text(
                            'Claim and handover conversations are available for found-item reports. This listing can still be considered as a match.',
                            style: ReFindTypography.body(
                              context,
                              size: 13,
                              color: p.muted,
                            ),
                          ),
                        ),
                    ],
                  ),
                ),
              ),
            ],
          ),
        );
      },
    );
  }
}

class _SpecRow extends StatelessWidget {
  final IconData icon;
  final String label;
  final String value;

  const _SpecRow({
    required this.icon,
    required this.label,
    required this.value,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, size: 18, color: p.muted),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  label,
                  style: ReFindTypography.body(
                    context,
                    size: 11.5,
                    color: p.muted,
                  ),
                ),
                Text(
                  value,
                  style: ReFindTypography.body(
                    context,
                    size: 13.5,
                    weight: FontWeight.w600,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _ReportTimestamp extends StatelessWidget {
  final IconData icon;
  final String label;

  const _ReportTimestamp({required this.icon, required this.label});

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Icon(icon, size: 15, color: p.muted),
        const SizedBox(width: 8),
        Expanded(
          child: Text(
            label,
            style: ReFindTypography.body(context, size: 12, color: p.muted),
          ),
        ),
      ],
    );
  }
}
