/**
 * Measures API response times with a year of realistic data, in-process (no network), against
 * the test database. Not part of the normal test run:
 *
 *   npx tsx tests/perf/measure.ts
 *
 * Prints a table of median and 95th-percentile times per endpoint. docs/PERFORMANCE.md records
 * a run and the machine it ran on.
 */
import { randomUUID } from 'node:crypto';
import { cpus } from 'node:os';
import { addDays, startOfLocalDay, todayLocal } from '@sls/shared';
import { ApiClient, createHarness, resetDatabase, setupOwner } from '../integration/helpers.ts';
import { getTestDatabaseUrl, recreateDatabaseFromMigrations } from '../support/database.ts';

const RUNS = 40;
await recreateDatabaseFromMigrations(getTestDatabaseUrl());
const h = createHarness();
await resetDatabase(h.prisma);
const owner = new ApiClient(h.app);
await setupOwner(owner);
const userId = (await h.prisma.user.findFirstOrThrow()).id;
const today = todayLocal();

// ── A year of data ──────────────────────────────────────────────────────────
const EXPENSES = ['food', 'groceries', 'transportation', 'electricity', 'internet', 'personal'];
const transactions = Array.from({ length: 1_800 }, (_, i) => ({
  id: randomUUID(),
  userId,
  type: i % 12 === 0 ? ('INCOME' as const) : ('EXPENSE' as const),
  amount: (50 + ((i * 37) % 900)).toFixed(2),
  category: i % 12 === 0 ? 'salary' : EXPENSES[i % EXPENSES.length]!,
  occurredOn: new Date(`${addDays(today, -(i % 365))}T00:00:00.000Z`),
  description: `Entry ${i}`,
}));
await h.prisma.transaction.createMany({ data: transactions });
const tasks = Array.from({ length: 600 }, (_, i) => ({
  id: randomUUID(),
  userId,
  title: `Task ${i}`,
  priority: (['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as const)[i % 4]!,
  dueAt: i % 3 === 0 ? null : startOfLocalDay(addDays(today, (i % 60) - 30)),
  completedAt:
    i % 2 === 0
      ? new Date(startOfLocalDay(addDays(today, -(i % 300))).getTime() + 3_600_000)
      : null,
  createdById: userId,
  updatedById: userId,
}));
await h.prisma.task.createMany({ data: tasks });
// Schedules through the API (recurrence is computed by the service): daily, weekday and one-off.
for (let i = 0; i < 12; i++) {
  await owner.post('/schedules', {
    title: `Daily ${i}`,
    startDate: addDays(today, -300),
    startTime: `${String(6 + i).padStart(2, '0')}:00`,
    endDate: addDays(today, -300),
    endTime: `${String(6 + i).padStart(2, '0')}:30`,
    recurrence: { frequency: 'DAILY', interval: 1 },
    confirmConflicts: true,
  });
}
for (let i = 0; i < 150; i++) {
  const d = addDays(today, (i % 90) - 45);
  await owner.post('/schedules', {
    title: `Event ${i}`,
    startDate: d,
    startTime: '19:00',
    endDate: d,
    endTime: '20:00',
    confirmConflicts: true,
  });
}
await h.prisma.sleepLog.createMany({
  data: Array.from({ length: 365 }, (_, i) => ({
    id: randomUUID(),
    userId,
    date: new Date(`${addDays(today, -i)}T00:00:00.000Z`),
    bedtime: '23:00',
    wakeTime: '07:00',
    bedAt: new Date(startOfLocalDay(addDays(today, -i - 1)).getTime() + 23 * 3_600_000),
    wakeAt: new Date(startOfLocalDay(addDays(today, -i)).getTime() + 7 * 3_600_000),
    inBedMinutes: 480,
    sleepMinutes: 450,
  })),
});

// V2: a year of wellness, a partner and shared expenses, meals for two.
await h.prisma.exerciseLog.createMany({
  data: Array.from({ length: 200 }, (_, i) => ({
    id: randomUUID(),
    userId,
    date: new Date(`${addDays(today, -(i % 180))}T00:00:00.000Z`),
    activity: 'walking',
    minutes: 30,
    intensity: 'MODERATE' as const,
  })),
});
await h.prisma.wellnessCheckin.createMany({
  data: Array.from({ length: 300 }, (_, i) => ({
    id: randomUUID(),
    userId,
    date: new Date(`${addDays(today, -i)}T00:00:00.000Z`),
    mood: 3 + (i % 3),
    energy: 3,
    stress: 2,
  })),
});
const inv = await owner.post('/workspace/invitations', { email: 'perf-partner@example.com' });
const partner = new ApiClient(h.app, 'workspace');
await partner.post('/auth/accept-invitation', {
  token: (inv.body.link as string).slice((inv.body.link as string).indexOf('#') + 1),
  displayName: 'Partner',
  password: 'a partner passphrase 2026',
});
for (let i = 0; i < 120; i++) {
  await (i % 2 ? partner : owner).post('/shared-expenses', {
    date: addDays(today, -(i % 300)),
    description: `Shared ${i}`,
    category: EXPENSES[i % EXPENSES.length],
    amount: `${100 + i}.00`,
    paidBy: 'ME',
    split: 'EQUAL',
  });
}
for (let i = 0; i < 60; i++) {
  await owner.post('/meal-plans', {
    date: addDays(today, (i % 30) - 15),
    meal: (['BREAKFAST', 'LUNCH', 'DINNER'] as const)[i % 3],
    title: `Meal ${i}`,
    servings: '2',
  });
}

// ── Measure ─────────────────────────────────────────────────────────────────
const month = today.slice(0, 7);
const endpoints: Array<[string, string]> = [
  ['Dashboard', '/dashboard'],
  ['Schedule, month view', `/schedules?start=${month}-01&end=${addDays(`${month}-01`, 35)}`],
  ['Tasks (open)', '/tasks?status=open'],
  ['Transactions (month)', `/finance/transactions?from=${month}-01&to=${today}`],
  ['Finance summary', `/finance/summary?month=${month}`],
  ['Weekly report', `/reports/weekly?date=${today}`],
  ['Monthly report', `/reports/monthly?month=${month}`],
  ['Notifications', '/notifications'],
  ['Command Center', '/partner/command-center'],
  // V2
  ['Better day (optimiser)', `/schedules/optimize?date=${today}`],
  ['Together feed', '/together/feed'],
  ['Together overview', '/together'],
  ['Shared expenses', '/shared-expenses'],
  ['Wellness week', '/wellness/week'],
  ['Meal plan (month)', `/meal-plans?from=${month}-01&to=${addDays(`${month}-01`, 27)}`],
  ['Meal suggestions', `/meal-plans/suggest?date=${addDays(today, 1)}&people=2`],
];

const rows: string[] = [];
for (const [name, path] of endpoints) {
  const times: number[] = [];
  let status = 0;
  for (let i = 0; i < RUNS + 3; i++) {
    const t0 = performance.now();
    const res = await owner.get(path);
    const ms = performance.now() - t0;
    status = res.status;
    if (i >= 3) times.push(ms); // the first few warm caches
  }
  times.sort((a, b) => a - b);
  const p = (q: number) =>
    times[Math.min(times.length - 1, Math.floor(q * times.length))]!.toFixed(1);
  rows.push(`| ${name} | \`${path.split('?')[0]}\` | ${status} | ${p(0.5)} | ${p(0.95)} |`);
}

const backupStart = performance.now();
const file = await h.services.backup.create('MANUAL', true, { passphrase: 'measure passphrase' });
const backupMs = performance.now() - backupStart;

console.log(`\nMachine: ${cpus().length} × ${cpus()[0]?.model ?? 'CPU'}, Node ${process.version}`);
console.log(
  `Data: ${transactions.length} transactions, ${tasks.length} tasks, 162 schedules (12 daily), 365 sleep logs\n`,
);
console.log('| Endpoint | Path | Status | Median ms | 95th percentile ms |');
console.log('| --- | --- | --- | --- | --- |');
console.log(rows.join('\n'));
console.log(
  `\nFull encrypted backup: ${(file.length / 1024).toFixed(0)} KB in ${backupMs.toFixed(0)} ms (scrypt key derivation included)`,
);
if (!process.env.KEEP_DATA) await resetDatabase(h.prisma);
await h.close();
process.exit(0);
