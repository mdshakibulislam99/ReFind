import 'package:flutter/material.dart';
import '../data/campus_data.dart';
import '../models/refind_models.dart';
import '../theme/refind_theme.dart';
import 'item_media.dart';

class CaseDetailDialog extends StatefulWidget {
  final ItemReport report;
  final UserProfile user;
  final void Function(ItemReport report) onMatchReport;
  final void Function({
    required String text,
    bool isVerificationAnswer,
    String? suggestedMeetup,
  }) onSendMessage;
  final void Function(String note) onResolve;

  const CaseDetailDialog({
    super.key,
    required this.report,
    required this.user,
    required this.onMatchReport,
    required this.onSendMessage,
    required this.onResolve,
  });

  @override
  State<CaseDetailDialog> createState() => _CaseDetailDialogState();
}

class _CaseDetailDialogState extends State<CaseDetailDialog> {
  int _photoIndex = 0;
  final _verifyAnswerCtrl = TextEditingController();
  final _chatCtrl = TextEditingController();
  final _resolveNoteCtrl = TextEditingController();
  String? _selectedDesk;
  bool _confirmResolveOpen = false;

  @override
  void dispose() {
    _verifyAnswerCtrl.dispose();
    _chatCtrl.dispose();
    _resolveNoteCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final r = widget.report;
    final zone = getCampusZone(r.buildingId);
    final isOwner =
        r.isMine || (!widget.user.isGuest && r.reporterId == widget.user.studentId);
    final canChat = isOwner || r.verifiedByCurrentUser || r.messages.isNotEmpty;
    final isReunited = r.status == ReportStatus.reunited;

    final safeDesks = <String>[
      if (zone.safeHandoverDesk != null) zone.safeHandoverDesk!,
      'Central Library Ground Info Desk',
      'Student Union Help & Lost-Item Counter',
      'Science Hall Security & Reception Desk',
    ].toSet().toList();

    final statusLabel = isReunited
        ? 'Reunited'
        : (r.type == ReportType.lost ? 'Lost Item' : 'Found Item');
    final statusColor = isReunited
        ? p.reunited
        : (r.type == ReportType.lost ? p.lost : p.found);

    return Align(
      alignment: Alignment.centerRight,
      child: Material(
        color: p.surface,
        elevation: 16,
        child: Container(
          width: MediaQuery.of(context).size.width > 560 ? 540 : double.infinity,
          height: double.infinity,
          decoration: BoxDecoration(
            border: Border(left: BorderSide(color: p.border)),
          ),
          child: Column(
            children: [
              // Drawer Top Bar
              Padding(
                padding: const EdgeInsets.fromLTRB(22, 16, 12, 14),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Row(
                      children: [
                        Text(
                          statusLabel,
                          style: ReFindTypography.body(
                            context,
                            size: 12.5,
                            weight: FontWeight.w700,
                            color: statusColor,
                          ),
                        ),
                        Text(' · ', style: TextStyle(color: p.muted)),
                        Text(
                          r.caseCode,
                          style: ReFindTypography.mono(context, size: 12.5, color: p.muted),
                        ),
                      ],
                    ),
                    IconButton(
                      onPressed: () => Navigator.of(context).pop(),
                      icon: Icon(Icons.close, color: p.muted),
                    ),
                  ],
                ),
              ),
              Divider(height: 1, color: p.border),

              // Body
              Expanded(
                child: SingleChildScrollView(
                  padding: const EdgeInsets.all(22),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      ItemMedia(
                        photo: r.photos.isNotEmpty
                            ? r.photos[_photoIndex.clamp(0, r.photos.length - 1)]
                            : null,
                        category: r.category,
                        colorValue: r.colorValue,
                        colorName: r.colorName,
                        borderRadius: BorderRadius.circular(14),
                      ),
                      if (r.photos.length > 1) ...[
                        const SizedBox(height: 10),
                        Row(
                          children: [
                            for (var i = 0; i < r.photos.length; i++) ...[
                              if (i > 0) const SizedBox(width: 8),
                              InkWell(
                                onTap: () => setState(() => _photoIndex = i),
                                child: Container(
                                  width: 64,
                                  height: 48,
                                  decoration: BoxDecoration(
                                    borderRadius: BorderRadius.circular(8),
                                    border: Border.all(
                                      color: i == _photoIndex ? p.cobalt : p.border,
                                      width: i == _photoIndex ? 2 : 1,
                                    ),
                                  ),
                                  clipBehavior: Clip.antiAlias,
                                  child: r.photos[i].bytes != null
                                      ? Image.memory(r.photos[i].bytes!, fit: BoxFit.cover)
                                      : Image.asset(r.photos[i].assetPath!, fit: BoxFit.cover),
                                ),
                              ),
                            ],
                          ],
                        ),
                      ],

                      const SizedBox(height: 18),
                      Text(r.title, style: ReFindTypography.display(context, size: 23)),
                      const SizedBox(height: 6),
                      Text(
                        '${r.category.label} · ${r.colorName} · ${r.brand} · Reported by ${r.reporterName}',
                        style: ReFindTypography.body(context, size: 12.5, color: p.muted),
                      ),
                      const SizedBox(height: 14),
                      Text(
                        r.description.isEmpty ? 'No additional description provided.' : r.description,
                        style: ReFindTypography.body(context, size: 14),
                      ),

                      const SizedBox(height: 18),
                      Container(
                        padding: const EdgeInsets.symmetric(vertical: 14),
                        decoration: BoxDecoration(
                          border: Border.symmetric(horizontal: BorderSide(color: p.border)),
                        ),
                        child: Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Expanded(
                              child: Row(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Icon(Icons.location_on_outlined, size: 17, color: p.muted),
                                  const SizedBox(width: 8),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Text(
                                          zone.name,
                                          style: ReFindTypography.body(
                                            context,
                                            size: 12.5,
                                            weight: FontWeight.w600,
                                          ),
                                        ),
                                        const SizedBox(height: 2),
                                        Text(
                                          r.locationNote,
                                          style: ReFindTypography.body(
                                            context,
                                            size: 12,
                                            color: p.muted,
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            const SizedBox(width: 14),
                            Expanded(
                              child: Row(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Icon(Icons.schedule_outlined, size: 17, color: p.muted),
                                  const SizedBox(width: 8),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Text(
                                          '${r.type == ReportType.lost ? 'Last seen' : 'Found'} ${formatRelativeTime(r.occurredAt)}',
                                          style: ReFindTypography.body(
                                            context,
                                            size: 12.5,
                                            weight: FontWeight.w600,
                                          ),
                                        ),
                                        const SizedBox(height: 2),
                                        Text(
                                          '${r.occurredAt.month}/${r.occurredAt.day} · ${r.occurredAt.hour.toString().padLeft(2, '0')}:${r.occurredAt.minute.toString().padLeft(2, '0')}',
                                          style: ReFindTypography.mono(
                                            context,
                                            size: 11.5,
                                            color: p.muted,
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ),
                      ),

                      const SizedBox(height: 18),

                      // Primary Case Actions
                      if (!isReunited) ...[
                        Row(
                          children: [
                            Expanded(
                              child: FilledButton.icon(
                                onPressed: () {
                                  Navigator.of(context).pop();
                                  widget.onMatchReport(r);
                                },
                                style: FilledButton.styleFrom(
                                  backgroundColor: p.cobalt,
                                  foregroundColor: Colors.white,
                                  minimumSize: const Size(0, 44),
                                  shape: RoundedRectangleBorder(
                                    borderRadius: BorderRadius.circular(11),
                                  ),
                                ),
                                icon: const Icon(Icons.auto_awesome_outlined, size: 17),
                                label: const Text('Find Visual Matches'),
                              ),
                            ),
                            if (isOwner) ...[
                              const SizedBox(width: 10),
                              OutlinedButton(
                                onPressed: () =>
                                    setState(() => _confirmResolveOpen = !_confirmResolveOpen),
                                style: OutlinedButton.styleFrom(
                                  side: BorderSide(color: p.found),
                                  foregroundColor: p.found,
                                  minimumSize: const Size(0, 44),
                                  shape: RoundedRectangleBorder(
                                    borderRadius: BorderRadius.circular(11),
                                  ),
                                ),
                                child: const Text('Mark Reunited'),
                              ),
                            ],
                          ],
                        ),
                        if (_confirmResolveOpen) ...[
                          const SizedBox(height: 12),
                          Container(
                            padding: const EdgeInsets.all(14),
                            decoration: BoxDecoration(
                              color: p.canvas,
                              borderRadius: BorderRadius.circular(14),
                              border: Border.all(color: p.border),
                            ),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  'Confirm safe return & close case',
                                  style: ReFindTypography.body(
                                    context,
                                    size: 12.5,
                                    weight: FontWeight.w700,
                                  ),
                                ),
                                const SizedBox(height: 8),
                                TextField(
                                  controller: _resolveNoteCtrl,
                                  decoration: InputDecoration(
                                    hintText: 'Optional note (e.g. Returned at ${safeDesks.first})',
                                  ),
                                ),
                                const SizedBox(height: 10),
                                Row(
                                  children: [
                                    FilledButton(
                                      onPressed: () {
                                        widget.onResolve(_resolveNoteCtrl.text.trim());
                                        setState(() => _confirmResolveOpen = false);
                                      },
                                      style: FilledButton.styleFrom(
                                        backgroundColor: p.found,
                                        foregroundColor: Colors.white,
                                        minimumSize: const Size(0, 38),
                                        shape: RoundedRectangleBorder(
                                          borderRadius: BorderRadius.circular(9),
                                        ),
                                      ),
                                      child: const Text('Confirm Reunion'),
                                    ),
                                    const SizedBox(width: 8),
                                    TextButton(
                                      onPressed: () =>
                                          setState(() => _confirmResolveOpen = false),
                                      child: Text('Cancel', style: TextStyle(color: p.muted)),
                                    ),
                                  ],
                                ),
                              ],
                            ),
                          ),
                        ],
                      ] else
                        Container(
                          width: double.infinity,
                          padding: const EdgeInsets.all(14),
                          decoration: BoxDecoration(
                            color: p.reunited.withValues(alpha: 0.08),
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(color: p.reunited.withValues(alpha: 0.35)),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                'Case Resolved — Item Reunited',
                                style: ReFindTypography.body(
                                  context,
                                  size: 13,
                                  weight: FontWeight.w700,
                                  color: p.reunited,
                                ),
                              ),
                              if (r.resolutionNote != null) ...[
                                const SizedBox(height: 4),
                                Text(
                                  r.resolutionNote!,
                                  style: ReFindTypography.body(
                                    context,
                                    size: 12.5,
                                    color: p.reunited,
                                  ),
                                ),
                              ],
                            ],
                          ),
                        ),

                      const SizedBox(height: 22),
                      Divider(height: 1, color: p.border),
                      const SizedBox(height: 18),

                      // Ownership Verification & Safe Campus Handover
                      Row(
                        children: [
                          Icon(Icons.shield_outlined, size: 18, color: p.found),
                          const SizedBox(width: 8),
                          Text(
                            'Ownership Verification & Handover',
                            style: ReFindTypography.display(context, size: 16.5),
                          ),
                        ],
                      ),
                      const SizedBox(height: 12),

                      if (!canChat && !isReunited)
                        Container(
                          padding: const EdgeInsets.all(16),
                          decoration: BoxDecoration(
                            color: p.canvas,
                            borderRadius: BorderRadius.circular(14),
                            border: Border.all(color: p.border),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                'Verification prompt from ${r.reporterName}:',
                                style: ReFindTypography.body(
                                  context,
                                  size: 12,
                                  weight: FontWeight.w700,
                                ),
                              ),
                              const SizedBox(height: 4),
                              Text(
                                '“${r.verificationQuestion}”',
                                style: ReFindTypography.body(
                                  context,
                                  size: 13,
                                  color: p.muted,
                                ).copyWith(fontStyle: FontStyle.italic),
                              ),
                              const SizedBox(height: 12),
                              TextField(
                                controller: _verifyAnswerCtrl,
                                maxLines: 2,
                                decoration: const InputDecoration(
                                  hintText:
                                      'Describe the private detail only the owner or finder knows…',
                                ),
                              ),
                              const SizedBox(height: 10),
                              DropdownButtonFormField<String?>(
                                value: _selectedDesk,
                                isExpanded: true,
                                decoration: const InputDecoration(
                                  labelText: 'Suggest staffed campus handover desk (optional)',
                                ),
                                items: [
                                  const DropdownMenuItem(
                                    value: null,
                                    child: Text('Choose later in chat'),
                                  ),
                                  for (final d in safeDesks)
                                    DropdownMenuItem(value: d, child: Text(d)),
                                ],
                                onChanged: (v) => setState(() => _selectedDesk = v),
                              ),
                              const SizedBox(height: 12),
                              SizedBox(
                                width: double.infinity,
                                child: FilledButton(
                                  onPressed: () {
                                    if (_verifyAnswerCtrl.text.trim().isEmpty) return;
                                    widget.onSendMessage(
                                      text: 'Verification detail: ${_verifyAnswerCtrl.text.trim()}',
                                      isVerificationAnswer: true,
                                      suggestedMeetup: _selectedDesk,
                                    );
                                    _verifyAnswerCtrl.clear();
                                    setState(() => _selectedDesk = null);
                                  },
                                  style: FilledButton.styleFrom(
                                    backgroundColor: p.primaryButtonBg,
                                    foregroundColor: p.primaryButtonFg,
                                    minimumSize: const Size(double.infinity, 44),
                                    shape: RoundedRectangleBorder(
                                      borderRadius: BorderRadius.circular(11),
                                    ),
                                  ),
                                  child: const Text('Submit Verification & Open Chat'),
                                ),
                              ),
                            ],
                          ),
                        )
                      else ...[
                        if (r.messages.isEmpty)
                          Container(
                            width: double.infinity,
                            padding: const EdgeInsets.all(14),
                            decoration: BoxDecoration(
                              color: p.canvas,
                              borderRadius: BorderRadius.circular(12),
                              border: Border.all(color: p.border),
                            ),
                            child: Text(
                              'Verification prompt set: “${r.verificationQuestion}”. Messages from claimants will appear here.',
                              style: ReFindTypography.body(context, size: 12.5, color: p.muted),
                            ),
                          )
                        else
                          for (final m in r.messages) ...[
                            Container(
                              width: double.infinity,
                              margin: const EdgeInsets.only(bottom: 10),
                              padding: const EdgeInsets.all(14),
                              decoration: BoxDecoration(
                                color: p.canvas,
                                borderRadius: BorderRadius.circular(12),
                                border: Border.all(color: p.border),
                              ),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Row(
                                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                    children: [
                                      Text(
                                        '${m.senderName}${m.isVerificationAnswer ? ' · Verification' : ''}',
                                        style: ReFindTypography.body(
                                          context,
                                          size: 12,
                                          weight: FontWeight.w700,
                                        ),
                                      ),
                                      Text(
                                        formatRelativeTime(m.timestamp),
                                        style: ReFindTypography.mono(
                                          context,
                                          size: 11,
                                          color: p.muted,
                                        ),
                                      ),
                                    ],
                                  ),
                                  const SizedBox(height: 6),
                                  Text(m.text, style: ReFindTypography.body(context, size: 13)),
                                  if (m.suggestedMeetup != null) ...[
                                    const SizedBox(height: 6),
                                    Text(
                                      'Proposed safe handover: ${m.suggestedMeetup}',
                                      style: ReFindTypography.body(
                                        context,
                                        size: 12,
                                        weight: FontWeight.w600,
                                        color: p.found,
                                      ),
                                    ),
                                  ],
                                ],
                              ),
                            ),
                          ],
                        if (!isReunited) ...[
                          const SizedBox(height: 8),
                          Wrap(
                            spacing: 6,
                            runSpacing: 6,
                            crossAxisAlignment: WrapCrossAlignment.center,
                            children: [
                              Text(
                                'Tag desk:',
                                style: ReFindTypography.body(context, size: 11.5, color: p.muted),
                              ),
                              for (final desk in safeDesks.take(3))
                                InkWell(
                                  borderRadius: BorderRadius.circular(8),
                                  onTap: () => setState(
                                    () => _selectedDesk = _selectedDesk == desk ? null : desk,
                                  ),
                                  child: Container(
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 8,
                                      vertical: 4,
                                    ),
                                    decoration: BoxDecoration(
                                      color: _selectedDesk == desk
                                          ? p.found.withValues(alpha: 0.12)
                                          : p.canvas,
                                      borderRadius: BorderRadius.circular(8),
                                      border: Border.all(
                                        color: _selectedDesk == desk ? p.found : p.border,
                                      ),
                                    ),
                                    child: Text(
                                      desk.split(' ').take(3).join(' '),
                                      style: ReFindTypography.body(
                                        context,
                                        size: 11,
                                        weight: FontWeight.w600,
                                        color: _selectedDesk == desk ? p.found : p.muted,
                                      ),
                                    ),
                                  ),
                                ),
                            ],
                          ),
                          const SizedBox(height: 10),
                          Row(
                            children: [
                              Expanded(
                                child: TextField(
                                  controller: _chatCtrl,
                                  decoration: const InputDecoration(
                                    hintText: 'Coordinate a safe public campus handover…',
                                  ),
                                ),
                              ),
                              const SizedBox(width: 8),
                              IconButton.filled(
                                onPressed: () {
                                  if (_chatCtrl.text.trim().isEmpty) return;
                                  widget.onSendMessage(
                                    text: _chatCtrl.text.trim(),
                                    suggestedMeetup: _selectedDesk,
                                  );
                                  _chatCtrl.clear();
                                  setState(() => _selectedDesk = null);
                                },
                                style: IconButton.styleFrom(
                                  backgroundColor: p.primaryButtonBg,
                                  foregroundColor: p.primaryButtonFg,
                                  minimumSize: const Size(46, 46),
                                  shape: RoundedRectangleBorder(
                                    borderRadius: BorderRadius.circular(12),
                                  ),
                                ),
                                icon: const Icon(Icons.send_rounded, size: 18),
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
        ),
      ),
    );
  }
}
