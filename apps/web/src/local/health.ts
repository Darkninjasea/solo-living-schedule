/**
 * Phase 5 health records and the Health Checker for the Claude edition, ported from
 * server/src/modules/health/health.service.ts with the same rules and response shapes.
 *
 * Records live in the person's private Claude storage. The Health Checker's AI is Claude itself,
 * through the artifact's `sample` capability: it is used only after the person turns AI checks
 * on here, and Claude asks for their permission again on the first call.
 */
import {
  APP_TIMEZONE,
  HEALTH_RECORD_KINDS,
  addDays,
  appointmentSummaryText,
  assessSafety,
  buildHealthPrompt,
  composeHealthResult,
  DEFAULT_EMERGENCY_GUIDANCE,
  healthRecordsCsv,
  toLocalDate,
  todayLocal,
  zonedTimeToUtc,
  type HealthAiAnswer,
  type HealthAiStatus,
  type HealthAiStatusDTO,
  type HealthCheckInput,
  type HealthCheckResultDTO,
  type HealthConsentDTO,
  type HealthConversationDTO,
  type HealthConversationDetailDTO,
  type HealthMessageDTO,
  type HealthProfileDTO,
  type HealthRecordDTO,
  type HealthRecordDataMap,
  type HealthRecordKind,
  type HealthSummaryDTO,
  type WellnessWidgetData,
} from '@sls/shared';
import {
  healthAiResultSchema,
  type HealthCheckRequest,
  type HealthConsentInput,
  type HealthProfileInput,
  type HealthRecordInputMap,
  type HealthReportQuery,
} from '@sls/validation';
import { ApiError } from '../services/api-error';
import type { HealthCheckRow, HealthProfileRow, HealthRecordRow, Json } from './records';
import { newId, type NewNotification } from './services';
import type { LocalStore } from './store';

const TZ = APP_TIMEZONE;
const validation = (path: string, message: string) =>
  new ApiError(400, 'VALIDATION_ERROR', message, [{ path, message }]);
const notFound = (message: string) => new ApiError(404, 'NOT_FOUND', message);

/** What the Health Checker needs from an AI: one prompt in, one JSON value out. */
export interface LocalHealthAi {
  complete(prompt: { system: string; user: string }): Promise<unknown>;
}

const collectionOf = (kind: HealthRecordKind) =>
  kind === 'readings' ? 'healthreadings' : 'healthrecords';

export class LocalHealthService {
  constructor(
    private readonly store: LocalStore,
    /** Resolves the AI, or null when there is none in this view. */
    private readonly getAi: () => Promise<LocalHealthAi | null>,
  ) {}

  private rows(kind: HealthRecordKind): HealthRecordRow[] {
    return [...this.store.rows[collectionOf(kind)].values()].filter((r) => r.kind === kind);
  }

  private toDTO<K extends HealthRecordKind>(r: HealthRecordRow): HealthRecordDTO<K> {
    return {
      id: r.id,
      kind: r.kind as K,
      source: r.source,
      data: r.data as unknown as HealthRecordDataMap[K],
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    };
  }

