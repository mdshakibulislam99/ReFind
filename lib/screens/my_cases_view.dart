import 'package:flutter/material.dart';
import '../data/campus_data.dart';
import '../models/refind_models.dart';
import '../theme/refind_theme.dart';

class MyCasesView extends StatefulWidget {
  final UserProfile user;
  final List<ItemReport> reports;
  final bool darkMode;
  final VoidCallback onToggleDarkMode;
  final void Function(UserProfile next) onUpdateUser;
  final void Function(ReportType type) onOpenReportModal;
  final void Function(ItemReport report) onSelectReport;
  final void Function(ItemReport report) onMatchReport;
  final void Function(String reportId, String note) onResolveReport;

  const MyCasesView({
    super.key,
    required this.user,
    required this.reports,
    required this.darkMode,
    required this.onToggleDarkMode,
    required this.onUpdateUser,
    required this.onOpenReportModal,
    required this.onSelectReport,
    required this.onMatchReport,
    required this.onResolveReport,
  });

  @override
  State<MyCasesView> createState() => _MyCasesViewState();
}

class _MyCasesViewState extends State<MyCasesView> {
  bool _editingAccount = false;
  late final TextEditingController _nameCtrl;
  late final TextEditingController _idCtrl;
  late final TextEditingController _emailCtrl;

  @override
  void initState() {
    super.initState();
    _nameCtrl = TextEditingController(text: widget.user.name);
    _idCtrl = TextEditingController(text: widget.user.studentId);
    _emailCtrl = TextEditingController(text: widget.user.email);
  }

  @override
  void dispose() {
    _nameCtrl.dispose();
    _idCtrl.dispose();
    _emailCtrl.dispose();
    super.dispose();
  }

  void _startEdit() {
    _nameCtrl.text = widget.user.name;
    _idCtrl.text = widget.user.studentId;
    _emailCtrl.text = widget.user.email;
    setState(() => _editingAccount = true);
  }

