import {
  AUTOMATIONS,
  AUTOMATION_LOG_DAYS,
  automationDefinition,
  automationForNotification,
  buildRecommendations,
  buildReport,
  buildReportSummaryPrompt,
  dueAutomationRuns,
  keepSupportedSentences,
  nextAutomationRun,
  reportNumbers,
  resolveAutomationRules,
  runAutomation,
  todayLocal,
  type AiStatusDTO,
  type AutomationKind,
  type AutomationLogDTO,
  type AutomationRunState,
  type AutomationsResponse,
  type IntelligenceSource,
  type NotificationType,
  type RecommendationDTO,
  type ReportDTO,
  type ReportKind,
} from '@sls/shared';
import { reportSummaryAiSchema, type AutomationRulePatchInput } from '@sls/validation';
import type { Request } from 'express';
import type { AppContext } from '../../context.ts';
import { Sealer } from '../../lib/sealed.ts';
import { AUDIT_ACTIONS } from '../../services/audit.service.ts';
import type { Services } from '../../services/index.ts';
import { AppError } from '../../utils/errors.ts';
import type { NewNotification } from '../notifications/notifications.service.ts';
import { AiProviderError, type AiProvider } from './ai-provider.ts';
import { serverSource } from './source.ts';

export type BaseServices = Omit<Services, 'intelligence'>;

export interface ReportSummaryDTO {
  summary: string;
  highlights: string[];
  /** Sentences removed because they quoted figures not in the report. */
  dropped: number;
  generatedAt: string;
  includesSleep: boolean;
}

export interface SavedWeeklyReportDTO {
  weekStart: string;
  label: string;
  savedAt: string;
  report: ReportDTO;
  summary: ReportSummaryDTO | null;
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const day = (d: string) => new Date(`${d}T00:00:00.000Z`);

/** Shared plumbing for Phase 6: the owner's records, AI access and sealing. */
export class IntelligenceCore {
  readonly sealer: Sealer;

  constructor(
    readonly ctx: AppContext,
    readonly services: BaseServices,
    readonly ai: AiProvider | null,
  ) {
    this.sealer = new Sealer(ctx.config.healthDataKey);
  }

  get tz() {
    return this.ctx.config.timezone;
  }

  async source(userId: string): Promise<IntelligenceSource> {
    const settings = await this.ctx.prisma.userSettings.findUnique({ where: { userId } });
    return serverSource(this.ctx, this.services, userId, settings?.weekStartsOn === 0 ? 0 : 1);
  }

  sealJson(value: unknown): string {
    return this.sealer.seal(JSON.stringify(value));
  }

  openJson<T>(sealed: string): T {
    return JSON.parse(this.sealer.open(sealed)) as T;
  }

  async status(userId: string): Promise<AiStatusDTO> {
    const [settings, consent] = await Promise.all([
      this.ctx.prisma.userSettings.findUnique({ where: { userId } }),
      this.services.health.consent(userId),
    ]);
    return {
      available: this.ai !== null,
      provider: this.ai ? this.ai.name : null,
      enabled: settings?.aiEnabled ?? false,
      decidedAt: settings?.aiDecidedAt?.toISOString() ?? null,
      healthAllowed: consent.granted,
      images: this.ai?.images ?? false,
    };
  }

  async setEnabled(userId: string, enabled: boolean, req?: Request, now = new Date()) {
    await this.ctx.prisma.userSettings.upsert({
      where: { userId },
      create: { userId, aiEnabled: enabled, aiDecidedAt: now },
      update: { aiEnabled: enabled, aiDecidedAt: now },
    });
    await this.services.audit.record({
      action: AUDIT_ACTIONS.aiSettingChanged,
      userId,
      req,
      metadata: { enabled },
    });
    return this.status(userId);
  }

  /** The provider, if AI is set up here and the owner has turned it on. */
  async requireAi(userId: string): Promise<{ ai: AiProvider; healthAllowed: boolean }> {
    if (!this.ai) {
      throw new AppError(
        503,
        'SERVICE_UNAVAILABLE',
        'No AI provider is set up on this server. Everything else works without it.',
      );
    }
    const status = await this.status(userId);
    if (!status.enabled) throw AppError.forbidden('Turn on AI features in Settings first.');
    return { ai: this.ai, healthAllowed: status.healthAllowed };
  }

  /** Turns provider failures into honest, retryable errors. */
  async callAi<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      if (error instanceof AppError) throw error;
      this.ctx.logger.warn({ err: error }, 'AI request failed');
      if (error instanceof AiProviderError && error.status === 429) {
        throw new AppError(429, 'RATE_LIMITED', 'The AI is busy right now. Try again in a minute.');
      }
      throw new AppError(503, 'SERVICE_UNAVAILABLE', 'The AI did not answer. Try again later.');
    }
  }
}

/** Reports, saved weekly reports, the optional AI summary and recommendations. */
export class ReportService {
  constructor(private readonly core: IntelligenceCore) {}

