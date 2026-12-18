import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  addDays,
  todayLocal,
  zonedTimeToUtc,
  type HealthCheckResultDTO,
  type HealthRecordDTO,
} from '@sls/shared';
import type { HealthAiProvider } from '../../server/src/modules/health/health-ai.ts';
import { createHealthAiProvider } from '../../server/src/modules/health/health-ai.ts';
import {
  ApiClient,
  createHarness,
  createOtherUser,
  resetDatabase,
  setupOwner,
  type TestHarness,
} from './helpers.ts';

/** A stand-in AI that records what it was sent and answers with whatever the test sets. */
class StubAi implements HealthAiProvider {
  readonly name = 'anthropic' as const;
  prompts: Array<{ system: string; user: string }> = [];
  answer: unknown = null;
  fail = false;
  async complete(prompt: { system: string; user: string }) {
    this.prompts.push(prompt);
    if (this.fail) throw new Error('down');
    return this.answer;
  }
}

const goodAnswer = {
  summary: 'You have had a sore throat and a mild fever for two days.',
  followUpQuestions: ['Do you have a cough?', 'Is it hard to swallow?'],
  possibleCauses: [
    { name: 'A viral throat infection', explanation: 'Common, and often settles in a week.' },
    { name: 'Strep throat', explanation: 'You definitely have strep throat.' },
  ],
  warningSigns: ['Trouble swallowing saliva', 'Take 500 mg paracetamol every 6 hours'],
  careLevel: 'ROUTINE',
  careAdvice: 'Rest and drink fluids. It is nothing to worry about.',
  selfCare: ['Rest', 'Warm drinks', 'Try ibuprofen for the pain'],
  appointmentSummary: 'I have had a sore throat for two days with a mild fever.',
  uncertainty: 'I cannot examine you, so this may be wrong.',
};

