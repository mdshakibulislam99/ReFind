import 'package:flutter/material.dart';
import '../data/campus_data.dart';
import '../models/refind_models.dart';
import '../state/refind_store.dart';
import '../theme/refind_theme.dart';
import '../widgets/item_media.dart';

class MyCasesView extends StatefulWidget {
  final ReFindStore store;
  final void Function(ItemReport report) onOpenDetail;
  final void Function(ReportType type) onOpenReportModal;

  const MyCasesView({
    super.key,
    required this.store,
    required this.onOpenDetail,
    required this.onOpenReportModal,
  });

  @override
  State<MyCasesView> createState() => _MyCasesViewState();
}

class _MyCasesViewState extends State<MyCasesView> {
  bool _editingProfile = false;
  late TextEditingController _nameCtrl;
  late TextEditingController _idCtrl;
  late TextEditingController _emailCtrl;

  @override
  void initState() {
    super.initState();
    final u = widget.store.user;
    _nameCtrl = TextEditingController(text: u.name);
    _idCtrl = TextEditingController(text: u.studentId);
    _emailCtrl = TextEditingController(text: u.email);
  }

  @override
  void dispose() {
    _nameCtrl.dispose();
    _idCtrl.dispose();
    _emailCtrl.dispose();
    super.dispose();
  }

  void _saveProfile() {
    final nextName = _nameCtrl.text.trim();
    if (nextName.isEmpty) return;
    widget.store.updateUser(
      widget.store.user.copyWith(
        name: nextName,
        studentId: _idCtrl.text.trim().isEmpty ? 'GUEST' : _idCtrl.text.trim(),
        email: _emailCtrl.text.trim(),
        isGuest: false,
      ),
    );
    setState(() => _editingProfile = false);
  }

  void _toggleGuest() {
    final u = widget.store.user;
    if (u.isGuest) {
      const student = UserProfile(
        name: 'MD Golam Mahbub Shihab',
        studentId: 'F24040132',
        email: 'shihab@campus.edu',
        isGuest: false,
        matchAlerts: true,
      );
      widget.store.updateUser(student);
      _nameCtrl.text = student.name;
      _idCtrl.text = student.studentId;
      _emailCtrl.text = student.email;
    } else {
      const guest = UserProfile(
        name: 'Campus Guest',
        studentId: 'GUEST-01',
        email: 'guest@campus.edu',
        isGuest: true,
        matchAlerts: false,
      );
      widget.store.updateUser(guest);
      _nameCtrl.text = guest.name;
      _idCtrl.text = guest.studentId;
      _emailCtrl.text = guest.email;
    }
    setState(() => _editingProfile = false);
  }

  String _initials(String name) {
    final parts = name.trim().split(RegExp(r'\s+'));
    if (parts.isEmpty) return 'RF';
    if (parts.length == 1) return parts.first.substring(0, 1).toUpperCase();
    return '${parts.first[0]}${parts.last[0]}'.toUpperCase();
  }