  async report(userId: string, kind: ReportKind, date: string | undefined, now = new Date()) {
    const today = todayLocal(now, this.core.tz);
    const anchor = date && date <= today ? date : today;
    return buildReport(await this.core.source(userId), kind, anchor, now);
  }

  async recommendations(userId: string, now = new Date()): Promise<RecommendationDTO[]> {
    return buildRecommendations(await this.core.source(userId), now);
  }

  async saveWeekly(userId: string, report: ReportDTO) {
    const data = this.core.sealJson(report);
    await this.core.ctx.prisma.weeklyReport.upsert({
      where: { userId_weekStart: { userId, weekStart: day(report.from) } },
      create: { userId, weekStart: day(report.from), dataSealed: data },
      update: { dataSealed: data },
    });
  }

  async history(userId: string): Promise<SavedWeeklyReportDTO[]> {
    const rows = await this.core.ctx.prisma.weeklyReport.findMany({
      where: { userId },
      orderBy: { weekStart: 'desc' },
      take: 26,
    });
    return rows.map((r) => {
      const report = this.core.openJson<ReportDTO>(r.dataSealed);
      return {
        weekStart: ymd(r.weekStart),
        label: report.label,
        savedAt: r.updatedAt.toISOString(),
        report,
        summary: r.aiSealed ? this.core.openJson<ReportSummaryDTO>(r.aiSealed) : null,
      };
    });
  }

  /** An AI summary of the calculated report. Sentences with figures not in the report are dropped. */
  async summarize(userId: string, kind: ReportKind, date: string, now = new Date()) {
    const { ai, healthAllowed } = await this.core.requireAi(userId);
    const report = await this.report(userId, kind, date, now);
    const prompt = buildReportSummaryPrompt(report, healthAllowed);
    const raw = await this.core.callAi(() => ai.json({ ...prompt, maxTokens: 800 }));
    const parsed = reportSummaryAiSchema.safeParse(raw);
    if (!parsed.success) {
      throw new AppError(503, 'SERVICE_UNAVAILABLE', 'The AI answer could not be read. Try again.');
    }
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
      await this.saveWeekly(userId, report);
      await this.core.ctx.prisma.weeklyReport.update({
        where: { userId_weekStart: { userId, weekStart: day(report.from) } },
        data: { aiSealed: this.core.sealJson(dto), aiAt: now },
      });
    }
    return { report, summary: dto };
  }
}

/**
 * The automation engine: owner-configurable rules, time-based runs with idempotent run keys,
 * retries with backoff, catch-up after downtime, a run history, and on/off switches for the
 * reminder families that run every minute.
 */
export class AutomationService {
  constructor(
    private readonly core: IntelligenceCore,
    private readonly reports: ReportService,
  ) {}

  private get prisma() {
    return this.core.ctx.prisma;
  }

  async rules(userId: string) {
    const stored = await this.prisma.automationRule.findMany({ where: { userId } });
    return resolveAutomationRules(stored);
  }

  private logDTO(row: {
    id: string;
    kind: string;
    runKey: string;
    status: AutomationLogDTO['status'];
    attempts: number;
    manual: boolean;
    late: boolean;
    scheduledFor: Date | null;
    finishedAt: Date;
    message: string | null;
    error: string | null;
  }): AutomationLogDTO {
    const def = AUTOMATIONS.find((a) => a.kind === row.kind);
    return {
      id: row.id,
      kind: row.kind as AutomationKind,
      label: def?.label ?? row.kind,
      runKey: row.runKey,
      status: row.status,
      attempts: row.attempts,
      manual: row.manual,
      late: row.late,
      scheduledFor: row.scheduledFor?.toISOString() ?? null,
      finishedAt: row.finishedAt.toISOString(),
      message: row.message,
      error: row.error,
    };
  }

  async list(userId: string, now = new Date()): Promise<AutomationsResponse> {
    const [rules, recent] = await Promise.all([
      this.rules(userId),
      this.prisma.automationLog.findMany({
        where: { userId },
        orderBy: { finishedAt: 'desc' },
        take: 40,
      }),
    ]);
    const logs = recent.map((r) => this.logDTO(r));
    return {
      rules: rules.map((rule) => {
        const def = automationDefinition(rule.kind);
        return {
          ...rule,
          label: def.label,
          description: def.description,
          trigger: def.trigger,
          nextRunAt: nextAutomationRun(rule, now, this.core.tz)?.toISOString() ?? null,
          lastRun: logs.find((l) => l.kind === rule.kind) ?? null,
        };
      }),
      recent: logs,
    };
  }

