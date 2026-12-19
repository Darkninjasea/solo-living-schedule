import { visibleToCaller } from '../../lib/request-scope.ts';
import type { MessageDTO, NoteDTO, NoteKind, ThreadSummaryDTO, ThreadType } from '@sls/shared';
import type { MessageInput, NoteInput, NotePatchInput } from '@sls/validation';
import type { Prisma } from '../../generated/prisma/client.ts';
import type { AppContext } from '../../context.ts';
import { AppError } from '../../utils/errors.ts';
import { personRef } from '../schedules/schedule-mapping.ts';
import type { AccessContext } from './access.ts';

const person = { select: { id: true, displayName: true } } as const;

const noteInclude = {
  author: person,
  resolvedBy: person,
  schedule: { select: { id: true, title: true } },
  task: { select: { id: true, title: true } },
} satisfies Prisma.AssistantNoteInclude;
type NoteRow = Prisma.AssistantNoteGetPayload<{ include: typeof noteInclude }>;

const messageInclude = {
  author: person,
  reactions: { include: { user: person }, orderBy: { createdAt: 'asc' } },
} satisfies Prisma.SharedMessageInclude;
type MessageRow = Prisma.SharedMessageGetPayload<{ include: typeof messageInclude }>;

/** How many messages one thread page returns (newest last). */
const THREAD_PAGE = 100;

export interface ThreadRef {
  threadType: ThreadType;
  threadId: string | null;
}

/**
 * Assistant notes and shared messages. Everything is scoped to the workspace; linked schedules,
 * tasks and notes must belong to it, and a partner only reaches threads about records she may see.
 */
export class CommunicationService {
  constructor(private readonly ctx: AppContext) {}

  private get prisma() {
    return this.ctx.prisma;
  }

  // ── Notes ────────────────────────────────────────────────────────────────

  async listNotes(
    access: AccessContext,
    query: { kind?: NoteKind; status: 'open' | 'all' },
  ): Promise<{ notes: NoteDTO[] }> {
    const rows = await this.prisma.assistantNote.findMany({
      where: {
        workspaceId: access.workspaceId,
        ...(query.kind ? { kind: query.kind } : {}),
        ...(query.status === 'open' ? { status: 'OPEN' as const } : {}),
      },
      include: noteInclude,
      orderBy: [{ pinned: 'desc' }, { createdAt: 'desc' }],
      take: 200,
    });
    const replies = await this.replyCounts(
      access.workspaceId,
      rows.map((r) => r.id),
    );
    return { notes: rows.map((r) => this.toNoteDTO(r, replies.get(r.id) ?? 0)) };
  }

  async getNote(access: AccessContext, id: string): Promise<NoteRow> {
    const row = await this.prisma.assistantNote.findFirst({
      where: { id, workspaceId: access.workspaceId },
      include: noteInclude,
    });
    if (!row) throw AppError.notFound('Note not found.');
    return row;
  }

  async createNote(access: AccessContext, input: NoteInput): Promise<NoteDTO> {
    await this.checkLinks(access, input.scheduleId, input.taskId);
    const row = await this.prisma.assistantNote.create({
      data: {
        workspaceId: access.workspaceId,
        authorId: access.actorId,
        kind: input.kind,
        title: input.title,
        body: input.body,
        important: input.important,
        scheduleId: input.scheduleId,
        taskId: input.taskId,
      },
      include: noteInclude,
    });
    return this.toNoteDTO(row, 0);
  }