  int? _topMatchScoreFor(ItemReport r) {
    if (r.status == ReportStatus.reunited) return null;
    final ranked = MatchEngine.rankCandidates(
      query: MatchQuerySpec.fromReport(r),
      allReports: widget.store.reports,
      combinedMode: true,
    );
    return ranked.isNotEmpty ? ranked.first.breakdown.combinedScore : null;
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final u = widget.store.user;
    final myReports = widget.store.reports.where((r) => r.isMine).toList();
    final threads = widget.store.reports
        .where((r) => r.messages.isNotEmpty || r.verifiedByCurrentUser)
        .toList();

    return LayoutBuilder(
      builder: (context, constraints) {
        final isWide = constraints.maxWidth >= 900;

        final profileSection = Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // Clean Unified Profile Card (Matches Light/Dark System)
            Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: p.surface,
                borderRadius: BorderRadius.circular(18),
                border: Border.all(color: p.border),
                boxShadow: p.cardShadow,
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Container(
                        width: 48,
                        height: 48,
                        alignment: Alignment.center,
                        decoration: BoxDecoration(
                          color: p.brand.withValues(alpha: 0.12),
                          borderRadius: BorderRadius.circular(14),
                        ),
                        child: Text(
                          _initials(u.name),
                          style: ReFindTypography.display(
                            context,
                            size: 18,
                            color: p.brand,
                          ),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              u.name,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: ReFindTypography.display(
                                context,
                                size: 17,
                                weight: FontWeight.w600,
                              ),
                            ),
                            Text(
                              '${u.studentId} · ${u.isGuest ? 'Guest' : 'Verified student'}',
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
                      TextButton(
                        onPressed: () =>
                            setState(() => _editingProfile = !_editingProfile),
                        child: Text(_editingProfile ? 'Close' : 'Edit'),
                      ),
                    ],
                  ),
                  if (_editingProfile) ...[
                    const SizedBox(height: 14),
                    TextField(
                      controller: _nameCtrl,
                      decoration: const InputDecoration(labelText: 'Full name'),
                    ),
                    const SizedBox(height: 10),
                    TextField(
                      controller: _idCtrl,
                      decoration: const InputDecoration(labelText: 'Student ID'),
                    ),
                    const SizedBox(height: 10),
                    TextField(
                      controller: _emailCtrl,
                      decoration:
                          const InputDecoration(labelText: 'Campus email'),
                    ),
                    const SizedBox(height: 12),
                    Row(
                      children: [
                        Expanded(
                          child: SizedBox(
                            height: 44,
                            child: FilledButton(
                              onPressed: _saveProfile,
                              style: FilledButton.styleFrom(
                                backgroundColor: p.primaryButtonBg,
                                foregroundColor: p.primaryButtonFg,
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(12),
                                ),
                              ),
                              child: const Text('Save profile'),
                            ),
                          ),
                        ),
                        const SizedBox(width: 10),
                        TextButton(
                          onPressed: _toggleGuest,
                          child: Text(u.isGuest ? 'Use student' : 'Guest mode'),
                        ),
                      ],
                    ),
                  ],
                ],
              ),
            ),

            const SizedBox(height: 14),

            // Clean Android Settings List
            Container(
              decoration: BoxDecoration(
                color: p.surface,
                borderRadius: BorderRadius.circular(18),
                border: Border.all(color: p.border),
              ),
              child: Column(
                children: [
                  _SettingsTile(
                    icon: widget.store.darkMode
                        ? Icons.dark_mode_outlined
                        : Icons.light_mode_outlined,
                    title: 'Dark mode',
                    subtitle: widget.store.darkMode ? 'On' : 'Off',
                    trailing: Switch.adaptive(
                      value: widget.store.darkMode,
                      activeTrackColor: p.brand,
                      onChanged: (_) => widget.store.toggleDarkMode(),
                    ),
                  ),
                  Divider(height: 1, color: p.border),
                  _SettingsTile(
                    icon: Icons.notifications_none_rounded,
                    title: 'Match alerts',
                    subtitle: 'Notify on high-confidence matches',
                    trailing: Switch.adaptive(
                      value: u.matchAlerts,
                      activeTrackColor: p.brand,
                      onChanged: (v) =>
                          widget.store.updateUser(u.copyWith(matchAlerts: v)),
                    ),
                  ),
                ],
              ),
            ),
          ],
        );

        final casesSection = Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    'My reports (${myReports.length})',
                    style: ReFindTypography.display(context, size: 18),
                  ),
                ),
                TextButton.icon(
                  onPressed: () => widget.onOpenReportModal(ReportType.lost),
                  icon: const Icon(Icons.add_rounded, size: 18),
                  label: const Text('New'),
                ),
              ],
            ),
            const SizedBox(height: 8),

            if (myReports.isEmpty)
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(24),
                decoration: BoxDecoration(
                  color: p.surface,
                  borderRadius: BorderRadius.circular(18),
                  border: Border.all(color: p.border),
                ),
                child: Text(
                  'No reports yet. Tap + to post a lost or found item.',
                  style: ReFindTypography.body(context, color: p.muted),
                ),
              )
            else
              ...myReports.map(
                (r) => Padding(
                  padding: const EdgeInsets.only(bottom: 12),
                  child: _CaseStatusCard(
                    report: r,
                    topScore: _topMatchScoreFor(r),
                    onInspect: () => widget.onOpenDetail(r),
                    onMatch: () => widget.store.jumpToMatch(r),
                    onResolve: () => widget.store.resolveReport(r.id),
                  ),
                ),
              ),

            const SizedBox(height: 16),

            Text(
              'Handover messages',
              style: ReFindTypography.display(context, size: 18),
            ),
            const SizedBox(height: 10),

            if (threads.isEmpty)
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(20),
                decoration: BoxDecoration(
                  color: p.surface,
                  borderRadius: BorderRadius.circular(18),
                  border: Border.all(color: p.border),
                ),
                child: Text(
                  'Verify ownership on an item to start a private handover chat.',
                  style: ReFindTypography.body(
                    context,
                    size: 13.5,
                    color: p.muted,
                  ),
                ),
              )
            else
              Container(
                decoration: BoxDecoration(
                  color: p.surface,
                  borderRadius: BorderRadius.circular(18),
                  border: Border.all(color: p.border),
                ),
                clipBehavior: Clip.antiAlias,
                child: Column(
                  children: List.generate(threads.length, (i) {
                    final r = threads[i];
                    final lastMsg =
                        r.messages.isNotEmpty ? r.messages.last : null;
                    return InkWell(
                      onTap: () => widget.onOpenDetail(r),
                      child: Container(
                        padding: const EdgeInsets.all(14),
                        decoration: BoxDecoration(
                          border: i > 0
                              ? Border(top: BorderSide(color: p.border))
                              : null,
                        ),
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
                                borderRadius: BorderRadius.circular(11),
                              ),
                            ),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    r.title,
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: ReFindTypography.body(
                                      context,
                                      size: 14,
                                      weight: FontWeight.w600,
                                    ),
                                  ),
                                  Text(
                                    lastMsg != null
                                        ? '${lastMsg.senderName}: ${lastMsg.text}'
                                        : 'Verified · Ready to schedule pickup',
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
                            Icon(
                              Icons.chevron_right_rounded,
                              size: 20,
                              color: p.muted,
                            ),
                          ],
                        ),
                      ),
                    );
                  }),
                ),
              ),
          ],
        );

        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'My Cases',
              style: ReFindTypography.display(context, size: 24),
            ),
            const SizedBox(height: 4),
            Text(
              'Track your reports, handovers, and account settings.',
              style: ReFindTypography.body(context, size: 13.5, color: p.muted),
            ),
            const SizedBox(height: 16),
            if (isWide)
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(flex: 4, child: profileSection),
                  const SizedBox(width: 22),
                  Expanded(flex: 7, child: casesSection),
                ],
              )
            else ...[
              profileSection,
              const SizedBox(height: 20),
              casesSection,
            ],
          ],
        );
      },
    );
  }
}