  void _saveProfile() {
    if (_nameCtrl.text.trim().isEmpty) return;
    widget.onUpdateUser(
      widget.user.copyWith(
        name: _nameCtrl.text.trim(),
        studentId: _idCtrl.text.trim().isEmpty ? 'CAMPUS' : _idCtrl.text.trim(),
        email: _emailCtrl.text.trim().isEmpty ? 'student@campus.edu' : _emailCtrl.text.trim(),
        isGuest: false,
      ),
    );
    setState(() => _editingAccount = false);
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final myReports = widget.reports
        .where((r) => r.isMine || (!widget.user.isGuest && r.reporterId == widget.user.studentId))
        .toList();
    final activeThreads = widget.reports.where((r) => r.messages.isNotEmpty).toList();

    return LayoutBuilder(
      builder: (context, constraints) {
        final isWide = constraints.maxWidth >= 900;

        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // Header
            Container(
              padding: const EdgeInsets.only(bottom: 24),
              decoration: BoxDecoration(
                border: Border(bottom: BorderSide(color: p.border)),
              ),
              child: Wrap(
                spacing: 16,
                runSpacing: 12,
                alignment: WrapAlignment.spaceBetween,
                crossAxisAlignment: WrapCrossAlignment.end,
                children: [
                  Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Personal Workspace & Safe Handovers',
                        style: ReFindTypography.body(
                          context,
                          size: 12.5,
                          weight: FontWeight.w600,
                          color: p.muted,
                        ),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        'My Cases & Account',
                        style: ReFindTypography.display(context, size: 30),
                      ),
                    ],
                  ),
                  OutlinedButton.icon(
                    onPressed: widget.onToggleDarkMode,
                    style: OutlinedButton.styleFrom(
                      side: BorderSide(color: p.border),
                      backgroundColor: p.surface,
                      foregroundColor: p.ink,
                      minimumSize: const Size(0, 42),
                      padding: const EdgeInsets.symmetric(horizontal: 16),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(11)),
                    ),
                    icon: Icon(
                      widget.darkMode ? Icons.light_mode_outlined : Icons.dark_mode_outlined,
                      size: 17,
                    ),
                    label: Text(
                      widget.darkMode ? 'Light Theme' : 'Dark Theme',
                      style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600),
                    ),
                  ),
                ],
              ),
            ),

            const SizedBox(height: 24),

            if (isWide)
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(flex: 4, child: _buildLeftColumn(context)),
                  const SizedBox(width: 28),
                  Expanded(
                    flex: 8,
                    child: _buildRightColumn(context, myReports, activeThreads),
                  ),
                ],
              )
            else ...[
              _buildLeftColumn(context),
              const SizedBox(height: 20),
              _buildRightColumn(context, myReports, activeThreads),
            ],
          ],
        );
      },
    );
  }

  Widget _buildLeftColumn(BuildContext context) {
    final p = context.palette;
    final u = widget.user;

    return Column(
      children: [
        Container(
          width: double.infinity,
          padding: const EdgeInsets.all(22),
          decoration: BoxDecoration(
            color: p.surface,
            borderRadius: BorderRadius.circular(18),
            border: Border.all(color: p.border),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          u.isGuest ? 'Guest Session' : 'Verified Campus Member',
                          style: ReFindTypography.body(
                            context,
                            size: 12,
                            weight: FontWeight.w600,
                            color: p.muted,
                          ),
                        ),
                        const SizedBox(height: 4),
                        Text(u.name, style: ReFindTypography.display(context, size: 19)),
                        const SizedBox(height: 4),
                        Text(
                          'ID ${u.studentId} · ${u.email}',
                          style: ReFindTypography.mono(context, size: 11.5, color: p.muted),
                        ),
                      ],
                    ),
                  ),
                  Icon(Icons.verified_user_outlined, size: 22, color: p.found),
                ],
              ),
              const SizedBox(height: 16),
              Divider(height: 1, color: p.border),
              const SizedBox(height: 14),

              if (_editingAccount) ...[
                TextField(
                  controller: _nameCtrl,
                  decoration: const InputDecoration(labelText: 'Full name'),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: _idCtrl,
                  decoration: const InputDecoration(labelText: 'Student / Staff ID'),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: _emailCtrl,
                  decoration: const InputDecoration(labelText: 'Campus email'),
                ),
                const SizedBox(height: 14),
                Row(
                  children: [
                    Expanded(
                      child: FilledButton(
                        onPressed: _saveProfile,
                        style: FilledButton.styleFrom(
                          backgroundColor: p.primaryButtonBg,
                          foregroundColor: p.primaryButtonFg,
                          minimumSize: const Size(0, 42),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                        ),
                        child: const Text('Save Profile'),
                      ),
                    ),
                    const SizedBox(width: 8),
                    OutlinedButton(
                      onPressed: () => setState(() => _editingAccount = false),
                      style: OutlinedButton.styleFrom(
                        side: BorderSide(color: p.border),
                        foregroundColor: p.muted,
                        minimumSize: const Size(0, 42),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                      ),
                      child: const Text('Cancel'),
                    ),
                  ],
                ),
              ] else
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    OutlinedButton(
                      onPressed: _startEdit,
                      style: OutlinedButton.styleFrom(
                        side: BorderSide(color: p.border),
                        foregroundColor: p.ink,
                        minimumSize: const Size(0, 38),
                        padding: const EdgeInsets.symmetric(horizontal: 14),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                      ),
                      child: Text(
                        u.isGuest ? 'Sign in with Student ID' : 'Edit Profile',
                        style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600),
                      ),
                    ),
                    if (!u.isGuest)
                      TextButton(
                        onPressed: () => widget.onUpdateUser(
                          u.copyWith(
                            name: 'Campus Guest',
                            studentId: 'GUEST',
                            email: 'guest@campus.edu',
                            isGuest: true,
                          ),
                        ),
                        child: Text(
                          'Switch to Guest',
                          style: ReFindTypography.body(context, size: 12.5, color: p.muted),
                        ),
                      )
                    else
                      TextButton(
                        onPressed: () => widget.onUpdateUser(
                          const UserProfile(
                            name: 'MD Golam Mahbub Shihab',
                            studentId: 'F24040132',
                            email: 'shihab@campus.edu',
                            isGuest: false,
                            matchAlerts: true,
                          ),
                        ),
                        child: Text(
                          'Use Demo Student',
                          style: ReFindTypography.body(
                            context,
                            size: 12.5,
                            weight: FontWeight.w600,
                            color: p.cobalt,
                          ),
                        ),
                      ),
                  ],
                ),

              const SizedBox(height: 16),
              Divider(height: 1, color: p.border),
              const SizedBox(height: 10),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                value: u.matchAlerts,
                activeThumbColor: p.cobalt,
                onChanged: (v) => widget.onUpdateUser(u.copyWith(matchAlerts: v)),
                title: Text(
                  'Potential match alerts',
                  style: ReFindTypography.body(context, size: 13, weight: FontWeight.w600),
                ),
                subtitle: Text(
                  'Notify when a strong opposite-type report is posted',
                  style: ReFindTypography.body(context, size: 11.5, color: p.muted),
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 18),
        Container(
          width: double.infinity,
          padding: const EdgeInsets.all(22),
          decoration: BoxDecoration(
            color: p.surface,
            borderRadius: BorderRadius.circular(18),
            border: Border.all(color: p.border),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Icon(Icons.shield_outlined, size: 18, color: p.found),
                  const SizedBox(width: 8),
                  Text(
                    'Safe Campus Handover Rules',
                    style: ReFindTypography.display(context, size: 15.5),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              for (final rule in const [
                '1. Always verify one private detail not shown in the public photo or text.',
                '2. Arrange handovers at staffed desks (Library Info, Union Help Counter, or Security).',
                '3. Keep personal phone numbers, dorm room numbers, and ID photos out of public listings.',
              ]) ...[
                Text(rule, style: ReFindTypography.body(context, size: 12.5, color: p.muted)),
                const SizedBox(height: 8),
              ],
            ],
          ),
        ),
      ],
    );
  }

  Widget _buildRightColumn(
    BuildContext context,
    List<ItemReport> myReports,
    List<ItemReport> activeThreads,
  ) {
    final p = context.palette;

    return Column(
      children: [
        // My Published Reports
        Container(
          width: double.infinity,
          padding: const EdgeInsets.all(22),
          decoration: BoxDecoration(
            color: p.surface,
            borderRadius: BorderRadius.circular(18),
            border: Border.all(color: p.border),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('My Published Reports', style: ReFindTypography.display(context, size: 19)),
                        const SizedBox(height: 2),
                        Text(
                          'Manage active lost or found reports and confirm reunions.',
                          style: ReFindTypography.body(context, size: 12.5, color: p.muted),
                        ),
                      ],
                    ),
                  ),
                  FilledButton(
                    onPressed: () => widget.onOpenReportModal(ReportType.lost),
                    style: FilledButton.styleFrom(
                      backgroundColor: p.primaryButtonBg,
                      foregroundColor: p.primaryButtonFg,
                      minimumSize: const Size(0, 40),
                      padding: const EdgeInsets.symmetric(horizontal: 14),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                    ),
                    child: const Text(
                      'New Report',
                      style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 16),
              Divider(height: 1, color: p.border),

              if (myReports.isEmpty)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 32),
                  child: Center(
                    child: Text(
                      'You have not published any reports yet.',
                      style: ReFindTypography.body(context, size: 13.5, color: p.muted),
                    ),
                  ),
                )
              else
                for (var i = 0; i < myReports.length; i++) ...[
                  if (i > 0) Divider(height: 1, color: p.border),
                  _MyReportRow(
                    report: myReports[i],
                    onSelect: () => widget.onSelectReport(myReports[i]),
                    onMatch: () => widget.onMatchReport(myReports[i]),
                    onResolve: () {
                      final zone = getCampusZone(myReports[i].buildingId);
                      widget.onResolveReport(
                        myReports[i].id,
                        'Verified and returned safely at ${zone.safeHandoverDesk ?? zone.name}.',
                      );
                    },
                  ),
                ],
            ],
          ),
        ),

        const SizedBox(height: 20),

        // Verification & Handover Inbox
        Container(
          width: double.infinity,
          padding: const EdgeInsets.all(22),
          decoration: BoxDecoration(
            color: p.surface,
            borderRadius: BorderRadius.circular(18),
            border: Border.all(color: p.border),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Icon(Icons.forum_outlined, size: 18, color: p.muted),
                  const SizedBox(width: 8),
                  Text(
                    'Verification & Handover Threads',
                    style: ReFindTypography.display(context, size: 18),
                  ),
                ],
              ),
              const SizedBox(height: 14),
              Divider(height: 1, color: p.border),
              if (activeThreads.isEmpty)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 28),
                  child: Center(
                    child: Text(
                      'No handover conversations yet. Open any case and verify a private detail to coordinate a safe campus return.',
                      textAlign: TextAlign.center,
                      style: ReFindTypography.body(context, size: 12.5, color: p.muted),
                    ),
                  ),
                )
              else
                for (var i = 0; i < activeThreads.length; i++) ...[
                  if (i > 0) Divider(height: 1, color: p.border),
                  InkWell(
                    onTap: () => widget.onSelectReport(activeThreads[i]),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(vertical: 14),
                      child: Row(
                        children: [
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  '${activeThreads[i].caseCode} · ${activeThreads[i].title}',
                                  style: ReFindTypography.body(context, size: 12, color: p.muted),
                                ),
                                const SizedBox(height: 4),
                                Text(
                                  '${activeThreads[i].messages.last.senderName}: ${activeThreads[i].messages.last.text}',
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: ReFindTypography.body(
                                    context,
                                    size: 13.5,
                                    weight: FontWeight.w500,
                                  ),
                                ),
                              ],
                            ),
                          ),
                          const SizedBox(width: 12),
                          Text(
                            formatRelativeTime(activeThreads[i].messages.last.timestamp),
                            style: ReFindTypography.mono(context, size: 11.5, color: p.muted),
                          ),
                        ],
                      ),
                    ),
                  ),
                ],
            ],
          ),
        ),
      ],
    );
  }
}

