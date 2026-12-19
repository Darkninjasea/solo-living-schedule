import { Router, type Request } from 'express';
import { NOTE_KIND_LABELS, type NoteDTO } from '@sls/shared';
import {
  idParamSchema,
  messageInputSchema,
  noteInputSchema,
  noteListQuerySchema,
  notePatchSchema,
  reactionSchema,
  threadQuerySchema,
} from '@sls/validation';
import { z } from 'zod';
import type { Services } from '../../services/index.ts';
import { AUDIT_ACTIONS } from '../../services/audit.service.ts';
import { AppError } from '../../utils/errors.ts';
import { parseWith } from '../../utils/http.ts';
import { can, getAccess } from './access.ts';
import type { ThreadRef } from './communication.service.ts';

const messageEditSchema = z
  .object({
    body: z
      .string()
      .trim()
      .min(1, 'Write a message')
      .max(2000, 'Keep a message under 2,000 characters'),
  })
  .strict();

/** What a person may see, for linking discussions to schedules and tasks. */
export function visibility(req: Request) {
  const owner = getAccess(req).role === 'OWNER';
  return {
    schedules: owner || can(req, 'schedule.view'),
    tasks:
      owner ||
      can(req, 'tasks.assign') ||
      can(req, 'tasks.progress') ||
      can(req, 'productivity.view'),
  };
}

const threadLink = (t: ThreadRef) =>
  `/notes?thread=${t.threadType}${t.threadId ? `:${t.threadId}` : ''}`;

/** Mounted at /notes behind requireAuth. */
export function createNotesRouter(services: Services): Router {
  const router = Router();
  const { communication, collab } = services;

  const mayPost = (req: Request, kind: NoteDTO['kind']) => {
    const access = getAccess(req);
    if (access.role === 'OWNER') return;
    const needed = kind === 'SUGGESTION' ? 'routines.suggest' : 'notes.add';
    if (!can(req, needed)) {
      throw AppError.forbidden(
        `${access.ownerName} hasn't given your account permission to do this.`,
      );
    }
  };

  router.get('/', async (req, res) => {
    const query = parseWith(noteListQuerySchema, req.query);
    res.json(await communication.listNotes(getAccess(req), query));
  });

  router.post('/', async (req, res) => {
    const input = parseWith(noteInputSchema, req.body);
    mayPost(req, input.kind);
    const access = getAccess(req);
    if (input.scheduleId && !visibility(req).schedules) {
      throw AppError.forbidden("You don't have permission to link schedules.");
    }
    if (input.taskId && !visibility(req).tasks) {
      throw AppError.forbidden("You don't have permission to link tasks.");
    }
    const note = await communication.createNote(access, input);
    const quiet = note.kind === 'JOURNAL' && !note.important;
    await collab.after(req, {
      action: AUDIT_ACTIONS.noteCreated,
      entityType: 'note',
      entityId: note.id,
      topic: 'notes',
      metadata: { title: note.title ?? NOTE_KIND_LABELS[note.kind], kind: note.kind },
      notice: quiet
        ? null
        : {
            type: 'NOTE_POSTED',
            title: `${access.actorName} ${
              note.important ? 'posted an important' : 'posted a'
            } ${NOTE_KIND_LABELS[note.kind].toLowerCase()}${note.title ? `: “${note.title}”` : ''}`,
            body: note.body.length > 160 ? `${note.body.slice(0, 159)}…` : note.body,
            link: `/notes?note=${note.id}`,
            sourceType: 'note',
            sourceId: note.id,
          },
    });
    res.status(201).json({ note });
  });

  router.patch('/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    const patch = parseWith(notePatchSchema, req.body);
    const access = getAccess(req);
    if (access.role !== 'OWNER' && !can(req, 'notes.add') && !can(req, 'routines.suggest')) {
      throw AppError.forbidden(
        `${access.ownerName} hasn't given your account permission to do this.`,
      );
    }
    const { note, before } = await communication.updateNote(access, id, patch);
    const resolved = patch.status !== undefined && patch.status !== before.status;
    // The author hears back when the other person answers their note.
    const answered = resolved && note.status !== 'OPEN' && before.authorId !== access.actorId;
    const verb =
      note.status === 'ACCEPTED'
        ? 'accepted'
        : note.status === 'DECLINED'
          ? 'declined'
          : 'marked done';
    await collab.after(req, {
      action: AUDIT_ACTIONS.noteUpdated,
      entityType: 'note',
      entityId: note.id,
      topic: 'notes',
      metadata: {
        title: note.title ?? NOTE_KIND_LABELS[note.kind],
        ...(resolved ? { status: note.status } : {}),
      },
      notice: answered
        ? {
            type: 'NOTE_POSTED',
            title: `${access.actorName} ${verb} your ${NOTE_KIND_LABELS[note.kind].toLowerCase()}${
              note.title ? `: “${note.title}”` : ''
            }`,
            link: `/notes?note=${note.id}`,
            sourceType: 'note',
            sourceId: note.id,
          }
        : null,
    });
    res.json({ note });
  });

  router.delete('/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    const row = await communication.deleteNote(getAccess(req), id);
    await collab.after(req, {
      action: AUDIT_ACTIONS.noteDeleted,
      entityType: 'note',
      entityId: id,
      topic: 'notes',
      metadata: { title: row.title ?? NOTE_KIND_LABELS[row.kind] },
    });
    res.status(204).end();
  });

  return router;
}

