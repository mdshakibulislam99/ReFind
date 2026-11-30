import 'package:flutter/material.dart';
import '../data/campus_data.dart';
import '../models/refind_models.dart';
import '../state/refind_store.dart';
import '../theme/refind_theme.dart';
import 'item_media.dart';

Future<void> showCaseDetailSheet(
  BuildContext context, {
  required ReFindStore store,
  required String reportId,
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
      child: _CaseDetailBody(store: store, reportId: reportId),
    ),
  );
}

class _CaseDetailBody extends StatefulWidget {
  final ReFindStore store;
  final String reportId;

  const _CaseDetailBody({
    required this.store,
    required this.reportId,
  });

  @override
  State<_CaseDetailBody> createState() => _CaseDetailBodyState();
}

class _CaseDetailBodyState extends State<_CaseDetailBody> {
  int _photoIndex = 0;
  final _verifyCtrl = TextEditingController();
  final _msgCtrl = TextEditingController();
  String? _selectedDesk;

  @override
  void dispose() {
    _verifyCtrl.dispose();
    _msgCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: widget.store,
      builder: (context, _) {
        final report = widget.store.findById(widget.reportId);
        if (report == null) return const SizedBox.shrink();

        final p = context.palette;
        final zone = getCampusZone(report.buildingId);
        final isReunited = report.status == ReportStatus.reunited;
        final unlocked =
            report.isMine || report.verifiedByCurrentUser || isReunited;
        final safeDesks = kCampusZones
            .where((z) => z.safeHandoverDesk != null)
            .map((z) => z.safeHandoverDesk!)
            .take(4)
            .toList();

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

              // Compact Sheet Header
              Padding(
                padding: const EdgeInsets.fromLTRB(20, 10, 10, 10),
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
                        ' · ${report.caseCode} · ${formatRelativeTime(report.occurredAt)}',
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
                        style: ReFindTypography.display(context, size: 22),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        report.description,
                        style: ReFindTypography.body(
                          context,
                          size: 14,
                          color: p.muted,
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
                              value: '${zone.name} · ${report.locationNote}',
                            ),
                            Divider(height: 1, color: p.border),
                            _SpecRow(
                              icon: Icons.category_outlined,
                              label: 'Details',
                              value:
                                  '${report.category.label} · ${report.colorName} · ${report.brand}',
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
                            if (unlocked) ...[
                              const SizedBox(width: 10),
                              Expanded(
                                child: SizedBox(
                                  height: 44,
                                  child: FilledButton(
                                    onPressed: () =>
                                        widget.store.resolveReport(report.id),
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
                          child: Text(
                            report.resolutionNote ??
                                'Verified and safely returned.',
                            style: ReFindTypography.body(
                              context,
                              size: 13.5,
                              weight: FontWeight.w500,
                              color: p.reunited,
                            ),
                          ),
                        ),

                      const SizedBox(height: 22),

                      // Verification Gate or Handover Chat (Unified Light/Dark Theme)
                      if (!unlocked)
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
                                  Text(
                                    'Verify ownership to chat',
                                    style: ReFindTypography.body(
                                      context,
                                      size: 14,
                                      weight: FontWeight.w700,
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
                                decoration: InputDecoration(
                                  fillColor: p.surface,
                                  hintText: 'Write your private detail…',
                                ),
                              ),
                              const SizedBox(height: 10),
                              SizedBox(
                                width: double.infinity,
                                height: 46,
                                child: FilledButton(
                                  onPressed: () {
                                    if (_verifyCtrl.text.trim().isEmpty) return;
                                    widget.store.sendMessage(
                                      reportId: report.id,
                                      text: _verifyCtrl.text,
                                      isVerificationAnswer: true,
                                    );
                                    _verifyCtrl.clear();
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
                      else ...[
                        Text(
                          'Safe handover chat',
                          style: ReFindTypography.display(context, size: 17),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          'Meet at a staffed campus info desk.',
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
                              'No messages yet. Pick a campus desk below and say hi.',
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
                                constraints:
                                    const BoxConstraints(maxWidth: 320),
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
                                              ? Colors.white
                                                  .withValues(alpha: 0.85)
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
                                            ? Colors.white
                                                .withValues(alpha: 0.72)
                                            : p.muted,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            );
                          }),

                        if (!isReunited) ...[
                          const SizedBox(height: 8),
                          SingleChildScrollView(
                            scrollDirection: Axis.horizontal,
                            child: Row(
                              children: safeDesks.map((desk) {
                                final active = _selectedDesk == desk;
                                return Padding(
                                  padding: const EdgeInsets.only(right: 8),
                                  child: InkWell(
                                    onTap: () => setState(() =>
                                        _selectedDesk = active ? null : desk),
                                    borderRadius: BorderRadius.circular(10),
                                    child: Container(
                                      padding: const EdgeInsets.symmetric(
                                        horizontal: 11,
                                        vertical: 7,
                                      ),
                                      decoration: BoxDecoration(
                                        color: active ? p.brand : p.subtle,
                                        borderRadius: BorderRadius.circular(10),
                                      ),
                                      child: Text(
                                        desk,
                                        style: ReFindTypography.body(
                                          context,
                                          size: 12,
                                          weight: FontWeight.w500,
                                          color: active ? Colors.white : p.ink,
                                        ),
                                      ),
                                    ),
                                  ),
                                );
                              }).toList(),
                            ),
                          ),
                          const SizedBox(height: 10),
                          Row(
                            children: [
                              Expanded(
                                child: TextField(
                                  controller: _msgCtrl,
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
                                  child: const Icon(Icons.send_rounded, size: 19),
                                ),
                              ),
                            ],
                          ),
                        ],
                      ],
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
