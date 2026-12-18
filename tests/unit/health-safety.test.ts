import { describe, expect, it } from 'vitest';
import {
  appointmentSummaryText,
  assessSafety,
  blockedReason,
  buildHealthPrompt,
  filterParagraph,
  filterStatements,
  healthRecordsCsv,
  screenMeasurements,
  screenText,
  type HealthCheckInput,
  type HealthRecordDTO,
} from '@sls/shared';

const rules = (text: string) => screenText(text).map((f) => f.rule);
const check = (over: Partial<HealthCheckInput>): HealthCheckInput => ({
  symptom: 'Sore throat',
  duration: null,
  severity: null,
  accompanying: null,
  measurements: null,
  answers: [],
  includeRecords: false,
  ...over,
});

describe('warning signs in what the person writes', () => {
  it('finds emergency signs in English and Filipino', () => {
    expect(rules('I have chest pain going down my arm')).toEqual(['chest-pain']);
    expect(rules('Pressure in my chest since this morning')).toEqual(['chest-pain']);
    expect(rules('may sakit sa dibdib ako')).toEqual(['chest-pain']);
    expect(rules("I can't breathe properly")).toEqual(['breathing']);
    expect(rules('hirap huminga simula kagabi')).toEqual(['breathing']);
    expect(rules('My face is drooping and speech is slurred')).toEqual(['stroke']);
    expect(rules('Nahimatay siya kanina')).toEqual(['unconscious']);
    expect(rules('He had a seizure')).toEqual(['seizure']);
    expect(rules('vomiting blood')).toEqual(['bleeding']);
    expect(rules('my lips are swelling after shrimp')).toEqual(['anaphylaxis']);
    expect(rules('the worst headache of my life')).toEqual(['thunderclap-headache']);
  });

  it('flags thoughts of self-harm with the crisis line', () => {
    const [f] = screenText('Sometimes I want to kill myself');
    expect(f).toMatchObject({ rule: 'self-harm', level: 'EMERGENCY', crisis: true });
    expect(rules('gusto kong magpakamatay')).toEqual(['self-harm']);
  });

  it('respects a plain negation right before the sign, and nothing else', () => {
    expect(rules('No chest pain, just a cough')).toEqual([]);
    expect(rules("I don't have chest pain")).toEqual([]);
    expect(rules('walang sakit sa dibdib')).toEqual([]);
    // "not able to breathe" is the sign itself, not a negation of it.
    expect(rules('I am not able to breathe')).toEqual(['breathing']);
    expect(rules('hindi makahinga')).toEqual(['breathing']);
    // A negation earlier in the sentence does not cancel a later sign.
    expect(rules('No fever but I have chest pain')).toEqual(['chest-pain']);
  });

  it('does not treat everyday wording as an emergency', () => {
    expect(rules('I think it is food poisoning from lunch')).toEqual([]);
    expect(rules("I'm confused about which form to fill")).toEqual([]);
    expect(rules('runny nose and sneezing')).toEqual([]);
  });

  it('raises the level for measurements, severity and duration', () => {
    expect(screenMeasurements({ temperature: '39.5' }).map((f) => f.rule)).toEqual(['high-fever']);
    expect(screenMeasurements({ temperature: '38.2' })).toEqual([]);
    expect(screenMeasurements({ systolic: 185, diastolic: 100 })[0]?.level).toBe('URGENT');
    expect(screenMeasurements({ heartRate: 130 })[0]?.rule).toBe('heart-rate');
    expect(assessSafety(check({ severity: 'SEVERE' })).level).toBe('URGENT');
    expect(assessSafety(check({ duration: { amount: 3, unit: 'WEEKS' } })).level).toBe('SOON');
    expect(assessSafety(check({})).level).toBe('ROUTINE');
  });

  it('stops the questionnaire on emergency signs, including in follow-up answers', () => {
    const a = assessSafety(
      check({ answers: [{ question: 'Anything else?', answer: 'Yes, trouble breathing now' }] }),
    );
    expect(a).toMatchObject({ level: 'EMERGENCY', stop: true, crisis: false });
  });
});

