import {
  HEALTH_RECORD_KINDS,
  addDays,
  appointmentSummaryText,
  assessSafety,
  buildHealthPrompt,
  composeHealthResult,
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
  type HealthProfileData,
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
import type { AppContext } from '../../context.ts';
import { Sealer } from '../../lib/sealed.ts';
import { AppError } from '../../utils/errors.ts';
import { localDateToDb } from '../finance/finance-common.ts';
import type { NewNotification } from '../notifications/notifications.service.ts';
import type { HealthAiProvider } from './health-ai.ts';

interface SealedRow {
  id: string;
  source: 'USER' | 'IMPORT';
  dataSealed: string;
  createdAt: Date;
  updatedAt: Date;
}

/** The parts of a Prisma delegate the record tables share. */
interface SealedTable {
  findMany(args: { where: object; orderBy?: object }): Promise<SealedRow[]>;
  findFirst(args: { where: object }): Promise<SealedRow | null>;
  create(args: { data: object }): Promise<SealedRow>;
  update(args: { where: { id: string }; data: object }): Promise<SealedRow>;
  deleteMany(args: { where: object }): Promise<{ count: number }>;
}

const ORDER: Record<HealthRecordKind, object> = {
  conditions: { createdAt: 'desc' },
  allergies: { createdAt: 'desc' },
  medications: { createdAt: 'desc' },
  readings: { takenAt: 'desc' },
  symptoms: { startedOn: 'desc' },
  appointments: { at: 'asc' },
};

export class HealthService {
  private readonly sealer: Sealer;

  constructor(
    private readonly ctx: AppContext,
    private readonly ai: HealthAiProvider | null,
  ) {
    this.sealer = new Sealer(ctx.config.healthDataKey);
  }

  private get tz() {
    return this.ctx.config.timezone;
  }

  private table(kind: HealthRecordKind): SealedTable {
    const p = this.ctx.prisma;
    const tables = {
      conditions: p.healthCondition,
      allergies: p.healthAllergy,
      medications: p.healthMedication,
      readings: p.healthReading,
      symptoms: p.healthSymptom,
      appointments: p.healthAppointment,
    };
    return tables[kind] as unknown as SealedTable;
  }

  private seal(value: unknown): string {
    return this.sealer.seal(JSON.stringify(value))!;
  }

  private open<T>(sealed: string): T {
    return JSON.parse(this.sealer.open(sealed)!) as T;
  }

  private toDTO<K extends HealthRecordKind>(kind: K, r: SealedRow): HealthRecordDTO<K> {
    return {
      id: r.id,
      kind,
      source: r.source,
      data: this.open<HealthRecordDataMap[K]>(r.dataSealed),
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    };
  }

  /** The stored record, and the columns kept in the clear for sorting and reminders. */
  private prepare<K extends HealthRecordKind>(
    kind: K,
    input: HealthRecordInputMap[K],
    now: Date,
  ): { data: HealthRecordDataMap[K]; plain: object } {
    switch (kind) {
      case 'readings': {
        const r = input as HealthRecordInputMap['readings'];
        const takenAt = zonedTimeToUtc(r.date, r.time, this.tz);
        if (takenAt.getTime() > now.getTime() + 5 * 60_000) {
          throw AppError.invalidField('date', "A reading can't be in the future");
        }
        const data: HealthRecordDataMap['readings'] = {
          type: r.type,
          value: r.value,
          value2: r.value2,
          takenAt: takenAt.toISOString(),
          notes: r.notes,
        };
        return { data: data as HealthRecordDataMap[K], plain: { type: r.type, takenAt } };
      }
      case 'symptoms': {
        const s = input as HealthRecordInputMap['symptoms'];
        const today = todayLocal(now, this.tz);
        if (s.startedOn > today)
          throw AppError.invalidField('startedOn', "That day hasn't come yet");
        if (s.endedOn && s.endedOn > today)
          throw AppError.invalidField('endedOn', "That day hasn't come yet");
        return {
          data: s as HealthRecordDataMap[K],
          plain: {
            startedOn: localDateToDb(s.startedOn),
            endedOn: s.endedOn ? localDateToDb(s.endedOn) : null,
          },
        };
      }
      case 'appointments': {
        const a = input as HealthRecordInputMap['appointments'];
        const at = zonedTimeToUtc(a.date, a.time, this.tz);
        const data: HealthRecordDataMap['appointments'] = {
          title: a.title,
          at: at.toISOString(),
          provider: a.provider,
          location: a.location,
          reason: a.reason,
          remindMinutesBefore: a.remindMinutesBefore,
          notes: a.notes,
        };
        return {
          data: data as HealthRecordDataMap[K],
          plain: { at, remindMinutesBefore: a.remindMinutesBefore },
        };
      }
      default:
        return { data: input as unknown as HealthRecordDataMap[K], plain: {} };
    }
  }

  // Records

  async list<K extends HealthRecordKind>(userId: string, kind: K): Promise<HealthRecordDTO<K>[]> {
    const rows = await this.table(kind).findMany({ where: { userId }, orderBy: ORDER[kind] });
    return rows.map((r) => this.toDTO(kind, r));
  }

  private async all(userId: string, kinds: readonly HealthRecordKind[] = HEALTH_RECORD_KINDS) {
    return (await Promise.all(kinds.map((k) => this.list(userId, k)))).flat();
  }

  async create<K extends HealthRecordKind>(
    userId: string,
    kind: K,
    input: HealthRecordInputMap[K],
    now = new Date(),
  ): Promise<HealthRecordDTO<K>> {
    const count = (await this.table(kind).findMany({ where: { userId } })).length;
    if (count >= 2000) throw AppError.badRequest('That list is full (2000 records).');
    const { data, plain } = this.prepare(kind, input, now);
    const row = await this.table(kind).create({
      data: { userId, ...plain, dataSealed: this.seal(data) },
    });
    return this.toDTO(kind, row);
  }

  async update<K extends HealthRecordKind>(
    userId: string,
    kind: K,
    id: string,
    input: HealthRecordInputMap[K],
    now = new Date(),
  ): Promise<HealthRecordDTO<K>> {
    const existing = await this.table(kind).findFirst({ where: { id, userId } });
    if (!existing) throw AppError.notFound('Record not found');
    const { data, plain } = this.prepare(kind, input, now);
    const row = await this.table(kind).update({
      where: { id: existing.id },
      data: { ...plain, dataSealed: this.seal(data) },
    });
    return this.toDTO(kind, row);
  }

  /** Deletes a record of any kind by its id. */
  async removeRecord(userId: string, id: string): Promise<void> {
    for (const kind of HEALTH_RECORD_KINDS) {
      const { count } = await this.table(kind).deleteMany({ where: { id, userId } });
      if (count > 0) return;
    }
    throw AppError.notFound('Record not found');
  }

  /** Deletes every health record, check, conversation, consent and the profile. */
  async removeEverything(userId: string): Promise<void> {
    const p = this.ctx.prisma;
    await p.$transaction([
      p.healthAiConversation.deleteMany({ where: { userId } }),
      p.healthAssessment.deleteMany({ where: { userId } }),
      p.healthConsent.deleteMany({ where: { userId } }),
      p.healthProfile.deleteMany({ where: { userId } }),
      ...HEALTH_RECORD_KINDS.map((k) =>
        (this.table(k) as unknown as { deleteMany(a: object): never }).deleteMany({
          where: { userId },
        }),
      ),
    ]);
  }

  // Profile and consent

  async profile(userId: string): Promise<HealthProfileDTO> {
    const row = await this.ctx.prisma.healthProfile.findUnique({ where: { userId } });
    const data = row ? this.open<HealthProfileData>(row.dataSealed) : null;
    return {
      history: data?.history ?? null,
      wellnessGoals: data?.wellnessGoals ?? null,
      notes: data?.notes ?? null,
      updatedAt: row?.updatedAt.toISOString() ?? null,
    };
  }

  async setProfile(userId: string, input: HealthProfileInput): Promise<HealthProfileDTO> {
    const dataSealed = this.seal(input satisfies HealthProfileData);
    await this.ctx.prisma.healthProfile.upsert({
      where: { userId },
      create: { userId, dataSealed },
      update: { dataSealed },
    });
    return this.profile(userId);
  }

  async consent(userId: string): Promise<HealthConsentDTO> {
    const row = await this.ctx.prisma.healthConsent.findUnique({
      where: { userId_kind: { userId, kind: 'AI_PROCESSING' } },
    });
    return {
      kind: 'AI_PROCESSING',
      granted: row?.granted ?? false,
      decidedAt: row?.decidedAt.toISOString() ?? null,
    };
  }

  async setConsent(userId: string, input: HealthConsentInput, now = new Date()) {
    await this.ctx.prisma.healthConsent.upsert({
      where: { userId_kind: { userId, kind: input.kind } },
      create: { userId, kind: input.kind, granted: input.granted, decidedAt: now },
      update: { granted: input.granted, decidedAt: now },
    });
    return this.consent(userId);
  }

  async aiStatus(userId: string): Promise<HealthAiStatusDTO> {
    return {
      provider: this.ai ? 'anthropic' : 'none',
      consent: await this.consent(userId),
      emergency: this.ctx.config.emergency,
    };
  }

  // Reports

  async report(userId: string, q: HealthReportQuery): Promise<string> {
    const records = (await this.all(userId, q.kinds)).filter((r) => {
      const date = this.recordDate(r);
      return date >= q.from && date <= q.to;
    });
    return healthRecordsCsv(records);
  }

  private recordDate(r: HealthRecordDTO): string {
    switch (r.kind) {
      case 'readings':
        return toLocalDate(new Date((r.data as HealthRecordDataMap['readings']).takenAt), this.tz);
      case 'symptoms':
        return (r.data as HealthRecordDataMap['symptoms']).startedOn;
      case 'appointments':
        return toLocalDate(new Date((r.data as HealthRecordDataMap['appointments']).at), this.tz);
      default:
        return toLocalDate(new Date(r.createdAt), this.tz);
    }
  }

  async summary(
    userId: string,
    q: { from: string; to: string },
    now = new Date(),
  ): Promise<HealthSummaryDTO> {
    const [records, profile] = await Promise.all([this.all(userId), this.profile(userId)]);
    return {
      generatedAt: now.toISOString(),
      from: q.from,
      to: q.to,
      text: appointmentSummaryText(records, profile, q.from, q.to),
    };
  }

  // Reminders and widget

  /** Appointment reminders. The text names no condition or reason, only the time. */
  async notices(userId: string, from: Date, to: Date): Promise<NewNotification[]> {
    const rows = await this.ctx.prisma.healthAppointment.findMany({
      where: {
        userId,
        remindMinutesBefore: { not: null },
        at: { gt: from, lte: addMs(to, 7 * 86_400_000) },
      },
    });
    const result: NewNotification[] = [];
    for (const r of rows) {
      const at = new Date(r.at.getTime() - r.remindMinutesBefore! * 60_000);
      if (at <= from || at > to) continue;
      const time = new Intl.DateTimeFormat('en-PH', {
        timeZone: this.tz,
        weekday: 'short',
        hour: 'numeric',
        minute: '2-digit',
      }).format(r.at);
      result.push({
        userId,
        type: 'HEALTH_REMINDER',
        title: 'Health appointment',
        body: `You have an appointment ${time}.`,
        link: '/health',
        sourceType: 'health-appointment',
        sourceId: r.id,
        dedupeKey: `health-appt:${r.id}:${r.at.toISOString()}:${r.remindMinutesBefore}`,
        scheduledFor: at,
      });
    }
    return result;
  }

  async widget(userId: string, now: Date): Promise<WellnessWidgetData> {
    const today = todayLocal(now, this.tz);
    const [appointments, symptoms, medications] = await Promise.all([
      this.ctx.prisma.healthAppointment.findMany({
        where: {
          userId,
          at: { gte: now, lt: zonedTimeToUtc(addDays(today, 31), '00:00', this.tz) },
        },
        orderBy: { at: 'asc' },
        take: 3,
      }),
      this.ctx.prisma.healthSymptom.count({ where: { userId, endedOn: null } }),
      this.list(userId, 'medications'),
    ]);
    return {
      date: today,
      appointments: appointments.map((a) => ({
        id: a.id,
        title: this.open<HealthRecordDataMap['appointments']>(a.dataSealed).title,
        at: a.at.toISOString(),
      })),
      ongoingSymptoms: symptoms,
      activeMedications: medications.filter((m) => m.data.active).length,
    };
  }

  // Health Checker

  private async recordContext(userId: string) {
    const [conditions, allergies, medications] = await Promise.all([
      this.list(userId, 'conditions'),
      this.list(userId, 'allergies'),
      this.list(userId, 'medications'),
    ]);
    return {
      conditions: conditions.filter((c) => c.data.active).map((c) => c.data.name),
      allergies: allergies.map((a) => a.data.name),
      medications: medications.filter((m) => m.data.active).map((m) => m.data.name),
    };
  }

  async check(
    userId: string,
    req: HealthCheckRequest,
    now = new Date(),
  ): Promise<HealthCheckResultDTO> {
    const input: HealthCheckInput = req.input;
    const p = this.ctx.prisma;
    let conversationId = req.conversationId;
    if (conversationId) {
      const owned = await p.healthAiConversation.findFirst({
        where: { id: conversationId, userId },
      });
      if (!owned) throw AppError.notFound('Conversation not found');
    } else {
      const created = await p.healthAiConversation.create({
        data: { userId, titleSealed: this.sealer.seal(input.symptom.slice(0, 80))! },
      });
      conversationId = created.id;
    }

    const safety = assessSafety(input);
    const records = input.includeRecords ? await this.recordContext(userId) : null;
    let aiStatus: HealthAiStatus;
    let answer: HealthAiAnswer | null = null;
    if (safety.stop) aiStatus = 'STOPPED_FOR_SAFETY';
    else if (!this.ai) aiStatus = 'NOT_CONFIGURED';
    else if (!(await this.consent(userId)).granted) aiStatus = 'NO_CONSENT';
    else {
      try {
        const parsed = healthAiResultSchema.safeParse(
          await this.ai.complete(buildHealthPrompt(input, records)),
        );
        if (parsed.success) {
          answer = parsed.data;
          aiStatus = 'USED';
        } else aiStatus = 'FAILED';
      } catch (error) {
        this.ctx.logger.warn({ err: (error as Error).message }, 'Health AI request failed');
        aiStatus = 'FAILED';
      }
    }

    const assessment = await p.healthAssessment.create({
      data: { userId, conversationId, dataSealed: this.seal({ pending: true }) },
    });
    const result = composeHealthResult({
      id: assessment.id,
      conversationId,
      now,
      input,
      safety,
      ai: answer,
      aiStatus,
      emergency: this.ctx.config.emergency,
      usedRecords: records !== null && aiStatus === 'USED',
    });
    await p.$transaction([
      p.healthAssessment.update({
        where: { id: assessment.id },
        data: { dataSealed: this.seal(result) },
      }),
      p.healthAiMessage.create({
        data: { conversationId, role: 'USER', dataSealed: this.seal(input), createdAt: now },
      }),
      p.healthAiMessage.create({
        data: {
          conversationId,
          role: 'ASSISTANT',
          dataSealed: this.seal(result),
          createdAt: new Date(now.getTime() + 1),
        },
      }),
      p.healthAiConversation.update({ where: { id: conversationId }, data: { updatedAt: now } }),
    ]);
    return result;
  }

  async conversations(userId: string): Promise<HealthConversationDTO[]> {
    const rows = await this.ctx.prisma.healthAiConversation.findMany({
      where: { userId },
      orderBy: { updatedAt: 'desc' },
      take: 100,
      include: { assessments: { orderBy: { createdAt: 'desc' }, take: 1 } },
    });
    return rows.map((r) => ({
      id: r.id,
      title: this.sealer.open(r.titleSealed) ?? '',
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
      lastCareLevel: r.assessments[0]
        ? (this.open<Partial<HealthCheckResultDTO>>(r.assessments[0].dataSealed).careLevel ?? null)
        : null,
    }));
  }

  async conversation(userId: string, id: string): Promise<HealthConversationDetailDTO> {
    const list = await this.conversations(userId);
    const conversation = list.find((c) => c.id === id);
    if (!conversation) throw AppError.notFound('Conversation not found');
    const rows = await this.ctx.prisma.healthAiMessage.findMany({
      where: { conversationId: id },
      orderBy: { createdAt: 'asc' },
    });
    const messages: HealthMessageDTO[] = rows.map((m) =>
      m.role === 'USER'
        ? {
            id: m.id,
            role: 'USER',
            createdAt: m.createdAt.toISOString(),
            input: this.open(m.dataSealed),
          }
        : {
            id: m.id,
            role: 'ASSISTANT',
            createdAt: m.createdAt.toISOString(),
            result: this.open(m.dataSealed),
          },
    );
    return { conversation, messages };
  }

  async removeConversation(userId: string, id: string): Promise<void> {
    const { count } = await this.ctx.prisma.healthAiConversation.deleteMany({
      where: { id, userId },
    });
    if (count === 0) throw AppError.notFound('Conversation not found');
  }
}

const addMs = (d: Date, ms: number) => new Date(d.getTime() + ms);
