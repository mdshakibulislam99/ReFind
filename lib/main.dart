import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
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
  SystemChrome.setSystemUIOverlayStyle(
    const SystemUiOverlayStyle(statusBarColor: Colors.transparent),
  );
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
          title: 'ReFind',
          debugShowCheckedModeBanner: false,
          themeMode: _store.darkMode ? ThemeMode.dark : ThemeMode.light,
          theme: buildReFindTheme(Brightness.light),
          darkTheme: buildReFindTheme(Brightness.dark),
          home: _ReFindShell(store: _store),
        );
      },
    );
  }
}

class _ReFindShell extends StatelessWidget {
  final ReFindStore store;
  const _ReFindShell({required this.store});

  Future<void> _openReport(BuildContext context, ReportType type) async {
    final created = await showReportModal(
      context,
      store: store,
      initialType: type,
    );
    if (created != null && context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          behavior: SnackBarBehavior.floating,
          shape:
              RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
          content: Text('${created.caseCode} posted to campus feed.'),
          action: SnackBarAction(
            label: 'Match',
            onPressed: () => store.jumpToMatch(created),
          ),
        ),
      );
    }
  }

  void _openDetail(BuildContext context, ItemReport report) {
    showCaseDetailSheet(context, store: store, reportId: report.id);
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final width = MediaQuery.of(context).size.width;
    final isDesktop = width >= 860;

    Widget activeView;
    switch (store.activeTab) {
      case NavTab.discover:
        activeView = DiscoverView(
          key: const ValueKey(NavTab.discover),
          store: store,
          onOpenReportModal: (t) => _openReport(context, t),
          onOpenDetail: (r) => _openDetail(context, r),
        );
      case NavTab.match:
        activeView = VisualMatchView(
          key: const ValueKey(NavTab.match),
          store: store,
          onOpenDetail: (r) => _openDetail(context, r),
        );
      case NavTab.map:
        activeView = CampusMapView(
          key: const ValueKey(NavTab.map),
          store: store,
          onOpenDetail: (r) => _openDetail(context, r),
        );
      case NavTab.cases:
        activeView = MyCasesView(
          key: const ValueKey(NavTab.cases),
          store: store,
          onOpenDetail: (r) => _openDetail(context, r),
          onOpenReportModal: (t) => _openReport(context, t),
        );
    }

    return Scaffold(
      backgroundColor: p.canvas,
      body: SafeArea(
        bottom: false,
        child: Column(
          children: [
            // Compact Native Mobile App Bar (or Clean 3-Zone Desktop Header)
            Container(
              height: 56,
              decoration: BoxDecoration(
                color: p.canvas,
                border: Border(bottom: BorderSide(color: p.border)),
              ),
              child: Center(
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 1120),
                  child: Padding(
                    padding: EdgeInsets.symmetric(
                      horizontal: isDesktop ? 24 : 16,
                    ),
                    child: Row(
                      children: [
                        // Brand
                        InkWell(
                          onTap: () => store.setActiveTab(NavTab.discover),
                          borderRadius: BorderRadius.circular(10),
                          child: Padding(
                            padding: const EdgeInsets.symmetric(vertical: 4),
                            child: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                const ReFindMark(size: 22),
                                const SizedBox(width: 9),
                                Text(
                                  'ReFind',
                                  style: ReFindTypography.display(
                                    context,
                                    size: 20,
                                    weight: FontWeight.w700,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),

                        const Spacer(),

                        if (isDesktop) ...[
                          _DesktopNavTab(
                            label: 'Home',
                            active: store.activeTab == NavTab.discover,
                            onTap: () => store.setActiveTab(NavTab.discover),
                          ),
                          _DesktopNavTab(
                            label: 'Visual Match',
                            active: store.activeTab == NavTab.match,
                            onTap: () => store.setActiveTab(NavTab.match),
                          ),
                          _DesktopNavTab(
                            label: 'Campus Map',
                            active: store.activeTab == NavTab.map,
                            onTap: () => store.setActiveTab(NavTab.map),
                          ),
                          _DesktopNavTab(
                            label: 'My Cases',
                            active: store.activeTab == NavTab.cases,
                            onTap: () => store.setActiveTab(NavTab.cases),
                          ),
                          const Spacer(),
                          SizedBox(
                            height: 38,
                            child: FilledButton.icon(
                              onPressed: () =>
                                  _openReport(context, ReportType.lost),
                              icon: const Icon(Icons.add_rounded, size: 17),
                              label: const Text('Report'),
                              style: FilledButton.styleFrom(
                                backgroundColor: p.primaryButtonBg,
                                foregroundColor: p.primaryButtonFg,
                                padding:
                                    const EdgeInsets.symmetric(horizontal: 14),
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(11),
                                ),
                              ),
                            ),
                          ),
                        ] else ...[
                          // Clean minimal mobile top-right theme toggle
                          IconButton(
                            tooltip: 'Toggle theme',
                            onPressed: store.toggleDarkMode,
                            icon: Icon(
                              store.darkMode
                                  ? Icons.light_mode_outlined
                                  : Icons.dark_mode_outlined,
                              size: 21,
                              color: p.ink,
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                ),
              ),
            ),

            // Main Scrollable Content
            Expanded(
              child: SingleChildScrollView(
                physics: const BouncingScrollPhysics(),
                child: Center(
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 1120),
                    child: Padding(
                      padding: EdgeInsets.fromLTRB(
                        isDesktop ? 24 : 16,
                        isDesktop ? 22 : 14,
                        isDesktop ? 24 : 16,
                        isDesktop ? 40 : 28,
                      ),
                      child: activeView,
                    ),
                  ),
                ),
              ),
            ),
          ],
        ),
      ),

      // Native Android Bottom Navigation Bar with Center Thumb "+" Report Button
      bottomNavigationBar: isDesktop
          ? null
          : Container(
              decoration: BoxDecoration(
                color: p.surface,
                border: Border(top: BorderSide(color: p.border)),
              ),
              child: SafeArea(
                top: false,
                child: SizedBox(
                  height: 64,
                  child: Row(
                    children: [
                      _BottomNavSlot(
                        icon: store.activeTab == NavTab.discover
                            ? Icons.home_rounded
                            : Icons.home_outlined,
                        label: 'Home',
                        active: store.activeTab == NavTab.discover,
                        onTap: () => store.setActiveTab(NavTab.discover),
                      ),
                      _BottomNavSlot(
                        icon: store.activeTab == NavTab.match
                            ? Icons.center_focus_strong_rounded
                            : Icons.center_focus_strong_outlined,
                        label: 'Match',
                        active: store.activeTab == NavTab.match,
                        onTap: () => store.setActiveTab(NavTab.match),
                      ),
                      // Center Elevated Report Action in Thumb Zone
                      Expanded(
                        child: Center(
                          child: InkWell(
                            onTap: () => _openReport(context, ReportType.lost),
                            borderRadius: BorderRadius.circular(16),
                            child: Container(
                              width: 48,
                              height: 44,
                              decoration: BoxDecoration(
                                color: p.primaryButtonBg,
                                borderRadius: BorderRadius.circular(15),
                                boxShadow: [
                                  BoxShadow(
                                    color: p.brand.withValues(alpha: 0.28),
                                    blurRadius: 12,
                                    offset: const Offset(0, 4),
                                  ),
                                ],
                              ),
                              child: Icon(
                                Icons.add_rounded,
                                size: 24,
                                color: p.primaryButtonFg,
                              ),
                            ),
                          ),
                        ),
                      ),
                      _BottomNavSlot(
                        icon: store.activeTab == NavTab.map
                            ? Icons.map_rounded
                            : Icons.map_outlined,
                        label: 'Map',
                        active: store.activeTab == NavTab.map,
                        onTap: () => store.setActiveTab(NavTab.map),
                      ),
                      _BottomNavSlot(
                        icon: store.activeTab == NavTab.cases
                            ? Icons.person_rounded
                            : Icons.person_outline_rounded,
                        label: 'Cases',
                        active: store.activeTab == NavTab.cases,
                        onTap: () => store.setActiveTab(NavTab.cases),
                      ),
                    ],
                  ),
                ),
              ),
            ),
    );
  }
}

class _DesktopNavTab extends StatelessWidget {
  final String label;
  final bool active;
  final VoidCallback onTap;

  const _DesktopNavTab({
    required this.label,
    required this.active,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(10),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
        child: Text(
          label,
          style: ReFindTypography.body(
            context,
            size: 13.5,
            weight: active ? FontWeight.w600 : FontWeight.w500,
            color: active ? p.brand : p.muted,
          ),
        ),
      ),
    );
  }
}

class _BottomNavSlot extends StatelessWidget {
  final IconData icon;
  final String label;
  final bool active;
  final VoidCallback onTap;

  const _BottomNavSlot({
    required this.icon,
    required this.label,
    required this.active,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final color = active ? p.brand : p.muted;
    return Expanded(
      child: InkWell(
        onTap: onTap,
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Icon(icon, size: 22, color: color),
            const SizedBox(height: 3),
            Text(
              label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: ReFindTypography.body(
                context,
                size: 11,
                weight: active ? FontWeight.w600 : FontWeight.w500,
                color: color,
              ),
            ),
          ],
        ),
      ),
    );
  }
}