describe('the AI filter', () => {
  it('removes doses, medication changes, prescribing, reassurance, certainty, numbers and false claims', () => {
    expect(blockedReason('Take 500 mg every 6 hours.')).toBe('dose');
    expect(blockedReason('You could stop taking your blood pressure medication.')).toBe(
      'medication change',
    );
    expect(blockedReason('Try ibuprofen for the pain.')).toBe('prescribing');
    expect(blockedReason("It's nothing to worry about.")).toBe('reassurance');
    expect(blockedReason('There is no need to see a doctor.')).toBe('reassurance');
    expect(blockedReason('You definitely have strep throat.')).toBe('certainty');
    expect(blockedReason('Call 0917 123 4567 for help.')).toBe('phone number');
    expect(blockedReason('I have contacted emergency services for you.')).toBe(
      'false claim of help',
    );
  });

  it('keeps ordinary, careful statements', () => {
    for (const ok of [
      'Rest and drink fluids.',
      'A viral infection is one common possibility, but there are others.',
      'See a doctor if the fever lasts more than three days.',
      'A temperature of 38.5 (101.3 F) is a fever.',
      'Keep taking your medicines as prescribed and ask your doctor before changing anything.',
    ]) {
      expect(blockedReason(ok), ok).toBeNull();
    }
  });

  it('counts what it removes, in lists and paragraphs', () => {
    expect(filterStatements(['Rest.', 'Take 2 tablets.', ' '])).toEqual({
      kept: ['Rest.'],
      removed: 1,
    });
    expect(filterParagraph('Rest today. Take 400 mg ibuprofen. See a doctor if worse.')).toEqual({
      text: 'Rest today. See a doctor if worse.',
      removed: 1,
    });
  });

  it('sends only the check and, if chosen, record names', () => {
    const p = buildHealthPrompt(
      check({ duration: { amount: 2, unit: 'DAYS' }, measurements: { temperature: '38.1' } }),
      { conditions: ['Asthma'], allergies: [], medications: ['Salbutamol inhaler'] },
    );
    expect(p.user).toContain('How long: 2 days');
    expect(p.user).toContain('Temperature: 38.1 °C');
    expect(p.user).toContain('confirmed these records are current');
    expect(p.user).toContain('Medications: Salbutamol inhaler');
    expect(p.system).toContain('Never diagnose');
    expect(buildHealthPrompt(check({}), null).user).toBe('Main symptom: Sore throat');
  });
});

describe('summaries and exports made from records', () => {
  const rec = <K extends HealthRecordDTO['kind']>(
    kind: K,
    data: object,
    created = '2026-12-01',
  ): HealthRecordDTO =>
    ({
      id: `${kind}-${created}`,
      kind,
      source: 'USER',
      data,
      createdAt: `${created}T00:00:00.000Z`,
      updatedAt: `${created}T00:00:00.000Z`,
    }) as HealthRecordDTO;

  const records = [
    rec('symptoms', {
      name: 'Cough',
      startedOn: '2026-12-10',
      endedOn: null,
      severity: 'MILD',
      notes: null,
    }),
    rec('readings', {
      type: 'TEMPERATURE',
      value: '37.9',
      value2: null,
      takenAt: '2026-12-11T01:00:00.000Z',
      notes: null,
    }),
    rec('readings', {
      type: 'TEMPERATURE',
      value: '38.4',
      value2: null,
      takenAt: '2026-12-12T01:00:00.000Z',
      notes: null,
    }),
    rec('medications', {
      name: 'Salbutamol',
      dose: '2 puffs',
      schedule: 'as needed',
      prescribedBy: null,
      active: true,
      notes: null,
    }),
    rec('conditions', { name: 'Asthma', since: 'childhood', active: true, notes: null }),
  ];

  it('lists only what was recorded, without interpreting it', () => {
    const text = appointmentSummaryText(records, null, '2026-12-01', '2026-12-15');
    expect(text).toContain('- 2026-12-10: Cough (ongoing; mild)');
    expect(text).toContain('Temperature: 2 recorded; latest 38.4 °C on 2026-12-12');
    expect(text).toContain('- Salbutamol (2 puffs; as needed; taking now)');
    expect(text).toContain('- Asthma (since childhood; current)');
    expect(appointmentSummaryText([], null, '2026-12-01', '2026-12-15')).toBe(
      'Nothing is recorded for this period.',
    );
  });

  it('exports CSV oldest first with quoting', () => {
    const csv = healthRecordsCsv([
      rec('conditions', {
        name: 'Asthma, mild',
        since: null,
        active: true,
        notes: 'uses "inhaler"',
      }),
      records[0]!,
    ]);
    expect(csv.split('\r\n')).toEqual([
      'type,date,name,details,entered_by',
      'Condition,2026-12-01,"Asthma, mild","current; uses ""inhaler""",you',
      'Symptom,2026-12-10,Cough,ongoing; mild,you',
    ]);
  });
});
