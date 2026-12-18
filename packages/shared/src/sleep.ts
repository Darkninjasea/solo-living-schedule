/**
 * Sleep (Phase 5): turning a night's clock times into durations across midnight, and the
 * descriptive analytics shared by the server, the web client and the Claude edition.
 *
 * A record belongs to the date you woke up. "Time in bed" runs from bedtime to waking;
 * "estimated sleep" runs from falling asleep (or bedtime, if not recorded) to waking, less any
 * minutes recorded awake in the night. Nothing here diagnoses anything, and sleep stages are
 * never estimated: they exist only on imported records whose file provided them.
 */
import {
  addDays,
  diffDays,
  toLocalTime,
  zonedTimeToUtc,
  type LocalDate,
  type LocalTime,
} from './local-date.js';

export const ROOM_CONDITIONS = ['COMFORTABLE', 'TOO_HOT', 'TOO_COLD', 'NOISY', 'BRIGHT'] as const;
export type RoomCondition = (typeof ROOM_CONDITIONS)[number];
export const ROOM_CONDITION_LABELS: Record<RoomCondition, string> = {
  COMFORTABLE: 'Comfortable',
  TOO_HOT: 'Too hot',
  TOO_COLD: 'Too cold',
  NOISY: 'Noisy',
  BRIGHT: 'Too bright',
};

/** Optional things recorded about the day before a night. NULL means "not recorded". */
export interface SleepFactors {
  caffeineCups: number | null;
  exerciseMinutes: number | null;
  /** 1 (calm) to 5 (very stressed). */
  stress: number | null;
  screenMinutes: number | null;
  lateMeal: boolean | null;
  room: RoomCondition[] | null;
  alcoholDrinks: number | null;
}

export const EMPTY_FACTORS: SleepFactors = {
  caffeineCups: null,
  exerciseMinutes: null,
  stress: null,
  screenMinutes: null,
  lateMeal: null,
  room: null,
  alcoholDrinks: null,
};

export interface SleepTimesInput {
  /** The date you woke up. */
  date: LocalDate;
  bedtime: LocalTime;
  /** When you think you fell asleep; null if not recorded. */
  asleepTime: LocalTime | null;
  wakeTime: LocalTime;
  /** Minutes awake during the night, if recorded. */
  awakeMinutes: number | null;
}

export interface SleepSession {
  bedAt: Date;
  asleepAt: Date | null;
  wakeAt: Date;
  inBedMinutes: number;
  sleepMinutes: number;
}

export type SleepSessionResult =
  | { ok: true; session: SleepSession }
  | { ok: false; path: 'bedtime' | 'asleepTime' | 'awakeMinutes'; message: string };

const MINUTE = 60_000;

/**
 * Bedtime and falling asleep are placed on the evening before the wake-up date when the clock
 * time is later than the wake-up time (23:30 → 07:00), and on the wake-up date otherwise
 * (01:30 → 09:00). A session therefore always ends at the wake-up time and lasts under 24 hours.
 */
export function computeSleepSession(input: SleepTimesInput, timeZone: string): SleepSessionResult {
  const wakeAt = zonedTimeToUtc(input.date, input.wakeTime, timeZone);
  const place = (time: LocalTime) => {
    const sameDay = zonedTimeToUtc(input.date, time, timeZone);
    return sameDay >= wakeAt ? zonedTimeToUtc(addDays(input.date, -1), time, timeZone) : sameDay;
  };
  const bedAt = place(input.bedtime);
  const inBedMinutes = Math.round((wakeAt.getTime() - bedAt.getTime()) / MINUTE);
  if (inBedMinutes < 1) {
    return { ok: false, path: 'bedtime', message: 'Bedtime must be before waking up' };
  }
  let asleepAt: Date | null = null;
  if (input.asleepTime !== null) {
    asleepAt = place(input.asleepTime);
    if (asleepAt < bedAt) {
      return {
        ok: false,
        path: 'asleepTime',
        message: "Falling asleep can't be before going to bed",
      };
    }
  }
  const fromSleep = Math.round((wakeAt.getTime() - (asleepAt ?? bedAt).getTime()) / MINUTE);
  const awake = input.awakeMinutes ?? 0;
  if (awake > fromSleep) {
    return {
      ok: false,
      path: 'awakeMinutes',
      message: 'More minutes awake than the time between falling asleep and waking',
    };
  }
  return {
    ok: true,
    session: { bedAt, asleepAt, wakeAt, inBedMinutes, sleepMinutes: fromSleep - awake },
  };
}