/** Mounted at /messages behind requireAuth. Discussions by schedule, task, note, or general. */
export function createMessagesRouter(services: Services): Router {
  const router = Router();
  const { communication, collab } = services;

  const mayPost = (req: Request) => {
    const access = getAccess(req);
    if (access.role !== 'OWNER' && !can(req, 'notes.add')) {
      throw AppError.forbidden(
        `${access.ownerName} hasn't given your account permission to do this.`,
      );
    }
  };

  router.get('/threads', async (req, res) => {
    res.json({ threads: await communication.threads(getAccess(req), visibility(req)) });
  });

  router.get('/', async (req, res) => {
    const q = parseWith(threadQuerySchema, req.query);
    const thread = { threadType: q.threadType, threadId: q.threadId ?? null };
    const access = getAccess(req);
    const title = await communication.threadTitle(access, thread, visibility(req));
    res.json({ title, ...thread, messages: await communication.listMessages(access, thread) });
  });

  router.post('/', async (req, res) => {
    mayPost(req);
    const input = parseWith(messageInputSchema, req.body);
    const access = getAccess(req);
    const thread = await communication.threadInfo(access, input, visibility(req));
    const title = thread.title;
    const message = await communication.sendMessage(access, input);
    await collab.after(req, {
      action: AUDIT_ACTIONS.messageSent,
      entityType: 'message',
      entityId: message.id,
      topic: 'messages',
      metadata: { thread: input.threadType, title },
      notice: {
        type: 'MESSAGE_RECEIVED',
        title:
          input.threadType === 'GENERAL'
            ? `${access.actorName} sent you a message`
            : `${access.actorName} replied about “${title}”`,
        body: message.body.length > 160 ? `${message.body.slice(0, 159)}…` : message.body,
        link: threadLink(input),
        sourceType: 'message',
        sourceId: message.id,
        // V2: a comment on a private schedule or task stays between you and yourself.
        visibility: thread.visibility,
      },
    });
    res.status(201).json({ message });
  });

  router.patch('/:id', async (req, res) => {
    mayPost(req);
    const { id } = parseWith(idParamSchema, req.params);
    const { body } = parseWith(messageEditSchema, req.body);
    const message = await communication.editMessage(getAccess(req), id, body);
    collab.live.publish(getAccess(req).workspaceId, {
      topic: 'messages',
      actorId: getAccess(req).actorId,
    });
    res.json({ message });
  });

  router.delete('/:id', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    await communication.deleteMessage(getAccess(req), id);
    collab.live.publish(getAccess(req).workspaceId, {
      topic: 'messages',
      actorId: getAccess(req).actorId,
    });
    res.status(204).end();
  });

  router.post('/:id/reactions', async (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    const { emoji } = parseWith(reactionSchema, req.body);
    const access = getAccess(req);
    const row = await communication.getMessage(access, id);
    // Reactions follow the same visibility as the thread they are in.
    await communication.threadTitle(access, row, visibility(req));
    const message = await communication.toggleReaction(access, id, emoji);
    collab.live.publish(access.workspaceId, { topic: 'messages', actorId: access.actorId });
    res.json({ message });
  });

  return router;
}
