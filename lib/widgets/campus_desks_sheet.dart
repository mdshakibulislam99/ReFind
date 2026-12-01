import 'package:flutter/material.dart';
import '../data/campus_data.dart';
import '../models/refind_models.dart';
import '../state/refind_store.dart';
import '../theme/refind_theme.dart';

class _DeskHoursInfo {
  final String hours;
  final String phone;
  final String services;
  const _DeskHoursInfo({
    required this.hours,
    required this.phone,
    required this.services,
  });
}

const Map<String, _DeskHoursInfo> _kDeskHours = {
  'central-library': _DeskHoursInfo(
    hours: 'Daily 07:30 – 22:30',
    phone: 'Campus ext. 8102',
    services: 'Books, electronics, ID cards, bottles',
  ),
  'student-union': _DeskHoursInfo(
    hours: 'Daily 08:00 – 22:00',
    phone: 'Campus ext. 8240',
    services: 'Primary campus Lost & Found counter',
  ),
  'science-hall': _DeskHoursInfo(
    hours: 'Mon–Sat 08:00 – 20:00',
    phone: 'Campus ext. 8315',
    services: 'Calculators, notebooks, chargers',
  ),
  'engineering-lab': _DeskHoursInfo(
    hours: 'Mon–Sat 08:00 – 21:00',
    phone: 'Campus ext. 8410',
    services: 'Laptops, USB drives, lab equipment',
  ),
  'sports-center': _DeskHoursInfo(
    hours: 'Daily 07:00 – 21:30',
    phone: 'Campus ext. 8522',
    services: 'Gym bags, watches, water bottles',
  ),
  'main-quad': _DeskHoursInfo(
    hours: '24/7 Campus Security Patrol',
    phone: 'Campus ext. 1110',
    services: 'High-value wallets, phones, keys (24h)',
  ),
};

/// Dedicated Safe Campus Handover & Lost-and-Found Desks directory.
Future<void> showCampusDesksSheet(
  BuildContext context, {
  required ReFindStore store,
  required void Function(ReportType type) onOpenReportModal,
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
      height: MediaQuery.of(ctx).size.height * 0.85,
      child: _CampusDesksBody(
        store: store,
        onOpenReportModal: onOpenReportModal,
      ),
    ),
  );
}

class _CampusDesksBody extends StatelessWidget {
  final ReFindStore store;
  final void Function(ReportType type) onOpenReportModal;

  const _CampusDesksBody({
    required this.store,
    required this.onOpenReportModal,
  });

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final desks = kCampusZones
        .where((z) => z.safeHandoverDesk != null || _kDeskHours.containsKey(z.id))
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
                      'Campus Safe Desks',
                      style: ReFindTypography.display(
                        context,
                        size: 24,
                        weight: FontWeight.w700,
                        letterSpacing: -0.6,
                      ),
                    ),
                    const SizedBox(height: 3),
                    Text(
                      'Official staffed Lost & Found offices for safe drop-off and pickup.',
                      style: ReFindTypography.body(
                        context,
                        size: 13.5,
                        color: p.muted,
                      ),
                    ),
                  ],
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
          child: ListView.separated(
            padding: const EdgeInsets.fromLTRB(20, 14, 20, 24),
            itemCount: desks.length,
            separatorBuilder: (_, _) => const SizedBox(height: 12),
            itemBuilder: (context, i) {
              final zone = desks[i];
              final info = _kDeskHours[zone.id] ??
                  const _DeskHoursInfo(
                    hours: 'Mon–Fri 08:30 – 18:00',
                    phone: 'Campus Security',
                    services: 'General campus Lost & Found',
                  );
              final nearbyFoundCount = store.reports
                  .where(
                    (r) =>
                        r.buildingId == zone.id &&
                        r.type == ReportType.found &&
                        r.status == ReportStatus.open &&
                        !r.flagged,
                  )
                  .length;

              return Container(
                padding: const EdgeInsets.all(14),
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
                        Expanded(
                          child: Text(
                            zone.safeHandoverDesk ?? '${zone.name} Desk',
                            style: ReFindTypography.body(
                              context,
                              size: 14.5,
                              weight: FontWeight.w700,
                            ),
                          ),
                        ),
                        Text(
                          '$nearbyFoundCount open',
                          style: ReFindTypography.mono(
                            context,
                            size: 11.5,
                            weight: FontWeight.w600,
                            color: nearbyFoundCount > 0 ? p.found : p.muted,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 4),
                    Text(
                      '${zone.name} · ${info.hours} · ${info.phone}',
                      style: ReFindTypography.body(
                        context,
                        size: 12,
                        color: p.muted,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      info.services,
                      style: ReFindTypography.body(
                        context,
                        size: 12.5,
                        color: p.ink,
                      ),
                    ),
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        Expanded(
                          child: SizedBox(
                            height: 40,
                            child: OutlinedButton.icon(
                              onPressed: () {
                                Navigator.of(context).pop();
                                store.jumpToMapZone(zone.id);
                              },
                              icon: const Icon(Icons.map_outlined, size: 16),
                              label: const Text('Show on AMap'),
                              style: OutlinedButton.styleFrom(
                                foregroundColor: p.ink,
                                side: BorderSide(color: p.borderStrong),
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(11),
                                ),
                              ),
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: SizedBox(
                            height: 40,
                            child: FilledButton(
                              onPressed: () {
                                Navigator.of(context).pop();
                                onOpenReportModal(ReportType.found);
                              },
                              style: FilledButton.styleFrom(
                                backgroundColor: p.primaryButtonBg,
                                foregroundColor: p.primaryButtonFg,
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(11),
                                ),
                              ),
                              child: const Text('Log drop-off'),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              );
            },
          ),
        ),
      ],
    );
  }
}
