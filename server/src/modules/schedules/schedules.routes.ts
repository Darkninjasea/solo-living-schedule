import { Router, type Request } from 'express';
import { z } from 'zod';
import {
  ACTIVITY_STATUS_LABELS,
  todayLocal,
  toLocalDate,
  type HistoryChange,
  type HistoryEntryDTO,
  type ScheduleDTO,
} from '@sls/shared';
import {
  activityStatusSchema,
  moveOccurrenceSchema,
  occurrenceParamsSchema,
  occurrenceRangeSchema,
  scheduleIdParamsSchema,
  scheduleInputSchema,
  schedulePatchSchema,
  stepCompletionParamsSchema,
  localDateSchema,
} from '@sls/validation';
import type { Services } from '../../services/index.ts';
import { AUDIT_ACTIONS } from '../../services/audit.service.ts';
import { AppError } from '../../utils/errors.ts';
import { parseWith } from '../../utils/http.ts';
import { can, getAccess, ownerFor } from '../partner/access.ts';
import { whenText, type CollabNotice } from '../partner/collab.service.ts';

/**
 * Mounted behind requireAuth. Records always belong to the workspace owner; a partner works on
 * them within her permissions, checked here on every request, and is recorded as the actor.
 */
const optimizeQuerySchema = z.object({ date: localDateSchema });

