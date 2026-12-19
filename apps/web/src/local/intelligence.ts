/**
 * Phase 6 in the Claude edition: reports, the automation engine, the assistant, the cooking
 * guide and photo estimates, running in the page with the same shared rules as the server.
 * Claude, through `sample`, is the AI; nothing here needs it except the AI features, which say
 * so honestly when Claude is unavailable or the owner has not turned AI on.
 */
import {
  AUTOMATIONS,
  AUTOMATION_LOG_DAYS,
  addDays,
  assistantSystemPrompt,
  automationDefinition,
  automationForNotification,
  buildRecommendations,
  buildReport,
  buildReportSummaryPrompt,
  cookingIdeasPrompt,
  createAssistantTools,
  dueAutomationRuns,
  foodPhotoPrompt,
  keepSupportedSentences,
  matchRecipesToStock,
  nextAutomationRun,
  quickAnswer,
  reportNumbers,
  resolveAutomationRules,
  runAutomation,
  stockForCooking,
  toLocalDate,
  todayLocal,
  type AiStatusDTO,
  type AssistantActionDTO,
  type AssistantConversationDTO,
  type AssistantConversationDetail,
  type AssistantMessageDTO,
  type AssistantTool,
  type AutomationKind,
  type AutomationLogDTO,
  type AutomationRunState,
  type AutomationsResponse,
  type IntelligenceSource,
  type MealSlot,
  type NotificationType,
  type QuickQuestionId,
  type RecommendationDTO,
  type ReportDTO,
  type ReportKind,
  type TransactionDTO,
} from '@sls/shared';
import {
  eventToScheduleInput,
  parseAiRecipeIdeas,
  parseAssistantAction,
  parseFoodPhotoResult,
  reportSummaryAiSchema,
  scheduleInputSchema,
  type AssistantChatInput,
  type AutomationRulePatchInput,
  type CookingIdeasRequestInput,
  type FoodPhotoItem,
  type PhotoConfirmInput,
  type ProposedEvent,
  type ProposedShoppingItems,
  type TaskInput,
} from '@sls/validation';
import { ApiError } from '../services/api-error';
import type { Json } from './records';
import type { LocalRuntime } from './runtime';
import { ON_DEVICE } from './edition';

const TZ = 'Asia/Manila';

/** The AI as Phase 6 uses it; in the Claude edition this is Claude through `sample`. */
export interface LocalAi {
  readonly images: boolean;
  json(prompt: { system: string; user: string; images?: Blob[] }): Promise<unknown>;
  chat(opts: {
    system: string;
    messages: Array<{ role: 'user' | 'assistant'; content: string }>;
    tools: AssistantTool[];
  }): Promise<{ text: string; used: string[] }>;
}

type Base = Omit<LocalRuntime, 'intelligence'>;

export interface ReportSummaryDTO {
  summary: string;
  highlights: string[];
  dropped: number;
  generatedAt: string;
  includesSleep: boolean;
}

export interface FoodPhotoAnalysisDTO {
  id: string;
  meal: MealSlot;
  status: 'PENDING' | 'CONFIRMED' | 'DISCARDED';
  items: FoodPhotoItem[];
  notes: string;
  createdAt: string;
}

const uuid = () => crypto.randomUUID();