class _SettingsTile extends StatelessWidget {
  final IconData icon;
  final String title;
  final String subtitle;
  final Widget trailing;

  const _SettingsTile({
    required this.icon,
    required this.title,
    required this.subtitle,
    required this.trailing,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
      child: Row(
        children: [
          Icon(icon, size: 20, color: p.muted),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  title,
                  style: ReFindTypography.body(
                    context,
                    size: 14,
                    weight: FontWeight.w600,
                  ),
                ),
                Text(
                  subtitle,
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
          trailing,
        ],
      ),
    );
  }
}

class _CaseStatusCard extends StatelessWidget {
  final ItemReport report;
  final int? topScore;
  final VoidCallback onInspect;
  final VoidCallback onMatch;
  final VoidCallback onResolve;

  const _CaseStatusCard({
    required this.report,
    required this.topScore,
    required this.onInspect,
    required this.onMatch,
    required this.onResolve,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final zone = getCampusZone(report.buildingId);
    final isReunited = report.status == ReportStatus.reunited;
    final step =
        isReunited ? 3 : (topScore != null && topScore! >= 75 ? 2 : 1);

    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: p.surface,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: p.border),
        boxShadow: p.cardShadow,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          InkWell(
            onTap: onInspect,
            child: Row(
              children: [
                SizedBox(
                  width: 60,
                  child: ItemMedia(
                    photo:
                        report.photos.isNotEmpty ? report.photos.first : null,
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
                        '${isReunited ? 'Reunited' : (report.type == ReportType.lost ? 'Lost' : 'Found')} · ${report.caseCode}',
                        style: ReFindTypography.body(
                          context,
                          size: 12,
                          weight: FontWeight.w700,
                          color: isReunited
                              ? p.reunited
                              : (report.type == ReportType.lost
                                  ? p.lost
                                  : p.found),
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        report.title,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: ReFindTypography.display(
                          context,
                          size: 16,
                          weight: FontWeight.w600,
                        ),
                      ),
                      Text(
                        zone.name,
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
              ],
            ),
          ),
          const SizedBox(height: 12),

          // Compact 3-segment progress bar
          Row(
            children: [
              Expanded(
                child: _StepSegment(
                  label: 'Posted',
                  active: step >= 1,
                  color: p.brand,
                ),
              ),
              const SizedBox(width: 6),
              Expanded(
                child: _StepSegment(
                  label: topScore != null ? 'Match $topScore%' : 'Matching',
                  active: step >= 2,
                  color: p.brand,
                ),
              ),
              const SizedBox(width: 6),
              Expanded(
                child: _StepSegment(
                  label: 'Reunited',
                  active: step >= 3,
                  color: p.reunited,
                ),
              ),
            ],
          ),

          if (!isReunited) ...[
            const SizedBox(height: 12),
            Row(
              children: [
                Expanded(
                  child: SizedBox(
                    height: 40,
                    child: FilledButton(
                      onPressed: onMatch,
                      style: FilledButton.styleFrom(
                        backgroundColor: p.primaryButtonBg,
                        foregroundColor: p.primaryButtonFg,
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(11),
                        ),
                      ),
                      child: const Text('Matches'),
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: SizedBox(
                    height: 40,
                    child: OutlinedButton(
                      onPressed: onResolve,
                      style: OutlinedButton.styleFrom(
                        foregroundColor: p.reunited,
                        side: BorderSide(color: p.borderStrong),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(11),
                        ),
                      ),
                      child: const Text('Mark reunited'),
                    ),
                  ),
                ),
              ],
            ),
          ],
        ],
      ),
    );
  }
}

class _StepSegment extends StatelessWidget {
  final String label;
  final bool active;
  final Color color;

  const _StepSegment({
    required this.label,
    required this.active,
    required this.color,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Container(
          height: 4,
          decoration: BoxDecoration(
            color: active ? color : p.subtle,
            borderRadius: BorderRadius.circular(4),
          ),
        ),
        const SizedBox(height: 4),
        Text(
          label,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: ReFindTypography.body(
            context,
            size: 11,
            weight: active ? FontWeight.w600 : FontWeight.w400,
            color: active ? p.ink : p.muted,
          ),
        ),
      ],
    );
  }
}
