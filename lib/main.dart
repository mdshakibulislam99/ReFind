import 'package:flutter/material.dart';
import 'models/refind_models.dart';
import 'screens/campus_map_view.dart';
import 'screens/discover_view.dart';
import 'screens/my_cases_view.dart';
import 'screens/visual_match_view.dart';
import 'state/refind_store.dart';
import 'theme/refind_theme.dart';
import 'widgets/case_detail_sheet.dart';
import 'widgets/report_modal.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const ReFindApp());
}

class ReFindApp extends StatefulWidget {
  const ReFindApp({super.key});

  @override
  State<ReFindApp> createState() => _ReFindAppState();
}

class _ReFindAppState extends State<ReFindApp> {
  final ReFindStore _store = ReFindStore();

  @override
  void dispose() {
    _store.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: _store,
      builder: (context, _) {
        return MaterialApp(
          title: 'ReFind — Smart Campus Lost & Found Recovery',
          debugShowCheckedModeBanner: false,
          theme: buildReFindTheme(Brightness.light),
          darkTheme: buildReFindTheme(Brightness.dark),
          themeMode: _store.darkMode ? ThemeMode.dark : ThemeMode.light,
          home: ReFindShell(store: _store),
        );
      },
    );
  }
}

class ReFindShell extends StatefulWidget {
  final ReFindStore store;
  const ReFindShell({super.key, required this.store});

  @override
  State<ReFindShell> createState() => _ReFindShellState();
}

class _ReFindShellState extends State<ReFindShell> {
  ReFindStore get store => widget.store;

  void _showToast(String message) {
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(
        SnackBar(
          content: Text(message),
          behavior: SnackBarBehavior.floating,
          width: 380,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
        ),
      );
  }

  Future<void> _openReportModal(ReportType initialType) async {
    final result = await showDialog<ReportModalResult>(
      context: context,
      builder: (_) => ReportModal(initialType: initialType, user: store.user),
    );
    if (result == null || !mounted) return;

    final created = store.addReport(
      type: result.type,
      title: result.title,
      category: result.category,
      color: result.color,
      brand: result.brand,
      description: result.description,
      photos: result.photos,
      buildingId: result.buildingId,
      locationNote: result.locationNote,
      occurredAt: result.occurredAt,
      verificationQuestion: result.verificationQuestion,
      routeZoneIds: result.routeZoneIds,
    );

    _showToast('Case ${created.caseCode} published to campus registry.');
    if (result.openMatchImmediately) {
      store.jumpToMatch(created);
    }
  }