  private prepare<K extends HealthRecordKind>(
    kind: K,
    input: HealthRecordInputMap[K],
    now: Date,
    createdAt: Date,
  ): { data: HealthRecordDataMap[K]; date: string } {
    switch (kind) {
      case 'readings': {
        const r = input as HealthRecordInputMap['readings'];
        const takenAt = zonedTimeToUtc(r.date, r.time, TZ);
        if (takenAt.getTime() > now.getTime() + 5 * 60_000) {
          throw validation('date', "A reading can't be in the future");
        }
        const data: HealthRecordDataMap['readings'] = {
          type: r.type,
          value: r.value,
          value2: r.value2,
          takenAt: takenAt.toISOString(),
          notes: r.notes,
        };
        return { data: data as HealthRecordDataMap[K], date: r.date };
      }
      case 'symptoms': {
        const s = input as HealthRecordInputMap['symptoms'];
        const today = todayLocal(now, TZ);
        if (s.startedOn > today) throw validation('startedOn', "That day hasn't come yet");
        if (s.endedOn && s.endedOn > today) throw validation('endedOn', "That day hasn't come yet");
        return { data: s as HealthRecordDataMap[K], date: s.startedOn };
      }
      case 'appointments': {
        const a = input as HealthRecordInputMap['appointments'];
        const data: HealthRecordDataMap['appointments'] = {
          title: a.title,
          at: zonedTimeToUtc(a.date, a.time, TZ).toISOString(),
          provider: a.provider,
          location: a.location,
          reason: a.reason,
          remindMinutesBefore: a.remindMinutesBefore,
          notes: a.notes,
        };
        return { data: data as HealthRecordDataMap[K], date: a.date };
      }
      default:
        return {
          data: input as unknown as HealthRecordDataMap[K],
          date: toLocalDate(createdAt, TZ),
        };
    }
  }

  // Records

  list<K extends HealthRecordKind>(kind: K): HealthRecordDTO<K>[] {
    const sortKey = (r: HealthRecordRow): string => {
      const d = r.data as Record<string, unknown>;
      if (kind === 'readings') return String(d.takenAt);
      if (kind === 'appointments') return String(d.at);
      if (kind === 'symptoms') return String(d.startedOn);
      return r.createdAt.toISOString();
    };
    const asc = kind === 'appointments';
    return this.rows(kind)
      .sort((a, b) =>
        sortKey(a) < sortKey(b) ? (asc ? -1 : 1) : sortKey(a) > sortKey(b) ? (asc ? 1 : -1) : 0,
      )
      .map((r) => this.toDTO<K>(r));
  }

  private all(kinds: readonly HealthRecordKind[] = HEALTH_RECORD_KINDS): HealthRecordDTO[] {
    return kinds.flatMap((k) => this.list(k));
  }

  async create<K extends HealthRecordKind>(
    kind: K,
    input: HealthRecordInputMap[K],
    now = new Date(),
  ): Promise<HealthRecordDTO<K>> {
    if (this.rows(kind).length >= 2000) {
      throw new ApiError(400, 'BAD_REQUEST', 'That list is full (2000 records).');
    }
    const { data, date } = this.prepare(kind, input, now, now);
    const row: HealthRecordRow = {
      id: newId(),
      kind,
      source: 'USER',
      date,
      data: data as unknown as Json,
      createdAt: now,
      updatedAt: now,
    };
    await this.store.put(collectionOf(kind), row);
    return this.toDTO<K>(row);
  }

  async update<K extends HealthRecordKind>(
    kind: K,
    id: string,
    input: HealthRecordInputMap[K],
    now = new Date(),
  ): Promise<HealthRecordDTO<K>> {
    const existing = this.store.rows[collectionOf(kind)].get(id);
    if (!existing || existing.kind !== kind) throw notFound('Record not found');
    const { data, date } = this.prepare(kind, input, now, existing.createdAt);
    const row: HealthRecordRow = {
      ...existing,
      date,
      data: data as unknown as Json,
      updatedAt: now,
    };
    await this.store.put(collectionOf(kind), row);
    return this.toDTO<K>(row);
  }

  async removeRecord(id: string): Promise<void> {
    for (const name of ['healthrecords', 'healthreadings'] as const) {
      if (this.store.rows[name].has(id)) {
        await this.store.remove(name, id);
        return;
      }
    }
    throw notFound('Record not found');
  }

  async removeEverything(): Promise<void> {
    await this.store.removeManyMonthly('healthreadings', [
      ...this.store.rows.healthreadings.keys(),
    ]);
    for (const name of ['healthrecords', 'healthchecks', 'healthprofile'] as const) {
      for (const id of [...this.store.rows[name].keys()]) await this.store.remove(name, id);
    }
  }

  // Profile and consent