  async update(
    userId: string,
    kind: AutomationKind,
    patch: AutomationRulePatchInput,
    req?: Request,
    now = new Date(),
  ) {
    const def = automationDefinition(kind);
    if (def.trigger !== 'time' && (patch.time !== undefined || patch.weekdays !== undefined)) {
      throw AppError.invalidField(
        'time',
        'This rule has no schedule; it can only be switched on or off.',
      );
    }
    const current = (await this.rules(userId)).find((r) => r.kind === kind)!;
    const next = { ...current, ...patch };
    await this.prisma.automationRule.upsert({
      where: { userId_kind: { userId, kind } },
      create: {
        userId,
        kind,
        enabled: next.enabled,
        time: next.time,
        weekdays: next.weekdays ?? undefined,
      },
      update: { enabled: next.enabled, time: next.time, weekdays: next.weekdays ?? undefined },
    });
    await this.core.services.audit.record({
      action: AUDIT_ACTIONS.automationRuleUpdated,
      userId,
      req,
      metadata: { kind, enabled: next.enabled },
    });
    return this.list(userId, now);
  }

  /** Whether each notification type is allowed by the owner's reminder rules. */
  async gate(userId: string): Promise<(type: NotificationType) => boolean> {
    const rules = await this.rules(userId);
    const off = new Set(rules.filter((r) => !r.enabled).map((r) => r.kind));
    return (type) => {
      const kind = automationForNotification(type);
      return kind === null || !off.has(kind);
    };
  }

  private async execute(
    userId: string,
    kind: AutomationKind,
    run: { runKey: string; scheduledFor: Date | null; late: boolean; manual: boolean },
    attempts: number,
    now: Date,
  ) {
    // Times follow the engine's clock, so retries and backoff are measured consistently.
    const realStart = Date.now();
    const startedAt = now;
    let status: AutomationLogDTO['status'];
    let message: string | null = null;
    let error: string | null = null;
    try {
      const outcome = await runAutomation(kind, await this.core.source(userId), now);
      status = outcome.status;
      message = outcome.message.slice(0, 1000);
      if (outcome.report) await this.reports.saveWeekly(userId, outcome.report);
      if (outcome.notification) {
        const entry: NewNotification = {
          userId,
          type: 'AUTOMATION',
          title: outcome.notification.title,
          body: outcome.notification.body,
          link: outcome.notification.link,
          sourceType: 'automation',
          sourceId: kind,
          dedupeKey: `automation:${run.runKey}`,
          scheduledFor: run.scheduledFor ?? now,
        };
        await this.core.services.notifications.createMany([entry]);
      }
    } catch (err) {
      status = 'FAILED';
      error = (err instanceof Error ? err.message : 'Unknown error').slice(0, 1000);
      this.core.ctx.logger.warn({ err, kind, userId }, 'Automation run failed');
    }
    const finishedAt = new Date(now.getTime() + (Date.now() - realStart));
    const row = await this.prisma.automationLog.upsert({
      where: { userId_runKey: { userId, runKey: run.runKey } },
      create: {
        userId,
        kind,
        runKey: run.runKey,
        status,
        attempts,
        manual: run.manual,
        late: run.late,
        scheduledFor: run.scheduledFor,
        startedAt,
        finishedAt,
        message,
        error,
      },
      update: { status, attempts, late: run.late, startedAt, finishedAt, message, error },
    });
    return this.logDTO(row);
  }

  async runNow(userId: string, kind: AutomationKind, now = new Date()) {
    return this.execute(
      userId,
      kind,
      { runKey: `${kind}:manual:${now.getTime()}`, scheduledFor: null, late: false, manual: true },
      1,
      now,
    );
  }

  /** One engine tick for every owner: runs what is due and prunes old history. */
  async runDue(now = new Date()) {
    const users = await this.prisma.user.findMany({ select: { id: true, createdAt: true } });
    let ran = 0;
    let failed = 0;
    for (const { id: userId, createdAt } of users) {
      const rules = await this.rules(userId);
      const candidates = dueAutomationRuns(rules, new Map(), now, this.core.tz, createdAt);
      if (candidates.length === 0) continue;
      const rows = await this.prisma.automationLog.findMany({
        where: { userId, runKey: { in: candidates.map((c) => c.runKey) } },
      });
      const state = new Map<string, AutomationRunState>(
        rows.map((r) => [
          r.runKey,
          { status: r.status, attempts: r.attempts, finishedAt: r.finishedAt },
        ]),
      );
      for (const run of dueAutomationRuns(rules, state, now, this.core.tz, createdAt)) {
        const attempts = (state.get(run.runKey)?.attempts ?? 0) + 1;
        const log = await this.execute(
          userId,
          run.kind,
          { runKey: run.runKey, scheduledFor: run.scheduledFor, late: run.late, manual: false },
          attempts,
          now,
        );
        ran++;
        if (log.status === 'FAILED') failed++;
      }
    }
    await this.prisma.automationLog.deleteMany({
      where: { finishedAt: { lt: new Date(now.getTime() - AUTOMATION_LOG_DAYS * 86_400_000) } },
    });
    return { ran, failed };
  }
}
