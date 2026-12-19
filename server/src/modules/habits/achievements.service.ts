import {
  ACHIEVEMENTS,
  parseQuantity,
  type AchievementDefinition,
  type AchievementsResponse,
} from '@sls/shared';
import type { AppContext } from '../../context.ts';
import type { NotificationService } from '../notifications/notifications.service.ts';
import type { HabitService } from './habits.service.ts';

type Metric = AchievementDefinition['metric'];

/**
 * V2: personal achievements. Worked out from the person's own records (their habits, goals,
 * the tasks they completed, the challenges they finished), stored once when first earned, with
 * a notification. Checking again never takes one away.
 */
export class AchievementService {
  constructor(
    private readonly ctx: AppContext,
    private readonly habits: HabitService,
    private readonly notifications: NotificationService,
  ) {}

  private async metrics(userId: string): Promise<Record<Metric, number>> {
    const prisma = this.ctx.prisma;
    const [checkins, habits, goals, tasks, pages, study, finished] = await Promise.all([
      prisma.habitCheckin.count({ where: { userId, status: 'DONE' } }),
      this.habits.habits(userId),
      this.habits.goals(userId),
      prisma.task.count({ where: { completedById: userId, completedAt: { not: null } } }),
      prisma.habitCheckin.aggregate({
        where: { userId, amount: { not: null }, habit: { unit: 'pages', area: 'reading' } },
        _sum: { amount: true },
      }),
      prisma.habitCheckin.aggregate({
        where: { userId, amount: { not: null }, habit: { unit: 'minutes', area: 'study' } },
        _sum: { amount: true },
      }),
      prisma.achievement.count({ where: { userId, code: { startsWith: 'challenge-done:' } } }),
    ]);
    const sum = (v: { _sum: { amount: { toFixed: (n: number) => string } | null } }) =>
      v._sum.amount ? Math.floor(parseQuantity(v._sum.amount.toFixed(3)) / 1000) : 0;
    return {
      checkins,
      'best-streak': Math.max(
        0,
        ...habits.filter((h) => h.streak.unit === 'day').map((h) => h.streak.best),
      ),
      'goals-reached': goals.filter((g) => g.reached).length,
      'tasks-done': tasks,
      'pages-read': sum(pages),
      'study-minutes': sum(study),
      'challenges-finished': finished,
    };
  }

  /** Awards whatever has been reached since last time. Never throws: it's a side effect. */
  async check(userId: string, now = new Date()): Promise<string[]> {
    try {
      const m = await this.metrics(userId);
      const earned = new Set(
        (
          await this.ctx.prisma.achievement.findMany({ where: { userId }, select: { code: true } })
        ).map((a) => a.code),
      );
      const fresh = ACHIEVEMENTS.filter((a) => !earned.has(a.code) && m[a.metric] >= a.target);
      for (const a of fresh) await this.award(userId, a.code, a.title, a.description, now);
      return fresh.map((a) => a.code);
    } catch (error) {
      this.ctx.logger.warn({ err: error }, 'Could not check achievements');
      return [];
    }
  }

  /**
   * One award. `quiet`: just recorded (each finished challenge is kept as
   * `challenge-done:<id>`; the "Challenge complete" achievement itself is what's announced).
   */
  async award(
    userId: string,
    code: string,
    title: string,
    detail: string | null,
    now = new Date(),
    quiet = false,
  ) {
    const created = await this.ctx.prisma.achievement.createMany({
      data: [{ userId, code, detail: detail?.slice(0, 120) ?? null, earnedAt: now }],
      skipDuplicates: true,
    });
    if (created.count === 0 || quiet) return;
    await this.notifications.createMany([
      {
        userId,
        type: 'ACHIEVEMENT',
        title: `Achievement: ${title}`,
        body: detail,
        link: '/habits#achievements',
        sourceType: 'achievement',
        sourceId: code.slice(0, 36),
        dedupeKey: `achievement:${code}`,
        scheduledFor: now,
      },
    ]);
  }

  async list(userId: string): Promise<AchievementsResponse> {
    const [m, rows] = await Promise.all([
      this.metrics(userId),
      this.ctx.prisma.achievement.findMany({ where: { userId } }),
    ]);
    const byCode = new Map(rows.map((r) => [r.code, r]));
    const items = ACHIEVEMENTS.map((a) => ({
      code: a.code,
      title: a.title,
      description: a.description,
      earnedAt: byCode.get(a.code)?.earnedAt.toISOString() ?? null,
      current: Math.min(a.target, m[a.metric]),
      target: a.target,
      unit: a.unit,
    }));
    return { items, earned: items.filter((i) => i.earnedAt).length };
  }
}