/** The owner's records as the shared report, automation and assistant code reads them. */
export function localSource(rt: Base): IntelligenceSource {
  const weekStartsOn = rt.settings.get().settings.weekStartsOn === 0 ? 0 : 1;
  return {
    timeZone: TZ,
    weekStartsOn,
    async transactions(from, to) {
      const items: TransactionDTO[] = [];
      for (let page = 1; ; page++) {
        const r = rt.finance.transactions.list({ from, to, page, pageSize: 100 });
        items.push(...r.items);
        if (page >= r.totalPages) break;
      }
      return items;
    },
    budget: async (month) => rt.finance.budgets.get(month),
    bills: async () => rt.finance.bills.list('active'),
    async billPayments(from, to) {
      return rt.finance.bills
        .list('all')
        .flatMap((b) => rt.finance.bills.detail(b.id).payments)
        .filter((p) => p.paidOn >= from && p.paidOn <= to)
        .map((p) => ({
          billName: p.billName,
          dueDate: p.dueDate,
          paidOn: p.paidOn,
          amount: p.amount,
        }));
    },
    savingsGoals: async () => rt.finance.savings.list(false).goals,
    async savingsEntries(from, to) {
      return rt.finance.savings
        .list(false)
        .goals.flatMap((g) => rt.finance.savings.detail(g.id).entries)
        .filter((e) => e.date >= from && e.date <= to)
        .map((e) => ({ type: e.type, amount: e.amount, date: e.date }));
    },
    sleepLogs: async (from, to) => rt.sleep.list({ from, to }),
    sleepGoal: async () => rt.sleep.goal(),
    async nutritionDays(from, to) {
      const out = [];
      for (let d = from; d <= to; d = addDays(d, 1)) {
        const day = rt.nutrition.day(d);
        if (day.entries.length)
          out.push({ date: d, totals: day.totals, entries: day.entries.length });
      }
      return out;
    },
    nutritionTargets: async () => rt.nutrition.getTargets(),
    async mealPlans(from, to) {
      const items = [];
      for (let start = from; start <= to; start = addDays(start, 28)) {
        const end = addDays(start, 27) < to ? addDays(start, 27) : to;
        items.push(...rt.mealPlans.range({ from: start, to: end }).items);
      }
      return items;
    },
    async tasks() {
      const items = [];
      for (let page = 1; page <= 20; page++) {
        const r = rt.tasks.list({ status: 'all', page, pageSize: 200 });
        items.push(...r.items);
        if (page >= r.totalPages) break;
      }
      return items;
    },
    occurrences: async (from, to) => rt.schedules.listOccurrences(from, addDays(to, 1)).occurrences,
    habits: async () => rt.habits.habits(),
    habitDays: async (id, from, to) => rt.habits.days(id, from, to),
    inventory: async () => rt.groceries.inventory({}).items,
    shoppingLists: async () => rt.groceries.lists(),
    recipes: async () => rt.recipes.list({ favorite: undefined }),
  };
}

const serviceUnavailable = (message: string) => new ApiError(503, 'SERVICE_UNAVAILABLE', message);

export class LocalIntelligence {
  constructor(
    private readonly rt: Base,
    private readonly getAi: () => Promise<LocalAi | null>,
  ) {}

  private get store() {
    return this.rt.store;
  }

  source() {
    return localSource(this.rt);
  }

  // ── AI status and consent ────────────────────────────────────────────────

  private aiState() {
    return this.store.rows.aistate.get('ai') ?? { id: 'ai', enabled: false, decidedAt: null };
  }