  Future<void> _openCaseDetail(ItemReport report) async {
    await showGeneralDialog<void>(
      context: context,
      barrierDismissible: true,
      barrierLabel: 'Close case details',
      barrierColor: Colors.black.withValues(alpha: 0.45),
      transitionDuration: const Duration(milliseconds: 180),
      pageBuilder: (dialogContext, _, _) {
        return ListenableBuilder(
          listenable: store,
          builder: (_, _) {
            final latest = store.findById(report.id) ?? report;
            return CaseDetailDialog(
              report: latest,
              user: store.user,
              onMatchReport: store.jumpToMatch,
              onSendMessage: ({
                required String text,
                bool isVerificationAnswer = false,
                String? suggestedMeetup,
              }) {
                store.sendMessage(
                  reportId: latest.id,
                  text: text,
                  isVerificationAnswer: isVerificationAnswer,
                  suggestedMeetup: suggestedMeetup,
                );
                _showToast(
                  isVerificationAnswer
                      ? 'Verification sent. Handover thread unlocked.'
                      : 'Handover message sent.',
                );
              },
              onResolve: (note) {
                store.resolveReport(latest.id, resolutionNote: note);
                _showToast('Case ${latest.caseCode} marked as reunited.');
              },
            );
          },
        );
      },
      transitionBuilder: (_, anim, _, child) {
        final slide = Tween<Offset>(
          begin: const Offset(0.12, 0),
          end: Offset.zero,
        ).animate(CurvedAnimation(parent: anim, curve: Curves.easeOutCubic));
        return FadeTransition(
          opacity: anim,
          child: SlideTransition(position: slide, child: child),
        );
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final width = MediaQuery.of(context).size.width;
    final isDesktop = width >= 840;

    return ListenableBuilder(
      listenable: store,
      builder: (context, _) {
        final tab = store.activeTab;

        return Scaffold(
          backgroundColor: p.canvas,
          body: Column(
            children: [
              // Strict 3-Zone Top Navigation Bar Contract
              Container(
                height: 64,
                decoration: BoxDecoration(
                  color: p.canvas.withValues(alpha: 0.94),
                  border: Border(bottom: BorderSide(color: p.border)),
                ),
                child: Center(
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 1240),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 20),
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          // Zone 1: Single-element Brand Wordmark
                          InkWell(
                            borderRadius: BorderRadius.circular(8),
                            onTap: () => store.setActiveTab(NavTab.discover),
                            child: Padding(
                              padding: const EdgeInsets.symmetric(vertical: 6, horizontal: 2),
                              child: Text(
                                'ReFind',
                                style: ReFindTypography.display(
                                  context,
                                  size: 22,
                                  weight: FontWeight.w700,
                                ),
                              ),
                            ),
                          ),

                          // Zone 2: 4 Single-Line Text Navigation Links (Desktop)
                          if (isDesktop)
                            Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                for (final item in const [
                                  (NavTab.discover, 'Discover'),
                                  (NavTab.match, 'Visual Match'),
                                  (NavTab.map, 'Campus Map'),
                                  (NavTab.cases, 'My Cases'),
                                ])
                                  _TopNavLink(
                                    label: item.$2,
                                    active: tab == item.$1,
                                    onTap: () => store.setActiveTab(item.$1),
                                  ),
                              ],
                            ),

                          // Zone 3: Single Primary CTA Button
                          FilledButton(
                            onPressed: () => _openReportModal(ReportType.lost),
                            style: FilledButton.styleFrom(
                              backgroundColor: p.primaryButtonBg,
                              foregroundColor: p.primaryButtonFg,
                              minimumSize: const Size(0, 40),
                              padding: const EdgeInsets.symmetric(horizontal: 16),
                              shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(11),
                              ),
                            ),
                            child: const Text(
                              'Report Item',
                              style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),

              // Main Scrollable Workspace Viewport
              Expanded(
                child: SingleChildScrollView(
                  child: Column(
                    children: [
                      Center(
                        child: ConstrainedBox(
                          constraints: const BoxConstraints(maxWidth: 1240),
                          child: Padding(
                            padding: EdgeInsets.fromLTRB(
                              20,
                              28,
                              20,
                              isDesktop ? 56 : 32,
                            ),
                            child: switch (tab) {
                              NavTab.discover => DiscoverView(
                                  reports: store.reports,
                                  onOpenReportModal: _openReportModal,
                                  onSelectReport: _openCaseDetail,
                                  onMatchReport: store.jumpToMatch,
                                ),
                              NavTab.match => VisualMatchView(
                                  reports: store.reports,
                                  initialReportId: store.matchTargetReportId,
                                  onSelectReport: _openCaseDetail,
                                ),
                              NavTab.map => CampusMapView(
                                  reports: store.reports,
                                  onSelectReport: _openCaseDetail,
                                  onMatchReport: store.jumpToMatch,
                                ),
                              NavTab.cases => MyCasesView(
                                  user: store.user,
                                  reports: store.reports,
                                  darkMode: store.darkMode,
                                  onToggleDarkMode: store.toggleDarkMode,
                                  onUpdateUser: store.updateUser,
                                  onOpenReportModal: _openReportModal,
                                  onSelectReport: _openCaseDetail,
                                  onMatchReport: store.jumpToMatch,
                                  onResolveReport: (id, note) {
                                    store.resolveReport(id, resolutionNote: note);
                                    _showToast('Case marked as reunited.');
                                  },
                                ),
                            },
                          ),
                        ),
                      ),
                      if (isDesktop)
                        Container(
                          width: double.infinity,
                          decoration: BoxDecoration(
                            border: Border(top: BorderSide(color: p.border)),
                          ),
                          child: Center(
                            child: ConstrainedBox(
                              constraints: const BoxConstraints(maxWidth: 1240),
                              child: Padding(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 20,
                                  vertical: 20,
                                ),
                                child: Row(
                                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                  children: [
                                    Text(
                                      'ReFind · Smart Campus Lost & Found Recovery System',
                                      style: ReFindTypography.body(
                                        context,
                                        size: 12,
                                        color: p.muted,
                                      ),
                                    ),
                                    Text(
                                      'Approximate building zones · Private detail verification required before handover',
                                      style: ReFindTypography.body(
                                        context,
                                        size: 12,
                                        color: p.muted,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                          ),
                        ),
                    ],
                  ),
                ),
              ),
            ],
          ),

          // Mobile Thumb-Zone Bottom Tab Bar (< 840px)
          bottomNavigationBar: isDesktop
              ? null
              : Container(
                  height: 62,
                  decoration: BoxDecoration(
                    color: p.surface,
                    border: Border(top: BorderSide(color: p.border)),
                  ),
                  child: Row(
                    children: [
                      for (final item in const [
                        (NavTab.discover, 'Discover', Icons.explore_outlined),
                        (NavTab.match, 'Match', Icons.auto_awesome_outlined),
                        (NavTab.map, 'Map', Icons.map_outlined),
                        (NavTab.cases, 'Cases', Icons.folder_outlined),
                      ])
                        Expanded(
                          child: InkWell(
                            onTap: () => store.setActiveTab(item.$1),
                            child: Column(
                              mainAxisAlignment: MainAxisAlignment.center,
                              children: [
                                Icon(
                                  item.$3,
                                  size: 21,
                                  color: tab == item.$1 ? p.cobalt : p.muted,
                                ),
                                const SizedBox(height: 3),
                                Text(
                                  item.$2,
                                  style: ReFindTypography.body(
                                    context,
                                    size: 11,
                                    weight: tab == item.$1 ? FontWeight.w700 : FontWeight.w500,
                                    color: tab == item.$1 ? p.cobalt : p.muted,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                    ],
                  ),
                ),
        );
      },
    );
  }
}

class _TopNavLink extends StatelessWidget {
  final String label;
  final bool active;
  final VoidCallback onTap;

  const _TopNavLink({
    required this.label,
    required this.active,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return InkWell(
      onTap: onTap,
      child: Container(
        height: 64,
        padding: const EdgeInsets.symmetric(horizontal: 14),
        decoration: BoxDecoration(
          border: Border(
            bottom: BorderSide(
              width: 2,
              color: active ? p.cobalt : Colors.transparent,
            ),
          ),
        ),
        child: Center(
          child: Text(
            label,
            style: ReFindTypography.body(
              context,
              size: 13.5,
              weight: active ? FontWeight.w600 : FontWeight.w500,
              color: active ? p.ink : p.muted,
            ),
          ),
        ),
      ),
    );
  }
}
