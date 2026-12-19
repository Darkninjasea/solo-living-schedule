import { randomUUID } from 'node:crypto';
import {
  assistantSystemPrompt,
  createAssistantTools,
  quickAnswer,
  type AssistantActionDTO,
  type AssistantConversationDTO,
  type AssistantConversationDetail,
  type AssistantMessageDTO,
  type QuickQuestionId,
} from '@sls/shared';
import {
  eventToScheduleInput,
  parseAssistantAction,
  scheduleInputSchema,
  type AssistantChatInput,
  type ProposedEvent,
  type ProposedMeals,
  type ProposedMove,
  type ProposedShoppingItems,
  type TaskInput,
} from '@sls/validation';
import type { Request } from 'express';
import { AUDIT_ACTIONS } from '../../services/audit.service.ts';
import { AppError } from '../../utils/errors.ts';
import type { IntelligenceCore } from './intelligence.service.ts';

const HISTORY_MESSAGES = 20;

interface MessageRow {
  id: string;
  role: 'USER' | 'ASSISTANT';
  contentSealed: string;
  lookedAt: unknown;
  actionsSealed: string | null;
  createdAt: Date;
}

/**
 * The AI Personal Assistant. It reads records only through the shared, owner-scoped tools and
 * changes nothing itself: proposals are stored with the reply and run only when the owner
 * confirms each one, through the same services (and validation) as the rest of the app.
 */
export class AssistantService {
  constructor(private readonly core: IntelligenceCore) {}

  private get prisma() {
    return this.core.ctx.prisma;
  }

  private messageDTO(row: MessageRow): AssistantMessageDTO {
    return {
      id: row.id,
      role: row.role === 'USER' ? 'user' : 'assistant',
      content: this.core.sealer.open(row.contentSealed),
      lookedAt: Array.isArray(row.lookedAt) ? (row.lookedAt as string[]) : [],
      actions: row.actionsSealed ? this.core.openJson<AssistantActionDTO[]>(row.actionsSealed) : [],
      createdAt: row.createdAt.toISOString(),
    };
  }