  /**
   * Authors edit their own words. Either person may pin a note or mark it done; only the owner
   * accepts or declines a suggestion, because suggestions are made to him.
   */
  async updateNote(
    access: AccessContext,
    id: string,
    patch: NotePatchInput,
  ): Promise<{ note: NoteDTO; before: NoteRow }> {
    const before = await this.getNote(access, id);
    const editsText = patch.title !== undefined || patch.body !== undefined;
    if (editsText && before.authorId !== access.actorId) {
      throw AppError.forbidden('Only the person who wrote a note can change its words.');
    }
    if (patch.status === 'ACCEPTED' || patch.status === 'DECLINED') {
      if (before.kind !== 'SUGGESTION') {
        throw AppError.invalidField('status', 'Only suggestions are accepted or declined.');
      }
      if (access.role !== 'OWNER') {
        throw AppError.forbidden(`Only ${access.ownerName} can accept or decline a suggestion.`);
      }
    }
    const resolving = patch.status !== undefined && patch.status !== before.status;
    const row = await this.prisma.assistantNote.update({
      where: { id },
      data: {
        ...(patch.title !== undefined ? { title: patch.title || null } : {}),
        ...(patch.body !== undefined ? { body: patch.body } : {}),
        ...(patch.important !== undefined ? { important: patch.important } : {}),
        ...(patch.pinned !== undefined ? { pinned: patch.pinned } : {}),
        ...(resolving
          ? patch.status === 'OPEN'
            ? { status: 'OPEN', resolvedById: null, resolvedAt: null }
            : { status: patch.status, resolvedById: access.actorId, resolvedAt: new Date() }
          : {}),
      },
      include: noteInclude,
    });
    const replies = await this.replyCounts(access.workspaceId, [id]);
    return { note: this.toNoteDTO(row, replies.get(id) ?? 0), before };
  }

  /** The owner may delete any note in his workspace; the partner only her own. */
  async deleteNote(access: AccessContext, id: string): Promise<NoteRow> {
    const row = await this.getNote(access, id);
    if (access.role !== 'OWNER' && row.authorId !== access.actorId) {
      throw AppError.forbidden('You can delete only the notes you wrote.');
    }
    await this.prisma.$transaction([
      this.prisma.sharedMessage.deleteMany({
        where: { workspaceId: access.workspaceId, threadType: 'NOTE', threadId: id },
      }),
      this.prisma.assistantNote.delete({ where: { id } }),
    ]);
    return row;
  }

  // ── Messages ─────────────────────────────────────────────────────────────

  /** Checks that a thread's record exists in this workspace and returns its title. */
  async threadTitle(
    access: AccessContext,
    thread: ThreadRef,
    canSee: { schedules: boolean; tasks: boolean },
  ): Promise<string> {
    return (await this.threadInfo(access, thread, canSee)).title;
  }

  /** The thread's title, and (V2) whether it's about a private record: those never notify. */
  async threadInfo(
    access: AccessContext,
    thread: ThreadRef,
    canSee: { schedules: boolean; tasks: boolean },
  ): Promise<{ title: string; visibility: 'PRIVATE' | 'SHARED' }> {
    const { threadType, threadId } = thread;
    if (threadType === 'GENERAL') return { title: 'General', visibility: 'SHARED' };
    const denied = () => AppError.forbidden("You don't have permission to see this discussion.");
    if (threadType === 'SCHEDULE') {
      if (!canSee.schedules) throw denied();
      const s = await this.prisma.schedule.findFirst({
        where: { id: threadId!, userId: access.ownerId, ...visibleToCaller() },
        select: { title: true, visibility: true },
      });
      if (!s) throw AppError.notFound('That schedule no longer exists.');
      return s;
    }
    if (threadType === 'TASK') {
      if (!canSee.tasks) throw denied();
      const t = await this.prisma.task.findFirst({
        where: { id: threadId!, userId: access.ownerId, ...visibleToCaller() },
        select: { title: true, visibility: true },
      });
      if (!t) throw AppError.notFound('That task no longer exists.');
      return t;
    }
    const n = await this.prisma.assistantNote.findFirst({
      where: { id: threadId!, workspaceId: access.workspaceId },
      select: { title: true, body: true },
    });
    if (!n) throw AppError.notFound('That note no longer exists.');
    return { title: n.title ?? clip(n.body, 60), visibility: 'SHARED' };
  }