export function createSchedulesRouter(services: Services): Router {
  const router = Router();
  const { collab } = services;
  const tz = () => collab.timeZone;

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
      entityType: 'SCHEDULE',
      entityId: id,
      actorId: getAccess(req).actorId,
      action,
      title,
      changes,
    });
  const notice = (
    req: Request,
    s: ScheduleDTO,
    verb: string,
    extra?: string | null,
  ): CollabNotice => {
    const who = getAccess(req).actorName;
    return {
      type: 'SCHEDULE_CHANGE',
      title: `${who} ${verb} “${s.title}”`,
      body: [whenText(s.startDate, s.allDay ? null : s.startTime), extra]
        .filter(Boolean)
        .join(' · '),
      link: `/schedule?date=${s.startDate}`,
      sourceType: 'schedule',
      sourceId: s.id,
      visibility: s.visibility,
    };
  };
  const remindersAllowed = (req: Request, minutes: unknown) => {
    if (minutes !== undefined && minutes !== null && !can(req, 'reminders.manage')) {
      throw AppError.forbidden("You don't have permission to set reminders.");
    }
  };

  // Occurrences between two local dates (end exclusive), expanded from every series.
  // Without "View upcoming events" a partner sees today's activities only.
  // V2: suggestions for a better day (overlaps moved, tasks given a time). Nothing changes here.
  router.get('/optimize', async (req, res) => {
    const ownerId = ownerFor(req, 'schedule.view');
    const { date } = parseWith(optimizeQuerySchema, req.query);
    res.json(await services.planning.optimize(ownerId, date));
  });

  router.get('/', async (req, res) => {
    const ownerId = ownerFor(req, 'schedule.view');
    const { start, end } = parseWith(occurrenceRangeSchema, req.query);
    const result = await services.schedules.listOccurrences(ownerId, start, end);
    if (!can(req, 'events.view')) {
      const today = todayLocal(new Date(), tz());
      result.occurrences = result.occurrences
        .filter((o) => toLocalDate(new Date(o.startAt), tz()) === today)
        .map((o) => ({ ...o, conflictsWith: [] }));
    }
    res.json(result);
  });

  router.post('/', async (req, res) => {
    const ownerId = ownerFor(req, 'schedule.create');
    const input = parseWith(scheduleInputSchema, req.body);
    remindersAllowed(req, input.reminderMinutes);
    collab.checkAssignee(req, input.assigneeId);
    const result = await services.schedules.create(ownerId, input);
    await history(req, result.schedule.id, 'created', result.schedule.title);
    await collab.notifyConflict(req, result.schedule, result.conflicts, {
      date: result.schedule.startDate,
      time: result.schedule.allDay ? null : result.schedule.startTime,
    });
    await collab.after(req, {
      action: AUDIT_ACTIONS.scheduleCreated,
      entityType: 'schedule',
      entityId: result.schedule.id,
      topic: 'schedules',
      metadata: { title: result.schedule.title },
      notice: notice(
        req,
        result.schedule,
        'added',
        (input.reminderMinutes ?? null) !== null ? 'with a reminder' : null,
      ),
    });
    res.status(201).json(result);
  });

  router.get('/:id', async (req, res) => {
    const ownerId = ownerFor(req, 'schedule.view');
    const { id } = parseWith(scheduleIdParamsSchema, req.params);
    res.json({ schedule: await services.schedules.get(ownerId, id) });
  });

  // V2: who changed what, newest first. Readable by whoever can read the schedule.
  router.get('/:id/history', async (req, res) => {
    const ownerId = ownerFor(req, 'schedule.view');
    const { id } = parseWith(scheduleIdParamsSchema, req.params);
    await services.schedules.get(ownerId, id);
    res.json({ items: await services.history.list(ownerId, 'SCHEDULE', id) });
  });

  // Edits the whole series.
  router.patch('/:id', async (req, res) => {
    const patch = parseWith(schedulePatchSchema, req.body);
    const { id } = parseWith(scheduleIdParamsSchema, req.params);
    ownerFor(req, 'schedule.edit');
    const changed = await services.schedules.patchChanges(getAccess(req).ownerId, id, patch);
    const ownerId = ownerFor(
      req,
      'schedule.edit',
      ...(changed.timing ? (['schedule.reschedule'] as const) : []),
    );
    if (changed.reminder) remindersAllowed(req, patch.reminderMinutes ?? 0);
    if (changed.assignee) collab.checkAssignee(req, patch.assigneeId);
    const before = await services.schedules.get(ownerId, id);
    const result = await services.schedules.update(ownerId, id, patch);
    await collab.notifyConflict(req, result.schedule, result.conflicts, {
      date: result.schedule.startDate,
      time: result.schedule.allDay ? null : result.schedule.startTime,
    });
    await history(
      req,
      id,
      changed.timing ? 'moved' : 'updated',
      result.schedule.title,
      services.history.scheduleChanges(before, result.schedule, ownerName(req)),
    );
    const reminderChanged = changed.reminder;
    const timing = changed.timing;
    await collab.after(req, {
      action: timing ? AUDIT_ACTIONS.scheduleMoved : AUDIT_ACTIONS.scheduleUpdated,
      entityType: 'schedule',
      entityId: id,
      topic: 'schedules',
      metadata: { fields: Object.keys(patch).filter((k) => k !== 'confirmConflicts') },
      notice: notice(
        req,
        result.schedule,
        timing ? 'moved' : 'edited',
        reminderChanged
          ? (patch.reminderMinutes ?? null) === null
            ? 'reminder removed'
            : 'reminder set'
          : null,
      ),
    });
    if (reminderChanged) {
      await services.audit.record({
        action: AUDIT_ACTIONS.reminderSet,
        userId: getAccess(req).actorId,
        req,
        entityType: 'schedule',
        entityId: id,
        metadata: { minutes: patch.reminderMinutes ?? null },
      });
    }
    res.json(result);
  });

  router.delete('/:id', async (req, res) => {
    const ownerId = ownerFor(req, 'schedule.delete');
    const { id } = parseWith(scheduleIdParamsSchema, req.params);
    const before = await services.schedules.get(ownerId, id);
    collab.requireConfirmation(req, `“${before.title}”`);
    await services.schedules.remove(ownerId, id);
    await history(req, id, 'deleted', before.title);
    await collab.after(req, {
      action: AUDIT_ACTIONS.scheduleDeleted,
      entityType: 'schedule',
      entityId: id,
      topic: 'schedules',
      metadata: { title: before.title },
      notice: { ...notice(req, before, 'deleted'), link: '/schedule' },
    });
    res.status(204).end();
  });

  // One occurrence: reschedule (drag and drop) or delete.
  router.put('/:id/occurrences/:originalStart', async (req, res) => {
    const ownerId = ownerFor(req, 'schedule.reschedule');
    const { id, originalStart } = parseWith(occurrenceParamsSchema, req.params);
    const input = parseWith(moveOccurrenceSchema, req.body);
    const result = await services.schedules.moveOccurrence(ownerId, id, originalStart, input);
    await collab.notifyConflict(req, result.schedule, result.conflicts, {
      date: input.startDate,
      time: input.startTime ?? null,
    });
    await history(req, id, 'moved', result.schedule.title, [
      {
        field: 'occurrence',
        label: 'One occurrence',
        from: services.history.instant(new Date(originalStart).toISOString()),
        to: whenText(input.startDate, input.startTime ?? null) || null,
      },
    ]);
    await collab.after(req, {
      action: AUDIT_ACTIONS.scheduleMoved,
      entityType: 'schedule',
      entityId: id,
      topic: 'schedules',
      metadata: { occurrence: new Date(originalStart).toISOString(), to: input.startDate },
      notice: {
        ...notice(req, result.schedule, 'moved'),
        body: `To ${whenText(input.startDate, input.startTime ?? null)}`,
        link: `/schedule?date=${input.startDate}`,
      },
    });
    res.json(result);
  });

  router.delete('/:id/occurrences/:originalStart', async (req, res) => {
    const ownerId = ownerFor(req, 'schedule.delete');
    const { id, originalStart } = parseWith(occurrenceParamsSchema, req.params);
    const before = await services.schedules.get(ownerId, id);
    collab.requireConfirmation(req, `this occurrence of “${before.title}”`);
    await services.schedules.cancelOccurrence(ownerId, id, originalStart);
    await history(req, id, 'deleted', before.title, [
      {
        field: 'occurrence',
        label: 'One occurrence',
        from: services.history.instant(new Date(originalStart).toISOString()),
        to: null,
      },
    ]);
    await collab.after(req, {
      action: AUDIT_ACTIONS.scheduleDeleted,
      entityType: 'schedule',
      entityId: id,
      topic: 'schedules',
      metadata: { title: before.title, occurrence: new Date(originalStart).toISOString() },
      notice: {
        ...notice(req, before, 'deleted one occurrence of'),
        body: new Intl.DateTimeFormat('en-PH', {
          timeZone: tz(),
          weekday: 'short',
          day: 'numeric',
          month: 'short',
          hour: 'numeric',
          minute: '2-digit',
        }).format(new Date(originalStart)),
      },
    });
    res.status(204).end();
  });

  // Progress of one occurrence: pending, completed, postponed or cancelled.
  router.put('/:id/occurrences/:originalStart/status', async (req, res) => {
    const ownerId = ownerFor(req, 'schedule.edit');
    const { id, originalStart } = parseWith(occurrenceParamsSchema, req.params);
    const { status } = parseWith(activityStatusSchema, req.body);
    const schedule = await services.schedules.setOccurrenceStatus(
      ownerId,
      id,
      originalStart,
      status,
    );
    await history(req, id, 'status', schedule.title, [
      {
        field: 'status',
        label: `Status, ${services.history.instant(new Date(originalStart).toISOString())}`,
        from: null,
        to: ACTIVITY_STATUS_LABELS[status],
      },
    ]);
    await collab.after(req, {
      action: AUDIT_ACTIONS.scheduleUpdated,
      entityType: 'schedule',
      entityId: id,
      topic: 'schedules',
      metadata: { status, occurrence: new Date(originalStart).toISOString() },
      notice: notice(req, schedule, `marked ${ACTIVITY_STATUS_LABELS[status].toLowerCase()}:`),
    });
    res.json({ schedule });
  });

  // Routine step check-offs for one day.
  router.put('/:id/steps/:stepId/completions/:date', async (req, res) => {
    const ownerId = ownerFor(req, 'schedule.edit');
    const { id, stepId, date } = parseWith(stepCompletionParamsSchema, req.params);
    const result = await services.schedules.setStepCompletion(ownerId, id, stepId, date, true);
    collab.live.publish(getAccess(req).workspaceId, {
      topic: 'schedules',
      actorId: getAccess(req).actorId,
    });
    res.json(result);
  });

  router.delete('/:id/steps/:stepId/completions/:date', async (req, res) => {
    const ownerId = ownerFor(req, 'schedule.edit');
    const { id, stepId, date } = parseWith(stepCompletionParamsSchema, req.params);
    const result = await services.schedules.setStepCompletion(ownerId, id, stepId, date, false);
    collab.live.publish(getAccess(req).workspaceId, {
      topic: 'schedules',
      actorId: getAccess(req).actorId,
    });
    res.json(result);
  });

  return router;
}
