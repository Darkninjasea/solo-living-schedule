import { Router, type Request } from 'express';
import type { HistoryChange, HistoryEntryDTO, TaskCompleteResponse, TaskDTO } from '@sls/shared';
import {
  idParamSchema,
  taskInputSchema,
  taskListQuerySchema,
  taskPatchSchema,
} from '@sls/validation';
import type { Services } from '../../services/index.ts';
import { AUDIT_ACTIONS } from '../../services/audit.service.ts';
import { AppError } from '../../utils/errors.ts';
import { parseWith } from '../../utils/http.ts';
import { can, getAccess, ownerFor } from '../partner/access.ts';
import { whenText, type CollabNotice } from '../partner/collab.service.ts';

/** A partner may read tasks with any task permission or "View productivity". */
function readableBy(req: Request): string {
  if (can(req, 'tasks.assign') || can(req, 'tasks.progress') || can(req, 'productivity.view')) {
    return getAccess(req).ownerId;
  }
  return ownerFor(req, 'tasks.progress');
}

/**
 * Mounted behind requireAuth. Tasks belong to the workspace owner; a partner adds and updates
 * them within her permissions, and is recorded as the actor.
 */
export function createTasksRouter(services: Services): Router {
  const router = Router();
  const { collab } = services;

  const ownerName = (req: Request) => {
    const access = getAccess(req);
    return access.role === 'OWNER' ? access.actorName : access.ownerName;
  };
  const history = (
    req: Request,
    id: string,
    action: HistoryEntryDTO['action'],
    title: string,
    changes?: HistoryChange[],
  ) =>
    services.history.record({
      ownerId: getAccess(req).ownerId,
      entityType: 'TASK',
      entityId: id,
      actorId: getAccess(req).actorId,
      action,
      title,
      changes,
    });
  const notice = (req: Request, t: TaskDTO, verb: string): CollabNotice => ({
    type: 'TASK_UPDATE',
    title: `${getAccess(req).actorName} ${verb} “${t.title}”`,
    body: t.dueDate ? `Due ${whenText(t.dueDate, t.dueTime)}` : null,
    link: '/tasks',
    sourceType: 'task',
    sourceId: t.id,
    visibility: t.visibility,
  });
  const remindersAllowed = (req: Request, remindAt: unknown) => {
    if (remindAt !== undefined && remindAt !== null && !can(req, 'reminders.manage')) {
      throw AppError.forbidden("You don't have permission to set reminders.");
    }
  };

  router.get('/', async (req, res) => {
    const query = parseWith(taskListQuerySchema, req.query);
    res.json(await services.tasks.list(readableBy(req), query));
  });

  router.post('/', async (req, res) => {
    const ownerId = ownerFor(req, 'tasks.assign');
    const input = parseWith(taskInputSchema, req.body);
    remindersAllowed(req, input.remindAt);
    collab.checkAssignee(req, input.assigneeId);
    const task = await services.tasks.create(ownerId, input);
    await history(req, task.id, 'created', task.title);
    await collab.after(req, {
      action: AUDIT_ACTIONS.taskCreated,
      entityType: 'task',
      entityId: task.id,
      topic: 'tasks',
      metadata: { title: task.title },
      notice: notice(req, task, 'added a task:'),
    });
    res.status(201).json({ task });
  });

  router.get('/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    res.json({ task: await services.tasks.get(readableBy(req), id) });
  });

  // V2: who changed what, oldest last. Readable by whoever can read the task itself.
  router.get('/:id/history', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    const ownerId = readableBy(req);
    await services.tasks.get(ownerId, id);
    res.json({ items: await services.history.list(ownerId, 'TASK', id) });
  });

  router.patch('/:id', async (req, res) => {
    const patch = parseWith(taskPatchSchema, req.body);
    const { id } = parseWith(idParamSchema, req.params);
    // Permissions depend on what really changes: dialogs send unchanged fields back too.
    const before = await services.tasks.get(ownerFor(req, 'tasks.progress'), id);
    const reassigning =
      patch.assigneeId !== undefined &&
      (patch.assigneeId ?? null) !== (before.assignee?.id ?? null);
    const reminding =
      patch.remindAt !== undefined &&
      (patch.remindAt ? new Date(patch.remindAt).getTime() : null) !==
        (before.remindAt ? new Date(before.remindAt).getTime() : null);
    const ownerId = ownerFor(
      req,
      'tasks.progress',
      ...(reassigning ? (['tasks.assign'] as const) : []),
    );
    if (reminding) remindersAllowed(req, patch.remindAt ?? 'removed');
    if (reassigning) collab.checkAssignee(req, patch.assigneeId);
    const task = await services.tasks.update(ownerId, id, patch);
    await history(
      req,
      id,
      'updated',
      task.title,
      services.history.taskChanges(before, task, ownerName(req)),
    );
    await collab.after(req, {
      action: AUDIT_ACTIONS.taskUpdated,
      entityType: 'task',
      entityId: id,
      topic: 'tasks',
      metadata: { fields: Object.keys(patch) },
      notice: notice(req, task, 'updated'),
    });
    res.json({ task });
  });

  router.delete('/:id', async (req, res) => {
    const ownerId = ownerFor(req, 'tasks.assign');
    const { id } = parseWith(idParamSchema, req.params);
    const before = await services.tasks.get(ownerId, id);
    const access = getAccess(req);
    if (access.role === 'PARTNER' && before.createdBy?.id !== access.actorId) {
      throw AppError.forbidden('You can only delete tasks you added.');
    }
    collab.requireConfirmation(req, `“${before.title}”`);
    await services.tasks.remove(ownerId, id);
    await history(req, id, 'deleted', before.title);
    await collab.after(req, {
      action: AUDIT_ACTIONS.taskDeleted,
      entityType: 'task',
      entityId: id,
      topic: 'tasks',
      metadata: { title: before.title },
      notice: notice(req, before, 'deleted the task'),
    });
    res.status(204).end();
  });

  for (const [path, completed] of [
    ['/:id/complete', true],
    ['/:id/reopen', false],
  ] as const) {
    router.post(path, async (req, res) => {
      const ownerId = ownerFor(req, 'tasks.progress');
      const { id } = parseWith(idParamSchema, req.params);
      const before = await services.tasks.get(ownerId, id);
      const { task, next } = await services.tasks.setCompleted(ownerId, id, completed);
      if (Boolean(before.completedAt) !== completed) {
        await history(req, id, completed ? 'completed' : 'reopened', task.title);
        if (next) {
          await history(req, next.id, 'created', next.title, [
            {
              field: 'repeat',
              label: 'Repeats',
              from: null,
              to: `${next.recurrenceText ?? 'Repeats'}, created when the previous one was completed`,
            },
          ]);
        }
        await collab.after(req, {
          action: completed ? AUDIT_ACTIONS.taskCompleted : AUDIT_ACTIONS.taskReopened,
          entityType: 'task',
          entityId: id,
          topic: 'tasks',
          metadata: { title: task.title },
          notice: {
            ...notice(req, task, completed ? 'completed' : 'reopened'),
            ...(next ? { body: `Next one due ${whenText(next.dueDate, next.dueTime)}` } : {}),
          },
        });
      }
      if (completed) await services.achievements.check(getAccess(req).actorId);
      res.json({ task, next } satisfies TaskCompleteResponse);
    });
  }

  return router;
}

export function createCategoriesRouter(services: Services): Router {
  const router = Router();
  router.get('/', async (req, res) => {
    // Categories label the owner's schedule and tasks; a partner sees the owner's.
    res.json({ items: await services.categories.list(getAccess(req).ownerId) });
  });
  return router;
}