describe('health records and the Health Checker', () => {
  let h: TestHarness;
  let client: ApiClient;
  const ai = new StubAi();
  const today = todayLocal();

  beforeAll(() => {
    h = createHarness({}, { healthAi: ai });
  });
  beforeEach(async () => {
    await resetDatabase(h.prisma);
    ai.prompts = [];
    ai.answer = goodAnswer;
    ai.fail = false;
    client = new ApiClient(h.app);
    await setupOwner(client);
  });
  afterAll(() => h.close());

  const check = (input: Record<string, unknown>, conversationId: string | null = null) =>
    client.post('/health/ai/check', {
      conversationId,
      input: { symptom: 'Sore throat', ...input },
    });

  it('keeps every record encrypted at rest, and corrects and deletes them', async () => {
    const cond = await client.post('/health/conditions', { name: 'Asthma', since: 'childhood' });
    expect(cond.status).toBe(201);
    expect(cond.body.record).toMatchObject({
      kind: 'conditions',
      source: 'USER',
      data: { name: 'Asthma', since: 'childhood', active: true, notes: null },
    });
    const stored = await h.prisma.healthCondition.findUniqueOrThrow({
      where: { id: cond.body.record.id },
    });
    expect(stored.dataSealed).toMatch(/^v1\./);
    expect(stored.dataSealed).not.toContain('Asthma');

    const reading = await client.post('/health/readings', {
      type: 'BLOOD_PRESSURE',
      value: '128',
      value2: '82',
      date: today,
      time: '00:00',
    });
    expect(reading.status).toBe(201);
    const r = reading.body.record as HealthRecordDTO<'readings'>;
    expect(r.data).toMatchObject({ type: 'BLOOD_PRESSURE', value: '128', value2: '82' });
    expect(r.data.takenAt).toBe(zonedTimeToUtc(today, '00:00', 'Asia/Manila').toISOString());
    const sealedReading = await h.prisma.healthReading.findUniqueOrThrow({ where: { id: r.id } });
    expect(sealedReading.dataSealed).not.toContain('128');

    // Typing mistakes and future dates are refused.
    const bad = await client.post('/health/readings', {
      type: 'TEMPERATURE',
      value: '375',
      date: today,
      time: '08:00',
    });
    expect(bad.status).toBe(400);
    const bp = await client.post('/health/readings', {
      type: 'BLOOD_PRESSURE',
      value: '80',
      value2: '120',
      date: today,
      time: '00:00',
    });
    expect(bp.body.error.details[0]).toMatchObject({ path: 'value2' });
    const future = await client.post('/health/symptoms', {
      name: 'Cough',
      startedOn: addDays(today, 1),
    });
    expect(future.status).toBe(400);

    const fixed = await client.patch(`/health/conditions/${cond.body.record.id}`, {
      name: 'Asthma',
      since: '2001',
      active: false,
    });
    expect(fixed.body.record.data).toMatchObject({ since: '2001', active: false });
    expect((await client.delete(`/health/records/${cond.body.record.id}`)).status).toBe(204);
    expect((await client.delete(`/health/records/${cond.body.record.id}`)).status).toBe(404);
    expect((await client.get('/health/conditions')).body.items).toEqual([]);
  });

  it("never shows or changes another person's records", async () => {
    const other = await createOtherUser(h.prisma);
    const theirs = await h.prisma.healthAllergy.create({
      data: { userId: other.id, dataSealed: 'v1.x.y.z' },
    });
    expect((await client.get('/health/allergies')).body.items).toEqual([]);
    expect((await client.delete(`/health/records/${theirs.id}`)).status).toBe(404);
    expect((await client.patch(`/health/allergies/${theirs.id}`, { name: 'Peanuts' })).status).toBe(
      404,
    );
    await h.prisma.user.delete({ where: { id: other.id } });
  });

  it('stops at emergency signs without contacting the AI, and shows the configured guidance', async () => {
    await client.post('/health/consents', { kind: 'AI_PROCESSING', granted: true });
    const res = await check({ symptom: 'Crushing chest pain and sweating' });
    expect(res.status).toBe(201);
    const result = res.body.result as HealthCheckResultDTO;
    expect(result).toMatchObject({
      source: 'RULES',
      aiStatus: 'STOPPED_FOR_SAFETY',
      careLevel: 'EMERGENCY',
      followUpQuestions: [],
      emergency: { number: '911', crisis: false, crisisLine: null },
    });
    expect(result.findings[0]?.rule).toBe('chest-pain');
    expect(ai.prompts).toHaveLength(0);

    const crisis = (await check({ symptom: 'I want to end my life' })).body
      .result as HealthCheckResultDTO;
    expect(crisis.emergency).toMatchObject({
      crisis: true,
      crisisLine: expect.stringContaining('1553'),
    });
  });

  it('uses the AI only with consent, filters its answer, and never lowers the rules', async () => {
    // Without consent: rule-based result, nothing sent.
    const before = (await check({ duration: { amount: 2, unit: 'DAYS' } })).body
      .result as HealthCheckResultDTO;
    expect(before).toMatchObject({ source: 'RULES', aiStatus: 'NO_CONSENT', careLevel: 'ROUTINE' });
    expect(before.appointmentSummary).toBe('Sore throat, for 2 days.');
    expect(ai.prompts).toHaveLength(0);

    await client.post('/health/consents', { kind: 'AI_PROCESSING', granted: true });
    await client.post('/health/medications', { name: 'Salbutamol inhaler', dose: '2 puffs' });
    const res = await check({
      duration: { amount: 2, unit: 'DAYS' },
      measurements: { temperature: '37.9' },
      includeRecords: true,
    });
    const result = res.body.result as HealthCheckResultDTO;
    expect(result).toMatchObject({ source: 'AI', aiStatus: 'USED', usedRecords: true });
    expect(result.possibleCauses.map((c) => c.name)).toEqual(['A viral throat infection']);
    expect(result.warningSigns).toEqual(['Trouble swallowing saliva']);
    expect(result.careAdvice).toBe('Rest and drink fluids.');
    expect(result.selfCare).toEqual(['Rest', 'Warm drinks']);
    expect(result.removedStatements).toBe(4);
    expect(result.followUpQuestions).toHaveLength(2);

    // Only the check itself and record names went to the AI: not the dose, not the account.
    const sent = ai.prompts[0]!.user;
    expect(sent).toContain('Medications: Salbutamol inhaler');
    expect(sent).not.toContain('2 puffs');
    expect(sent).not.toMatch(/ana@example|Ana/);

    // The AI saying ROUTINE cannot lower a severe symptom.
    const severe = (await check({ severity: 'SEVERE' })).body.result as HealthCheckResultDTO;
    expect(severe).toMatchObject({ source: 'AI', careLevel: 'URGENT' });

    // An unusable or failed answer falls back to the rules, labelled as such.
    ai.answer = { careLevel: 'SOMETIMES' };
    expect((await check({})).body.result).toMatchObject({ source: 'RULES', aiStatus: 'FAILED' });
    ai.fail = true;
    expect((await check({})).body.result).toMatchObject({ source: 'RULES', aiStatus: 'FAILED' });

    // Withdrawing consent stops it again.
    ai.fail = false;
    await client.post('/health/consents', { kind: 'AI_PROCESSING', granted: false });
    expect((await check({})).body.result.aiStatus).toBe('NO_CONSENT');
  });

  it('keeps the conversation, with each answer dated, and deletes it', async () => {
    await client.post('/health/consents', { kind: 'AI_PROCESSING', granted: true });
    const first = (await check({})).body.result as HealthCheckResultDTO;
    const second = (
      await check(
        { answers: [{ question: 'Do you have a cough?', answer: 'Yes, a dry one' }] },
        first.conversationId,
      )
    ).body.result as HealthCheckResultDTO;
    expect(second.conversationId).toBe(first.conversationId);

    const list = await client.get('/health/ai/history');
    expect(list.body.items).toEqual([
      expect.objectContaining({
        id: first.conversationId,
        title: 'Sore throat',
        lastCareLevel: 'ROUTINE',
      }),
    ]);
    const detail = await client.get(`/health/ai/history/${first.conversationId}`);
    expect(detail.body.messages.map((m: { role: string }) => m.role)).toEqual([
      'USER',
      'ASSISTANT',
      'USER',
      'ASSISTANT',
    ]);
    expect(detail.body.messages[2].input.answers[0].answer).toBe('Yes, a dry one');
    const stored = await h.prisma.healthAiMessage.findFirstOrThrow();
    expect(stored.dataSealed).not.toContain('Sore throat');

    expect((await client.delete(`/health/ai/history/${first.conversationId}`)).status).toBe(204);
    expect((await client.get('/health/ai/history')).body.items).toEqual([]);
    expect(await h.prisma.healthAssessment.count()).toBe(0);
  });

  it('exports selected records, summarises them for an appointment, and reminds without details', async () => {
    await client.post('/health/symptoms', {
      name: 'Headache',
      startedOn: addDays(today, -3),
      severity: 'MILD',
    });
    await client.post('/health/conditions', { name: 'Migraine' });
    const csv = await client.get(
      `/health/reports?kinds=symptoms&from=${addDays(today, -7)}&to=${today}`,
    );
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.text.split('\r\n')).toEqual([
      'type,date,name,details,entered_by',
      `Symptom,${addDays(today, -3)},Headache,ongoing; mild,you`,
    ]);

    const summary = await client.get(`/health/summary?from=${addDays(today, -7)}&to=${today}`);
    expect(summary.body.summary.text).toContain('Headache (ongoing; mild)');
    expect(summary.body.summary.text).toContain('- Migraine (current)');

    const appt = await client.post('/health/appointments', {
      title: 'Psychiatrist follow-up',
      date: addDays(today, 2),
      time: '15:00',
      remindMinutesBefore: 120,
    });
    const at = zonedTimeToUtc(addDays(today, 2), '15:00', 'Asia/Manila');
    const notices = await h.services.health.notices(
      appt.body.record ? (await h.prisma.user.findFirstOrThrow()).id : '',
      new Date(at.getTime() - 3 * 3_600_000),
      new Date(at.getTime() - 1 * 3_600_000),
    );
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({
      type: 'HEALTH_REMINDER',
      title: 'Health appointment',
      link: '/health',
    });
    expect(JSON.stringify(notices[0])).not.toContain('Psychiatrist');

    const widget = await h.services.health.widget(
      (await h.prisma.user.findFirstOrThrow()).id,
      new Date(),
    );
    expect(widget).toMatchObject({ ongoingSymptoms: 1, activeMedications: 0 });
    expect(widget.appointments[0]?.title).toBe('Psychiatrist follow-up');

    expect((await client.delete('/health/data')).status).toBe(204);
    expect((await client.get('/health/symptoms')).body.items).toEqual([]);
    expect((await client.get('/health/appointments')).body.items).toEqual([]);
  });
});

describe('the Anthropic provider', () => {
  it('keeps the key on the server and reads the JSON from the reply', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const provider = createHealthAiProvider(
      { provider: 'anthropic', apiKey: 'sk-test', model: 'claude-sonnet-5-5' },
      async (url, init) => {
        calls.push({ url, init });
        return new Response(
          JSON.stringify({ content: [{ type: 'text', text: 'Here it is: {"careLevel":"SOON"}' }] }),
          { status: 200 },
        );
      },
    );
    expect(await provider!.complete({ system: 's', user: 'u' })).toEqual({ careLevel: 'SOON' });
    const headers = calls[0]!.init.headers as Record<string, string>;
    expect(calls[0]!.url).toBe('https://api.anthropic.com/v1/messages');
    expect(headers['x-api-key']).toBe('sk-test');
    expect(JSON.parse(calls[0]!.init.body as string)).toMatchObject({
      model: 'claude-sonnet-5-5',
      system: 's',
      messages: [{ role: 'user', content: 'u' }],
    });
    expect(createHealthAiProvider({ provider: 'none', apiKey: undefined, model: 'x' })).toBeNull();
  });
});