/** "7h 05m", "45m". */
export function formatSleepMinutes(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  const rest = m % 60;
  if (h === 0) return `${rest}m`;
  return `${h}h ${String(rest).padStart(2, '0')}m`;
}

// ── Analytics ───────────────────────────────────────────────────────────────

export interface SleepRecordForAnalytics {
  date: LocalDate;
  bedAt: Date;
  wakeAt: Date;
  inBedMinutes: number;
  sleepMinutes: number;
  quality: number | null;
  energy: number | null;
  napMinutes: number | null;
  factors: SleepFactors | null;
}

export interface SleepGoalSettings {
  bedtime: LocalTime | null;
  wakeTime: LocalTime | null;
  durationMinutes: number | null;
}

export interface SleepObservation {
  factor: string;
  /** "nights with caffeine" */
  label: string;
  withNights: number;
  withoutNights: number;
  withAvgSleepMinutes: number;
  withoutAvgSleepMinutes: number;
  withAvgQuality: number | null;
  withoutAvgQuality: number | null;
}

export interface SleepAnalytics {
  today: LocalDate;
  lastNight: {
    date: LocalDate;
    sleepMinutes: number;
    inBedMinutes: number;
    quality: number | null;
  } | null;
  week: {
    nights: number;
    avgSleepMinutes: number | null;
    avgInBedMinutes: number | null;
    avgQuality: number | null;
    avgEnergy: number | null;
  };
  previousWeek: { nights: number; avgSleepMinutes: number | null; avgQuality: number | null };
  /** The last 30 days, oldest first; null where nothing was recorded. */
  days: Array<{
    date: LocalDate;
    sleepMinutes: number | null;
    inBedMinutes: number | null;
    quality: number | null;
    napMinutes: number | null;
  }>;
  /** Eight 7-day blocks ending today, oldest first. */
  weeks: Array<{
    start: LocalDate;
    end: LocalDate;
    nights: number;
    avgSleepMinutes: number | null;
  }>;
  /** Over the last 14 nights. Spread is the circular standard deviation, in minutes. */
  consistency: {
    nights: number;
    avgBedtime: LocalTime | null;
    avgWakeTime: LocalTime | null;
    bedtimeSpreadMinutes: number | null;
    wakeSpreadMinutes: number | null;
  };
  /** Over the last 7 nights. */
  goal: {
    durationMinutes: number | null;
    nightsMet: number;
    nightsLogged: number;
    /** Nights within 30 minutes of both preferred times, of those logged. */
    onScheduleNights: number | null;
  };
  naps: Array<{ date: LocalDate; minutes: number }>;
  observations: SleepObservation[];
  /** Days in the last 14 with no record. */
  missingDays: number;
}

const avg = (values: number[]): number | null =>
  values.length === 0 ? null : Math.round(values.reduce((s, v) => s + v, 0) / values.length);
const avg1 = (values: number[]): number | null =>
  values.length === 0
    ? null
    : Math.round((values.reduce((s, v) => s + v, 0) / values.length) * 10) / 10;

