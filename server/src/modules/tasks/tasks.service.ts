import {
  defaultVisibility,
  mayChangeVisibility,
  visibleToCaller,
} from '../../lib/request-scope.ts';
import {
  PRIORITY_RANK,
  isTaskOverdue,
  startOfLocalDay,
  toLocalDate,
  toLocalTime,
  zonedTimeToUtc,
  type Paginated,
  type TaskDTO,
} from '@sls/shared';
import type { TaskInput, TaskListQuery, TaskPatchInput } from '@sls/validation';
import type { AppContext } from '../../context.ts';
import type { Prisma } from '../../lib/prisma.ts';
import { AppError } from '../../utils/errors.ts';
import { toCategoryDTO, type CategoryService } from '../categories/categories.service.ts';
import { currentActor } from '../../lib/actor.ts';
import { personRef } from '../schedules/schedule-mapping.ts';

const person = { select: { id: true, displayName: true } } as const;
export const taskInclude = {
  category: true,
  createdBy: person,
  updatedBy: person,
  assignee: person,
  completedBy: person,
} satisfies Prisma.TaskInclude;
type TaskRow = Prisma.TaskGetPayload<{ include: typeof taskInclude }>;

/** Open tasks are sorted in memory (due date, then priority); this caps how many are considered. */
const MAX_OPEN_TASKS = 2000;

export class TaskService {
  constructor(
    private readonly ctx: AppContext,
    private readonly categories: CategoryService,
  ) {}

  private get timeZone(): string {
    return this.ctx.config.timezone;
  }

