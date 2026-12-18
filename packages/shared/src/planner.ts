/**
 * The rule-based planner behind the Command Center's command box. It understands short
 * instructions ("move the workout to 6 PM", "add dentist tomorrow at 3pm for 1 hour", "find a free
 * hour tomorrow afternoon") without any AI service. It only proposes: the screen shows what it
 * understood, and nothing changes until a person confirms.
 */
import { addDays, weekdayOf, type LocalDate, type LocalTime } from './local-date.js';

export type DayPart = 'morning' | 'afternoon' | 'evening' | 'day';

export type PlannerCommand =
  | { kind: 'move'; target: string; date: LocalDate | null; time: LocalTime | null }
  | {
      kind: 'add';
      title: string;
      date: LocalDate;
      time: LocalTime | null;
      durationMinutes: number;
    }
  | { kind: 'task'; title: string; date: LocalDate | null }
  | {
      kind: 'status';
      target: string;
      date: LocalDate | null;
      status: 'COMPLETED' | 'POSTPONED' | 'CANCELLED';
    }
  | { kind: 'free'; date: LocalDate; part: DayPart; minutes: number }
  | { kind: 'unknown'; text: string };

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const pad = (n: number) => String(n).padStart(2, '0');

/** Finds and removes a date phrase; returns the date and the rest of the text. */
function takeDate(text: string, today: LocalDate): { date: LocalDate | null; rest: string } {
  const rules: Array<[RegExp, (m: RegExpMatchArray) => LocalDate | null]> = [
    [/\b(\d{4})-(\d{2})-(\d{2})\b/, (m) => `${m[1]}-${m[2]}-${m[3]}`],
    [/\b(?:today|tonight)\b/, () => today],
    [/\b(?:tomorrow|tmrw?|tmr)\b/, () => addDays(today, 1)],
    [/\bday after tomorrow\b/, () => addDays(today, 2)],
    [/\bin (\d{1,2}) days?\b/, (m) => addDays(today, Number(m[1]))],
    [
      /\b(?:(next|this|on)\s+)?(sun|mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?)(?:day)?\b/,
      (m) => {
        const key = m[2]!.slice(0, 3);
        const target = WEEKDAYS.findIndex((d) => d.startsWith(key));
        const current = weekdayOf(today);
        let ahead = (target - current + 7) % 7;
        if (ahead === 0 && m[1] === 'next') ahead = 7;
        return addDays(today, ahead);
      },
    ],
    [
      /\b(\d{1,2})\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/,
      (m) => monthDay(today, MONTHS.indexOf(m[2]!) + 1, Number(m[1])),
    ],
    [
      /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+(\d{1,2})(?:st|nd|rd|th)?\b/,
      (m) => monthDay(today, MONTHS.indexOf(m[1]!) + 1, Number(m[2])),
    ],
  ];
  for (const [re, make] of rules) {
    const m = text.match(re);
    if (m) {
      const date = make(m);
      if (date) return { date, rest: clean(text.replace(m[0], ' ')) };
    }
  }
  return { date: null, rest: text };
}

/** The next occurrence of a month and day, this year or next. */
function monthDay(today: LocalDate, month: number, day: number): LocalDate | null {
  if (month < 1 || day < 1 || day > 31) return null;
  const year = Number(today.slice(0, 4));
  const candidate = `${year}-${pad(month)}-${pad(day)}`;
  return candidate < today ? `${year + 1}-${pad(month)}-${pad(day)}` : candidate;
}

/**
 * Finds and removes a time phrase. "6 PM", "6:30pm", "18:00", "noon", "at 7" (a bare hour from 1
 * to 6 means the afternoon; the screen shows the exact time before anything is saved).
 */