  private conversationDTO(row: {
    id: string;
    titleSealed: string;
    createdAt: Date;
    updatedAt: Date;
  }): AssistantConversationDTO {
    return {
      id: row.id,
      title: this.core.sealer.open(row.titleSealed),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async conversations(userId: string): Promise<AssistantConversationDTO[]> {
    const rows = await this.prisma.aiConversation.findMany({
      where: { userId },
      orderBy: { updatedAt: 'desc' },
      take: 50,
    });
    return rows.map((r) => this.conversationDTO(r));
  }

  private async conversationRow(userId: string, id: string) {
    const row = await this.prisma.aiConversation.findFirst({ where: { id, userId } });
    if (!row) throw AppError.notFound('Conversation not found');
    return row;
  }

  async conversation(userId: string, id: string): Promise<AssistantConversationDetail> {
    const row = await this.conversationRow(userId, id);
    const messages = await this.prisma.aiMessage.findMany({
      where: { conversationId: id },
      orderBy: { createdAt: 'asc' },
    });
    return {
      conversation: this.conversationDTO(row),
      messages: messages.map((m) => this.messageDTO(m)),
    };
  }

  async remove(userId: string, id: string) {
    await this.conversationRow(userId, id);
    await this.prisma.aiConversation.delete({ where: { id } });
  }

  async chat(userId: string, input: AssistantChatInput, now = new Date()) {
    const { ai, healthAllowed } = await this.core.requireAi(userId);
    const conversation = input.conversationId
      ? await this.conversationRow(userId, input.conversationId)
      : await this.prisma.aiConversation.create({
          data: { userId, titleSealed: this.core.sealer.seal(input.message.slice(0, 80)) },
        });
    const previous = (
      await this.prisma.aiMessage.findMany({
        where: { conversationId: conversation.id },
        orderBy: { createdAt: 'desc' },
        take: HISTORY_MESSAGES,
      })
    )
      .reverse()
      .map((m) => this.messageDTO(m));

    const userRow = await this.prisma.aiMessage.create({
      data: {
        conversationId: conversation.id,
        role: 'USER',
        contentSealed: this.core.sealer.seal(input.message),
        lookedAt: [],
        createdAt: now,
      },
    });

    const actions: AssistantActionDTO[] = [];
    const src = await this.core.source(userId);
    const tools = createAssistantTools({
      src,
      now,
      includeHealth: healthAllowed,
      async propose(type, raw) {
        if (actions.length >= 10) throw new Error('Too many proposals in one answer');
        const { payload, summary } = parseAssistantAction(type, raw);
        const action: AssistantActionDTO = {
          id: randomUUID(),
          type,
          summary,
          payload,
          status: 'PROPOSED',
          result: null,
        };
        actions.push(action);
        return { id: action.id, summary };
      },
    });

    const history = [
      ...previous.filter((m) => m.content).map((m) => ({ role: m.role, content: m.content })),
      { role: 'user' as const, content: input.message },
    ];
    // The API needs the history to start with the owner and alternate roles.
    while (history.length && history[0]!.role !== 'user') history.shift();
    const turns: typeof history = [];
    for (const m of history) {
      const last = turns.at(-1);
      if (last && last.role === m.role) last.content = `${last.content}\n\n${m.content}`;
      else turns.push({ ...m });
    }

    const result = await this.core.callAi(() =>
      ai.chat({
        system: assistantSystemPrompt({
          now,
          timeZone: this.core.tz,
          includeHealth: healthAllowed,
        }),
        messages: turns,
        tools,
      }),
    );
    const text =
      result.text ||
      (actions.length
        ? 'Here is what I can set up for you. Nothing changes until you confirm.'
        : 'I could not put an answer together. Please try again.');

    const replyRow = await this.prisma.aiMessage.create({
      data: {
        conversationId: conversation.id,
        role: 'ASSISTANT',
        contentSealed: this.core.sealer.seal(text),
        lookedAt: result.used,
        actionsSealed: actions.length ? this.core.sealJson(actions) : null,
        createdAt: new Date(Math.max(Date.now(), now.getTime() + 1)),
      },
    });
    const updated = await this.prisma.aiConversation.update({
      where: { id: conversation.id },
      data: { updatedAt: new Date() },
    });
    return {
      conversation: this.conversationDTO(updated),
      messages: [this.messageDTO(userRow), this.messageDTO(replyRow)],
    };
  }

  private async actionContext(userId: string, messageId: string, actionId: string) {
    const message = await this.prisma.aiMessage.findFirst({
      where: { id: messageId, conversation: { userId } },
    });
    if (!message || !message.actionsSealed) throw AppError.notFound('Proposal not found');
    const actions = this.core.openJson<AssistantActionDTO[]>(message.actionsSealed);
    const action = actions.find((a) => a.id === actionId);
    if (!action) throw AppError.notFound('Proposal not found');
    return { message, actions, action };
  }

  private async saveActions(messageId: string, actions: AssistantActionDTO[]) {
    const row = await this.prisma.aiMessage.update({
      where: { id: messageId },
      data: { actionsSealed: this.core.sealJson(actions) },
    });
    return this.messageDTO(row);
  }

  async confirm(userId: string, messageId: string, actionId: string, req?: Request) {
    const { actions, action } = await this.actionContext(userId, messageId, actionId);
    if (action.status !== 'PROPOSED') throw AppError.conflict('This proposal was already handled.');
    const s = this.core.services;
    try {
      if (action.type === 'create_task') {
        const task = await s.tasks.create(userId, action.payload as unknown as TaskInput);
        action.result = `Added task “${task.title}”.`;
      } else if (action.type === 'create_event') {
        const input = scheduleInputSchema.parse(
          eventToScheduleInput(action.payload as unknown as ProposedEvent),
        );
        await s.schedules.create(userId, input);
        action.result = 'Added to your schedule.';
      } else if (action.type === 'move_event') {
        const m = action.payload as unknown as ProposedMove;
        const moved = await s.schedules.moveOccurrence(userId, m.scheduleId, m.originalStart, {
          startDate: m.date,
          startTime: m.startTime,
          endDate: m.date,
          endTime: m.endTime,
          confirmConflicts: m.confirmConflicts,
        });
        action.result = `Moved “${moved.schedule.title}”.`;
      } else if (action.type === 'plan_meals') {
        const p = action.payload as unknown as ProposedMeals;
        for (const meal of p.meals) {
          await s.mealPlans.create(userId, {
            date: p.date,
            meal: meal.meal,
            recipeId: meal.recipeId ?? null,
            title: meal.title ?? null,
            servings: meal.servings,
            notes: null,
          });
        }
        action.result = `Planned ${p.meals.length === 1 ? '1 meal' : `${p.meals.length} meals`}.`;
      } else {
        const p = action.payload as unknown as ProposedShoppingItems;
        if (p.listId) {
          for (const item of p.items) await s.groceries.addItem(userId, p.listId, item);
          const { list } = await s.groceries.detail(userId, p.listId);
          action.result = `Added to “${list.name}”.`;
        } else {
          const { list } = await s.groceries.createList(userId, {
            name: p.newListName ?? 'From the assistant',
            notes: null,
            items: p.items,
          });
          action.result = `Made the list “${list.name}”.`;
        }
      }
      action.status = 'CONFIRMED';
      await s.audit.record({
        action: AUDIT_ACTIONS.assistantActionConfirmed,
        userId,
        req,
        metadata: { type: action.type },
      });
    } catch (error) {
      if (error instanceof AppError && error.code === 'SCHEDULE_CONFLICT') {
        // Keep it open: confirming again saves it despite the overlap.
        action.payload = { ...action.payload, confirmConflicts: true };
        action.result = `${error.message.replace(' Save anyway or pick another time.', '')} Confirm again to add it anyway.`;
      } else if (error instanceof AppError && error.status < 500) {
        action.status = 'FAILED';
        action.result = error.message;
      } else {
        throw error;
      }
    }
    return this.saveActions(messageId, actions);
  }

  async dismiss(userId: string, messageId: string, actionId: string) {
    const { actions, action } = await this.actionContext(userId, messageId, actionId);
    if (action.status !== 'PROPOSED') throw AppError.conflict('This proposal was already handled.');
    action.status = 'DISMISSED';
    action.result = null;
    return this.saveActions(messageId, actions);
  }

  async quick(userId: string, id: QuickQuestionId, now = new Date()) {
    return quickAnswer(id, await this.core.source(userId), now);
  }
}
