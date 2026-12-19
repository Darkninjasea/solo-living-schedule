import {
  addDays,
  diffDays,
  FREE_TOGETHER_FROM,
  FREE_TOGETHER_MAX_DAYS,
  FREE_TOGETHER_MIN_MINUTES,
  FREE_TOGETHER_TO,
  resolvePermissions,
  roleLabel,
  startOfLocalDay,
  toLocalDate,
  todayLocal,
  type FeedItem,
  type FeedKind,
  type FeedResponse,
  type FreeSlot,
  type PartnerPermission,
  type TimelineItem,
  type TimelineResponse,
  type TogetherOverview,
  type TogetherPerson,
  type TogetherSide,
  formatPeso,
  parseMoney,
} from '@sls/shared';
import type { Prisma } from '../../lib/prisma.ts';
import type { AppContext } from '../../context.ts';
import { avatarUrlFor } from '../auth/auth.service.ts';
import type { HouseholdService } from '../household/household.service.ts';
import type { ExpandedItem, ScheduleService } from '../schedules/schedules.service.ts';
import { taskInclude } from '../tasks/tasks.service.ts';

const MINUTE = 60_000;
const FEED_PAGE = 25;
const FEED_BATCH = 80;
const FEED_MAX_BATCHES = 6;

const personSelect = {
  id: true,
  displayName: true,
  username: true,
  profile: { select: { avatarUpdatedAt: true } },
} satisfies Prisma.UserSelect;
type PersonRow = Prisma.UserGetPayload<{ select: typeof personSelect }>;

const toPerson = (u: PersonRow): TogetherPerson => ({
  id: u.id,
  displayName: u.displayName,
  username: u.username ?? null,
  avatarUrl: avatarUrlFor(u.id, u.profile?.avatarUpdatedAt),
});

/** One partnership, from the signed-in person's side. */
export interface Pair {
  me: PersonRow;
  other: PersonRow | null;
  /** The workspace owner, and the partner in it */
  ownerId: string | null;
  partnerId: string | null;
  myRole: 'OWNER' | 'PARTNER' | null;
  permissions: Record<PartnerPermission, boolean> | null;
  roleLabel: string | null;
  since: Date | null;
  waitingForPartner: boolean;
}

/** What the viewer may see of the other person's records. */
interface Reach {
  schedules: boolean;
  upcoming: boolean;
  tasks: boolean;
  chores: boolean;
}

const SCHEDULE_ACTIONS = new Set([
  'schedule.created',
  'schedule.updated',
  'schedule.moved',
  'schedule.deleted',
]);
const TASK_ACTIONS = new Set([
  'task.created',
  'task.updated',
  'task.completed',
  'task.reopened',
  'task.deleted',
]);
const PARTNERSHIP_ACTIONS = new Set([
  'partner.invitation.accepted',
  'partner.access.left',
  'partner.access.revoked',
  'partner.permissions.changed',
  'partner.role.changed',
  'note.created',
  'challenge.created',
  'challenge.checked_in',
  'expense.shared.created',
  'expense.shared.deleted',
  'expense.settled',
]);
const FINANCE_ACTIONS = new Set([
  'finance.transaction.created',
  'finance.transaction.updated',
  'finance.transaction.deleted',
]);
export const MODULE_ACTION = 'partner.module.changed';
const FEED_ACTIONS = [
  ...SCHEDULE_ACTIONS,
  ...TASK_ACTIONS,
  ...PARTNERSHIP_ACTIONS,
  ...FINANCE_ACTIONS,
  MODULE_ACTION,
];

/** Plain words for a change a partner made in one of the shared modules. */
const MODULE_WORDS: Record<string, string> = {
  recipes: 'updated the recipes',
  'meal-plans': 'updated the meal plan',
  groceries: 'updated the grocery list',
  inventory: 'updated the pantry',
  nutrition: 'updated the food log',
  sleep: 'updated the sleep log',
  habits: 'updated the habits',
  goals: 'updated the goals',
  household: 'updated the chores',
  budgets: 'updated the budgets',
  bills: 'updated the bills',
  savings: 'updated the savings goals',
};
const MODULE_LINKS: Record<string, string> = {
  recipes: '/recipes',
  'meal-plans': '/meals',
  groceries: '/groceries',
  inventory: '/groceries',
  nutrition: '/nutrition',
  sleep: '/sleep',
  habits: '/habits',
  goals: '/goals',
  household: '/household',
  budgets: '/budget',
  bills: '/bills',
  savings: '/savings',
};