  private profileRow(): HealthProfileRow {
    return (
      this.store.rows.healthprofile.get('profile') ?? {
        id: 'profile',
        history: null,
        wellnessGoals: null,
        notes: null,
        updatedAt: null,
        aiConsent: false,
        aiConsentAt: null,
      }
    );
  }

  profile(): HealthProfileDTO {
    const p = this.profileRow();
    return {
      history: p.history,
      wellnessGoals: p.wellnessGoals,
      notes: p.notes,
      updatedAt: p.updatedAt?.toISOString() ?? null,
    };
  }

  async setProfile(input: HealthProfileInput, now = new Date()): Promise<HealthProfileDTO> {
    await this.store.put('healthprofile', { ...this.profileRow(), ...input, updatedAt: now });
    return this.profile();
  }

  consent(): HealthConsentDTO {
    const p = this.profileRow();
    return {
      kind: 'AI_PROCESSING',
      granted: p.aiConsent,
      decidedAt: p.aiConsentAt?.toISOString() ?? null,
    };
  }

  async setConsent(input: HealthConsentInput, now = new Date()): Promise<HealthConsentDTO> {
    await this.store.put('healthprofile', {
      ...this.profileRow(),
      aiConsent: input.granted,
      aiConsentAt: now,
    });
    return this.consent();
  }

