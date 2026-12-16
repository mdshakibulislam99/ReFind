import 'dart:async';
import 'dart:ui';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'models/refind_models.dart';
import 'services/supabase_image_search_service.dart';
import 'screens/campus_map_view.dart';
import 'screens/discover_view.dart';
import 'screens/my_cases_view.dart';
import 'screens/notifications_sheet.dart';
import 'screens/visual_match_view.dart';
import 'state/refind_store.dart';
import 'theme/refind_theme.dart';
import 'widgets/auth_sheet.dart';
import 'widgets/campus_desks_sheet.dart';
import 'widgets/case_detail_sheet.dart';
import 'widgets/password_recovery_dialog.dart';
import 'widgets/report_modal.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await SupabaseImageSearchService.initialize();

  // Production error boundaries: prevent uncaught widget/async faults from
  // leaving users on a broken screen.
  FlutterError.onError = (FlutterErrorDetails details) {
    FlutterError.presentError(details);
  };
  PlatformDispatcher.instance.onError = (Object error, StackTrace stack) {
    if (kDebugMode) {
      debugPrint('Uncaught platform error: $error');
    }
    return true;
  };
  ErrorWidget.builder = (FlutterErrorDetails details) {
    return Material(
      color: const Color(0xFFF6F7F9),
      child: Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Container(
            constraints: const BoxConstraints(maxWidth: 360),
            padding: const EdgeInsets.all(20),
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(18),
              border: Border.all(color: const Color(0xFFE5E7EB)),
            ),
            child: const Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(
                  Icons.error_outline_rounded,
                  size: 32,
                  color: Color(0xFFDC2626),
                ),
                SizedBox(height: 10),
                Text(
                  'Something went wrong displaying this view.',
                  textAlign: TextAlign.center,
                  style: TextStyle(
                    fontSize: 15,
                    fontWeight: FontWeight.w600,
                    color: Color(0xFF111827),
                  ),
                ),
                SizedBox(height: 6),
                Text(
                  'Switch tabs or reload the page to recover.',
                  textAlign: TextAlign.center,
                  style: TextStyle(fontSize: 13, color: Color(0xFF6B7280)),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  };

  SystemChrome.setSystemUIOverlayStyle(
    const SystemUiOverlayStyle(statusBarColor: Colors.transparent),
  );
  runApp(const ReFindApp());
}

class ReFindApp extends StatefulWidget {
  final ReFindStore? store;
  const ReFindApp({super.key, this.store});

  @override
  State<ReFindApp> createState() => _ReFindAppState();
}

class _ReFindAppState extends State<ReFindApp> {
  late final ReFindStore _store;
  late final bool _ownsStore;
  int _cloudInitializationGeneration = 0;
  int _guestBrowseGeneration = 0;
  final GlobalKey<NavigatorState> _navigatorKey = GlobalKey<NavigatorState>();
  StreamSubscription<AuthState>? _authStateSubscription;
  bool _isShowingRecoveryDialog = false;

  @override
  void initState() {
    super.initState();
    _ownsStore = widget.store == null;
    _store = widget.store ?? ReFindStore();
    final cloud = SupabaseImageSearchService.instance;
    if (cloud.isConfigured) {
      _store.removeBuiltInDemoData();
      _authStateSubscription = Supabase.instance.client.auth.onAuthStateChange
          .listen(
            (authState) {
              if (authState.event != AuthChangeEvent.passwordRecovery ||
                  _isShowingRecoveryDialog) {
                return;
              }
              _isShowingRecoveryDialog = true;
              WidgetsBinding.instance.addPostFrameCallback((_) async {
                final context = _navigatorKey.currentContext;
                if (!mounted || context == null) {
                  _isShowingRecoveryDialog = false;
                  return;
                }
                await showPasswordRecoveryDialog(context);
                _isShowingRecoveryDialog = false;
              });
            },
            onError: (Object error, StackTrace stackTrace) {
              debugPrint('Supabase auth state listener failed: $error');
            },
          );
      _store.configureCloudAccount(
        initializeAccount: _initializeCloudAccount,
        writeAccountState: cloud.syncAccountState,
        writeClaimMutation: cloud.syncClaimMutation,
      );
    }
    if (cloud.isConfigured) {
      final user = cloud.currentUserProfile;
      if (user == null) {
        _store.signOut();
        unawaited(_loadGuestPublicReports());
      } else {
        unawaited(_initializeCloudAccount(user));
      }
    }
  }

  Future<void> _initializeCloudAccount(UserProfile user) async {
    final cloud = SupabaseImageSearchService.instance;
    _guestBrowseGeneration++;
    final generation = ++_cloudInitializationGeneration;
    final localState = _store.exportAccountState();
    final localReports = _store.localReportsForMigration;
    _store.disposeCloudAccount();
    _store.activateCloudAccount(user);
    var workspaceInstalled = false;

    try {
      var workspace = await cloud.loadAccountWorkspace();
      if (!_isCurrentCloudAccount(cloud, user, generation)) return;
      final existingReports = {
        for (final report in workspace.reports)
          if (report.isMine) report.id: report,
      };
      final migrationErrors = <String>[];
      final pendingLocalReports = <ItemReport>[];
      var migratedReports = false;
      for (final report in localReports) {
        if (!_isCurrentCloudAccount(cloud, user, generation)) return;
        try {
          await cloud.indexReport(existingReports[report.id] ?? report);
          migratedReports = true;
        } catch (error) {
          migrationErrors.add('${report.caseCode}: $error');
          if (!existingReports.containsKey(report.id)) {
            pendingLocalReports.add(report);
          }
        }
      }
      if (migratedReports) {
        workspace = await cloud.loadAccountWorkspace();
        if (!_isCurrentCloudAccount(cloud, user, generation)) return;
      }
      if (!_isCurrentCloudAccount(cloud, user, generation)) return;
      _store.mergeCloudAccountState(
        remoteState: workspace.accountState,
        localState: localState,
      );
      _store.replaceCloudWorkspace(
        workspace.reports,
        pendingLocalReports: pendingLocalReports,
      );
      workspaceInstalled = true;
      _store.configureCloudAccount(
        initializeAccount: _initializeCloudAccount,
        writeAccountState: cloud.syncAccountState,
        writeClaimMutation: cloud.syncClaimMutation,
      );
      await cloud.syncAccountState(_store.exportAccountState());
      if (!_isCurrentCloudAccount(cloud, user, generation)) return;
      if (migrationErrors.isNotEmpty) {
        _store.setCloudSyncError(
          'Some older device reports could not be migrated: ${migrationErrors.join('; ')}',
        );
      }
    } catch (error) {
      if (_isCurrentCloudAccount(cloud, user, generation)) {
        if (!workspaceInstalled) {
          _store.mergeCloudAccountState(
            remoteState: const {},
            localState: localState,
          );
          _store.replaceCloudWorkspace(
            const [],
            pendingLocalReports: localReports,
          );
        }
        _store.setCloudSyncError(
          'Signed in, but account data could not be loaded: $error',
        );
      }
    }
  }

  Future<void> _loadGuestPublicReports() async {
    final cloud = SupabaseImageSearchService.instance;
    final generation = ++_guestBrowseGeneration;
    try {
      final reports = await cloud.loadPublicReports();
      if (!mounted ||
          generation != _guestBrowseGeneration ||
          cloud.hasAuthenticatedUser) {
        return;
      }
      _store.replacePublicReports(reports);
    } catch (error) {
      if (mounted &&
          generation == _guestBrowseGeneration &&
          !cloud.hasAuthenticatedUser) {
        _store.setCloudSyncError('Could not load public reports: $error');
      }
    }
  }

  bool _isCurrentCloudAccount(
    SupabaseImageSearchService cloud,
    UserProfile user,
    int generation,
  ) {
    return mounted &&
        generation == _cloudInitializationGeneration &&
        cloud.currentUserProfile?.email == user.email;
  }

  @override
  void dispose() {
    unawaited(_authStateSubscription?.cancel());
    _store.disposeCloudAccount();
    if (_ownsStore) {
      _store.dispose();
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: _store,
      builder: (context, _) {
        return MaterialApp(
          navigatorKey: _navigatorKey,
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
    final cloud = SupabaseImageSearchService.instance;
    if (cloud.isConfigured && !cloud.hasAuthenticatedUser) {
      final user = await _openAuth(context);
      if (user == null || !context.mounted) return;
    }
    final created = await showReportModal(
      context,
      store: store,
      initialType: type,
    );
    if (created != null && context.mounted) {
      final alerts = store.lastCreatedAlerts;
      if (alerts.isNotEmpty && store.user.matchAlerts) {
        final topAlert = alerts.first;
        final matchedLost = store.findById(topAlert.lostReportId);
        final matchedFound = store.findById(topAlert.foundReportId);
        final targetTitle = created.type == ReportType.found
            ? (matchedLost?.title ?? 'your lost item')
            : (matchedFound?.title ?? 'a found item');
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            behavior: SnackBarBehavior.floating,
            duration: const Duration(seconds: 6),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(12),
            ),
            content: Text(
              'Auto-match (${topAlert.score}%): ${created.caseCode} matched "$targetTitle".',
            ),
            action: SnackBarAction(
              label: 'Inspect',
              onPressed: () => store.jumpToMatchPair(
                topAlert.lostReportId,
                topAlert.foundReportId,
              ),
            ),
          ),
        );
      } else {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            behavior: SnackBarBehavior.floating,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(12),
            ),
            content: Text(
              created.type == ReportType.lost
                  ? '${created.caseCode} posted — auto-matching enabled along your visited route.'
                  : '${created.caseCode} posted to feed.',
            ),
            action: SnackBarAction(
              label: 'Match',
              onPressed: () => store.jumpToMatch(created),
            ),
          ),
        );
      }
    }
  }

  void _openDetail(BuildContext context, ItemReport report) {
    if (store.findById(report.id) == null) {
      store.upsertPublicReport(report);
    }
    showCaseDetailSheet(
      context,
      store: store,
      reportId: report.id,
      onRequireAccount: () => _openAuth(context),
    );
  }

  void _openNotifications(BuildContext context) {
    showNotificationsSheet(
      context,
      store: store,
      onOpenDetail: (r) => _openDetail(context, r),
    );
  }

  void _openCampusDesks(BuildContext context) {
    showCampusDesksSheet(
      context,
      store: store,
      onOpenReportModal: (t) => _openReport(context, t),
    );
  }

  Future<UserProfile?> _openAuth(
    BuildContext context, {
    bool initialSignUp = true,
  }) async {
    final user = await showAuthSheet(
      context,
      store: store,
      initialSignUp: initialSignUp,
    );
    if (user != null && context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          behavior: SnackBarBehavior.floating,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(12),
          ),
          content: Text('Welcome, ${user.name}!'),
        ),
      );
    }
    return user;
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final width = MediaQuery.of(context).size.width;
    final isDesktop = width >= 860;
    final activeCaseBadge = store.activeMyCasesCount;
    final unreadMatchBadge = store.unreadAutoMatchCount;
    final notificationCount = store.totalNotificationCount;

    Widget activeView;
    switch (store.activeTab) {
      case NavTab.discover:
        activeView = DiscoverView(
          key: const ValueKey(NavTab.discover),
          store: store,
          onOpenReportModal: (t) => _openReport(context, t),
          onOpenDetail: (r) => _openDetail(context, r),
          onOpenDesks: () => _openCampusDesks(context),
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
          onOpenDesks: () => _openCampusDesks(context),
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
            // Clean Minimal Top Bar
            Container(
              height: isDesktop ? 58 : 54,
              decoration: BoxDecoration(
                color: p.surface,
                border: Border(bottom: BorderSide(color: p.border)),
              ),
              child: Center(
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 1120),
                  child: Padding(
                    padding: EdgeInsets.symmetric(
                      horizontal: isDesktop ? 24 : (width < 300 ? 10 : 16),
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
                                const ReFindMark(size: 24),
                                const SizedBox(width: 9),
                                Text(
                                  'ReFind',
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: ReFindTypography.display(
                                    context,
                                    size: width < 300 ? 19 : 22,
                                    weight: FontWeight.w700,
                                    letterSpacing: -0.65,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),

                        if (isDesktop) ...[
                          const SizedBox(width: 12),
                          Expanded(
                            child: Center(
                              child: SingleChildScrollView(
                                scrollDirection: Axis.horizontal,
                                child: Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    _DesktopNavTab(
                                      label: 'Home',
                                      active:
                                          store.activeTab == NavTab.discover,
                                      onTap: () =>
                                          store.setActiveTab(NavTab.discover),
                                    ),
                                    _DesktopNavTab(
                                      label: unreadMatchBadge > 0
                                          ? 'Visual Match ($unreadMatchBadge)'
                                          : 'Visual Match',
                                      active: store.activeTab == NavTab.match,
                                      onTap: () =>
                                          store.setActiveTab(NavTab.match),
                                    ),
                                    _DesktopNavTab(
                                      label: 'Map & Routes',
                                      active: store.activeTab == NavTab.map,
                                      onTap: () =>
                                          store.setActiveTab(NavTab.map),
                                    ),
                                    _DesktopNavTab(
                                      label: activeCaseBadge > 0
                                          ? 'My Cases ($activeCaseBadge)'
                                          : 'My Cases',
                                      active: store.activeTab == NavTab.cases,
                                      onTap: () =>
                                          store.setActiveTab(NavTab.cases),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                          ),
                          const SizedBox(width: 8),
                          _NotificationsBellButton(
                            count: notificationCount,
                            color: p.muted,
                            onPressed: () => _openNotifications(context),
                          ),
                          IconButton(
                            tooltip: 'Toggle theme',
                            onPressed: store.toggleDarkMode,
                            icon: Icon(
                              store.darkMode
                                  ? Icons.light_mode_outlined
                                  : Icons.dark_mode_outlined,
                              size: 20,
                              color: p.muted,
                            ),
                          ),
                          const SizedBox(width: 4),
                          SizedBox(
                            height: 38,
                            child: OutlinedButton.icon(
                              onPressed: () => _openAuth(
                                context,
                                initialSignUp: !store.isSignedIn,
                              ),
                              icon: Icon(
                                store.isSignedIn
                                    ? Icons.account_circle_outlined
                                    : Icons.login_rounded,
                                size: 17,
                              ),
                              label: Text(
                                store.isSignedIn ? 'Account' : 'Sign in',
                              ),
                              style: OutlinedButton.styleFrom(
                                foregroundColor: p.ink,
                                side: BorderSide(color: p.borderStrong),
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 12,
                                ),
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(11),
                                ),
                              ),
                            ),
                          ),
                          const SizedBox(width: 8),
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
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 14,
                                ),
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(11),
                                ),
                              ),
                            ),
                          ),
                        ] else ...[
                          const Spacer(),
                          if (width >= 320)
                            IconButton(
                              tooltip: 'Account & sign in',
                              onPressed: () => _openAuth(
                                context,
                                initialSignUp: !store.isSignedIn,
                              ),
                              icon: Icon(
                                store.isSignedIn
                                    ? Icons.account_circle_outlined
                                    : Icons.person_add_alt_1_outlined,
                                size: 21,
                                color: p.ink,
                              ),
                            ),
                          _NotificationsBellButton(
                            count: notificationCount,
                            color: p.ink,
                            compact: width < 300,
                            onPressed: () => _openNotifications(context),
                          ),
                          IconButton(
                            tooltip: 'Toggle theme',
                            visualDensity: width < 300
                                ? VisualDensity.compact
                                : VisualDensity.standard,
                            padding: width < 300
                                ? const EdgeInsets.all(6)
                                : const EdgeInsets.all(8),
                            constraints: width < 300
                                ? const BoxConstraints(
                                    minWidth: 36,
                                    minHeight: 36,
                                  )
                                : null,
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

      // Native Bottom Navigation Bar with Center Thumb "+" Report Button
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
                        badgeCount: unreadMatchBadge,
                        active: store.activeTab == NavTab.match,
                        onTap: () => store.setActiveTab(NavTab.match),
                      ),
                      // Center Report Action in Thumb Zone
                      Expanded(
                        child: Center(
                          child: Tooltip(
                            message: 'Report a lost or found item',
                            child: InkWell(
                              onTap: () =>
                                  _openReport(context, ReportType.lost),
                              borderRadius: BorderRadius.circular(14),
                              child: Container(
                                width: 48,
                                height: 38,
                                decoration: BoxDecoration(
                                  color: p.primaryButtonBg,
                                  borderRadius: BorderRadius.circular(13),
                                ),
                                child: Icon(
                                  Icons.add_rounded,
                                  size: 23,
                                  color: p.primaryButtonFg,
                                ),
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
                        badgeCount: activeCaseBadge,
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

class _NotificationsBellButton extends StatelessWidget {
  final int count;
  final Color color;
  final bool compact;
  final VoidCallback onPressed;

  const _NotificationsBellButton({
    required this.count,
    required this.color,
    this.compact = false,
    required this.onPressed,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return IconButton(
      tooltip: 'Activity & notifications',
      visualDensity: compact ? VisualDensity.compact : VisualDensity.standard,
      padding: compact ? const EdgeInsets.all(6) : const EdgeInsets.all(8),
      constraints: compact
          ? const BoxConstraints(minWidth: 36, minHeight: 36)
          : null,
      onPressed: onPressed,
      icon: Stack(
        clipBehavior: Clip.none,
        children: [
          Icon(
            count > 0
                ? Icons.notifications_active_outlined
                : Icons.notifications_none_rounded,
            size: 21,
            color: count > 0 ? p.brand : color,
          ),
          if (count > 0)
            Positioned(
              right: -5,
              top: -4,
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 1),
                decoration: BoxDecoration(
                  color: p.lost,
                  borderRadius: BorderRadius.circular(8),
                ),
                child: Text(
                  count > 9 ? '9+' : '$count',
                  style: const TextStyle(
                    color: Colors.white,
                    fontSize: 9.5,
                    fontWeight: FontWeight.w700,
                    height: 1.1,
                  ),
                ),
              ),
            ),
        ],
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
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              label,
              style: ReFindTypography.body(
                context,
                size: 14,
                weight: active ? FontWeight.w700 : FontWeight.w500,
                color: active ? p.ink : p.muted,
              ),
            ),
            const SizedBox(height: 3),
            AnimatedContainer(
              duration: const Duration(milliseconds: 180),
              height: 2.5,
              width: active ? 20 : 0,
              decoration: BoxDecoration(
                color: p.brand,
                borderRadius: BorderRadius.circular(2),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _BottomNavSlot extends StatelessWidget {
  final IconData icon;
  final String label;
  final bool active;
  final int badgeCount;
  final VoidCallback onTap;

  const _BottomNavSlot({
    required this.icon,
    required this.label,
    required this.active,
    this.badgeCount = 0,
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
            Stack(
              clipBehavior: Clip.none,
              children: [
                Icon(icon, size: 22, color: color),
                if (badgeCount > 0)
                  Positioned(
                    right: -7,
                    top: -4,
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 4,
                        vertical: 1,
                      ),
                      decoration: BoxDecoration(
                        color: p.brand,
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: Text(
                        badgeCount > 9 ? '9+' : '$badgeCount',
                        style: const TextStyle(
                          color: Colors.white,
                          fontSize: 9.5,
                          fontWeight: FontWeight.w700,
                          height: 1.1,
                        ),
                      ),
                    ),
                  ),
              ],
            ),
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