class _MyReportRow extends StatelessWidget {
  final ItemReport report;
  final VoidCallback onSelect;
  final VoidCallback onMatch;
  final VoidCallback onResolve;

  const _MyReportRow({
    required this.report,
    required this.onSelect,
    required this.onMatch,
    required this.onResolve,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final zone = getCampusZone(report.buildingId);
    final isReunited = report.status == ReportStatus.reunited;
    final statusColor = isReunited
        ? p.reunited
        : (report.type == ReportType.lost ? p.lost : p.found);
    final statusText = isReunited
        ? 'Reunited'
        : (report.type == ReportType.lost ? 'Lost' : 'Found');

    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 16),
      child: Wrap(
        spacing: 16,
        runSpacing: 12,
        alignment: WrapAlignment.spaceBetween,
        crossAxisAlignment: WrapCrossAlignment.center,
        children: [
          ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 420),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                RichText(
                  text: TextSpan(
                    style: ReFindTypography.body(context, size: 12, color: p.muted),
                    children: [
                      TextSpan(
                        text: statusText,
                        style: TextStyle(color: statusColor, fontWeight: FontWeight.w700),
                      ),
                      TextSpan(
                        text:
                            ' · ${report.caseCode} · ${zone.shortName} · ${formatRelativeTime(report.createdAt)}',
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 4),
                InkWell(
                  onTap: onSelect,
                  child: Text(
                    report.title,
                    style: ReFindTypography.display(context, size: 16.5),
                  ),
                ),
                if (report.resolutionNote != null) ...[
                  const SizedBox(height: 4),
                  Text(
                    report.resolutionNote!,
                    style: ReFindTypography.body(context, size: 12, color: p.reunited),
                  ),
                ],
              ],
            ),
          ),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              if (!isReunited) ...[
                OutlinedButton(
                  onPressed: onMatch,
                  style: OutlinedButton.styleFrom(
                    side: BorderSide(color: p.border),
                    foregroundColor: p.ink,
                    minimumSize: const Size(0, 38),
                    padding: const EdgeInsets.symmetric(horizontal: 12),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                  ),
                  child: const Text('Matches', style: TextStyle(fontSize: 12.5)),
                ),
                FilledButton(
                  onPressed: onResolve,
                  style: FilledButton.styleFrom(
                    backgroundColor: p.found,
                    foregroundColor: Colors.white,
                    minimumSize: const Size(0, 38),
                    padding: const EdgeInsets.symmetric(horizontal: 12),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                  ),
                  child: const Text('Mark Reunited', style: TextStyle(fontSize: 12.5)),
                ),
              ],
              TextButton(
                onPressed: onSelect,
                child: Text(
                  'Details',
                  style: ReFindTypography.body(
                    context,
                    size: 12.5,
                    weight: FontWeight.w600,
                    color: p.cobalt,
                  ),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