  async aiStatus(): Promise<HealthAiStatusDTO> {
    // Claude may take a while to say whether it can answer here; don't hold the page for it.
    const ai = await Promise.race([
      this.getAi(),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000)),
    ]);
    return {
      provider: ai ? 'claude' : 'none',
      consent: this.consent(),
      emergency: DEFAULT_EMERGENCY_GUIDANCE,
    };
  }

  // Reports

  private recordDate(r: HealthRecordDTO): string {
    const d = r.data as unknown as Record<string, string>;
    if (r.kind === 'readings') return toLocalDate(new Date(d.takenAt!), TZ);
    if (r.kind === 'appointments') return toLocalDate(new Date(d.at!), TZ);
    if (r.kind === 'symptoms') return d.startedOn!;
    return toLocalDate(new Date(r.createdAt), TZ);
  }

  report(q: HealthReportQuery): string {
    return healthRecordsCsv(
      this.all(q.kinds).filter((r) => {
        const date = this.recordDate(r);
        return date >= q.from && date <= q.to;
      }),
    );
  }

  summary(q: { from: string; to: string }, now = new Date()): HealthSummaryDTO {
    return {
      generatedAt: now.toISOString(),
      from: q.from,
      to: q.to,
      text: appointmentSummaryText(this.all(), this.profile(), q.from, q.to),
    };
  }

  // Reminders and widget

  /** Appointment reminders. The text names no condition or reason, only the time. */
  notices(from: Date, to: Date): NewNotification[] {
    const result: NewNotification[] = [];
    for (const a of this.list('appointments')) {
      const offset = a.data.remindMinutesBefore;
      if (offset === null) continue;
      const appt = new Date(a.data.at);
      const at = new Date(appt.getTime() - offset * 60_000);
      if (at <= from || at > to || appt <= from) continue;
      const time = new Intl.DateTimeFormat('en-PH', {
        timeZone: TZ,
        weekday: 'short',
        hour: 'numeric',
        minute: '2-digit',
      }).format(appt);
      result.push({
        type: 'HEALTH_REMINDER',
        title: 'Health appointment',
        body: `You have an appointment ${time}.`,
        link: '/health',
        dedupeKey: `health-appt:${a.id}:${a.data.at}:${offset}`,
        scheduledFor: at,
      });
    }
    return result;
  }

  widget(now: Date): WellnessWidgetData {
    const today = todayLocal(now, TZ);
    const until = zonedTimeToUtc(addDays(today, 31), '00:00', TZ);
    return {
      date: today,
      appointments: this.list('appointments')
        .filter((a) => new Date(a.data.at) >= now && new Date(a.data.at) < until)
        .slice(0, 3)
        .map((a) => ({ id: a.id, title: a.data.title, at: a.data.at })),
      ongoingSymptoms: this.list('symptoms').filter((s) => s.data.endedOn === null).length,
      activeMedications: this.list('medications').filter((m) => m.data.active).length,
    };
  }

  // Health Checker

  private recordContext() {
    return {
      conditions: this.list('conditions')
        .filter((c) => c.data.active)
        .map((c) => c.data.name),
      allergies: this.list('allergies').map((a) => a.data.name),
      medications: this.list('medications')
        .filter((m) => m.data.active)
        .map((m) => m.data.name),
    };
  }

  async check(req: HealthCheckRequest, now = new Date()): Promise<HealthCheckResultDTO> {
    const input: HealthCheckInput = req.input;
    let conversation: HealthCheckRow;
    if (req.conversationId) {
      const existing = this.store.rows.healthchecks.get(req.conversationId);
      if (!existing) throw notFound('Conversation not found');
      conversation = existing;
    } else {
      conversation = {
        id: newId(),
        title: input.symptom.slice(0, 80),
        createdAt: now,
        updatedAt: now,
        messages: [],
      };
    }

    const safety = assessSafety(input);
    const records = input.includeRecords ? this.recordContext() : null;
    let aiStatus: HealthAiStatus;
    let answer: HealthAiAnswer | null = null;
    const ai = safety.stop ? null : await this.getAi();
    if (safety.stop) aiStatus = 'STOPPED_FOR_SAFETY';
    else if (!ai) aiStatus = 'NOT_CONFIGURED';
    else if (!this.consent().granted) aiStatus = 'NO_CONSENT';
    else {
      {
        try {
          const parsed = healthAiResultSchema.safeParse(
            await ai.complete(buildHealthPrompt(input, records)),
          );
          if (parsed.success) {
            answer = parsed.data;
            aiStatus = 'USED';
          } else aiStatus = 'FAILED';
        } catch (error) {
          const code = (error as { code?: string } | null)?.code;
          aiStatus =
            code === 'not_granted' || code === 'sampling_disabled' ? 'UNAVAILABLE' : 'FAILED';
        }
      }
    }

    const result = composeHealthResult({
      id: newId(),
      conversationId: conversation.id,
      now,
      input,
      safety,
      ai: answer,
      aiStatus,
      emergency: DEFAULT_EMERGENCY_GUIDANCE,
      usedRecords: records !== null && aiStatus === 'USED',
    });
    const messages: HealthMessageDTO[] = [
      { id: newId(), role: 'USER', createdAt: now.toISOString(), input },
      {
        id: result.id,
        role: 'ASSISTANT',
        createdAt: new Date(now.getTime() + 1).toISOString(),
        result,
      },
    ];
    await this.store.put('healthchecks', {
      ...conversation,
      updatedAt: now,
      // Keep the document small: at most 40 messages per conversation.
      messages: [...conversation.messages, ...(messages as unknown as Json[])].slice(-40),
    });
    return result;
  }

  private conversationDTO(r: HealthCheckRow): HealthConversationDTO {
    const last = [...(r.messages as unknown as HealthMessageDTO[])]
      .reverse()
      .find((m) => m.role === 'ASSISTANT');
    return {
      id: r.id,
      title: r.title,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
      lastCareLevel: last?.role === 'ASSISTANT' ? last.result.careLevel : null,
    };
  }

  conversations(): HealthConversationDTO[] {
    return [...this.store.rows.healthchecks.values()]
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
      .slice(0, 100)
      .map((r) => this.conversationDTO(r));
  }

  conversation(id: string): HealthConversationDetailDTO {
    const r = this.store.rows.healthchecks.get(id);
    if (!r) throw notFound('Conversation not found');
    return {
      conversation: this.conversationDTO(r),
      messages: r.messages as unknown as HealthMessageDTO[],
    };
  }

  async removeConversation(id: string): Promise<void> {
    if (!this.store.rows.healthchecks.has(id)) throw notFound('Conversation not found');
    await this.store.remove('healthchecks', id);
  }
}