  async status(): Promise<AiStatusDTO> {
    // Claude may take a while to say whether it can answer here; don't hold the page for it.
    const ai = await Promise.race([
      this.getAi(),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000)),
    ]);
    const state = this.aiState();
    return {
      available: ai !== null,
      provider: ai ? 'claude' : null,
      enabled: state.enabled,
      decidedAt: state.decidedAt,
      healthAllowed: this.rt.health.consent().granted,
      images: ai?.images ?? false,
    };
  }

  async setEnabled(enabled: boolean, now = new Date()) {
    await this.store.put('aistate', { id: 'ai', enabled, decidedAt: now.toISOString() });
    return this.status();
  }

  private async requireAi(): Promise<{ ai: LocalAi; healthAllowed: boolean }> {
    if (!this.aiState().enabled) {
      throw new ApiError(403, 'FORBIDDEN', 'Turn on AI features in Settings first.');
    }
    const ai = await this.getAi();
    if (!ai) {
      throw serviceUnavailable(
        ON_DEVICE
          ? 'AI help runs only in the Claude version of this app. Everything else works here.'
          : 'Claude is not available to this app right now. Everything else works without it.',
      );
    }
    return { ai, healthAllowed: this.rt.health.consent().granted };
  }

  private async callAi<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      if (error instanceof ApiError) throw error;
      const code = (error as { code?: string } | null)?.code;
      if (code === 'rate_limited') {
        throw new ApiError(429, 'RATE_LIMITED', 'Claude is busy right now. Try again in a minute.');
      }
      if (code === 'not_granted' || code === 'sampling_disabled') {
        throw serviceUnavailable(
          'Claude was not allowed to answer here. Everything else still works.',
        );
      }
      throw serviceUnavailable('Claude did not answer. Try again later.');
    }
  }

  // ── Reports ──────────────────────────────────────────────────────────────

  async report(kind: ReportKind, date: string | undefined, now = new Date()) {
    const today = todayLocal(now, TZ);
    return buildReport(this.source(), kind, date && date <= today ? date : today, now);
  }

  recommendations(now = new Date()): Promise<RecommendationDTO[]> {
    return buildRecommendations(this.source(), now);
  }

  async saveWeekly(report: ReportDTO, now = new Date()) {
    const existing = this.store.rows.weeklyreports.get(report.from);
    await this.store.put('weeklyreports', {
      id: report.from,
      report: report as unknown as Json,
      summary: existing?.summary ?? null,
      savedAt: now.toISOString(),
    });
  }

  history() {
    return [...this.store.rows.weeklyreports.values()]
      .sort((a, b) => b.id.localeCompare(a.id))
      .slice(0, 26)
      .map((r) => ({
        weekStart: r.id,
        label: (r.report as unknown as ReportDTO).label,
        savedAt: r.savedAt,
        report: r.report as unknown as ReportDTO,
        summary: (r.summary as unknown as ReportSummaryDTO | null) ?? null,
      }));
  }

  async summarize(kind: ReportKind, date: string, now = new Date()) {
    const { ai, healthAllowed } = await this.requireAi();
    const report = await this.report(kind, date, now);
    const raw = await this.callAi(() => ai.json(buildReportSummaryPrompt(report, healthAllowed)));
    const parsed = reportSummaryAiSchema.safeParse(raw);
    if (!parsed.success) throw serviceUnavailable('The answer could not be read. Try again.');
    const allowed = reportNumbers(
      healthAllowed ? report : { ...report, sleep: {} as ReportDTO['sleep'] },
    );
    const summary = keepSupportedSentences(parsed.data.summary, allowed);
    const highlights = parsed.data.highlights
      .map((h) => keepSupportedSentences(h, allowed))
      .filter((h) => h.dropped === 0 && h.text)
      .map((h) => h.text)
      .slice(0, 4);
    const dto: ReportSummaryDTO = {
      summary: summary.text,
      highlights,
      dropped: summary.dropped + (parsed.data.highlights.length - highlights.length),
      generatedAt: now.toISOString(),
      includesSleep: healthAllowed,
    };
    if (kind === 'weekly' && report.complete) {
      await this.store.put('weeklyreports', {
        id: report.from,
        report: report as unknown as Json,
        summary: dto as unknown as Json,
        savedAt: now.toISOString(),
      });
    }
    return { report, summary: dto };
  }

  // ── Automations ──────────────────────────────────────────────────────────

  rules() {
    return resolveAutomationRules(
      [...this.store.rows.automationrules.values()].map((r) => ({ ...r, kind: r.id })),
    );
  }

  private logs() {
    return [...this.store.rows.automationlogs.values()];
  }

  private logDTO(row: ReturnType<LocalIntelligence['logs']>[number]): AutomationLogDTO {
    return {
      id: row.id,
      kind: row.kind as AutomationKind,
      label: AUTOMATIONS.find((a) => a.kind === row.kind)?.label ?? row.kind,
      runKey: row.runKey,
      status: row.status,
      attempts: row.attempts,
      manual: row.manual,
      late: row.late,
      scheduledFor: row.scheduledFor,
      finishedAt: row.finishedAt,
      message: row.message,
      error: row.error,
    };
  }

  automations(now = new Date()): AutomationsResponse {
    const recent = this.logs()
      .sort((a, b) => b.finishedAt.localeCompare(a.finishedAt))
      .slice(0, 40)
      .map((r) => this.logDTO(r));
    return {
      rules: this.rules().map((rule) => {
        const def = automationDefinition(rule.kind);
        return {
          ...rule,
          label: def.label,
          description: def.description,
          trigger: def.trigger,
          nextRunAt: nextAutomationRun(rule, now, TZ)?.toISOString() ?? null,
          lastRun: recent.find((l) => l.kind === rule.kind) ?? null,
        };
      }),
      recent,
    };
  }

  async updateRule(kind: AutomationKind, patch: AutomationRulePatchInput, now = new Date()) {
    const def = automationDefinition(kind);
    if (def.trigger !== 'time' && (patch.time !== undefined || patch.weekdays !== undefined)) {
      throw new ApiError(
        400,
        'VALIDATION_ERROR',
        'This rule has no schedule; it can only be switched on or off.',
        [{ path: 'time', message: 'This rule has no schedule' }],
      );
    }
    const current = this.rules().find((r) => r.kind === kind)!;
    const next = { ...current, ...patch };
    await this.store.put('automationrules', {
      id: kind,
      enabled: next.enabled,
      time: next.time,
      weekdays: next.weekdays,
    });
    return this.automations(now);
  }

  /** Whether each notification type is allowed by the owner's reminder rules. */
  gate(): (type: NotificationType) => boolean {
    const off = new Set(
      this.rules()
        .filter((r) => !r.enabled)
        .map((r) => r.kind),
    );
    return (type) => {
      const kind = automationForNotification(type);
      return kind === null || !off.has(kind);
    };
  }

  private async execute(
    kind: AutomationKind,
    run: { runKey: string; scheduledFor: Date | null; late: boolean; manual: boolean },
    attempts: number,
    now: Date,
  ): Promise<AutomationLogDTO> {
    const realStart = Date.now();
    let status: AutomationLogDTO['status'];
    let message: string | null = null;
    let error: string | null = null;
    try {
      const outcome = await runAutomation(kind, this.source(), now);
      status = outcome.status;
      message = outcome.message.slice(0, 1000);
      if (outcome.report) await this.saveWeekly(outcome.report, now);
      if (outcome.notification) {
        await this.rt.notifications.createMany(
          [
            {
              type: 'AUTOMATION',
              title: outcome.notification.title,
              body: outcome.notification.body,
              link: outcome.notification.link,
              dedupeKey: `automation:${run.runKey}`,
              scheduledFor: run.scheduledFor ?? now,
            },
          ],
          now,
        );
      }
    } catch (err) {
      status = 'FAILED';
      error = (err instanceof Error ? err.message : 'Unknown error').slice(0, 1000);
    }
    const existing = this.logs().find((l) => l.runKey === run.runKey);
    const row = {
      id: existing?.id ?? uuid(),
      date: toLocalDate(now, TZ),
      kind,
      runKey: run.runKey,
      status,
      attempts,
      manual: run.manual,
      late: run.late,
      scheduledFor: run.scheduledFor?.toISOString() ?? null,
      startedAt: now.toISOString(),
      finishedAt: new Date(now.getTime() + (Date.now() - realStart)).toISOString(),
      message,
      error,
    };
    if (existing && existing.date !== row.date)
      await this.store.remove('automationlogs', existing.id);
    await this.store.put('automationlogs', row);
    return this.logDTO(row);
  }

  runNow(kind: AutomationKind, now = new Date()) {
    return this.execute(
      kind,
      { runKey: `${kind}:manual:${now.getTime()}`, scheduledFor: null, late: false, manual: true },
      1,
      now,
    );
  }

  /** When the engine first ran here: runs scheduled before then are not caught up. */
  private async engineSince(now: Date): Promise<Date> {
    const row = this.store.rows.aistate.get('engine');
    if (row?.decidedAt) return new Date(row.decidedAt);
    await this.store.put('aistate', { id: 'engine', enabled: true, decidedAt: now.toISOString() });
    return now;
  }

  /** One engine tick, while the page is open: runs what is due and prunes old history. */
  async runDue(now = new Date()) {
    const since = await this.engineSince(now);
    const rules = this.rules();
    const byKey = new Map(this.logs().map((l) => [l.runKey, l]));
    const state = new Map<string, AutomationRunState>(
      [...byKey].map(([k, l]) => [
        k,
        { status: l.status, attempts: l.attempts, finishedAt: new Date(l.finishedAt) },
      ]),
    );
    let ran = 0;
    for (const run of dueAutomationRuns(rules, state, now, TZ, since)) {
      await this.execute(
        run.kind,
        { runKey: run.runKey, scheduledFor: run.scheduledFor, late: run.late, manual: false },
        (state.get(run.runKey)?.attempts ?? 0) + 1,
        now,
      );
      ran++;
    }
    const cutoff = new Date(now.getTime() - AUTOMATION_LOG_DAYS * 86_400_000).toISOString();
    const old = this.logs()
      .filter((l) => l.finishedAt < cutoff)
      .map((l) => l.id);
    if (old.length) await this.store.removeManyMonthly('automationlogs', old);
    return ran;
  }

  // ── Assistant ────────────────────────────────────────────────────────────

  conversations(): AssistantConversationDTO[] {
    return [...this.store.rows.aiconversations.values()]
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map(({ id, title, createdAt, updatedAt }) => ({ id, title, createdAt, updatedAt }));
  }

  private conversationRow(id: string) {
    const row = this.store.rows.aiconversations.get(id);
    if (!row) throw new ApiError(404, 'NOT_FOUND', 'Conversation not found');
    return row;
  }

  conversation(id: string): AssistantConversationDetail {
    const { title, createdAt, updatedAt, messages } = this.conversationRow(id);
    return {
      conversation: { id, title, createdAt, updatedAt },
      messages: messages as unknown as AssistantMessageDTO[],
    };
  }

  async removeConversation(id: string) {
    this.conversationRow(id);
    await this.store.remove('aiconversations', id);
  }

  async chat(input: AssistantChatInput, now = new Date()) {
    const { ai, healthAllowed } = await this.requireAi();
    const existing = input.conversationId ? this.conversationRow(input.conversationId) : null;
    const previous = (existing?.messages ?? []) as unknown as AssistantMessageDTO[];
    const actions: AssistantActionDTO[] = [];
    const tools = createAssistantTools({
      src: this.source(),
      now,
      includeHealth: healthAllowed,
      async propose(type, raw) {
        if (actions.length >= 10) throw new Error('Too many proposals in one answer');
        const { payload, summary } = parseAssistantAction(type, raw);
        const action: AssistantActionDTO = {
          id: uuid(),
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
    const turns: Array<{ role: 'user' | 'assistant'; content: string }> = [];
    for (const m of [...previous.slice(-20), { role: 'user' as const, content: input.message }]) {
      if (!m.content) continue;
      const last = turns.at(-1);
      if (last && last.role === m.role) last.content = `${last.content}\n\n${m.content}`;
      else if (turns.length || m.role === 'user') turns.push({ role: m.role, content: m.content });
    }
    const result = await this.callAi(() =>
      ai.chat({
        system: assistantSystemPrompt({ now, timeZone: TZ, includeHealth: healthAllowed }),
        messages: turns,
        tools,
      }),
    );
    const userMsg: AssistantMessageDTO = {
      id: uuid(),
      role: 'user',
      content: input.message,
      lookedAt: [],
      actions: [],
      createdAt: now.toISOString(),
    };
    const reply: AssistantMessageDTO = {
      id: uuid(),
      role: 'assistant',
      content:
        result.text ||
        (actions.length
          ? 'Here is what I can set up for you. Nothing changes until you confirm.'
          : 'I could not put an answer together. Please try again.'),
      lookedAt: result.used,
      actions,
      createdAt: new Date(now.getTime() + 1).toISOString(),
    };
    const id = existing?.id ?? uuid();
    const row = {
      id,
      title: existing?.title ?? input.message.slice(0, 80),
      createdAt: existing?.createdAt ?? now.toISOString(),
      updatedAt: new Date().toISOString(),
      messages: [...previous, userMsg, reply].slice(-200) as unknown as Json[],
    };
    await this.store.put('aiconversations', row);
    return {
      conversation: { id, title: row.title, createdAt: row.createdAt, updatedAt: row.updatedAt },
      messages: [userMsg, reply],
    };
  }

  private findAction(messageId: string, actionId: string) {
    for (const row of this.store.rows.aiconversations.values()) {
      const messages = row.messages as unknown as AssistantMessageDTO[];
      const message = messages.find((m) => m.id === messageId);
      const action = message?.actions.find((a) => a.id === actionId);
      if (message && action) return { row, messages, message, action };
    }
    throw new ApiError(404, 'NOT_FOUND', 'Proposal not found');
  }

  private async saveMessage(ctx: ReturnType<LocalIntelligence['findAction']>) {
    await this.store.put('aiconversations', {
      ...ctx.row,
      messages: ctx.messages as unknown as Json[],
    });
    return ctx.message;
  }

  async confirm(messageId: string, actionId: string) {
    const ctx = this.findAction(messageId, actionId);
    const { action } = ctx;
    if (action.status !== 'PROPOSED')
      throw new ApiError(409, 'CONFLICT', 'This proposal was already handled.');
    try {
      if (action.type === 'create_task') {
        const task = await this.rt.tasks.create(action.payload as unknown as TaskInput);
        action.result = `Added task “${task.title}”.`;
      } else if (action.type === 'create_event') {
        const input = scheduleInputSchema.parse(
          eventToScheduleInput(action.payload as unknown as ProposedEvent),
        );
        await this.rt.schedules.create(input);
        action.result = 'Added to your schedule.';
      } else if (action.type === 'move_event' || action.type === 'plan_meals') {
        // The Claude edition's assistant never offers these (its source has no optimiser).
        throw new ApiError(
          400,
          'VALIDATION_ERROR',
          ON_DEVICE
            ? "This isn't part of this version of the app."
            : "This isn't part of the Claude version of the app.",
        );
      } else {
        const p = action.payload as unknown as ProposedShoppingItems;
        if (p.listId) {
          for (const item of p.items) await this.rt.groceries.addItem(p.listId, item);
          action.result = `Added to “${this.rt.groceries.detail(p.listId).list.name}”.`;
        } else {
          const { list } = await this.rt.groceries.createList({
            name: p.newListName ?? 'From the assistant',
            notes: null,
            items: p.items,
          });
          action.result = `Made the list “${list.name}”.`;
        }
      }
      action.status = 'CONFIRMED';
    } catch (error) {
      if (error instanceof ApiError && error.code === 'SCHEDULE_CONFLICT') {
        action.payload = { ...action.payload, confirmConflicts: true };
        action.result = `${error.message.replace(' Save anyway or pick another time.', '')} Confirm again to add it anyway.`;
      } else if (error instanceof ApiError && error.status < 500) {
        action.status = 'FAILED';
        action.result = error.message;
      } else throw error;
    }
    return this.saveMessage(ctx);
  }

  async dismiss(messageId: string, actionId: string) {
    const ctx = this.findAction(messageId, actionId);
    if (ctx.action.status !== 'PROPOSED')
      throw new ApiError(409, 'CONFLICT', 'This proposal was already handled.');
    ctx.action.status = 'DISMISSED';
    return this.saveMessage(ctx);
  }

  quick(id: QuickQuestionId, now = new Date()) {
    return quickAnswer(id, this.source(), now);
  }

  // ── Cooking guide and photo estimates ────────────────────────────────────

  matches() {
    return matchRecipesToStock(
      this.rt.recipes.list({ favorite: undefined }),
      this.rt.groceries.inventory({}).items,
    );
  }

  async ideas(req: CookingIdeasRequestInput, now = new Date()) {
    const { ai } = await this.requireAi();
    const stock = req.useStock ? stockForCooking(this.rt.groceries.inventory({}).items) : [];
    const raw = await this.callAi(() => ai.json(cookingIdeasPrompt(req, stock)));
    const { ideas, note } = parseAiRecipeIdeas(raw);
    return { ideas, note, generatedAt: now.toISOString() };
  }

  async analyzePhoto(
    input: { meal: MealSlot; image: string; mediaType: string },
    now = new Date(),
  ): Promise<FoodPhotoAnalysisDTO> {
    const { ai } = await this.requireAi();
    if (!ai.images) throw serviceUnavailable('Claude cannot read photos in this view.');
    const bytes = Uint8Array.from(atob(input.image), (c) => c.charCodeAt(0));
    const blob = new Blob([bytes], { type: input.mediaType });
    const raw = await this.callAi(() =>
      ai.json({
        system: 'You estimate food portions and nutrition from photos, carefully and honestly.',
        user: foodPhotoPrompt(input.meal),
        images: [blob],
      }),
    );
    const result = parseFoodPhotoResult(raw);
    const row = {
      id: uuid(),
      meal: input.meal,
      status: 'PENDING' as const,
      items: result.items as unknown as Json[],
      notes: result.notes,
      createdAt: now.toISOString(),
      decidedAt: null,
      foodLogIds: [],
    };
    await this.store.put('photoanalyses', row);
    return { id: row.id, meal: input.meal, status: 'PENDING', ...result, createdAt: row.createdAt };
  }

  private pending(id: string) {
    const row = this.store.rows.photoanalyses.get(id);
    if (!row) throw new ApiError(404, 'NOT_FOUND', 'Photo estimate not found');
    if (row.status !== 'PENDING')
      throw new ApiError(409, 'CONFLICT', 'This estimate was already handled.');
    return row;
  }

  async confirmPhoto(id: string, input: PhotoConfirmInput, now = new Date()) {
    const row = this.pending(id);
    const ids: string[] = [];
    for (const item of input.items) {
      const log = await this.rt.nutrition.addLog({
        kind: 'MANUAL',
        date: input.date,
        meal: input.meal,
        name: item.name,
        servings: '1',
        nutrition: item.nutrition,
        nutritionSource: 'ESTIMATE',
      });
      ids.push(log.id);
    }
    await this.store.put('photoanalyses', {
      ...row,
      status: 'CONFIRMED',
      decidedAt: now.toISOString(),
      foodLogIds: ids,
    });
    return { logged: ids.length };
  }

  async discardPhoto(id: string, now = new Date()) {
    const row = this.pending(id);
    await this.store.put('photoanalyses', {
      ...row,
      status: 'DISCARDED',
      decidedAt: now.toISOString(),
    });
  }
}
