import type { Request } from 'express';
import {
  addDays,
  diffDays,
  formatQuantity,
  habitAreaName,
  parseQuantity,
  todayLocal,
  type ChallengeDTO,
  type ChallengesResponse,
  type ChallengeStatus,
} from '@sls/shared';
import type { ChallengeCheckinInput, ChallengeInput } from '@sls/validation';
import type { AppContext } from '../../context.ts';
import type { Prisma } from '../../lib/prisma.ts';
import { AUDIT_ACTIONS, type AuditService } from '../../services/audit.service.ts';
import { AppError } from '../../utils/errors.ts';
import { avatarUrlFor } from '../auth/auth.service.ts';
import { dbDateToLocal, localDateToDb } from '../finance/finance-common.ts';
import type { NotificationService } from '../notifications/notifications.service.ts';
import type { LiveHub } from '../partner/live.ts';
import type { Pair, TogetherService } from '../partner/together.service.ts';
import type { AchievementService } from './achievements.service.ts';

const include = {
  createdBy: { select: { id: true, displayName: true } },
  participants: {
    include: {
      user: {
        select: { id: true, displayName: true, profile: { select: { avatarUpdatedAt: true } } },
      },
    },
    orderBy: { joinedAt: 'asc' },
  },
  checkins: true,
} satisfies Prisma.ChallengeInclude;
type Row = Prisma.ChallengeGetPayload<{ include: typeof include }>;

/** How far ahead a challenge can be planned to start. */
const MAX_START_DAYS = 60;
const th = (d: Prisma.Decimal) => parseQuantity(d.toFixed(3));

/**
 * V2: challenges two partners do together ("Read for 30 minutes daily", "Seven-day exercise
 * challenge"). They live in the workspace owner's records; both people are in each one and check
 * in for themselves. Either person can start one (a partner needs "Shared challenges").
 */
export class ChallengeService {
  constructor(
    private readonly ctx: AppContext,
    private readonly together: TogetherService,
    private readonly achievements: AchievementService,
    private readonly notifications: NotificationService,
    private readonly audit: AuditService,
    private readonly live?: LiveHub,
  ) {}

  private get prisma() {
    return this.ctx.prisma;
  }
  private get tz() {
    return this.ctx.config.timezone;
  }

  private async pairOf(userId: string, write = false): Promise<Pair> {
    const pair = await this.together.pair(userId);
    if (write && !pair.other) {
      throw AppError.conflict('Challenges are for two: invite a partner first.');
    }
    if (pair.myRole === 'PARTNER' && !pair.permissions?.['challenges.join']) {
      throw AppError.forbidden(
        `${pair.other?.displayName ?? 'The owner'} hasn't given your account permission to do this.`,
      );
    }
    return pair;
  }

  /** A day counts when it's checked, and for measured challenges when it reached the target. */
  private counts(row: Row, c: Row['checkins'][number]): boolean {
    if (!row.dailyTarget) return true;
    return c.amount !== null && th(c.amount) >= th(row.dailyTarget);
  }

  private toDTO(row: Row, today: string): ChallengeDTO {
    const startDate = dbDateToLocal(row.startDate);
    const endDate = addDays(startDate, row.days - 1);
    const status: ChallengeStatus =
      today < startDate ? 'UPCOMING' : today > endDate ? 'FINISHED' : 'ACTIVE';
    const lastDay = today < endDate ? today : endDate;
    return {
      id: row.id,
      title: row.title,
      area: row.area,
      areaName: habitAreaName(row.area),
      unit: row.unit,
      dailyTarget: row.dailyTarget ? formatQuantity(th(row.dailyTarget)) : null,
      startDate,
      endDate,
      days: row.days,
      status,
      dayNumber: status === 'ACTIVE' ? diffDays(startDate, today) + 1 : null,
      createdBy: row.createdBy,
      participants: row.participants.map((p) => {
        const mine = row.checkins.filter((c) => c.userId === p.userId);
        const doneDates = new Set(
          mine.filter((c) => this.counts(row, c)).map((c) => dbDateToLocal(c.date)),
        );
        // Consecutive days up to today; today not done yet doesn't break it.
        let streak = 0;
        let d = doneDates.has(lastDay) ? lastDay : addDays(lastDay, -1);
        while (d >= startDate && doneDates.has(d)) {
          streak++;
          d = addDays(d, -1);
        }
        const todayRow = mine.find((c) => dbDateToLocal(c.date) === today);
        return {
          person: {
            id: p.user.id,
            displayName: p.user.displayName,
            avatarUrl: avatarUrlFor(p.user.id, p.user.profile?.avatarUpdatedAt),
          },
          daysDone: doneDates.size,
          streak,
          percent: Math.round((doneDates.size * 100) / row.days),
          todayDone: doneDates.has(today),
          todayAmount: todayRow?.amount ? formatQuantity(th(todayRow.amount)) : null,
          completed: doneDates.size >= row.days,
        };
      }),
      createdAt: row.createdAt.toISOString(),
    };
  }

  async list(userId: string, now = new Date()): Promise<ChallengesResponse> {
    const pair = await this.pairOf(userId);
    if (!pair.other || !pair.ownerId) return { connected: false, items: [] };
    const today = todayLocal(now, this.tz);
    const rows = await this.prisma.challenge.findMany({
      where: { userId: pair.ownerId, participants: { some: { userId } } },
      include,
      orderBy: { startDate: 'desc' },
      take: 50,
    });
    const items = rows.map((r) => this.toDTO(r, today));
    const order: Record<ChallengeStatus, number> = { ACTIVE: 0, UPCOMING: 1, FINISHED: 2 };
    items.sort((a, b) => order[a.status] - order[b.status]);
    return { connected: true, items };
  }