  async listMessages(access: AccessContext, thread: ThreadRef): Promise<MessageDTO[]> {
    const rows = await this.prisma.sharedMessage.findMany({
      where: {
        workspaceId: access.workspaceId,
        threadType: thread.threadType,
        threadId: thread.threadId,
      },
      include: messageInclude,
      orderBy: { createdAt: 'desc' },
      take: THREAD_PAGE,
    });
    return rows.reverse().map((r) => this.toMessageDTO(r, access.actorId));
  }

  async sendMessage(access: AccessContext, input: MessageInput): Promise<MessageDTO> {
    const row = await this.prisma.sharedMessage.create({
      data: {
        workspaceId: access.workspaceId,
        authorId: access.actorId,
        threadType: input.threadType,
        threadId: input.threadId,
        body: input.body,
      },
      include: messageInclude,
    });
    return this.toMessageDTO(row, access.actorId);
  }

  async getMessage(access: AccessContext, id: string): Promise<MessageRow> {
    const row = await this.prisma.sharedMessage.findFirst({
      where: { id, workspaceId: access.workspaceId },
      include: messageInclude,
    });
    if (!row) throw AppError.notFound('Message not found.');
    return row;
  }

  async editMessage(access: AccessContext, id: string, body: string): Promise<MessageDTO> {
    const row = await this.getMessage(access, id);
    if (row.authorId !== access.actorId) {
      throw AppError.forbidden('You can edit only your own messages.');
    }
    const updated = await this.prisma.sharedMessage.update({
      where: { id },
      data: { body, editedAt: new Date() },
      include: messageInclude,
    });
    return this.toMessageDTO(updated, access.actorId);
  }

  async deleteMessage(access: AccessContext, id: string): Promise<MessageRow> {
    const row = await this.getMessage(access, id);
    if (row.authorId !== access.actorId) {
      throw AppError.forbidden('You can delete only your own messages.');
    }
    await this.prisma.sharedMessage.delete({ where: { id } });
    return row;
  }

  /** Adds the reaction, or removes it when the person already gave it. */
  async toggleReaction(access: AccessContext, id: string, emoji: string): Promise<MessageDTO> {
    await this.getMessage(access, id);
    const where = { messageId_userId_emoji: { messageId: id, userId: access.actorId, emoji } };
    const existing = await this.prisma.messageReaction.findUnique({ where });
    if (existing) {
      await this.prisma.messageReaction.delete({ where });
    } else {
      await this.prisma.messageReaction.create({
        data: { messageId: id, userId: access.actorId, emoji },
      });
    }
    return this.toMessageDTO(await this.getMessage(access, id), access.actorId);
  }

  /** Discussions with at least one message, newest activity first, plus the general thread. */
  async threads(
    access: AccessContext,
    canSee: { schedules: boolean; tasks: boolean },
  ): Promise<ThreadSummaryDTO[]> {
    const groups = await this.prisma.sharedMessage.groupBy({
      by: ['threadType', 'threadId'],
      where: {
        workspaceId: access.workspaceId,
        ...(canSee.schedules ? {} : { NOT: { threadType: 'SCHEDULE' } }),
      },
      _count: { _all: true },
      _max: { createdAt: true },
    });
    const visible = groups.filter((g) => g.threadType !== 'TASK' || canSee.tasks);
    const ids = (type: ThreadType) =>
      visible.filter((g) => g.threadType === type).map((g) => g.threadId!);
    const [schedules, tasks, notes] = await Promise.all([
      this.prisma.schedule.findMany({
        where: { id: { in: ids('SCHEDULE') }, userId: access.ownerId, ...visibleToCaller() },
        select: { id: true, title: true },
      }),
      this.prisma.task.findMany({
        where: { id: { in: ids('TASK') }, userId: access.ownerId, ...visibleToCaller() },
        select: { id: true, title: true },
      }),
      this.prisma.assistantNote.findMany({
        where: { id: { in: ids('NOTE') }, workspaceId: access.workspaceId },
        select: { id: true, title: true, body: true },
      }),
    ]);
    const titles = new Map<string, string>([
      ...schedules.map((s) => [s.id, s.title] as const),
      ...tasks.map((t) => [t.id, t.title] as const),
      ...notes.map((n) => [n.id, n.title ?? clip(n.body, 60)] as const),
    ]);

    const summaries: ThreadSummaryDTO[] = [];
    for (const g of visible) {
      const title = g.threadType === 'GENERAL' ? 'General' : titles.get(g.threadId!);
      if (!title) continue; // the record was deleted or is not visible
      const last = await this.prisma.sharedMessage.findFirst({
        where: { workspaceId: access.workspaceId, threadType: g.threadType, threadId: g.threadId },
        orderBy: { createdAt: 'desc' },
        include: { author: person },
      });
      summaries.push({
        threadType: g.threadType,
        threadId: g.threadId,
        title,
        count: g._count._all,
        lastMessage: last
          ? {
              body: clip(last.body, 140),
              author: last.author.displayName,
              createdAt: last.createdAt.toISOString(),
            }
          : null,
      });
    }
    if (!summaries.some((s) => s.threadType === 'GENERAL')) {
      summaries.push({
        threadType: 'GENERAL',
        threadId: null,
        title: 'General',
        count: 0,
        lastMessage: null,
      });
    }
    return summaries.sort((a, b) => {
      if (a.threadType === 'GENERAL') return -1;
      if (b.threadType === 'GENERAL') return 1;
      return (b.lastMessage?.createdAt ?? '').localeCompare(a.lastMessage?.createdAt ?? '');
    });
  }