const quote = (title: unknown) =>
  typeof title === 'string' && title.trim() ? `“${title.trim()}”` : null;
const meta = (row: { metadata: Prisma.JsonValue | null }) =>
  (row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata)
    ? row.metadata
    : {}) as Record<string, unknown>;

export class TogetherService {
  constructor(
    private readonly ctx: AppContext,
    private readonly schedules: ScheduleService,
    private readonly household: HouseholdService,
  ) {}

  private get prisma() {
    return this.ctx.prisma;
  }
  private get tz(): string {
    return this.ctx.config.timezone;
  }

  // ── Who ────────────────────────────────────────────────────────────────────

  async pair(userId: string): Promise<Pair> {
    const me = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: personSelect,
    });
    const base = {
      me,
      other: null,
      ownerId: null,
      partnerId: null,
      myRole: null,
      permissions: null,
      roleLabel: null,
      since: null,
      waitingForPartner: false,
    } satisfies Pair;

    const own = await this.prisma.sharedWorkspace.findUnique({
      where: { ownerId: userId },
      include: {
        members: { where: { status: 'ACTIVE' }, include: { user: { select: personSelect } } },
        permissions: { where: { role: 'PARTNER' } },
      },
    });
    const ownMember = own?.members[0];
    if (own && ownMember) {
      return {
        ...base,
        other: ownMember.user,
        ownerId: userId,
        partnerId: ownMember.userId,
        myRole: 'OWNER',
        permissions: resolvePermissions(own.permissions),
        roleLabel: roleLabel(own.partnerRole, own.partnerRoleName),
        since: ownMember.joinedAt,
      };
    }
    const membership = await this.prisma.workspaceMember.findUnique({
      where: { userId },
      include: {
        workspace: {
          include: {
            owner: { select: personSelect },
            permissions: { where: { role: 'PARTNER' } },
          },
        },
      },
    });
    if (membership?.status === 'ACTIVE') {
      const ws = membership.workspace;
      return {
        ...base,
        other: ws.owner,
        ownerId: ws.ownerId,
        partnerId: userId,
        myRole: 'PARTNER',
        permissions: resolvePermissions(ws.permissions),
        roleLabel: roleLabel(ws.partnerRole, ws.partnerRoleName),
        since: membership.joinedAt,
      };
    }
    return { ...base, waitingForPartner: own?.type === 'PARTNER' };
  }

  /** What the viewer may see of the other person's records (their shared ones only, always). */
  private reach(pair: Pair): Reach {
    if (pair.myRole !== 'PARTNER') {
      // The owner sees what the partner shares from her own life; chores are the owner's own.
      return { schedules: true, upcoming: true, tasks: true, chores: true };
    }
    const p = pair.permissions!;
    return {
      schedules: p['schedule.view'],
      upcoming: p['events.view'],
      tasks: p['tasks.assign'] || p['tasks.progress'] || p['productivity.view'],
      chores: p['household.manage'],
    };
  }

  // ── Overview ───────────────────────────────────────────────────────────────

  async overview(userId: string, now = new Date()): Promise<TogetherOverview> {
    const pair = await this.pair(userId);
    const today = todayLocal(now, this.tz);
    const counts = {
      today: { mine: 0, theirs: 0, together: 0, chores: 0 },
      openTasks: { mine: 0, theirs: 0, together: 0 },
    };
    let freeTogether: FreeSlot[] = [];
    if (pair.other) {
      const tl = await this.timeline(pair, today, addDays(today, 2), now);
      for (const item of tl.items) {
        if (item.date !== today) continue;
        if (item.side === 'household') counts.today.chores += 1;
        else counts.today[item.side] += 1;
      }
      freeTogether = tl.free;
      const open = await this.openTasks(pair);
      for (const t of open) counts.openTasks[t] += 1;
    }
    return {
      connected: Boolean(pair.other),
      myRole: pair.myRole,
      roleLabel: pair.roleLabel,
      since: pair.since?.toISOString() ?? null,
      me: toPerson(pair.me),
      partner: pair.other ? toPerson(pair.other) : null,
      waitingForPartner: pair.waitingForPartner,
      ...counts,
      freeTogether,
    };
  }

  private async openTasks(pair: Pair): Promise<Array<'mine' | 'theirs' | 'together'>> {
    const reach = this.reach(pair);
    const other = pair.other!;
    const rows = await this.prisma.task.findMany({
      where: {
        completedAt: null,
        OR: [
          { userId: pair.me.id },
          ...(reach.tasks ? [{ userId: other.id, visibility: 'SHARED' as const }] : []),
        ],
      },
      select: { userId: true, createdById: true, assigneeId: true },
      take: 5000,
    });
    return rows.map((r) => this.sideOf(pair, r.userId, r.createdById, r.assigneeId) as never);
  }

  private sideOf(
    pair: Pair,
    recordOwner: string,
    createdById: string | null,
    assigneeId: string | null,
  ): TogetherSide {
    const otherId = recordOwner === pair.me.id ? pair.other?.id : pair.me.id;
    const involvesOther =
      (createdById !== null && createdById === otherId) ||
      (assigneeId !== null && assigneeId === otherId);
    if (involvesOther) return 'together';
    return recordOwner === pair.me.id ? 'mine' : 'theirs';
  }

  // ── Timeline ───────────────────────────────────────────────────────────────

  async timelineFor(userId: string, start: string, end: string, now = new Date()) {
    return this.timeline(await this.pair(userId), start, end, now);
  }

  private async timeline(
    pair: Pair,
    start: string,
    end: string,
    now: Date,
  ): Promise<TimelineResponse> {
    const reach = this.reach(pair);
    const today = todayLocal(now, this.tz);
    const rangeStart = startOfLocalDay(start, this.tz);
    const rangeEnd = startOfLocalDay(end, this.tz);
    const me = pair.me.id;
    const other = pair.other;
    const items: TimelineItem[] = [];

    // Schedules: all of mine, and what the other person shares.
    const expanded: Array<{ item: ExpandedItem; ownerId: string }> = (
      await this.schedules.expandRange(me, rangeStart, rangeEnd)
    ).map((item) => ({ item, ownerId: me }));
    if (other && reach.schedules) {
      const theirs = await this.schedules.expandRange(other.id, rangeStart, rangeEnd, {
        sharedOnly: true,
      });
      for (const item of theirs) {
        if (!reach.upcoming && toLocalDate(item.occurrence.startAt, this.tz) !== today) continue;
        expanded.push({ item, ownerId: other.id });
      }
    }
    for (const { item, ownerId } of expanded) {
      const dto = this.schedules.toOccurrenceDTO(item, [], null);
      items.push({
        key: `s:${dto.id}`,
        type: 'SCHEDULE',
        title: dto.title,
        date: toLocalDate(item.occurrence.startAt, this.tz),
        startAt: dto.startAt,
        endAt: dto.endAt,
        allDay: dto.allDay,
        side: this.sideOf(pair, ownerId, dto.createdBy?.id ?? null, dto.assignee?.id ?? null),
        ownerId,
        visibility: dto.visibility,
        done: dto.status === 'COMPLETED',
        overdue: false,
        priority: dto.priority,
        categoryColor: dto.category?.color ?? null,
        assigneeName: dto.assignee?.displayName ?? null,
        createdByName: dto.createdBy?.displayName ?? null,
        link: this.linkFor(
          pair,
          ownerId,
          `/schedule?date=${toLocalDate(item.occurrence.startAt, this.tz)}`,
        ),
      });
    }

    // Tasks due in the range.
    const taskRows = await this.prisma.task.findMany({
      where: {
        dueAt: { gte: rangeStart, lt: rangeEnd },
        OR: [
          { userId: me },
          ...(other && reach.tasks ? [{ userId: other.id, visibility: 'SHARED' as const }] : []),
        ],
      },
      include: taskInclude,
      orderBy: { dueAt: 'asc' },
      take: 1000,
    });
    for (const t of taskRows) {
      const date = toLocalDate(t.dueAt!, this.tz);
      if (t.userId !== me && !reach.upcoming && date !== today) continue;
      items.push({
        key: `t:${t.id}`,
        type: 'TASK',
        title: t.title,
        date,
        startAt: t.dueHasTime ? t.dueAt!.toISOString() : null,
        endAt: null,
        allDay: !t.dueHasTime,
        side: this.sideOf(pair, t.userId, t.createdById, t.assigneeId),
        ownerId: t.userId,
        visibility: t.visibility,
        done: t.completedAt !== null,
        overdue: t.completedAt === null && t.dueAt! < now,
        priority: t.priority,
        categoryColor: t.category?.color ?? null,
        assigneeName: t.assignee?.displayName ?? null,
        createdByName: t.createdBy?.displayName ?? null,
        link: this.linkFor(pair, t.userId, '/tasks'),
      });
    }

    // Household chores live in the workspace owner's records.
    const choreOwner = pair.myRole === 'PARTNER' ? (reach.chores ? pair.ownerId : null) : me;
    if (choreOwner) {
      const agenda = await this.household.agenda(
        choreOwner,
        { from: start, to: addDays(end, -1) },
        now,
      );
      for (const c of agenda.items) {
        if (choreOwner !== me && !reach.upcoming && c.date !== today) continue;
        items.push({
          key: `c:${c.choreId}:${c.date}`,
          type: 'CHORE',
          title: c.title,
          date: c.date,
          startAt: null,
          endAt: null,
          allDay: true,
          side: 'household',
          ownerId: choreOwner,
          visibility: 'SHARED',
          done: c.done,
          overdue: c.overdue,
          priority: null,
          categoryColor: null,
          // V2 Phase 3: whose turn it is
          assigneeName:
            c.turn === 'ANYONE'
              ? null
              : (c.turn === 'OWNER') === (pair.myRole !== 'PARTNER')
                ? pair.me.displayName
                : (pair.other?.displayName ?? null),
          createdByName: null,
          link: this.linkFor(pair, choreOwner, '/household'),
        });
      }
    }

    items.sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        Number(!a.allDay) - Number(!b.allDay) ||
        (a.startAt ?? '').localeCompare(b.startAt ?? '') ||
        a.title.localeCompare(b.title),
    );
    return {
      start,
      end,
      timezone: this.tz,
      items,
      free: other ? this.freeTogether(items, start, end, now) : [],
    };
  }

  /** Where the viewer opens an item: their own records, or the workspace they're a partner in. */
  private linkFor(pair: Pair, recordOwner: string, path: string): string | null {
    if (recordOwner === pair.me.id) return path;
    if (pair.myRole === 'PARTNER' && recordOwner === pair.ownerId)
      return `${path}${path.includes('?') ? '&' : '?'}space=workspace`;
    return null;
  }

  /**
   * Gaps of an hour or more in the day window when neither person has anything planned that
   * the viewer can see (their own records and what the other person shares). Private plans of
   * the other person don't count: they're private.
   */
  private freeTogether(items: TimelineItem[], start: string, end: string, now: Date): FreeSlot[] {
    const days = Math.min(diffDays(start, end), FREE_TOGETHER_MAX_DAYS);
    const [fromH, fromM] = FREE_TOGETHER_FROM.split(':').map(Number) as [number, number];
    const [toH, toM] = FREE_TOGETHER_TO.split(':').map(Number) as [number, number];
    const busy = items
      .filter((i) => i.type === 'SCHEDULE' && !i.allDay && i.startAt && i.endAt && !i.done)
      .map((i) => [Date.parse(i.startAt!), Date.parse(i.endAt!)] as const)
      .sort((a, b) => a[0] - b[0]);
    const slots: FreeSlot[] = [];
    const nowRounded = Math.ceil(now.getTime() / (15 * MINUTE)) * 15 * MINUTE;
    for (let d = 0; d < days; d += 1) {
      const date = addDays(start, d);
      const dayStart = startOfLocalDay(date, this.tz).getTime();
      let cursor = Math.max(dayStart + (fromH * 60 + fromM) * MINUTE, nowRounded);
      const windowEnd = dayStart + (toH * 60 + toM) * MINUTE;
      if (cursor >= windowEnd) continue;
      const push = (from: number, to: number) => {
        const minutes = Math.floor((to - from) / MINUTE);
        if (minutes >= FREE_TOGETHER_MIN_MINUTES) {
          slots.push({
            date,
            startAt: new Date(from).toISOString(),
            endAt: new Date(to).toISOString(),
            minutes,
          });
        }
      };
      for (const [s, e] of busy) {
        if (e <= cursor || s >= windowEnd) continue;
        if (s > cursor) push(cursor, Math.min(s, windowEnd));
        cursor = Math.max(cursor, e);
        if (cursor >= windowEnd) break;
      }
      if (cursor < windowEnd) push(cursor, windowEnd);
    }
    return slots;
  }

  // ── Activity feed ──────────────────────────────────────────────────────────

  async feed(userId: string, cursor: string | null): Promise<FeedResponse> {
    const pair = await this.pair(userId);
    if (!pair.other || !pair.ownerId || !pair.since) return { items: [], nextCursor: null };
    const me = pair.me.id;
    const other = pair.other;
    const ids = [me, other.id];
    const since = new Date(pair.since.getTime() - MINUTE);
    const reach = this.reach(pair);
    const names = new Map([
      [me, pair.me.displayName],
      [other.id, other.displayName],
    ]);

    const out: FeedItem[] = [];
    let before = cursor && /^\d+$/.test(cursor) ? BigInt(cursor) : null;
    let exhausted = false;
    for (let batch = 0; batch < FEED_MAX_BATCHES && out.length < FEED_PAGE; batch += 1) {
      const rows = await this.prisma.auditLog.findMany({
        where: {
          userId: { in: ids },
          subjectUserId: { in: ids },
          action: { in: FEED_ACTIONS },
          createdAt: { gte: since },
          ...(before !== null ? { id: { lt: before } } : {}),
        },
        orderBy: { id: 'desc' },
        take: FEED_BATCH,
      });
      if (rows.length < FEED_BATCH) exhausted = true;
      if (rows.length === 0) break;
      const current = await this.currentRecords(rows);
      for (const row of rows) {
        before = row.id;
        const item = this.feedItem(pair, reach, names, current, row);
        const last = out.at(-1);
        // Ten ticks on a grocery list are one line: skip a repeat of the newer line close by.
        const repeat =
          item &&
          last &&
          item.kind === 'module' &&
          last.kind === 'module' &&
          last.actor === item.actor &&
          last.text === item.text &&
          Date.parse(last.at) - Date.parse(item.at) < 30 * MINUTE;
        if (item && !repeat) out.push(item);
        if (out.length >= FEED_PAGE) break;
      }
      if (exhausted) break;
    }
    const nextCursor = !exhausted || out.length >= FEED_PAGE ? (before?.toString() ?? null) : null;
    return { items: out, nextCursor: out.length === 0 ? null : nextCursor };
  }

  /** Today's title and visibility of the schedules, tasks, chores and lists the rows mention. */
  private async currentRecords(
    rows: Array<{ entityType: string | null; entityId: string | null }>,
  ): Promise<Map<string, { title: string; visibility: 'PRIVATE' | 'SHARED' }>> {
    const idsOf = (type: string) => [
      ...new Set(rows.filter((r) => r.entityType === type && r.entityId).map((r) => r.entityId!)),
    ];
    const [schedules, tasks, chores, lists] = await Promise.all([
      this.prisma.schedule.findMany({
        where: { id: { in: idsOf('schedule') } },
        select: { id: true, title: true, visibility: true },
      }),
      this.prisma.task.findMany({
        where: { id: { in: idsOf('task') } },
        select: { id: true, title: true, visibility: true },
      }),
      this.prisma.chore.findMany({
        where: { id: { in: idsOf('chore') } },
        select: { id: true, title: true },
      }),
      this.prisma.shoppingList.findMany({
        where: { id: { in: idsOf('shopping_list') } },
        select: { id: true, name: true },
      }),
    ]);
    const map = new Map<string, { title: string; visibility: 'PRIVATE' | 'SHARED' }>();
    for (const s of schedules) map.set(`schedule:${s.id}`, s);
    for (const t of tasks) map.set(`task:${t.id}`, t);
    for (const c of chores) map.set(`chore:${c.id}`, { title: c.title, visibility: 'SHARED' });
    for (const l of lists)
      map.set(`shopping_list:${l.id}`, { title: l.name, visibility: 'SHARED' });
    return map;
  }

  private feedItem(
    pair: Pair,
    reach: Reach,
    names: Map<string, string>,
    current: Map<string, { title: string; visibility: 'PRIVATE' | 'SHARED' }>,
    row: {
      id: bigint;
      userId: string | null;
      subjectUserId: string | null;
      action: string;
      entityType: string | null;
      entityId: string | null;
      metadata: Prisma.JsonValue | null;
      createdAt: Date;
    },
  ): FeedItem | null {
    const me = pair.me.id;
    const actorId = row.userId!;
    const subjectId = row.subjectUserId!;
    const data = meta(row);
    const record =
      row.entityType && row.entityId ? current.get(`${row.entityType}:${row.entityId}`) : undefined;
    const viewerOwnsRecord = subjectId === me;

    let kind: FeedKind;
    if (SCHEDULE_ACTIONS.has(row.action)) kind = 'schedule';
    else if (TASK_ACTIONS.has(row.action)) kind = 'task';
    else if (FINANCE_ACTIONS.has(row.action)) kind = 'finance';
    else if (row.action === MODULE_ACTION) kind = 'module';
    else if (row.action === 'note.created') kind = 'note';
    else if (row.action.startsWith('challenge.')) kind = 'challenge';
    else if (row.action.startsWith('expense.')) kind = 'expense';
    else kind = 'partnership';

    // ── Who may see it ──
    if (kind === 'partnership' || kind === 'note' || kind === 'challenge' || kind === 'expense') {
      if (subjectId !== pair.ownerId) return null;
      if (kind === 'note' && data.kind === 'JOURNAL') return null;
    } else if (actorId !== subjectId) {
      // A partner acting in the owner's workspace: both of them saw it happen.
      if (actorId !== pair.partnerId || subjectId !== pair.ownerId) return null;
      if (record?.visibility === 'PRIVATE' && !viewerOwnsRecord) return null;
    } else {
      // Someone acting on their own records: only what they share, and still share.
      if (kind !== 'schedule' && kind !== 'task') return null;
      if (data.visibility !== 'SHARED') return null;
      if (record?.visibility === 'PRIVATE') return null;
      if (!viewerOwnsRecord && pair.myRole === 'PARTNER') {
        if (kind === 'schedule' && !reach.schedules) return null;
        if (kind === 'task' && !reach.tasks) return null;
      }
    }

    // ── What to say ──
    const title = quote(data.title) ?? (record ? quote(record.title) : null);
    const ownerName = names.get(pair.ownerId!) ?? 'the owner';
    const partnerName = names.get(pair.partnerId!) ?? 'the partner';
    const place = (noun: string) =>
      actorId === subjectId
        ? ''
        : subjectId === me
          ? ` to your ${noun}`
          : ` to ${names.get(subjectId)}’s ${noun}`;
    let text: string;
    let link: string | null = null;
    switch (row.action) {
      case 'schedule.created':
        text = `added ${title ?? 'an activity'}${place('schedule')}`;
        link = '/schedule';
        break;
      case 'schedule.updated':
        text = `updated ${title ?? 'an activity'}`;
        link = '/schedule';
        break;
      case 'schedule.moved':
        text = `rescheduled ${title ?? 'an activity'}`;
        link = '/schedule';
        break;
      case 'schedule.deleted':
        text = `removed ${title ?? 'an activity'}`;
        break;
      case 'task.created':
        text = `added the task ${title ?? ''}${place('tasks')}`.replace('  ', ' ');
        link = '/tasks';
        break;
      case 'task.updated':
        text = `updated the task ${title ?? ''}`.trim();
        link = '/tasks';
        break;
      case 'task.completed':
        text = `completed ${title ?? 'a task'}`;
        link = '/tasks';
        break;
      case 'task.reopened':
        text = `reopened ${title ?? 'a task'}`;
        link = '/tasks';
        break;
      case 'task.deleted':
        text = `deleted the task ${title ?? ''}`.trim();
        break;
      case 'note.created':
        text = `posted a note${title ? ` ${title}` : ''}`;
        link = '/notes';
        break;
      case 'partner.invitation.accepted':
        text =
          pair.myRole === 'OWNER' ? 'joined your workspace' : `joined ${ownerName}’s workspace`;
        break;
      case 'partner.access.left':
        text = 'left the shared workspace';
        break;
      case 'partner.access.revoked':
        text = 'ended the partnership';
        break;
      case 'partner.permissions.changed':
        text =
          pair.myRole === 'PARTNER'
            ? 'changed what you can do'
            : `changed what ${partnerName} can do`;
        link = pair.myRole === 'OWNER' ? '/settings#partner' : null;
        break;
      case 'expense.shared.created':
        text =
          `added a shared expense ${title ?? ''}${typeof data.amount === 'string' ? ` (${formatPeso(parseMoney(data.amount))})` : ''}`.trim();
        link = '/shared-expenses';
        break;
      case 'expense.shared.deleted':
        text = `removed the shared expense ${title ?? ''}`.trim();
        link = '/shared-expenses';
        break;
      case 'expense.settled':
        text = `recorded a payment of ${typeof data.amount === 'string' ? formatPeso(parseMoney(data.amount)) : 'money'} ${data.fromId === actorId ? `to ${actorId === me ? (pair.other?.displayName ?? 'your partner') : 'you'}` : `from ${actorId === me ? (pair.other?.displayName ?? 'your partner') : 'you'}`}`;
        link = '/shared-expenses';
        break;
      case 'challenge.created':
        text = `started the challenge ${title ?? ''}`.trim();
        link = '/together#challenges';
        break;
      case 'challenge.checked_in':
        text =
          `did day ${typeof data.day === 'number' ? data.day : ''} of ${title ?? 'a challenge'}`.replace(
            'day  of',
            'a day of',
          );
        link = '/together#challenges';
        break;
      case 'partner.role.changed': {
        const label = roleLabel(
          (typeof data.role === 'string' ? data.role : 'CUSTOM') as Parameters<typeof roleLabel>[0],
          typeof data.name === 'string' ? data.name : null,
        );
        text = pair.myRole === 'PARTNER' ? `made you a ${label}` : `made ${partnerName} a ${label}`;
        link = pair.myRole === 'OWNER' ? '/settings#partner' : null;
        break;
      }
      case 'finance.transaction.created':
        text = 'added a transaction';
        link = '/finance';
        break;
      case 'finance.transaction.updated':
        text = 'updated a transaction';
        link = '/finance';
        break;
      case 'finance.transaction.deleted':
        text = 'deleted a transaction';
        link = '/finance';
        break;
      default: {
        const area = typeof data.area === 'string' ? data.area : '';
        if (data.done === 'chore') {
          text = `ticked off ${quote(record?.title) ?? 'a chore'}`;
        } else if (data.done === 'shopping') {
          text = `finished the grocery shopping${record ? ` for ${quote(record.title) ?? 'a list'}` : ''}`;
        } else if (data.done === 'meal') {
          text = 'marked a meal as eaten';
        } else {
          text = MODULE_WORDS[area] ?? 'made a change';
        }
        link = MODULE_LINKS[area] ?? null;
      }
    }
    // Links open the viewer's own pages, or the workspace they're a partner in.
    // (Challenges live on this page for both of them: no space to switch to.)
    if (link && subjectId !== me && kind !== 'challenge' && kind !== 'expense') {
      link =
        pair.myRole === 'PARTNER' && subjectId === pair.ownerId
          ? `${link}${link.includes('?') ? '&' : '?'}space=workspace`
          : null;
    }
    // A partnership event isn't about one person's records.
    const whose: 'mine' | 'theirs' = subjectId === me ? 'mine' : 'theirs';
    const actor = actorId === me ? pair.me : pair.other!;
    return {
      id: row.id.toString(),
      at: row.createdAt.toISOString(),
      actor: actorId === me ? 'me' : 'partner',
      actorName: actor.displayName,
      actorAvatarUrl: avatarUrlFor(actor.id, actor.profile?.avatarUpdatedAt),
      kind,
      text,
      whose,
      link,
    };
  }
}