const minutesOf = (t: LocalTime) => {
  const [h, m] = t.split(':').map(Number);
  return h! * 60 + m!;
};
const timeOf = (minutes: number): LocalTime => {
  const m = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
/** Shortest distance between two clock times, in minutes (23:50 and 00:10 are 20 apart). */
export const clockDistance = (a: LocalTime, b: LocalTime) => {
  const d = Math.abs(minutesOf(a) - minutesOf(b)) % 1440;
  return Math.min(d, 1440 - d);
};

/** Mean and spread of clock times on a 24-hour circle, so 23:30 and 00:30 average to midnight. */
export function circularTimeStats(times: LocalTime[]): { mean: LocalTime; spread: number } | null {
  if (times.length === 0) return null;
  let x = 0;
  let y = 0;
  for (const t of times) {
    const angle = (minutesOf(t) / 1440) * 2 * Math.PI;
    x += Math.cos(angle);
    y += Math.sin(angle);
  }
  x /= times.length;
  y /= times.length;
  const r = Math.min(1, Math.sqrt(x * x + y * y));
  const meanAngle = Math.atan2(y, x);
  const spread = r === 0 ? 720 : r >= 1 ? 0 : Math.sqrt(-2 * Math.log(r)) * (1440 / (2 * Math.PI));
  return { mean: timeOf((meanAngle / (2 * Math.PI)) * 1440), spread: Math.round(spread) };
}

const FACTOR_RULES: Array<{
  factor: string;
  label: string;
  recorded: (f: SleepFactors) => boolean;
  present: (f: SleepFactors) => boolean;
}> = [
  {
    factor: 'caffeine',
    label: 'nights after caffeine',
    recorded: (f) => f.caffeineCups !== null,
    present: (f) => (f.caffeineCups ?? 0) > 0,
  },
  {
    factor: 'exercise',
    label: 'nights after exercise',
    recorded: (f) => f.exerciseMinutes !== null,
    present: (f) => (f.exerciseMinutes ?? 0) > 0,
  },
  {
    factor: 'stress',
    label: 'nights after a stressful day (4 or 5)',
    recorded: (f) => f.stress !== null,
    present: (f) => (f.stress ?? 0) >= 4,
  },
  {
    factor: 'screens',
    label: 'nights with an hour or more of screens before bed',
    recorded: (f) => f.screenMinutes !== null,
    present: (f) => (f.screenMinutes ?? 0) >= 60,
  },
  {
    factor: 'lateMeal',
    label: 'nights after a late meal',
    recorded: (f) => f.lateMeal !== null,
    present: (f) => f.lateMeal === true,
  },
  {
    factor: 'alcohol',
    label: 'nights after alcohol',
    recorded: (f) => f.alcoholDrinks !== null,
    present: (f) => (f.alcoholDrinks ?? 0) > 0,
  },
  {
    factor: 'room',
    label: 'nights when the room was hot, cold, noisy or bright',
    recorded: (f) => f.room !== null && f.room.length > 0,
    present: (f) => (f.room ?? []).some((r) => r !== 'COMFORTABLE'),
  },
];

/** Fewest nights on each side before a factor is compared at all. */
export const MIN_OBSERVATION_NIGHTS = 3;

export function sleepAnalytics(
  records: SleepRecordForAnalytics[],
  goal: SleepGoalSettings,
  today: LocalDate,
  timeZone: string,
): SleepAnalytics {
  const byDate = new Map<LocalDate, SleepRecordForAnalytics>();
  // One night per date: if two exist (an import and a manual entry), keep the longer.
  for (const r of records) {
    const existing = byDate.get(r.date);
    if (!existing || r.sleepMinutes > existing.sleepMinutes) byDate.set(r.date, r);
  }
  const inRange = (from: LocalDate, to: LocalDate) =>
    [...byDate.values()].filter((r) => r.date >= from && r.date <= to);

  const last = byDate.get(today) ?? byDate.get(addDays(today, -1)) ?? null;
  const week = inRange(addDays(today, -6), today);
  const prev = inRange(addDays(today, -13), addDays(today, -7));
  const recent14 = inRange(addDays(today, -13), today);

  const days = Array.from({ length: 30 }, (_, i) => {
    const date = addDays(today, i - 29);
    const r = byDate.get(date);
    return {
      date,
      sleepMinutes: r?.sleepMinutes ?? null,
      inBedMinutes: r?.inBedMinutes ?? null,
      quality: r?.quality ?? null,
      napMinutes: r?.napMinutes ?? null,
    };
  });
  const weeks = Array.from({ length: 8 }, (_, i) => {
    const end = addDays(today, -7 * (7 - i));
    const start = addDays(end, -6);
    const nights = inRange(start, end);
    return {
      start,
      end,
      nights: nights.length,
      avgSleepMinutes: avg(nights.map((n) => n.sleepMinutes)),
    };
  });

  const bed = circularTimeStats(recent14.map((r) => toLocalTime(r.bedAt, timeZone)));
  const wake = circularTimeStats(recent14.map((r) => toLocalTime(r.wakeAt, timeZone)));
  const enough = recent14.length >= 3;

  let onSchedule: number | null = null;
  if (goal.bedtime && goal.wakeTime) {
    onSchedule = week.filter(
      (r) =>
        clockDistance(toLocalTime(r.bedAt, timeZone), goal.bedtime!) <= 30 &&
        clockDistance(toLocalTime(r.wakeAt, timeZone), goal.wakeTime!) <= 30,
    ).length;
  }

  const sixty = inRange(addDays(today, -59), today);
  const observations: SleepObservation[] = [];
  for (const rule of FACTOR_RULES) {
    const recorded = sixty.filter((r) => r.factors && rule.recorded(r.factors));
    const withF = recorded.filter((r) => rule.present(r.factors!));
    const without = recorded.filter((r) => !rule.present(r.factors!));
    if (withF.length < MIN_OBSERVATION_NIGHTS || without.length < MIN_OBSERVATION_NIGHTS) continue;
    const q = (list: SleepRecordForAnalytics[]) =>
      avg1(list.filter((r) => r.quality !== null).map((r) => r.quality!));
    observations.push({
      factor: rule.factor,
      label: rule.label,
      withNights: withF.length,
      withoutNights: without.length,
      withAvgSleepMinutes: avg(withF.map((r) => r.sleepMinutes))!,
      withoutAvgSleepMinutes: avg(without.map((r) => r.sleepMinutes))!,
      withAvgQuality: q(withF),
      withoutAvgQuality: q(without),
    });
  }

  return {
    today,
    lastNight: last
      ? {
          date: last.date,
          sleepMinutes: last.sleepMinutes,
          inBedMinutes: last.inBedMinutes,
          quality: last.quality,
        }
      : null,
    week: {
      nights: week.length,
      avgSleepMinutes: avg(week.map((r) => r.sleepMinutes)),
      avgInBedMinutes: avg(week.map((r) => r.inBedMinutes)),
      avgQuality: avg1(week.filter((r) => r.quality !== null).map((r) => r.quality!)),
      avgEnergy: avg1(week.filter((r) => r.energy !== null).map((r) => r.energy!)),
    },
    previousWeek: {
      nights: prev.length,
      avgSleepMinutes: avg(prev.map((r) => r.sleepMinutes)),
      avgQuality: avg1(prev.filter((r) => r.quality !== null).map((r) => r.quality!)),
    },
    days,
    weeks,
    consistency: {
      nights: recent14.length,
      avgBedtime: enough ? (bed?.mean ?? null) : null,
      avgWakeTime: enough ? (wake?.mean ?? null) : null,
      bedtimeSpreadMinutes: enough ? (bed?.spread ?? null) : null,
      wakeSpreadMinutes: enough ? (wake?.spread ?? null) : null,
    },
    goal: {
      durationMinutes: goal.durationMinutes,
      nightsMet:
        goal.durationMinutes === null
          ? 0
          : week.filter((r) => r.sleepMinutes >= goal.durationMinutes!).length,
      nightsLogged: week.length,
      onScheduleNights: onSchedule,
    },
    naps: inRange(addDays(today, -13), today)
      .filter((r) => (r.napMinutes ?? 0) > 0)
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((r) => ({ date: r.date, minutes: r.napMinutes! })),
    observations,
    missingDays: 14 - recent14.length,
  };
}

/** A reminder's due dates: the days of the week it's on, in a range. */
export function sleepReminderDates(
  weekdays: number[],
  from: LocalDate,
  to: LocalDate,
): LocalDate[] {
  const result: LocalDate[] = [];
  for (let d = from; diffDays(d, to) >= 0; d = addDays(d, 1)) {
    const day = new Date(`${d}T00:00:00Z`).getUTCDay();
    if (weekdays.length === 0 || weekdays.includes(day)) result.push(d);
  }
  return result;
}

// ── Imports and integrations ────────────────────────────────────────────────

/**
 * Where sleep data can come from. Only the file import is built; the others are listed so the
 * page can say plainly that they are not available, rather than pretend.
 */
export const SLEEP_INTEGRATIONS = [
  { id: 'file', name: 'CSV file', available: true },
  { id: 'apple-health', name: 'Apple Health', available: false },
  { id: 'health-connect', name: 'Google Health Connect', available: false },
  { id: 'wearable', name: 'Smartwatches and fitness devices', available: false },
] as const;

export const SLEEP_CSV_COLUMNS = [
  'date',
  'bedtime',
  'asleep',
  'wake',
  'awakenings',
  'awake_minutes',
  'quality',
  'rem_minutes',
  'deep_minutes',
  'light_minutes',
  'notes',
] as const;

export interface ParsedSleepRow {
  row: number;
  date: LocalDate;
  bedtime: LocalTime;
  asleepTime: LocalTime | null;
  wakeTime: LocalTime;
  awakenings: number | null;
  awakeMinutes: number | null;
  quality: number | null;
  remMinutes: number | null;
  deepMinutes: number | null;
  lightMinutes: number | null;
  notes: string | null;
}

/** Splits CSV text into rows of fields, honouring quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let field = '';
  let row: string[] = [];
  let quoted = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(field);
      if (row.some((f) => f.trim() !== '')) rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f.trim() !== '')) rows.push(row);
  return rows;
}

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Reads a sleep CSV with a header row. Required columns: date (the wake-up date), bedtime, wake.
 * Everything else is optional. Rows that can't be read are returned with a reason, never guessed.
 */
export function parseSleepCsv(text: string): {
  rows: ParsedSleepRow[];
  errors: Array<{ row: number; reason: string }>;
} {
  const table = parseCsv(text);
  const errors: Array<{ row: number; reason: string }> = [];
  if (table.length === 0) return { rows: [], errors: [{ row: 0, reason: 'The file is empty' }] };
  const header = table[0]!.map((h) => h.trim().toLowerCase());
  const col = (name: string) => header.indexOf(name);
  for (const required of ['date', 'bedtime', 'wake']) {
    if (col(required) < 0) {
      return { rows: [], errors: [{ row: 1, reason: `Missing the "${required}" column` }] };
    }
  }
  const rows: ParsedSleepRow[] = [];
  table.slice(1).forEach((cells, i) => {
    const rowNumber = i + 2;
    const get = (name: string) => {
      const index = col(name);
      const v = index < 0 ? '' : (cells[index] ?? '').trim();
      return v === '' ? null : v;
    };
    const int = (name: string, max: number): number | null | 'bad' => {
      const v = get(name);
      if (v === null) return null;
      if (!/^\d+$/.test(v) || Number(v) > max) return 'bad';
      return Number(v);
    };
    const date = get('date');
    const bedtime = get('bedtime');
    const wake = get('wake');
    const asleep = get('asleep');
    if (!date || !DATE_RE.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) {
      errors.push({ row: rowNumber, reason: 'The date must look like 2026-12-15' });
      return;
    }
    if (!bedtime || !TIME_RE.test(bedtime) || !wake || !TIME_RE.test(wake)) {
      errors.push({ row: rowNumber, reason: 'Bedtime and wake must be 24-hour times like 23:30' });
      return;
    }
    if (asleep !== null && !TIME_RE.test(asleep)) {
      errors.push({ row: rowNumber, reason: 'Asleep must be a 24-hour time like 23:45' });
      return;
    }
    const numbers = {
      awakenings: int('awakenings', 50),
      awakeMinutes: int('awake_minutes', 720),
      quality: int('quality', 5),
      remMinutes: int('rem_minutes', 960),
      deepMinutes: int('deep_minutes', 960),
      lightMinutes: int('light_minutes', 960),
    };
    const bad = Object.entries(numbers).find(([, v]) => v === 'bad');
    if (bad) {
      errors.push({ row: rowNumber, reason: `"${bad[0]}" must be a whole number in range` });
      return;
    }
    if (numbers.quality === 0) {
      errors.push({ row: rowNumber, reason: 'Quality must be 1 to 5' });
      return;
    }
    rows.push({
      row: rowNumber,
      date,
      bedtime,
      asleepTime: asleep,
      wakeTime: wake,
      ...(numbers as Omit<
        ParsedSleepRow,
        'row' | 'date' | 'bedtime' | 'asleepTime' | 'wakeTime' | 'notes'
      >),
      notes: get('notes')?.slice(0, 1000) ?? null,
    });
  });
  return { rows, errors };
}