function takeTime(text: string): { time: LocalTime | null; rest: string } {
  const named: Array<[RegExp, LocalTime]> = [
    [/\b(?:at\s+)?noon\b/, '12:00'],
    [/\b(?:at\s+)?midnight\b/, '00:00'],
  ];
  for (const [re, time] of named) {
    if (re.test(text)) return { time, rest: clean(text.replace(re, ' ')) };
  }
  const ampm = text.match(/\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m\.?\b/);
  if (ampm) {
    let h = Number(ampm[1]);
    const min = Number(ampm[2] ?? 0);
    if (h < 1 || h > 12 || min > 59) return { time: null, rest: text };
    if (ampm[3] === 'p' && h !== 12) h += 12;
    if (ampm[3] === 'a' && h === 12) h = 0;
    return { time: `${pad(h)}:${pad(min)}`, rest: clean(text.replace(ampm[0], ' ')) };
  }
  const h24 = text.match(/\b(?:at\s+)?([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (h24)
    return { time: `${pad(Number(h24[1]))}:${h24[2]}`, rest: clean(text.replace(h24[0], ' ')) };
  const bare = text.match(/\bat\s+(\d{1,2})\b/);
  if (bare) {
    let h = Number(bare[1]);
    if (h < 1 || h > 12) return { time: null, rest: text };
    if (h <= 6) h += 12;
    return { time: `${pad(h)}:00`, rest: clean(text.replace(bare[0], ' ')) };
  }
  return { time: null, rest: text };
}

function takeDuration(text: string): { minutes: number | null; rest: string } {
  const m = text.match(/\bfor\s+(\d+(?:\.\d+)?|an?|half an?)\s*(hours?|hrs?|h|minutes?|mins?|m)\b/);
  if (!m) return { minutes: null, rest: text };
  const amount = m[1] === 'a' || m[1] === 'an' ? 1 : m[1]!.startsWith('half') ? 0.5 : Number(m[1]);
  const minutes = /^h/.test(m[2]!) ? Math.round(amount * 60) : Math.round(amount);
  return {
    minutes: minutes > 0 && minutes <= 24 * 60 ? minutes : null,
    rest: clean(text.replace(m[0], ' ')),
  };
}

function takePart(text: string): { part: DayPart | null; rest: string } {
  const m = text.match(/\b(?:in the |this )?(morning|afternoon|evening|tonight)\b/);
  if (!m) return { part: null, rest: text };
  const part = m[1] === 'tonight' ? 'evening' : (m[1] as DayPart);
  return { part, rest: clean(text.replace(m[0], ' ')) };
}

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();

/** Removes words that refer to the owner or the item rather than name it. */
function target(text: string, ownerName: string): string {
  const owner = ownerName.trim().split(/\s+/)[0]?.toLowerCase();
  let t = ` ${text} `;
  if (owner) t = t.replace(new RegExp(`\\b${escapeRe(owner)}(?:'s|’s|s)?\\b`, 'g'), ' ');
  t = t.replace(
    /\b(?:the|my|his|her|our|a|an|event|activity|session|schedule|appointment)\b/g,
    ' ',
  );
  return clean(t.replace(/[.!?,]+/g, ' '));
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function parsePlannerCommand(
  input: string,
  today: LocalDate,
  ownerName = '',
): PlannerCommand {
  const text = clean(input.toLowerCase().replace(/[“”"]/g, ''));
  if (!text) return { kind: 'unknown', text: input };
  const tonight = /\btonight\b/.test(text);

  // "find a free hour tomorrow afternoon", "when is Allan free on Friday?"
  if (/\bfree\b|\bopen slot|\bavailable\b|\bgap\b/.test(text)) {
    const { date, rest } = takeDate(text, today);
    const { part: named } = takePart(rest);
    const part = named ?? (tonight ? 'evening' : null);
    const dur = text.match(/(\d+)\s*(?:-|\s)?(hours?|hrs?|h|minutes?|mins?)\b/);
    let minutes = 60;
    if (dur) minutes = /^h/.test(dur[2]!) ? Number(dur[1]) * 60 : Number(dur[1]);
    else if (/\bhalf (?:an )?hour\b/.test(text)) minutes = 30;
    return {
      kind: 'free',
      date: date ?? today,
      part: part ?? 'day',
      minutes: Math.max(15, Math.min(minutes, 720)),
    };
  }

  // "move the workout to 6 PM", "reschedule dentist to friday at 3pm", "push gym to tomorrow"
  const move = text.match(
    /^(?:please\s+)?(?:move|reschedule|push|shift|change)\s+(.+?)\s+(?:to|until|for)\s+(.+)$/,
  );
  if (move) {
    const { date, rest: afterDate } = takeDate(move[2]!, today);
    const { time } = takeTime(afterDate);
    const name = target(move[1]!, ownerName);
    if (name && (date || time)) return { kind: 'move', target: name, date, time };
  }

  // "cancel lunch tomorrow", "mark workout done", "workout is done", "postpone cleaning"
  const status = text.match(
    /^(?:please\s+)?(?:(cancel|postpone|delay|skip)\s+(.+)|mark\s+(.+?)\s+(?:as\s+)?(done|complete[d]?|finished|cancel+ed|postponed)|(.+?)\s+(?:is\s+)?(done|finished|complete[d]?))$/,
  );
  if (status) {
    const verb = status[1] ?? status[4] ?? status[6] ?? '';
    const raw = status[2] ?? status[3] ?? status[5] ?? '';
    const { date, rest } = takeDate(raw, today);
    const name = target(rest, ownerName);
    const kind = /^(cancel|skip)/.test(verb)
      ? 'CANCELLED'
      : /^(postpone|delay)/.test(verb)
        ? 'POSTPONED'
        : 'COMPLETED';
    if (name) return { kind: 'status', target: name, date, status: kind };
  }

  // "remind Allan to buy milk tomorrow", "add task pay rent friday", "todo: call mom"
  const task = text.match(
    /^(?:please\s+)?(?:remind\s+\S+\s+to|add (?:a )?task(?: to)?|new task|to-?do:?)\s+(.+)$/,
  );
  if (task) {
    const { date, rest } = takeDate(task[1]!, today);
    const title = sentenceCase(clean(rest.replace(/\b(?:on|by|due)\s*$/, '')));
    if (title) return { kind: 'task', title, date };
  }

  // "add dentist tomorrow at 3pm for 1 hour", "schedule laundry saturday 10am", "book gym at 6pm"
  const add = text.match(/^(?:please\s+)?(?:add|schedule|book|plan|put)\s+(.+)$/);
  if (add) {
    const { minutes, rest: r1 } = takeDuration(add[1]!);
    const { date, rest: r2 } = takeDate(r1, today);
    const { time, rest: r3 } = takeTime(r2);
    const { part: named, rest: r4 } = takePart(r3);
    const part = named ?? (tonight ? 'evening' : null);
    const title = sentenceCase(
      clean(
        r4
          .replace(/\b(?:on|at|for|in|to (?:the )?(?:calendar|schedule))\b\s*$/g, '')
          .replace(/\b(?:on|at)\s*$/, ''),
      ),
    );
    const partTime: Record<DayPart, LocalTime | null> = {
      morning: '09:00',
      afternoon: '14:00',
      evening: '19:00',
      day: null,
    };
    if (title) {
      return {
        kind: 'add',
        title,
        date: date ?? today,
        time: time ?? (part ? partTime[part] : null),
        durationMinutes: minutes ?? 60,
      };
    }
  }
  return { kind: 'unknown', text: input };
}

function sentenceCase(s: string): string {
  return s ? s[0]!.toUpperCase() + s.slice(1) : s;
}

// ── Matching and free time ──────────────────────────────────────────────────

/** How well an item's title matches the words of a command (0 = not at all). */
export function matchScore(title: string, query: string): number {
  const t = title.toLowerCase();
  const q = query.toLowerCase().trim();
  if (!q) return 0;
  if (t === q) return 100;
  if (t.includes(q)) return 80;
  const words = q.split(/\s+/).filter((w) => w.length > 1);
  if (words.length === 0) return 0;
  const hits = words.filter((w) => t.includes(w) || t.includes(w.replace(/s$/, ''))).length;
  return hits === 0 ? 0 : Math.round((hits / words.length) * 60);
}

export interface BusyBlock {
  startAt: string;
  endAt: string;
  allDay: boolean;
}

const PART_WINDOWS: Record<DayPart, [number, number]> = {
  morning: [6 * 60, 12 * 60],
  afternoon: [12 * 60, 18 * 60],
  evening: [18 * 60, 22 * 60],
  day: [6 * 60, 22 * 60],
};

/**
 * Free stretches of at least `minutes` in part of a day, given that day's busy items (all-day
 * items don't block time). `dayStartMs` is local midnight of the day; `nowMs` cuts off the past.
 */
export function findFreeSlots(
  busy: BusyBlock[],
  dayStartMs: number,
  part: DayPart,
  minutes: number,
  nowMs: number,
): Array<{ startMs: number; endMs: number }> {
  const [from, to] = PART_WINDOWS[part];
  let cursor = Math.max(dayStartMs + from * 60_000, roundUp(nowMs, 15));
  const end = dayStartMs + to * 60_000;
  const blocks = busy
    .filter((b) => !b.allDay)
    .map((b) => [new Date(b.startAt).getTime(), new Date(b.endAt).getTime()] as const)
    .filter(([s, e]) => e > cursor && s < end)
    .sort((a, b) => a[0] - b[0]);
  const slots: Array<{ startMs: number; endMs: number }> = [];
  for (const [s, e] of blocks) {
    if (s - cursor >= minutes * 60_000) slots.push({ startMs: cursor, endMs: s });
    cursor = Math.max(cursor, e);
  }
  if (end - cursor >= minutes * 60_000) slots.push({ startMs: cursor, endMs: end });
  return slots;
}

function roundUp(ms: number, stepMinutes: number): number {
  const step = stepMinutes * 60_000;
  return Math.ceil(ms / step) * step;
}

/** Items that overlap a proposed time, ignoring all-day items and the item being moved. */
export function overlapping<T extends BusyBlock & { id: string }>(
  items: T[],
  startMs: number,
  endMs: number,
  ignoreId?: string,
): T[] {
  return items.filter(
    (o) =>
      o.id !== ignoreId &&
      !o.allDay &&
      new Date(o.startAt).getTime() < endMs &&
      new Date(o.endAt).getTime() > startMs,
  );
}
