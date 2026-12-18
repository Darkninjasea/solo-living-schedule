/**
 * Phase 5 health records. Every field the owner can enter is optional except what names the
 * record. Nothing here interprets a record medically; the only checks are typing mistakes
 * (a reading outside anything a person could have) and, in health-safety.ts, warning signs.
 */
import { toLocalDate } from './local-date.js';

/** The local (Manila) date of a stored instant. */
const localDay = (iso: string) => toLocalDate(new Date(iso));

export const HEALTH_RECORD_KINDS = [
  'conditions',
  'allergies',
  'medications',
  'readings',
  'symptoms',
  'appointments',
] as const;
export type HealthRecordKind = (typeof HEALTH_RECORD_KINDS)[number];

export const HEALTH_RECORD_LABELS: Record<HealthRecordKind, { one: string; many: string }> = {
  conditions: { one: 'Condition', many: 'Conditions' },
  allergies: { one: 'Allergy', many: 'Allergies' },
  medications: { one: 'Medication', many: 'Medications' },
  readings: { one: 'Reading', many: 'Readings' },
  symptoms: { one: 'Symptom', many: 'Symptoms' },
  appointments: { one: 'Appointment', many: 'Appointments' },
};

export const SEVERITIES = ['MILD', 'MODERATE', 'SEVERE'] as const;
export type Severity = (typeof SEVERITIES)[number];
export const SEVERITY_LABELS: Record<Severity, string> = {
  MILD: 'Mild',
  MODERATE: 'Moderate',
  SEVERE: 'Severe',
};

export const READING_TYPES = ['TEMPERATURE', 'BLOOD_PRESSURE', 'HEART_RATE', 'WEIGHT'] as const;
export type ReadingType = (typeof READING_TYPES)[number];
export const READING_LABELS: Record<ReadingType, { name: string; unit: string }> = {
  TEMPERATURE: { name: 'Temperature', unit: '°C' },
  BLOOD_PRESSURE: { name: 'Blood pressure', unit: 'mmHg' },
  HEART_RATE: { name: 'Heart rate', unit: 'bpm' },
  WEIGHT: { name: 'Weight', unit: 'kg' },
};

/**
 * What a reading can physically be. Anything outside is treated as a typing mistake and
 * refused; this says nothing about whether a reading is healthy.
 */
export const READING_LIMITS: Record<
  ReadingType,
  { min: number; max: number; min2?: number; max2?: number }
> = {
  TEMPERATURE: { min: 30, max: 45 },
  BLOOD_PRESSURE: { min: 50, max: 260, min2: 30, max2: 160 },
  HEART_RATE: { min: 20, max: 250 },
  WEIGHT: { min: 1, max: 500 },
};

export interface HealthConditionData {
  name: string;
  /** In the owner's words, e.g. "2019" or "since childhood". */
  since: string | null;
  active: boolean;
  notes: string | null;
}

export interface HealthAllergyData {
  name: string;
  reaction: string | null;
  severity: Severity | null;
  notes: string | null;
}

/** As the owner records it from a prescription or label. The app never suggests a dose. */
export interface HealthMedicationData {
  name: string;
  dose: string | null;
  schedule: string | null;
  prescribedBy: string | null;
  active: boolean;
  notes: string | null;
}

export interface HealthReadingData {
  type: ReadingType;
  /** Decimal string; systolic for blood pressure. */
  value: string;
  /** Diastolic for blood pressure; otherwise null. */
  value2: string | null;
  takenAt: string;
  notes: string | null;
}

export interface HealthSymptomData {
  name: string;
  startedOn: string;
  endedOn: string | null;
  severity: Severity | null;
  notes: string | null;
}

export interface HealthAppointmentData {
  title: string;
  at: string;
  provider: string | null;
  location: string | null;
  reason: string | null;
  /** Minutes before the appointment to remind; null for no reminder. */
  remindMinutesBefore: number | null;
  notes: string | null;
}

export interface HealthRecordDataMap {
  conditions: HealthConditionData;
  allergies: HealthAllergyData;
  medications: HealthMedicationData;
  readings: HealthReadingData;
  symptoms: HealthSymptomData;
  appointments: HealthAppointmentData;
}

export type HealthRecordSource = 'USER' | 'IMPORT';

export interface HealthRecordDTO<K extends HealthRecordKind = HealthRecordKind> {
  id: string;
  kind: K;
  /** Who entered it. AI output is never stored as a record; it lives in assessments. */
  source: HealthRecordSource;
  data: HealthRecordDataMap[K];
  createdAt: string;
  updatedAt: string;
}

export interface HealthProfileData {
  /** Past illnesses, operations and family history, in the owner's words. */
  history: string | null;
  wellnessGoals: string | null;
  notes: string | null;
}

export interface HealthProfileDTO extends HealthProfileData {
  updatedAt: string | null;
}

export const HEALTH_CONSENT_KINDS = ['AI_PROCESSING'] as const;
export type HealthConsentKind = (typeof HEALTH_CONSENT_KINDS)[number];

export interface HealthConsentDTO {
  kind: HealthConsentKind;
  granted: boolean;
  /** When the current choice was made. */
  decidedAt: string | null;
}