  private async row(pair: Pair, id: string): Promise<Row> {
    const row = await this.prisma.challenge.findFirst({
      where: { id, userId: pair.ownerId!, participants: { some: { userId: pair.me.id } } },
      include,
    });
    if (!row) throw AppError.notFound('Challenge not found');
    return row;
  }

  private async workspaceId(ownerId: string) {
    return (await this.prisma.sharedWorkspace.findUnique({ where: { ownerId } }))?.id ?? null;
  }

  private async tell(pair: Pair, title: string, body: string | null, id: string, key: string) {
    if (!pair.other) return;
    await this.notifications.createMany([
      {
        userId: pair.other.id,
        type: 'CHALLENGE_UPDATE',
        title,
        body,
        link: '/together#challenges',
        sourceType: 'challenge',
        sourceId: id,
        dedupeKey: key,
        actorId: pair.me.id,
      },
    ]);
    const ws = await this.workspaceId(pair.ownerId!);
    if (ws) this.live?.publish(ws, { topic: 'notifications', actorId: pair.me.id }, pair.other.id);
  }

  async create(userId: string, input: ChallengeInput, req: Request, now = new Date()) {
    const pair = await this.pairOf(userId, true);
    const today = todayLocal(now, this.tz);
    if (input.startDate < today) {
      throw AppError.invalidField('startDate', 'Start today or later');
    }
    if (diffDays(today, input.startDate) > MAX_START_DAYS) {
      throw AppError.invalidField('startDate', `Start within the next ${MAX_START_DAYS} days`);
    }
    const created = await this.prisma.challenge.create({
      data: {
        userId: pair.ownerId!,
        title: input.title,
        area: input.area,
        unit: input.unit,
        dailyTarget: input.unit ? input.dailyTarget : null,
        startDate: localDateToDb(input.startDate),
        days: input.days,
        createdById: userId,
        participants: { create: [{ userId: pair.me.id }, { userId: pair.other!.id }] },
      },
      include,
    });
    await this.audit.record({
      action: AUDIT_ACTIONS.challengeCreated,
      userId,
      subjectUserId: pair.ownerId,
      req,
      entityType: 'challenge',
      entityId: created.id,
      metadata: { title: created.title, days: created.days },
    });
    const dto = this.toDTO(created, today);
    await this.tell(
      pair,
      `${pair.me.displayName} started a challenge with you: “${created.title}”`,
      `${created.days} days, ${dto.startDate === today ? 'starting today' : `from ${dto.startDate}`}`,
      created.id,
      `challenge:${created.id}:created`,
    );
    return dto;
  }

  async checkin(
    userId: string,
    id: string,
    input: ChallengeCheckinInput,
    req: Request,
    now = new Date(),
  ): Promise<ChallengeDTO> {
    const pair = await this.pairOf(userId);
    if (!pair.ownerId) throw AppError.notFound('Challenge not found');
    const row = await this.row(pair, id);
    const today = todayLocal(now, this.tz);
    const start = dbDateToLocal(row.startDate);
    const end = addDays(start, row.days - 1);
    if (input.date > today) throw AppError.invalidField('date', "That day hasn't come yet");
    if (input.date < start || input.date > end) {
      throw AppError.invalidField('date', 'That day is not part of the challenge');
    }
    const date = localDateToDb(input.date);
    const before = this.toDTO(row, today).participants.find((p) => p.person.id === userId);
    if (!input.done) {
      await this.prisma.challengeCheckin.deleteMany({ where: { challengeId: id, userId, date } });
    } else {
      // Measured: "done" without an amount means the day's target was reached.
      const amount = input.amount ?? (row.dailyTarget ? formatQuantity(th(row.dailyTarget)) : null);
      const earlier = row.checkins.find(
        (c) => c.userId === userId && dbDateToLocal(c.date) === input.date,
      );
      const countedBefore = earlier ? this.counts(row, earlier) : false;
      const saved = await this.prisma.challengeCheckin.upsert({
        where: { challengeId_userId_date: { challengeId: id, userId, date } },
        create: { challengeId: id, userId, date, amount },
        update: { amount },
      });
      // The feed hears about a day once it counts, not about every amount on the way.
      if (!countedBefore && this.counts(row, saved))
        await this.audit.record({
          action: AUDIT_ACTIONS.challengeCheckedIn,
          userId,
          subjectUserId: pair.ownerId,
          req,
          entityType: 'challenge',
          entityId: id,
          metadata: { title: row.title, day: diffDays(start, input.date) + 1 },
        });
    }
    const updated = this.toDTO(await this.row(pair, id), today);
    const me = updated.participants.find((p) => p.person.id === userId);
    if (me?.completed && !before?.completed) {
      await this.achievements.award(
        userId,
        `challenge-done:${id}`,
        row.title,
        row.title,
        now,
        true,
      );
      await this.achievements.check(userId, now);
      await this.tell(
        pair,
        `${pair.me.displayName} finished “${row.title}”`,
        `Every one of the ${row.days} days done.`,
        id,
        `challenge:${id}:finished:${userId}`,
      );
    }
    const ws = await this.workspaceId(pair.ownerId);
    if (ws) this.live?.publish(ws, { topic: 'workspace', actorId: userId });
    return updated;
  }

  /** The person who started it, or the workspace owner, can delete it. */
  async remove(userId: string, id: string): Promise<void> {
    const pair = await this.pairOf(userId);
    if (!pair.ownerId) throw AppError.notFound('Challenge not found');
    const row = await this.row(pair, id);
    if (row.createdById !== userId && pair.ownerId !== userId) {
      throw AppError.forbidden('Only the person who started it can delete this challenge.');
    }
    await this.prisma.challenge.delete({ where: { id: row.id } });
  }
}
