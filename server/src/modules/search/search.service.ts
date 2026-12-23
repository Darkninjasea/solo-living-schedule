import {
  addDays,
  toLocalDate,
  todayLocal,
  type PartnerPermission,
  type SearchResponse,
  type SearchResultDTO,
} from '@sls/shared';
import type { AppContext } from '../../context.ts';
import { visibleToCaller } from '../../lib/request-scope.ts';
import type { ScheduleService } from '../schedules/schedules.service.ts';

/** Matches shown per kind of record: the search box jumps to things, it is not a report. */
const PER_KIND = 5;
/** How far ahead to look for the next date of a repeating event. */
const HORIZON_DAYS = 62;

const dbDate = (d: Date) => d.toISOString().slice(0, 10);

/**
 * One search over the everyday records. Private areas (health, sleep, wellness, journals) are
 * never searched. A partner gets only what they could open: tasks, events and transactions that
 * are shared, and other modules only with that module's permission.
 */
export class SearchService {
  constructor(
    private readonly ctx: AppContext,
    private readonly schedules: ScheduleService,
  ) {}

  async search(
    userId: string,
    q: string,
    can: (permission: PartnerPermission) => boolean,
  ): Promise<SearchResponse> {
    const { prisma } = this.ctx;
    // % and _ are ordinary characters to the person typing them, not SQL wildcards.
    const contains = { contains: q.replace(/[\\%_]/g, '\\$&') };
    const when = <T>(allowed: boolean, query: () => Promise<T[]>): Promise<T[]> =>
      allowed ? query() : Promise.resolve([]);

    const [tasks, events, transactions, bills, savings, recipes, habits, goals, chores] =
      await Promise.all([
        // The same rule as opening the task list or the calendar.
        when(can('tasks.assign') || can('tasks.progress') || can('productivity.view'), () =>
          prisma.task.findMany({
            where: { userId, ...visibleToCaller(), title: contains },
            orderBy: [{ completedAt: 'desc' }, { dueAt: 'asc' }],
            take: PER_KIND * 4,
            select: { id: true, title: true, dueAt: true, completedAt: true },
          }),
        ),
        when(can('schedule.view') && can('events.view'), () =>
          prisma.schedule.findMany({
            where: {
              userId,
              ...visibleToCaller(),
              OR: [{ title: contains }, { location: contains }],
            },
            orderBy: { startAt: 'desc' },
            take: PER_KIND,
            select: { id: true, title: true, startAt: true, recurrenceFrequency: true },
          }),
        ),
        when(can('finance.manage'), () =>
          prisma.transaction.findMany({
            where: { userId, ...visibleToCaller(), description: contains },
            orderBy: [{ occurredOn: 'desc' }, { id: 'desc' }],
            take: PER_KIND,
            select: { id: true, description: true, occurredOn: true, amount: true, type: true },
          }),
        ),
        when(can('finance.manage'), () =>
          prisma.bill.findMany({
            where: { userId, name: contains },
            orderBy: [{ active: 'desc' }, { name: 'asc' }],
            take: PER_KIND,
            select: { id: true, name: true, amount: true, active: true },
          }),
        ),
        when(can('finance.manage'), () =>
          prisma.savingsGoal.findMany({
            where: { userId, archivedAt: null, name: contains },
            orderBy: { name: 'asc' },
            take: PER_KIND,
            select: { id: true, name: true },
          }),
        ),
        when(can('meals.manage'), () =>
          prisma.recipe.findMany({
            where: { userId, name: contains },
            orderBy: { name: 'asc' },
            take: PER_KIND,
            select: { id: true, name: true },
          }),
        ),
        when(can('habits.manage'), () =>
          prisma.habit.findMany({
            where: { userId, name: contains },
            orderBy: { name: 'asc' },
            take: PER_KIND,
            select: { id: true, name: true },
          }),
        ),
        when(can('habits.manage'), () =>
          prisma.goal.findMany({
            where: { userId, title: contains },
            orderBy: { title: 'asc' },
            take: PER_KIND,
            select: { id: true, title: true },
          }),
        ),
        when(can('household.manage'), () =>
          prisma.chore.findMany({
            where: { userId, active: true, title: contains },
            orderBy: { title: 'asc' },
            take: PER_KIND,
            select: { id: true, title: true },
          }),
        ),
      ]);

    // A repeating event opens on its next date, not on the day it was first added.
    const nextDate = new Map<string, string>();
    if (events.some((e) => e.recurrenceFrequency)) {
      const today = todayLocal();
      const range = await this.schedules.listOccurrences(
        userId,
        today,
        addDays(today, HORIZON_DAYS),
      );
      for (const o of range.occurrences) {
        if (!nextDate.has(o.scheduleId)) {
          nextDate.set(o.scheduleId, toLocalDate(new Date(o.startAt)));
        }
      }
    }

    const plain = (
      kind: SearchResultDTO['kind'],
      rows: Array<{ id: string; title: string }>,
      link: string,
    ): SearchResultDTO[] =>
      rows.map((r) => ({
        kind,
        id: r.id,
        title: r.title,
        date: null,
        amount: null,
        done: false,
        link,
      }));
    const named = (rows: Array<{ id: string; name: string }>) =>
      rows.map((r) => ({ id: r.id, title: r.name }));

    const items: SearchResultDTO[] = [
      ...tasks
        .sort((a, b) => Number(a.completedAt !== null) - Number(b.completedAt !== null))
        .slice(0, PER_KIND)
        .map((t) => ({
          kind: 'task' as const,
          id: t.id,
          title: t.title,
          date: t.dueAt ? toLocalDate(t.dueAt) : null,
          amount: null,
          done: t.completedAt !== null,
          link: `/tasks?open=${t.id}`,
        })),
      ...events.map((e) => {
        const date = nextDate.get(e.id) ?? toLocalDate(e.startAt);
        return {
          kind: 'event' as const,
          id: e.id,
          title: e.title,
          date,
          amount: null,
          done: false,
          link: `/schedule?view=day&date=${date}`,
        };
      }),
      ...transactions.map((t) => {
        const date = dbDate(t.occurredOn);
        return {
          kind: 'transaction' as const,
          id: t.id,
          title: t.description,
          date,
          amount: `${t.type === 'EXPENSE' ? '-' : ''}${t.amount.toFixed(2)}`,
          done: false,
          link: `/finance?month=${date.slice(0, 7)}&q=${encodeURIComponent(t.description)}`,
        };
      }),
      ...bills.map((b) => ({
        kind: 'bill' as const,
        id: b.id,
        title: b.name,
        date: null,
        amount: b.amount.toFixed(2),
        done: !b.active,
        link: '/bills',
      })),
      ...plain('savings', named(savings), '/savings'),
      ...plain('recipe', named(recipes), '/recipes'),
      ...plain('habit', named(habits), '/habits'),
      ...plain('goal', goals, '/goals'),
      ...plain('chore', chores, '/household'),
    ];
    return { query: q, items };
  }
}