/** One line of a CSV export or summary: the record's date and a plain description. */
export function describeHealthRecord(r: HealthRecordDTO): {
  date: string;
  title: string;
  details: string;
} {
  const lines = (parts: Array<string | null | false | undefined>) =>
    parts.filter((p): p is string => Boolean(p)).join('; ');
  switch (r.kind) {
    case 'conditions': {
      const d = r.data as HealthConditionData;
      return {
        date: localDay(r.createdAt),
        title: d.name,
        details: lines([d.since && `since ${d.since}`, d.active ? 'current' : 'past', d.notes]),
      };
    }
    case 'allergies': {
      const d = r.data as HealthAllergyData;
      return {
        date: localDay(r.createdAt),
        title: d.name,
        details: lines([
          d.reaction,
          d.severity && SEVERITY_LABELS[d.severity].toLowerCase(),
          d.notes,
        ]),
      };
    }
    case 'medications': {
      const d = r.data as HealthMedicationData;
      return {
        date: localDay(r.createdAt),
        title: d.name,
        details: lines([
          d.dose,
          d.schedule,
          d.prescribedBy && `prescribed by ${d.prescribedBy}`,
          d.active ? 'taking now' : 'stopped',
          d.notes,
        ]),
      };
    }
    case 'readings': {
      const d = r.data as HealthReadingData;
      return {
        date: localDay(d.takenAt),
        title: READING_LABELS[d.type].name,
        details: lines([formatReading(d), d.notes]),
      };
    }
    case 'symptoms': {
      const d = r.data as HealthSymptomData;
      return {
        date: d.startedOn,
        title: d.name,
        details: lines([
          d.endedOn ? `until ${d.endedOn}` : 'ongoing',
          d.severity && SEVERITY_LABELS[d.severity].toLowerCase(),
          d.notes,
        ]),
      };
    }
    case 'appointments': {
      const d = r.data as HealthAppointmentData;
      return {
        date: localDay(d.at),
        title: d.title,
        details: lines([d.provider, d.location, d.reason, d.notes]),
      };
    }
  }
}

export function formatReading(d: Pick<HealthReadingData, 'type' | 'value' | 'value2'>): string {
  const unit = READING_LABELS[d.type].unit;
  return d.type === 'BLOOD_PRESSURE'
    ? `${d.value}/${d.value2 ?? '?'} ${unit}`
    : `${d.value} ${unit}`;
}

/** Quotes a CSV field when it needs it. */
export function csvField(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** The export of selected records, oldest first. */
export function healthRecordsCsv(records: HealthRecordDTO[]): string {
  const rows = records
    .map((r) => ({ r, ...describeHealthRecord(r) }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return [
    'type,date,name,details,entered_by',
    ...rows.map(({ r, date, title, details }) =>
      [
        HEALTH_RECORD_LABELS[r.kind].one,
        date,
        title,
        details,
        r.source === 'USER' ? 'you' : 'import',
      ]
        .map(csvField)
        .join(','),
    ),
  ].join('\r\n');
}

export interface HealthSummaryDTO {
  generatedAt: string;
  from: string;
  to: string;
  /** Plain text made from the owner's own records by the app, not by AI. */
  text: string;
}

/**
 * A summary to bring to an appointment, made only from what the owner recorded. Nothing is
 * interpreted; sections with nothing recorded are left out.
 */
export function appointmentSummaryText(
  records: HealthRecordDTO[],
  profile: HealthProfileData | null,
  from: string,
  to: string,
): string {
  const of = <K extends HealthRecordKind>(kind: K) =>
    records.filter((r): r is HealthRecordDTO<K> => r.kind === kind);
  const inRange = (date: string) => date >= from && date <= to;
  const sections: string[] = [];
  const section = (title: string, lines: string[]) => {
    if (lines.length > 0) sections.push([title, ...lines.map((l) => `- ${l}`)].join('\n'));
  };
  const line = (r: HealthRecordDTO) => {
    const d = describeHealthRecord(r);
    return d.details ? `${d.title} (${d.details})` : d.title;
  };

  section(
    `Symptoms (${from} to ${to})`,
    of('symptoms')
      .filter((r) => inRange(r.data.startedOn) || (!r.data.endedOn && r.data.startedOn <= to))
      .sort((a, b) => (a.data.startedOn < b.data.startedOn ? -1 : 1))
      .map((r) => `${r.data.startedOn}: ${line(r)}`),
  );
  const readings = of('readings').filter((r) => inRange(localDay(r.data.takenAt)));
  section(
    `Readings (${from} to ${to})`,
    READING_TYPES.flatMap((type) => {
      const list = readings
        .filter((r) => r.data.type === type)
        .sort((a, b) => (a.data.takenAt < b.data.takenAt ? -1 : 1));
      if (list.length === 0) return [];
      const latest = list.at(-1)!;
      return [
        `${READING_LABELS[type].name}: ${list.length} recorded; latest ${formatReading(latest.data)} on ${localDay(latest.data.takenAt)}`,
      ];
    }),
  );
  section(
    'Current conditions',
    of('conditions')
      .filter((r) => r.data.active)
      .map(line),
  );
  section('Allergies', of('allergies').map(line));
  section(
    'Medications I take',
    of('medications')
      .filter((r) => r.data.active)
      .map(line),
  );
  if (profile?.history) section('History', [profile.history]);
  if (sections.length === 0) return 'Nothing is recorded for this period.';
  return ['Made by the app from my own records. It is not a diagnosis.', ...sections].join('\n\n');
}
