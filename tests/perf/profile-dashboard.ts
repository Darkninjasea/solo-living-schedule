/**
 * Where the dashboard's time goes, on data left by `KEEP_DATA=1 npx tsx tests/perf/measure.ts`:
 *   npx tsx tests/perf/profile-dashboard.ts
 * Each data source is timed on its own (median of 12), then the whole dashboard with and without
 * the V2 widgets.
 */
import { DASHBOARD_WIDGETS } from '@sls/shared';
import { runWithScope } from '../../server/src/lib/request-scope.ts';
import { createHarness } from '../integration/helpers.ts';

const h = createHarness();
const owner = await h.prisma.user.findFirstOrThrow({ where: { isOwner: true } });
const id = owner.id;
const s = h.services;
const now = new Date();
const median = async (fn: () => Promise<unknown>) => {
  const times: number[] = [];
  for (let i = 0; i < 12; i++) {
    // A fresh scope each time, like a fresh request.
    const scope = { role: 'OWNER' as const, actorId: id, ownerId: id, isPartnerElsewhere: false };
    const a = performance.now();
    await runWithScope(scope, fn);
    times.push(performance.now() - a);
  }
  return times.sort((x, y) => x - y)[6]!.toFixed(1);
};
const fakeReq = { ip: '127.0.0.1', headers: {}, get: () => undefined } as never;
const auth = { user: { id, displayName: owner.displayName } } as never;
const rows: Array<[string, () => Promise<unknown>]> = [
  ['Day summary', () => s.planning.today(id, now)],
  ['Together feed', () => s.together.feed(id, null)],
  ['Shared expenses', () => s.sharedExpenses.list(id, undefined)],
  [
    'Wellness today + week',
    () => Promise.all([s.wellness.today(id, now), s.wellness.week(id, undefined, now)]),
  ],
  ['Recommendations', () => s.intelligence.reports.recommendations(id, now)],
];
for (const [name, fn] of rows) console.log(name.padEnd(26), await median(fn));
const v2 = new Set(DASHBOARD_WIDGETS.filter((w) => w.serverOnly).map((w) => w.id));
const full = DASHBOARD_WIDGETS.map((w) => ({ id: w.id, visible: true }));
await s.settings.updateDashboardLayout(id, full, fakeReq);
console.log(
  'Dashboard, all widgets'.padEnd(26),
  await median(() => s.dashboard.getDashboard(auth, now)),
);
await s.settings.updateDashboardLayout(
  id,
  full.map((w) => ({ ...w, visible: !v2.has(w.id) })),
  fakeReq,
);
console.log(
  'Dashboard, without V2'.padEnd(26),
  await median(() => s.dashboard.getDashboard(auth, now)),
);
await h.close();
process.exit(0);
