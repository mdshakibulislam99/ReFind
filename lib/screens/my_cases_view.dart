import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../data/campus_data.dart';
import '../models/refind_models.dart';
import '../services/supabase_image_search_service.dart';
import '../state/refind_store.dart';
import '../theme/refind_theme.dart';
import '../widgets/auth_sheet.dart';
import '../widgets/handover_pass_sheet.dart';
import '../widgets/item_media.dart';
import '../widgets/report_modal.dart';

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
  static final RegExp _emailRegex = RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$');

  bool _editingProfile = false;
  String? _profileError;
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
  void didUpdateWidget(covariant MyCasesView oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (!_editingProfile) {
      _syncControllersFromUser();
    }
  }

  void _syncControllersFromUser() {
    final u = widget.store.user;
    if (_nameCtrl.text != u.name) _nameCtrl.text = u.name;
    if (_idCtrl.text != u.studentId) _idCtrl.text = u.studentId;
    if (_emailCtrl.text != u.email) _emailCtrl.text = u.email;
  }

  Future<void> _openAuthSheet({required bool initialSignUp}) async {
    final user = await showAuthSheet(
      context,
      store: widget.store,
      initialSignUp: initialSignUp,
    );
    if (user != null && mounted) {
      _syncControllersFromUser();
      setState(() {
        _profileError = null;
        _editingProfile = false;
      });
      _showToast('Signed in as ${user.name}.');
    }
  }

  Future<void> _signOut() async {
    try {
      await SupabaseImageSearchService.instance.signOut();
    } catch (error) {
      _showToast('Could not sign out: $error');
      return;
    }
    widget.store.signOut();
    if (!mounted) return;
    _syncControllersFromUser();
    setState(() {
      _profileError = null;
      _editingProfile = false;
    });
    _showToast('Signed out.');
  }

  @override
  void dispose() {
    _nameCtrl.dispose();
    _idCtrl.dispose();
    _emailCtrl.dispose();
    super.dispose();
  }

  void _showToast(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        behavior: SnackBarBehavior.floating,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
        content: Text(message),
      ),
    );
  }

  void _saveProfile() {
    final nextName = _nameCtrl.text.trim();
    final nextId = _idCtrl.text.trim();
    final nextEmail = _emailCtrl.text.trim();

    if (nextName.length < 2) {
      setState(
        () => _profileError =
            'Please enter your full name (at least 2 characters).',
      );
      return;
    }
    if (nextId.length < 3) {
      setState(() => _profileError = 'Please enter a valid Student ID.');
      return;
    }
    if (!_emailRegex.hasMatch(nextEmail)) {
      setState(
        () => _profileError = 'Please enter a valid campus email address.',
      );
      return;
    }

    widget.store.updateUser(
      widget.store.user.copyWith(
        name: nextName,
        studentId: nextId,
        email: nextEmail,
        isGuest: false,
      ),
    );
    setState(() {
      _profileError = null;
      _editingProfile = false;
    });
    _showToast('Profile saved.');
  }

  Future<void> _toggleGuest() async {
    final u = widget.store.user;
    if (SupabaseImageSearchService.instance.isConfigured) {
      if (u.isGuest) {
        await _openAuthSheet(initialSignUp: true);
      } else {
        await _signOut();
      }
      return;
    }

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
    setState(() {
      _profileError = null;
      _editingProfile = false;
    });
  }

  Future<void> _editReport(ItemReport report) async {
    final updated = await showReportModal(
      context,
      store: widget.store,
      initialType: report.type,
      editingReport: report,
    );
    if (updated != null) {
      _showToast('${updated.caseCode} updated.');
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

  Future<void> _confirmDeleteReport(ItemReport report) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Delete report?'),
        content: Text(
          'Remove ${report.caseCode} (${report.title}) permanently?',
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
    if (confirmed == true) {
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
      _showToast('${report.caseCode} deleted.');
    }
  }

  Future<void> _confirmResetDemo() async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Reset sample data?'),
        content: const Text(
          'This restores the default demo listings and clears locally saved changes on this device.',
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
            child: const Text('Reset data'),
          ),
        ],
      ),
    );
    if (confirmed == true) {
      widget.store.resetDemoData();
      final u = widget.store.user;
      _nameCtrl.text = u.name;
      _idCtrl.text = u.studentId;
      _emailCtrl.text = u.email;
      _showToast('Demo listings restored.');
    }
  }

  Future<void> _exportJson() async {
    final json = widget.store.exportStateJson();
    await Clipboard.setData(ClipboardData(text: json));
    _showToast('Backup JSON copied to clipboard.');
  }

  String _initials(String name) {
    final parts = name.trim().split(RegExp(r'\s+'));
    if (parts.isEmpty || parts.first.isEmpty) return 'RF';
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
    final savedReports = widget.store.savedReports;
    final autoAlerts = widget.store.autoMatchAlerts;
    final threads = widget.store.reports
        .where(
          (r) =>
              (r.isMine || r.claimStatus != ClaimStatus.none) &&
              (r.messages.isNotEmpty || r.verifiedByCurrentUser),
        )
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
                        width: 50,
                        height: 50,
                        alignment: Alignment.center,
                        decoration: BoxDecoration(
                          gradient: p.brandGradient,
                          borderRadius: BorderRadius.circular(15),
                          boxShadow: [
                            BoxShadow(
                              color: p.brand.withValues(alpha: 0.25),
                              blurRadius: 10,
                              offset: const Offset(0, 4),
                            ),
                          ],
                        ),
                        child: Text(
                          _initials(u.name),
                          style: ReFindTypography.display(
                            context,
                            size: 19,
                            color: Colors.white,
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
                              u.isGuest
                                  ? 'Guest · Not signed in'
                                  : '${u.email} · ${u.studentId}',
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
                      if (!SupabaseImageSearchService.instance.isConfigured)
                        TextButton(
                          onPressed: () => setState(() {
                            _profileError = null;
                            _editingProfile = !_editingProfile;
                          }),
                          child: Text(_editingProfile ? 'Close' : 'Edit'),
                        ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  if (widget.store.isSignedIn)
                    SizedBox(
                      width: double.infinity,
                      height: 40,
                      child: OutlinedButton(
                        onPressed: _signOut,
                        style: OutlinedButton.styleFrom(
                          foregroundColor: p.ink,
                          side: BorderSide(color: p.borderStrong),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(11),
                          ),
                        ),
                        child: const Text('Sign out'),
                      ),
                    )
                  else
                    Row(
                      children: [
                        Expanded(
                          child: SizedBox(
                            height: 40,
                            child: FilledButton(
                              onPressed: () =>
                                  _openAuthSheet(initialSignUp: true),
                              style: FilledButton.styleFrom(
                                backgroundColor: p.primaryButtonBg,
                                foregroundColor: p.primaryButtonFg,
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 10,
                                ),
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(11),
                                ),
                              ),
                              child: const Text(
                                'Create account',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: SizedBox(
                            height: 40,
                            child: OutlinedButton(
                              onPressed: () =>
                                  _openAuthSheet(initialSignUp: false),
                              style: OutlinedButton.styleFrom(
                                foregroundColor: p.ink,
                                side: BorderSide(color: p.borderStrong),
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 10,
                                ),
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(11),
                                ),
                              ),
                              child: const Text(
                                'Sign in',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                          ),
                        ),
                      ],
                    ),
                  if (_editingProfile &&
                      !SupabaseImageSearchService.instance.isConfigured) ...[
                    const SizedBox(height: 14),
                    if (_profileError != null) ...[
                      Container(
                        width: double.infinity,
                        padding: const EdgeInsets.all(10),
                        margin: const EdgeInsets.only(bottom: 10),
                        decoration: BoxDecoration(
                          color: p.lost.withValues(alpha: 0.1),
                          borderRadius: BorderRadius.circular(10),
                        ),
                        child: Text(
                          _profileError!,
                          style: ReFindTypography.body(
                            context,
                            size: 12.5,
                            color: p.lost,
                            weight: FontWeight.w500,
                          ),
                        ),
                      ),
                    ],
                    TextField(
                      controller: _nameCtrl,
                      decoration: const InputDecoration(labelText: 'Full name'),
                    ),
                    const SizedBox(height: 10),
                    TextField(
                      controller: _idCtrl,
                      decoration: const InputDecoration(
                        labelText: 'Student ID',
                      ),
                    ),
                    const SizedBox(height: 10),
                    TextField(
                      controller: _emailCtrl,
                      keyboardType: TextInputType.emailAddress,
                      decoration: const InputDecoration(
                        labelText: 'Campus email',
                      ),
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
                          onPressed: () => unawaited(_toggleGuest()),
                          child: Text(
                            SupabaseImageSearchService.instance.isConfigured
                                ? (u.isGuest
                                      ? 'Create account / sign in'
                                      : 'Sign out')
                                : (u.isGuest ? 'Use student' : 'Guest mode'),
                          ),
                        ),
                      ],
                    ),
                  ],
                ],
              ),
            ),
            if (widget.store.cloudSyncError case final error?) ...[
              const SizedBox(height: 10),
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: p.lost.withValues(alpha: 0.1),
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: p.lost.withValues(alpha: 0.3)),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      error,
                      style: ReFindTypography.body(
                        context,
                        size: 12.5,
                        color: p.lost,
                      ),
                    ),
                    if (!widget.store.user.isGuest)
                      Align(
                        alignment: Alignment.centerRight,
                        child: TextButton(
                          onPressed: () => unawaited(
                            widget.store.retryCloudAccountInitialization(),
                          ),
                          child: const Text('Retry account sync'),
                        ),
                      ),
                  ],
                ),
              ),
            ],

            const SizedBox(height: 14),

            // Clean Settings & Data List
            Container(
              decoration: BoxDecoration(
                color: p.surface,
                borderRadius: BorderRadius.circular(18),
                border: Border.all(color: p.border),
              ),
              clipBehavior: Clip.antiAlias,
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
                  Divider(height: 1, color: p.border),
                  InkWell(
                    onTap: _exportJson,
                    child: _SettingsTile(
                      icon: Icons.download_outlined,
                      title: 'Export data backup',
                      subtitle: 'Copy your cases & chats as JSON',
                      trailing: Icon(
                        Icons.copy_rounded,
                        size: 18,
                        color: p.muted,
                      ),
                    ),
                  ),
                  if (!SupabaseImageSearchService.instance.isConfigured) ...[
                    Divider(height: 1, color: p.border),
                    InkWell(
                      onTap: _confirmResetDemo,
                      child: _SettingsTile(
                        icon: Icons.restore_rounded,
                        title: 'Reset sample data',
                        subtitle: 'Restore default campus cases',
                        trailing: Icon(
                          Icons.chevron_right_rounded,
                          size: 20,
                          color: p.muted,
                        ),
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ],
        );

        final casesSection = Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (autoAlerts.isNotEmpty) ...[
              Row(
                children: [
                  Expanded(
                    child: Text(
                      'Auto-match alerts (${autoAlerts.length})',
                      style: ReFindTypography.sectionTitle(context),
                    ),
                  ),
                  Text(
                    'New found matches',
                    style: ReFindTypography.body(
                      context,
                      size: 12,
                      color: p.found,
                      weight: FontWeight.w600,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              Container(
                decoration: BoxDecoration(
                  color: p.surface,
                  borderRadius: BorderRadius.circular(18),
                  border: Border.all(color: p.found.withValues(alpha: 0.35)),
                  boxShadow: p.cardShadow,
                ),
                clipBehavior: Clip.antiAlias,
                child: Column(
                  children: List.generate(autoAlerts.length, (i) {
                    final alert = autoAlerts[i];
                    final lost = widget.store.findById(alert.lostReportId);
                    final found = widget.store.findById(alert.foundReportId);
                    if (lost == null || found == null) {
                      return const SizedBox.shrink();
                    }
                    return InkWell(
                      onTap: () =>
                          widget.store.jumpToMatchPair(lost.id, found.id),
                      child: Container(
                        padding: const EdgeInsets.all(14),
                        decoration: BoxDecoration(
                          color: alert.isRead
                              ? Colors.transparent
                              : p.found.withValues(alpha: 0.06),
                          border: i > 0
                              ? Border(top: BorderSide(color: p.border))
                              : null,
                        ),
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
                                borderRadius: BorderRadius.circular(11),
                              ),
                            ),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    '${alert.score}% match for ${lost.title}',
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
                                    'Found: ${found.title} · ${alert.reason}',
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
                            IconButton(
                              tooltip: 'Dismiss alert',
                              onPressed: () =>
                                  widget.store.dismissAlert(alert.id),
                              icon: Icon(
                                Icons.close_rounded,
                                size: 18,
                                color: p.muted,
                              ),
                            ),
                          ],
                        ),
                      ),
                    );
                  }),
                ),
              ),
              const SizedBox(height: 18),
            ],
            if (savedReports.isNotEmpty) ...[
              Text(
                'Saved watchlist (${savedReports.length})',
                style: ReFindTypography.sectionTitle(context),
              ),
              const SizedBox(height: 8),
              Container(
                decoration: BoxDecoration(
                  color: p.surface,
                  borderRadius: BorderRadius.circular(18),
                  border: Border.all(color: p.border),
                  boxShadow: p.cardShadow,
                ),
                clipBehavior: Clip.antiAlias,
                child: Column(
                  children: List.generate(savedReports.length, (i) {
                    final item = savedReports[i];
                    return InkWell(
                      onTap: () => widget.onOpenDetail(item),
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
                                photo: item.photos.isNotEmpty
                                    ? item.photos.first
                                    : null,
                                category: item.category,
                                colorValue: item.colorValue,
                                colorName: item.colorName,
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
                                    item.title,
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
                                    '${item.type == ReportType.lost ? 'Lost' : 'Found'} · ${formatReportPlaceLabel(item, short: true)} · ${item.caseCode}',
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
                            IconButton(
                              tooltip: 'Remove from watchlist',
                              onPressed: () =>
                                  widget.store.toggleSaved(item.id),
                              icon: Icon(
                                Icons.bookmark_rounded,
                                size: 19,
                                color: p.brand,
                              ),
                            ),
                          ],
                        ),
                      ),
                    );
                  }),
                ),
              ),
              const SizedBox(height: 18),
            ],
            Row(
              children: [
                Expanded(
                  child: Text(
                    'My reports (${myReports.length})',
                    style: ReFindTypography.sectionTitle(context),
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
                    onResolve: () {
                      widget.store.resolveReport(r.id);
                      unawaited(_syncCloudReport(r.id));
                    },
                    onReopen: () {
                      widget.store.reopenReport(r.id);
                      unawaited(_syncCloudReport(r.id));
                      _showToast('${r.caseCode} reopened.');
                    },
                    onEdit: () => _editReport(r),
                    onDelete: () => _confirmDeleteReport(r),
                  ),
                ),
              ),

            const SizedBox(height: 16),

            Text(
              'Handover messages',
              style: ReFindTypography.sectionTitle(context),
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
                    final lastMsg = r.messages.isNotEmpty
                        ? r.messages.last
                        : null;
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
                            if (r.handoverCode != null &&
                                r.status != ReportStatus.reunited)
                              IconButton(
                                tooltip: 'Open Handover Pass',
                                onPressed: () => showHandoverPassSheet(
                                  context,
                                  store: widget.store,
                                  report: r,
                                ),
                                icon: Icon(
                                  Icons.qr_code_2_rounded,
                                  size: 20,
                                  color: p.brand,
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
            Text('My Cases', style: ReFindTypography.pageTitle(context)),
            const SizedBox(height: 6),
            Text(
              'Track your reports, handovers, and account settings.',
              style: ReFindTypography.body(context, size: 14.5, color: p.muted),
            ),
            const SizedBox(height: 18),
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
  final VoidCallback onReopen;
  final VoidCallback onEdit;
  final VoidCallback onDelete;

  const _CaseStatusCard({
    required this.report,
    required this.topScore,
    required this.onInspect,
    required this.onMatch,
    required this.onResolve,
    required this.onReopen,
    required this.onEdit,
    required this.onDelete,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final isReunited = report.status == ReportStatus.reunited;
    final step = isReunited ? 3 : (topScore != null && topScore! >= 75 ? 2 : 1);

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
          Row(
            children: [
              Expanded(
                child: InkWell(
                  onTap: onInspect,
                  borderRadius: BorderRadius.circular(12),
                  child: Row(
                    children: [
                      SizedBox(
                        width: 60,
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
                              style: ReFindTypography.cardTitle(
                                context,
                                size: 17.5,
                              ),
                            ),
                            Text(
                              formatReportPlaceLabel(report),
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
              ),
              PopupMenuButton<String>(
                tooltip: 'Report options',
                color: p.surface,
                icon: Icon(Icons.more_vert_rounded, size: 20, color: p.muted),
                onSelected: (v) {
                  if (v == 'edit') onEdit();
                  if (v == 'reopen') onReopen();
                  if (v == 'delete') onDelete();
                },
                itemBuilder: (ctx) => [
                  if (!isReunited)
                    const PopupMenuItem(
                      value: 'edit',
                      child: Text('Edit report'),
                    ),
                  if (isReunited)
                    const PopupMenuItem(
                      value: 'reopen',
                      child: Text('Reopen case'),
                    ),
                  PopupMenuItem(
                    value: 'delete',
                    child: Text(
                      'Delete report',
                      style: TextStyle(color: p.lost),
                    ),
                  ),
                ],
              ),
            ],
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

          const SizedBox(height: 12),
          if (!isReunited)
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
            )
          else
            SizedBox(
              width: double.infinity,
              height: 38,
              child: OutlinedButton.icon(
                onPressed: onReopen,
                icon: const Icon(Icons.refresh_rounded, size: 16),
                label: const Text('Reopen case'),
                style: OutlinedButton.styleFrom(
                  foregroundColor: p.ink,
                  side: BorderSide(color: p.borderStrong),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(11),
                  ),
                ),
              ),
            ),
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