  toDTO(row: TaskRow, now: Date = new Date()): TaskDTO {
    return {
      id: row.id,
      title: row.title,
      notes: row.notes,
      category: row.category ? toCategoryDTO(row.category) : null,
      priority: row.priority,
      dueAt: row.dueAt?.toISOString() ?? null,
      dueDate: row.dueAt ? toLocalDate(row.dueAt, this.timeZone) : null,
      dueTime: row.dueAt && row.dueHasTime ? toLocalTime(row.dueAt, this.timeZone) : null,
      remindAt: row.remindAt?.toISOString() ?? null,
      completedAt: row.completedAt?.toISOString() ?? null,
      overdue: isTaskOverdue(row, now, this.timeZone),
      createdBy: personRef(row.createdBy),
      updatedBy: personRef(row.updatedBy),
      assignee: personRef(row.assignee),
      visibility: row.visibility,
      completedBy: personRef(row.completedBy),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  /** Date-only due dates are stored as the start of that local day. */
  private dueFields(dueDate: string | null | undefined, dueTime: string | null | undefined) {
    if (!dueDate) return { dueAt: null, dueHasTime: false };
    if (!dueTime) return { dueAt: startOfLocalDay(dueDate, this.timeZone), dueHasTime: false };
    return { dueAt: zonedTimeToUtc(dueDate, dueTime, this.timeZone), dueHasTime: true };
  }

  private async getRow(userId: string, id: string): Promise<TaskRow> {
    const row = await this.ctx.prisma.task.findFirst({
      where: { id, userId, ...visibleToCaller() },
      include: taskInclude,
    });
    if (!row) throw AppError.notFound('Task not found');
    return row;
  }

  async get(userId: string, id: string): Promise<TaskDTO> {
    return this.toDTO(await this.getRow(userId, id));
  }

  async list(
    userId: string,
    query: TaskListQuery,
    now: Date = new Date(),
  ): Promise<Paginated<TaskDTO>> {
    const where: Prisma.TaskWhereInput = {
      userId,
      ...visibleToCaller(),
      ...(query.categoryId ? { categoryId: query.categoryId } : {}),
      ...(query.priority ? { priority: query.priority } : {}),
      ...(query.createdBy === 'partner'
        ? { createdById: { not: userId } }
        : query.createdBy === 'owner'
          ? { createdById: userId }
          : {}),
      ...(query.status === 'open'
        ? { completedAt: null }
        : query.status === 'completed'
          ? { completedAt: { not: null } }
          : {}),
    };

    if (query.status === 'completed') {
      const [total, rows] = await Promise.all([
        this.ctx.prisma.task.count({ where }),
        this.ctx.prisma.task.findMany({
          where,
          include: taskInclude,
          orderBy: [{ completedAt: 'desc' }, { id: 'desc' }],
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
      ]);
      return this.page(
        rows.map((r) => this.toDTO(r, now)),
        query,
        total,
      );
    }

    // Open (or all): due date first (undated last), then priority, then oldest first.
    const rows = await this.ctx.prisma.task.findMany({
      where,
      include: taskInclude,
      take: MAX_OPEN_TASKS,
    });
    rows.sort((a, b) => {
      if (Boolean(a.completedAt) !== Boolean(b.completedAt)) return a.completedAt ? 1 : -1;
      const ad = a.dueAt?.getTime() ?? Number.POSITIVE_INFINITY;
      const bd = b.dueAt?.getTime() ?? Number.POSITIVE_INFINITY;
      if (ad !== bd) return ad - bd;
      const pr = PRIORITY_RANK[b.priority] - PRIORITY_RANK[a.priority];
      if (pr !== 0) return pr;
      return a.createdAt.getTime() - b.createdAt.getTime();
    });
    const start = (query.page - 1) * query.pageSize;
    return this.page(
      rows.slice(start, start + query.pageSize).map((r) => this.toDTO(r, now)),
      query,
      rows.length,
    );
  }

  private page(items: TaskDTO[], query: TaskListQuery, total: number): Paginated<TaskDTO> {
    return {
      items,
      page: query.page,
      pageSize: query.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
    };
  }

  async create(userId: string, input: TaskInput): Promise<TaskDTO> {
    const categoryId = await this.categories.resolve(userId, input.categoryId);
    const row = await this.ctx.prisma.task.create({
      data: {
        userId,
        title: input.title,
        notes: input.notes ?? null,
        categoryId: categoryId ?? null,
        priority: input.priority,
        ...this.dueFields(input.dueDate, input.dueTime),
        remindAt: input.remindAt ? new Date(input.remindAt) : null,
        assigneeId: input.assigneeId ?? null,
        visibility: defaultVisibility(input.visibility),
        createdById: currentActor(userId),
        updatedById: currentActor(userId),
      },
      include: taskInclude,
    });
    return this.toDTO(row);
  }

  /**
   * Partial update. Rescheduling with only a new date keeps the existing due time;
   * clearing the date clears the time too.
   */
  async update(userId: string, id: string, patch: TaskPatchInput): Promise<TaskDTO> {
    const row = await this.getRow(userId, id);
    const data: Prisma.TaskUncheckedUpdateInput = {};

    if (patch.title !== undefined) data.title = patch.title;
    if (patch.notes !== undefined) data.notes = patch.notes;
    if (patch.priority !== undefined) data.priority = patch.priority;
    if (patch.categoryId !== undefined)
      data.categoryId = await this.categories.resolve(userId, patch.categoryId);
    if (patch.remindAt !== undefined)
      data.remindAt = patch.remindAt ? new Date(patch.remindAt) : null;
    if (patch.assigneeId !== undefined) data.assigneeId = patch.assigneeId;
    // Only the owner decides who sees it.
    if (patch.visibility && mayChangeVisibility()) data.visibility = patch.visibility;
    data.updatedById = currentActor(userId);

    if (patch.dueDate !== undefined || patch.dueTime !== undefined) {
      const currentDate = row.dueAt ? toLocalDate(row.dueAt, this.timeZone) : null;
      const currentTime =
        row.dueAt && row.dueHasTime ? toLocalTime(row.dueAt, this.timeZone) : null;
      const dueDate = patch.dueDate !== undefined ? patch.dueDate : currentDate;
      const dueTime = dueDate ? (patch.dueTime !== undefined ? patch.dueTime : currentTime) : null;
      if (!dueDate && patch.dueTime)
        throw AppError.invalidField('dueTime', 'Pick a due date for the time');
      Object.assign(data, this.dueFields(dueDate, dueTime));
    }

    const updated = await this.ctx.prisma.task.update({
      where: { id: row.id },
      data,
      include: taskInclude,
    });
    return this.toDTO(updated);
  }

  async setCompleted(
    userId: string,
    id: string,
    completed: boolean,
    now: Date = new Date(),
  ): Promise<TaskDTO> {
    const row = await this.getRow(userId, id);
    // Idempotent: completing twice keeps the first completion time.
    if (completed === Boolean(row.completedAt)) return this.toDTO(row, now);
    const updated = await this.ctx.prisma.task.update({
      where: { id: row.id },
      data: {
        completedAt: completed ? now : null,
        completedById: completed ? currentActor(userId) : null,
        updatedById: currentActor(userId),
      },
      include: taskInclude,
    });
    return this.toDTO(updated, now);
  }

  async remove(userId: string, id: string): Promise<void> {
    const { count } = await this.ctx.prisma.task.deleteMany({
      where: { id, userId, ...visibleToCaller() },
    });
    if (count === 0) throw AppError.notFound('Task not found');
  }
}