  // ── Helpers ──────────────────────────────────────────────────────────────

  private async checkLinks(
    access: AccessContext,
    scheduleId: string | null,
    taskId: string | null,
  ) {
    if (scheduleId) {
      const ok = await this.prisma.schedule.count({
        where: { id: scheduleId, userId: access.ownerId, ...visibleToCaller() },
      });
      if (!ok)
        throw AppError.invalidField('scheduleId', 'That schedule is not in your shared workspace.');
    }
    if (taskId) {
      const ok = await this.prisma.task.count({
        where: { id: taskId, userId: access.ownerId, ...visibleToCaller() },
      });
      if (!ok) throw AppError.invalidField('taskId', 'That task is not in your shared workspace.');
    }
  }

  private async replyCounts(workspaceId: string, noteIds: string[]): Promise<Map<string, number>> {
    if (noteIds.length === 0) return new Map();
    const groups = await this.prisma.sharedMessage.groupBy({
      by: ['threadId'],
      where: { workspaceId, threadType: 'NOTE', threadId: { in: noteIds } },
      _count: { _all: true },
    });
    return new Map(groups.map((g) => [g.threadId!, g._count._all]));
  }

  private toNoteDTO(row: NoteRow, replies: number): NoteDTO {
    return {
      id: row.id,
      kind: row.kind,
      title: row.title,
      body: row.body,
      important: row.important,
      pinned: row.pinned,
      status: row.status,
      author: personRef(row.author)!,
      resolvedBy: personRef(row.resolvedBy),
      resolvedAt: row.resolvedAt?.toISOString() ?? null,
      schedule: row.schedule,
      task: row.task,
      replies,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private toMessageDTO(row: MessageRow, viewerId: string): MessageDTO {
    const byEmoji = new Map<string, { count: number; mine: boolean; people: string[] }>();
    for (const r of row.reactions) {
      const e = byEmoji.get(r.emoji) ?? { count: 0, mine: false, people: [] };
      e.count += 1;
      e.mine ||= r.userId === viewerId;
      e.people.push(r.user.displayName);
      byEmoji.set(r.emoji, e);
    }
    return {
      id: row.id,
      threadType: row.threadType,
      threadId: row.threadId,
      body: row.body,
      author: personRef(row.author)!,
      reactions: [...byEmoji].map(([emoji, e]) => ({ emoji, ...e })),
      createdAt: row.createdAt.toISOString(),
      editedAt: row.editedAt?.toISOString() ?? null,
    };
  }
}

function clip(text: string, max: number): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}
