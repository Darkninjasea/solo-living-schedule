/**
 * Records kept by the Claude edition. In memory they mirror the server's database rows
 * (dates as Date objects) so the ported services read like the server's; in storage they are
 * plain JSON with ISO strings. Malformed stored documents are skipped, never trusted.
 */
import {
  type ActivityStatus,
  isMoneyString,
  parseMoney,
  toMoneyString,
  type BillFrequency,
  type DashboardLayoutItem,
  type NotificationType,
  type RoomCondition,
  type SleepFactors,
} from '@sls/shared';

export type ScheduleKind = 'EVENT' | 'ROUTINE';
export type RoutinePeriod = 'MORNING' | 'EVENING';
export type Frequency = 'DAILY' | 'WEEKLY' | 'MONTHLY';
export type Priority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';

export interface ExceptionRow {
  originalStart: Date;
  status: 'MOVED' | 'CANCELLED';
  startAt: Date | null;
  endAt: Date | null;
}

export interface StepRow {
  id: string;
  title: string;
  durationMinutes: number | null;
  position: number;
}

export interface ScheduleRow {
  id: string;
  kind: ScheduleKind;
  routinePeriod: RoutinePeriod | null;
  title: string;
  description: string | null;
  location: string | null;
  categoryId: string | null;
  allDay: boolean;
  startAt: Date;
  endAt: Date;
  timezone: string;
  recurrenceFrequency: Frequency | null;
  recurrenceInterval: number;
  recurrenceWeekdays: number | null;
  /** Local date (YYYY-MM-DD), inclusive. */
  recurrenceUntil: string | null;
  recurrenceCount: number | null;
  recurrenceSignature: string | null;
  reminderMinutes: number | null;
  exceptions: ExceptionRow[];
  steps: StepRow[];
  priority: Priority;
  /** One-time events; recurring series keep progress per occurrence in `states`. */
  status: ActivityStatus;
  /** Progress per occurrence of a series: original start (ISO) → status. */
  states: Record<string, ActivityStatus>;
  createdAt: Date;
  updatedAt: Date;
}

export interface TaskRow {
  id: string;
  title: string;
  notes: string | null;
  categoryId: string | null;
  priority: Priority;
  dueAt: Date | null;
  dueHasTime: boolean;
  remindAt: Date | null;
  completedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface NotificationRow {
  id: string;
  type: NotificationType;
  title: string;
  body: string | null;
  link: string | null;
  dedupeKey: string;
  scheduledFor: Date | null;
  readAt: Date | null;
  createdAt: Date;
}

/** Routine step check-offs for one routine and one month: date → checked step ids. */
export interface StepLogRow {
  id: string;
  scheduleId: string;
  month: string;
  days: Record<string, string[]>;
}

export interface ProfileRow {
  displayName: string | null;
  weekStartsOn: 0 | 1;
  dashboardLayout: DashboardLayoutItem[] | null;
  createdAt: Date;
}

export type Json = Record<string, unknown>;

// ── Helpers ─────────────────────────────────────────────────────────────────

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

function date(value: unknown): Date {
  if (typeof value !== 'string') throw new Error('Expected a date string');
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) throw new Error('Invalid date');
  return d;
}
const dateOrNull = (value: unknown): Date | null =>
  value === null || value === undefined ? null : date(value);

function str(value: unknown): string {
  if (typeof value !== 'string') throw new Error('Expected a string');
  return value;
}
const strOrNull = (value: unknown): string | null =>
  value === null || value === undefined ? null : str(value);

function num(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error('Expected a number');
  return value;
}
const numOrNull = (value: unknown): number | null =>
  value === null || value === undefined ? null : num(value);

function oneOf<T extends string>(value: unknown, options: readonly T[]): T {
  if (!options.includes(value as T)) throw new Error('Unexpected value');
  return value as T;
}

/** For fields added later: records saved before they existed get the default. */
function oneOfOr<T extends string>(value: unknown, options: readonly T[], fallback: T): T {
  return options.includes(value as T) ? (value as T) : fallback;
}

const STATUSES = ['PENDING', 'COMPLETED', 'POSTPONED', 'CANCELLED'] as const;

// ── Schedules ───────────────────────────────────────────────────────────────

export function scheduleToJson(row: ScheduleRow): Json {
  return {
    id: row.id,
    kind: row.kind,
    routinePeriod: row.routinePeriod,
    title: row.title,
    description: row.description,
    location: row.location,
    categoryId: row.categoryId,
    allDay: row.allDay,
    startAt: iso(row.startAt),
    endAt: iso(row.endAt),
    timezone: row.timezone,
    recurrenceFrequency: row.recurrenceFrequency,
    recurrenceInterval: row.recurrenceInterval,
    recurrenceWeekdays: row.recurrenceWeekdays,
    recurrenceUntil: row.recurrenceUntil,
    recurrenceCount: row.recurrenceCount,
    recurrenceSignature: row.recurrenceSignature,
    reminderMinutes: row.reminderMinutes,
    exceptions: row.exceptions.map((e) => ({
      originalStart: iso(e.originalStart),
      status: e.status,
      startAt: iso(e.startAt),
      endAt: iso(e.endAt),
    })),
    steps: row.steps.map((s) => ({ ...s })),
    priority: row.priority,
    status: row.status,
    states: { ...row.states },
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

export function scheduleFromJson(j: Json): ScheduleRow {
  const freq =
    j.recurrenceFrequency === null || j.recurrenceFrequency === undefined
      ? null
      : oneOf(j.recurrenceFrequency, ['DAILY', 'WEEKLY', 'MONTHLY'] as const);
  return {
    id: str(j.id),
    kind: oneOf(j.kind, ['EVENT', 'ROUTINE'] as const),
    routinePeriod:
      j.routinePeriod === null || j.routinePeriod === undefined
        ? null
        : oneOf(j.routinePeriod, ['MORNING', 'EVENING'] as const),
    title: str(j.title),
    description: strOrNull(j.description),
    location: strOrNull(j.location),
    categoryId: strOrNull(j.categoryId),
    allDay: Boolean(j.allDay),
    startAt: date(j.startAt),
    endAt: date(j.endAt),
    timezone: str(j.timezone),
    recurrenceFrequency: freq,
    recurrenceInterval: num(j.recurrenceInterval ?? 1),
    recurrenceWeekdays: numOrNull(j.recurrenceWeekdays),
    recurrenceUntil: strOrNull(j.recurrenceUntil),
    recurrenceCount: numOrNull(j.recurrenceCount),
    recurrenceSignature: strOrNull(j.recurrenceSignature),
    reminderMinutes: numOrNull(j.reminderMinutes),
    exceptions: (Array.isArray(j.exceptions) ? (j.exceptions as Json[]) : []).map((e) => ({
      originalStart: date(e.originalStart),
      status: oneOf(e.status, ['MOVED', 'CANCELLED'] as const),
      startAt: dateOrNull(e.startAt),
      endAt: dateOrNull(e.endAt),
    })),
    steps: (Array.isArray(j.steps) ? (j.steps as Json[]) : [])
      .map((s) => ({
        id: str(s.id),
        title: str(s.title),
        durationMinutes: numOrNull(s.durationMinutes),
        position: num(s.position),
      }))
      .sort((a, b) => a.position - b.position),
    priority: oneOfOr(j.priority, ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as const, 'MEDIUM'),
    status: oneOfOr(j.status, STATUSES, 'PENDING'),
    states: Object.fromEntries(
      Object.entries(j.states && typeof j.states === 'object' ? (j.states as Json) : {}).flatMap(
        ([k, v]) =>
          (STATUSES as readonly unknown[]).includes(v) ? [[k, v as ActivityStatus]] : [],
      ),
    ),
    createdAt: date(j.createdAt),
    updatedAt: date(j.updatedAt),
  };
}

// ── Tasks ───────────────────────────────────────────────────────────────────

export function taskToJson(row: TaskRow): Json {
  return {
    id: row.id,
    title: row.title,
    notes: row.notes,
    categoryId: row.categoryId,
    priority: row.priority,
    dueAt: iso(row.dueAt),
    dueHasTime: row.dueHasTime,
    remindAt: iso(row.remindAt),
    completedAt: iso(row.completedAt),
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

export function taskFromJson(j: Json): TaskRow {
  return {
    id: str(j.id),
    title: str(j.title),
    notes: strOrNull(j.notes),
    categoryId: strOrNull(j.categoryId),
    priority: oneOf(j.priority, ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as const),
    dueAt: dateOrNull(j.dueAt),
    dueHasTime: Boolean(j.dueHasTime),
    remindAt: dateOrNull(j.remindAt),
    completedAt: dateOrNull(j.completedAt),
    createdAt: date(j.createdAt),
    updatedAt: date(j.updatedAt),
  };
}

// ── Notifications ───────────────────────────────────────────────────────────

const NOTIFICATION_TYPES = [
  'EVENT_REMINDER',
  'ROUTINE_REMINDER',
  'TASK_REMINDER',
  'TASK_OVERDUE',
  'BUDGET_ALERT',
  'BILL_REMINDER',
  'BILL_OVERDUE',
  'SAVINGS_MILESTONE',
  'INVENTORY_ALERT',
  'CHORE_REMINDER',
  'SLEEP_REMINDER',
  'HEALTH_REMINDER',
  'AUTOMATION',
] as const satisfies readonly NotificationType[];

export function notificationToJson(row: NotificationRow): Json {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    body: row.body,
    link: row.link,
    dedupeKey: row.dedupeKey,
    scheduledFor: iso(row.scheduledFor),
    readAt: iso(row.readAt),
    createdAt: iso(row.createdAt),
  };
}

export function notificationFromJson(j: Json): NotificationRow {
  return {
    id: str(j.id),
    type: oneOf(j.type, NOTIFICATION_TYPES),
    title: str(j.title),
    body: strOrNull(j.body),
    link: strOrNull(j.link),
    dedupeKey: str(j.dedupeKey),
    scheduledFor: dateOrNull(j.scheduledFor),
    readAt: dateOrNull(j.readAt),
    createdAt: date(j.createdAt),
  };
}

// ── Step logs ───────────────────────────────────────────────────────────────

export function stepLogToJson(row: StepLogRow): Json {
  return { id: row.id, scheduleId: row.scheduleId, month: row.month, days: row.days };
}

export function stepLogFromJson(j: Json): StepLogRow {
  const days: Record<string, string[]> = {};
  const raw = (j.days ?? {}) as Record<string, unknown>;
  for (const [day, ids] of Object.entries(raw)) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(day) && Array.isArray(ids)) days[day] = ids.map(str);
  }
  return { id: str(j.id), scheduleId: str(j.scheduleId), month: str(j.month), days };
}

// ── Profile ─────────────────────────────────────────────────────────────────

export function profileToJson(row: ProfileRow): Json {
  return {
    displayName: row.displayName,
    weekStartsOn: row.weekStartsOn,
    dashboardLayout: row.dashboardLayout,
    createdAt: iso(row.createdAt),
  };
}

export function profileFromJson(j: Json): ProfileRow {
  return {
    displayName: strOrNull(j.displayName),
    weekStartsOn: j.weekStartsOn === 0 ? 0 : 1,
    dashboardLayout: Array.isArray(j.dashboardLayout)
      ? (j.dashboardLayout as DashboardLayoutItem[])
      : null,
    createdAt: j.createdAt ? date(j.createdAt) : new Date(),
  };
}

// ── Finance (Phase 3) ───────────────────────────────────────────────────────
// Amounts are integer centavos in memory and "1234.50" strings in storage.

const amountIn = (value: unknown): number => {
  if (!isMoneyString(value)) throw new Error('Expected an amount');
  return parseMoney(value);
};
const amountOrNull = (value: unknown): number | null =>
  value === null || value === undefined ? null : amountIn(value);
const localDate = (value: unknown): string => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    throw new Error('Expected a date');
  return value;
};
const localDateOrNull = (value: unknown): string | null =>
  value === null || value === undefined ? null : localDate(value);

/** An income or expense. A bill payment is the expense itself, keyed by bill and due date. */
export interface TransactionRow {
  id: string;
  type: 'INCOME' | 'EXPENSE';
  amount: number;
  category: string;
  date: string;
  description: string;
  notes: string | null;
  paymentMethodId: string | null;
  source: 'MANUAL' | 'BILL_PAYMENT';
  billId: string | null;
  dueDate: string | null;
  paymentNote: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export function transactionToJson(row: TransactionRow): Json {
  return {
    id: row.id,
    type: row.type,
    amount: toMoneyString(row.amount),
    category: row.category,
    date: row.date,
    description: row.description,
    notes: row.notes,
    paymentMethodId: row.paymentMethodId,
    source: row.source,
    billId: row.billId,
    dueDate: row.dueDate,
    paymentNote: row.paymentNote,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function transactionFromJson(j: Json): TransactionRow {
  return {
    id: str(j.id),
    type: oneOf(j.type, ['INCOME', 'EXPENSE'] as const),
    amount: amountIn(j.amount),
    category: str(j.category),
    date: localDate(j.date),
    description: str(j.description),
    notes: strOrNull(j.notes),
    paymentMethodId: strOrNull(j.paymentMethodId),
    source: oneOf(j.source ?? 'MANUAL', ['MANUAL', 'BILL_PAYMENT'] as const),
    billId: strOrNull(j.billId),
    dueDate: localDateOrNull(j.dueDate),
    paymentNote: strOrNull(j.paymentNote),
    createdAt: date(j.createdAt),
    updatedAt: date(j.updatedAt),
  };
}

export interface BillRow {
  id: string;
  name: string;
  category: string;
  amount: number;
  frequency: BillFrequency;
  firstDueDate: string;
  endDate: string | null;
  reminderDaysBefore: number;
  paymentMethodId: string | null;
  notes: string | null;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export function billToJson(row: BillRow): Json {
  return {
    ...row,
    amount: toMoneyString(row.amount),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function billFromJson(j: Json): BillRow {
  return {
    id: str(j.id),
    name: str(j.name),
    category: str(j.category),
    amount: amountIn(j.amount),
    frequency: oneOf(j.frequency, ['ONE_TIME', 'MONTHLY', 'QUARTERLY', 'YEARLY'] as const),
    firstDueDate: localDate(j.firstDueDate),
    endDate: localDateOrNull(j.endDate),
    reminderDaysBefore: num(j.reminderDaysBefore ?? 3),
    paymentMethodId: strOrNull(j.paymentMethodId),
    notes: strOrNull(j.notes),
    active: j.active !== false,
    createdAt: date(j.createdAt),
    updatedAt: date(j.updatedAt),
  };
}

/** One month's plan; the document id is the month (YYYY-MM). */
export interface BudgetRow {
  id: string;
  plannedIncome: number | null;
  plannedSavings: number;
  alertLevels: number[];
  lines: Array<{ category: string; limit: number | null; reserved: boolean }>;
  createdAt: Date;
  updatedAt: Date;
}

export function budgetToJson(row: BudgetRow): Json {
  return {
    id: row.id,
    plannedIncome: row.plannedIncome === null ? null : toMoneyString(row.plannedIncome),
    plannedSavings: toMoneyString(row.plannedSavings),
    alertLevels: row.alertLevels,
    lines: row.lines.map((l) => ({
      category: l.category,
      limit: l.limit === null ? null : toMoneyString(l.limit),
      reserved: l.reserved,
    })),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function budgetFromJson(j: Json): BudgetRow {
  return {
    id: str(j.id),
    plannedIncome: amountOrNull(j.plannedIncome),
    plannedSavings: amountIn(j.plannedSavings ?? '0.00'),
    alertLevels: Array.isArray(j.alertLevels)
      ? (j.alertLevels as unknown[]).filter((l): l is number => typeof l === 'number')
      : [50, 80, 100],
    lines: (Array.isArray(j.lines) ? (j.lines as Json[]) : []).map((l) => ({
      category: str(l.category),
      limit: amountOrNull(l.limit),
      reserved: Boolean(l.reserved),
    })),
    createdAt: date(j.createdAt),
    updatedAt: date(j.updatedAt),
  };
}

export interface SavingsEntryRow {
  id: string;
  type: 'CONTRIBUTION' | 'WITHDRAWAL';
  amount: number;
  date: string;
  note: string | null;
  createdAt: string;
}

/** A savings goal with its ledger; the balance is always computed from the entries. */
export interface SavingsGoalRow {
  id: string;
  name: string;
  targetAmount: number | null;
  targetDate: string | null;
  isEmergencyFund: boolean;
  archivedAt: Date | null;
  entries: SavingsEntryRow[];
  createdAt: Date;
  updatedAt: Date;
}

export function goalToJson(row: SavingsGoalRow): Json {
  return {
    id: row.id,
    name: row.name,
    targetAmount: row.targetAmount === null ? null : toMoneyString(row.targetAmount),
    targetDate: row.targetDate,
    isEmergencyFund: row.isEmergencyFund,
    archivedAt: iso(row.archivedAt),
    entries: Object.fromEntries(
      row.entries.map((e) => [e.id, { ...e, amount: toMoneyString(e.amount) }]),
    ),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function goalFromJson(j: Json): SavingsGoalRow {
  const raw = (j.entries ?? {}) as Record<string, Json | null>;
  const entries: SavingsEntryRow[] = [];
  for (const [id, e] of Object.entries(raw)) {
    if (!e) continue;
    entries.push({
      id,
      type: oneOf(e.type, ['CONTRIBUTION', 'WITHDRAWAL'] as const),
      amount: amountIn(e.amount),
      date: localDate(e.date),
      note: strOrNull(e.note),
      createdAt: str(e.createdAt),
    });
  }
  return {
    id: str(j.id),
    name: str(j.name),
    targetAmount: amountOrNull(j.targetAmount),
    targetDate: localDateOrNull(j.targetDate),
    isEmergencyFund: Boolean(j.isEmergencyFund),
    archivedAt: dateOrNull(j.archivedAt),
    entries,
    createdAt: date(j.createdAt),
    updatedAt: date(j.updatedAt),
  };
}

// ── Recipes (Phase 4) ───────────────────────────────────────────────────────

export interface RecipeRow {
  id: string;
  name: string;
  description: string | null;
  category: string;
  difficulty: 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED';
  servings: number;
  prepMinutes: number;
  cookMinutes: number;
  temperature: string | null;
  equipment: string[];
  safetyNotes: string | null;
  favorite: boolean;
  /** Per serving, integers (kcal; grams × 10), or null when unknown. */
  nutrition: { kcal: number; protein: number; carbs: number; fat: number; fiber: number } | null;
  nutritionSource: 'LABEL' | 'ESTIMATE' | null;
  ingredients: Array<{
    id: string;
    name: string;
    /** Thousandths of the unit, or null for "to taste". */
    quantity: number | null;
    unit: string | null;
    note: string | null;
    estimatedCost: number | null;
  }>;
  steps: Array<{ id: string; text: string; timerMinutes: number | null }>;
  createdAt: Date;
  updatedAt: Date;
}

export function recipeToJson(row: RecipeRow): Json {
  return {
    ...row,
    ingredients: row.ingredients.map((i) => ({
      ...i,
      estimatedCost: i.estimatedCost === null ? null : toMoneyString(i.estimatedCost),
    })),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function recipeFromJson(j: Json): RecipeRow {
  const n = j.nutrition as Json | null | undefined;
  return {
    id: str(j.id),
    name: str(j.name),
    description: strOrNull(j.description),
    category: str(j.category),
    difficulty: oneOf(j.difficulty, ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'] as const),
    servings: num(j.servings),
    prepMinutes: num(j.prepMinutes ?? 0),
    cookMinutes: num(j.cookMinutes ?? 0),
    temperature: strOrNull(j.temperature),
    equipment: Array.isArray(j.equipment) ? (j.equipment as unknown[]).map(str) : [],
    safetyNotes: strOrNull(j.safetyNotes),
    favorite: Boolean(j.favorite),
    nutrition: n
      ? {
          kcal: num(n.kcal),
          protein: num(n.protein),
          carbs: num(n.carbs),
          fat: num(n.fat),
          fiber: num(n.fiber),
        }
      : null,
    nutritionSource:
      j.nutritionSource === null || j.nutritionSource === undefined
        ? null
        : oneOf(j.nutritionSource, ['LABEL', 'ESTIMATE'] as const),
    ingredients: (Array.isArray(j.ingredients) ? (j.ingredients as Json[]) : []).map((i) => ({
      id: str(i.id),
      name: str(i.name),
      quantity: numOrNull(i.quantity),
      unit: strOrNull(i.unit),
      note: strOrNull(i.note),
      estimatedCost: amountOrNull(i.estimatedCost),
    })),
    steps: (Array.isArray(j.steps) ? (j.steps as Json[]) : []).map((st) => ({
      id: str(st.id),
      text: str(st.text),
      timerMinutes: numOrNull(st.timerMinutes),
    })),
    createdAt: date(j.createdAt),
    updatedAt: date(j.updatedAt),
  };
}

// ── Nutrition (Phase 4) ─────────────────────────────────────────────────────

type NutritionInts = { kcal: number; protein: number; carbs: number; fat: number; fiber: number };
const FOOD_STATE_VALUES = ['RAW', 'COOKED', 'PACKAGED'] as const;
const SOURCE_VALUES = ['LABEL', 'ESTIMATE'] as const;

const nutritionFrom = (n: unknown): NutritionInts => {
  const o = (n ?? {}) as Json;
  return {
    kcal: num(o.kcal),
    protein: num(o.protein),
    carbs: num(o.carbs),
    fat: num(o.fat),
    fiber: num(o.fiber),
  };
};

export interface FoodRow {
  id: string;
  name: string;
  brand: string | null;
  state: (typeof FOOD_STATE_VALUES)[number];
  servingLabel: string;
  /** Per serving: kcal, grams × 10. */
  nutrition: NutritionInts;
  source: (typeof SOURCE_VALUES)[number];
  createdAt: Date;
  updatedAt: Date;
}

export function foodToJson(row: FoodRow): Json {
  return { ...row, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() };
}

export function foodFromJson(j: Json): FoodRow {
  return {
    id: str(j.id),
    name: str(j.name),
    brand: strOrNull(j.brand),
    state: oneOf(j.state, FOOD_STATE_VALUES),
    servingLabel: str(j.servingLabel),
    nutrition: nutritionFrom(j.nutrition),
    source: oneOf(j.source, SOURCE_VALUES),
    createdAt: date(j.createdAt),
    updatedAt: date(j.updatedAt),
  };
}

/** A snapshot of what was eaten: copied when logged, never recomputed. */
export interface FoodLogRow {
  id: string;
  date: string;
  meal: 'BREAKFAST' | 'LUNCH' | 'DINNER' | 'SNACK';
  kind: 'FOOD' | 'RECIPE' | 'MANUAL' | 'MEAL_PLAN';
  sourceId: string | null;
  name: string;
  state: (typeof FOOD_STATE_VALUES)[number] | null;
  /** Thousandths of a serving. */
  servings: number;
  servingLabel: string | null;
  /** Totals for this entry: kcal, grams × 10. */
  nutrition: NutritionInts;
  nutritionSource: (typeof SOURCE_VALUES)[number];
  createdAt: Date;
}

export function foodLogToJson(row: FoodLogRow): Json {
  return { ...row, createdAt: row.createdAt.toISOString() };
}

export function foodLogFromJson(j: Json): FoodLogRow {
  return {
    id: str(j.id),
    date: str(j.date),
    meal: oneOf(j.meal, ['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK'] as const),
    kind: oneOf(j.kind, ['FOOD', 'RECIPE', 'MANUAL', 'MEAL_PLAN'] as const),
    sourceId: strOrNull(j.sourceId),
    name: str(j.name),
    state: j.state === null || j.state === undefined ? null : oneOf(j.state, FOOD_STATE_VALUES),
    servings: num(j.servings),
    servingLabel: strOrNull(j.servingLabel),
    nutrition: nutritionFrom(j.nutrition),
    nutritionSource: oneOf(j.nutritionSource, SOURCE_VALUES),
    createdAt: date(j.createdAt),
  };
}

export interface WaterLogRow {
  id: string;
  date: string;
  ml: number;
  createdAt: Date;
}

export function waterLogToJson(row: WaterLogRow): Json {
  return { ...row, createdAt: row.createdAt.toISOString() };
}

export function waterLogFromJson(j: Json): WaterLogRow {
  return { id: str(j.id), date: str(j.date), ml: num(j.ml), createdAt: date(j.createdAt) };
}

/** The single targets document (id "targets"). Grams × 10; null = no target. */
export interface NutritionTargetsRow {
  id: 'targets';
  kcal: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
  fiber: number | null;
  waterMl: number | null;
}

export function targetsToJson(row: NutritionTargetsRow): Json {
  return { ...row };
}

export function targetsFromJson(j: Json): NutritionTargetsRow {
  if (j.id !== 'targets') throw new Error('Not the targets document');
  return {
    id: 'targets',
    kcal: numOrNull(j.kcal),
    protein: numOrNull(j.protein),
    carbs: numOrNull(j.carbs),
    fat: numOrNull(j.fat),
    fiber: numOrNull(j.fiber),
    waterMl: numOrNull(j.waterMl),
  };
}

// ── Meal planner (Phase 4) ──────────────────────────────────────────────────

export interface MealPlanRow {
  id: string;
  date: string;
  meal: 'BREAKFAST' | 'LUNCH' | 'DINNER' | 'SNACK';
  /** Null for free text, or after the recipe was deleted. */
  recipeId: string | null;
  title: string;
  /** Thousandths of a serving. */
  servings: number;
  notes: string | null;
  status: 'PLANNED' | 'EATEN' | 'SKIPPED';
  foodLogId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export function mealPlanToJson(row: MealPlanRow): Json {
  return { ...row, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() };
}

export function mealPlanFromJson(j: Json): MealPlanRow {
  return {
    id: str(j.id),
    date: str(j.date),
    meal: oneOf(j.meal, ['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK'] as const),
    recipeId: strOrNull(j.recipeId),
    title: str(j.title),
    servings: num(j.servings),
    notes: strOrNull(j.notes),
    status: oneOf(j.status, ['PLANNED', 'EATEN', 'SKIPPED'] as const),
    foodLogId: strOrNull(j.foodLogId),
    createdAt: date(j.createdAt),
    updatedAt: date(j.updatedAt),
  };
}

// ── Groceries and inventory (Phase 4) ───────────────────────────────────────

const LOCATIONS = ['PANTRY', 'FRIDGE', 'FREEZER', 'HOUSEHOLD'] as const;
const STOCK_REASONS = ['USED', 'COOKED', 'DISCARDED', 'ADDED', 'PURCHASED', 'ADJUSTED'] as const;

export interface ShoppingListRow {
  id: string;
  name: string;
  notes: string | null;
  completedAt: Date | null;
  /** The expense recorded on confirmation (id derived from the list's). */
  transactionId: string | null;
  items: Array<{
    id: string;
    name: string;
    /** Thousandths, or null. */
    quantity: number | null;
    unit: string | null;
    /** Centavos, or null. */
    estimatedPrice: number | null;
    actualPrice: number | null;
    purchased: boolean;
    location: (typeof LOCATIONS)[number];
    note: string | null;
  }>;
  createdAt: Date;
  updatedAt: Date;
}

export function shoppingListToJson(row: ShoppingListRow): Json {
  return {
    ...row,
    completedAt: row.completedAt?.toISOString() ?? null,
    items: row.items.map((i) => ({
      ...i,
      estimatedPrice: i.estimatedPrice === null ? null : toMoneyString(i.estimatedPrice),
      actualPrice: i.actualPrice === null ? null : toMoneyString(i.actualPrice),
    })),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function shoppingListFromJson(j: Json): ShoppingListRow {
  return {
    id: str(j.id),
    name: str(j.name),
    notes: strOrNull(j.notes),
    completedAt: j.completedAt ? date(j.completedAt) : null,
    transactionId: strOrNull(j.transactionId),
    items: (Array.isArray(j.items) ? (j.items as Json[]) : []).map((i) => ({
      id: str(i.id),
      name: str(i.name),
      quantity: numOrNull(i.quantity),
      unit: strOrNull(i.unit),
      estimatedPrice: amountOrNull(i.estimatedPrice),
      actualPrice: amountOrNull(i.actualPrice),
      purchased: Boolean(i.purchased),
      location: oneOf(i.location ?? 'PANTRY', LOCATIONS),
      note: strOrNull(i.note),
    })),
    createdAt: date(j.createdAt),
    updatedAt: date(j.updatedAt),
  };
}

/** Recent changes are kept with the item, newest first. */
export const KEEP_USAGE = 100;

export interface InventoryRow {
  id: string;
  name: string;
  location: (typeof LOCATIONS)[number];
  /** Thousandths. */
  quantity: number;
  unit: string | null;
  lowStockAt: number | null;
  expiresOn: string | null;
  notes: string | null;
  usage: Array<{
    id: string;
    /** Signed thousandths. */
    change: number;
    reason: (typeof STOCK_REASONS)[number];
    note: string | null;
    date: string;
    createdAt: Date;
  }>;
  createdAt: Date;
  updatedAt: Date;
}

export function inventoryToJson(row: InventoryRow): Json {
  return {
    ...row,
    usage: row.usage.map((u) => ({ ...u, createdAt: u.createdAt.toISOString() })),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function inventoryFromJson(j: Json): InventoryRow {
  return {
    id: str(j.id),
    name: str(j.name),
    location: oneOf(j.location, LOCATIONS),
    quantity: num(j.quantity),
    unit: strOrNull(j.unit),
    lowStockAt: numOrNull(j.lowStockAt),
    expiresOn: strOrNull(j.expiresOn),
    notes: strOrNull(j.notes),
    usage: (Array.isArray(j.usage) ? (j.usage as Json[]) : []).map((u) => ({
      id: str(u.id),
      change: num(u.change),
      reason: oneOf(u.reason, STOCK_REASONS),
      note: strOrNull(u.note),
      date: str(u.date),
      createdAt: date(u.createdAt),
    })),
    createdAt: date(j.createdAt),
    updatedAt: date(j.updatedAt),
  };
}

// ── Household (Phase 4) ─────────────────────────────────────────────────────

export interface ChoreRow {
  id: string;
  title: string;
  category: string;
  frequency: 'ONCE' | 'DAILY' | 'WEEKLY' | 'MONTHLY';
  every: number;
  weekdays: number[];
  dayOfMonth: number | null;
  startDate: string;
  reminderTime: string | null;
  notes: string | null;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export function choreToJson(row: ChoreRow): Json {
  return { ...row, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() };
}

export function choreFromJson(j: Json): ChoreRow {
  return {
    id: str(j.id),
    title: str(j.title),
    category: str(j.category),
    frequency: oneOf(j.frequency, ['ONCE', 'DAILY', 'WEEKLY', 'MONTHLY'] as const),
    every: num(j.every ?? 1),
    weekdays: Array.isArray(j.weekdays) ? (j.weekdays as unknown[]).map(num) : [],
    dayOfMonth: numOrNull(j.dayOfMonth),
    startDate: str(j.startDate),
    reminderTime: strOrNull(j.reminderTime),
    notes: strOrNull(j.notes),
    active: j.active !== false,
    createdAt: date(j.createdAt),
    updatedAt: date(j.updatedAt),
  };
}

/** One due date done; the id comes from the chore and the date, so it can only exist once. */
export interface ChoreDoneRow {
  id: string;
  choreId: string;
  date: string;
  completedAt: Date;
  note: string | null;
}

export function choreDoneToJson(row: ChoreDoneRow): Json {
  return { ...row, completedAt: row.completedAt.toISOString() };
}

export function choreDoneFromJson(j: Json): ChoreDoneRow {
  return {
    id: str(j.id),
    choreId: str(j.choreId),
    date: str(j.date),
    completedAt: date(j.completedAt),
    note: strOrNull(j.note),
  };
}

// ── Habits and goals (Phase 4) ──────────────────────────────────────────────

export interface HabitRow {
  id: string;
  name: string;
  area: string;
  target: 'DAILY' | 'WEEKLY';
  timesPerWeek: number;
  restWeekdays: number[];
  startDate: string;
  routineId: string | null;
  notes: string | null;
  archived: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export function habitToJson(row: HabitRow): Json {
  return { ...row, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() };
}

export function habitFromJson(j: Json): HabitRow {
  return {
    id: str(j.id),
    name: str(j.name),
    area: str(j.area),
    target: oneOf(j.target, ['DAILY', 'WEEKLY'] as const),
    timesPerWeek: num(j.timesPerWeek ?? 7),
    restWeekdays: Array.isArray(j.restWeekdays) ? (j.restWeekdays as unknown[]).map(num) : [],
    startDate: str(j.startDate),
    routineId: strOrNull(j.routineId),
    notes: strOrNull(j.notes),
    archived: Boolean(j.archived),
    createdAt: date(j.createdAt),
    updatedAt: date(j.updatedAt),
  };
}

/** A habit's day; the id comes from the habit and the date, so there is one per day. */
export interface HabitCheckinRow {
  id: string;
  habitId: string;
  date: string;
  status: 'DONE' | 'REST';
}

export function habitCheckinToJson(row: HabitCheckinRow): Json {
  return { ...row };
}

export function habitCheckinFromJson(j: Json): HabitCheckinRow {
  return {
    id: str(j.id),
    habitId: str(j.habitId),
    date: str(j.date),
    status: oneOf(j.status, ['DONE', 'REST'] as const),
  };
}

export interface GoalRow {
  id: string;
  title: string;
  unit: string;
  /** Thousandths. */
  target: number;
  period: 'TOTAL' | 'DAILY' | 'WEEKLY';
  startDate: string;
  deadline: string | null;
  habitId: string | null;
  notes: string | null;
  archived: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export function lifeGoalToJson(row: GoalRow): Json {
  return { ...row, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() };
}

export function lifeGoalFromJson(j: Json): GoalRow {
  return {
    id: str(j.id),
    title: str(j.title),
    unit: str(j.unit),
    target: num(j.target),
    period: oneOf(j.period, ['TOTAL', 'DAILY', 'WEEKLY'] as const),
    startDate: str(j.startDate),
    deadline: strOrNull(j.deadline),
    habitId: strOrNull(j.habitId),
    notes: strOrNull(j.notes),
    archived: Boolean(j.archived),
    createdAt: date(j.createdAt),
    updatedAt: date(j.updatedAt),
  };
}

export interface GoalEntryRow {
  id: string;
  goalId: string;
  date: string;
  /** Thousandths. */
  amount: number;
  note: string | null;
  createdAt: Date;
}

export function goalEntryToJson(row: GoalEntryRow): Json {
  return { ...row, createdAt: row.createdAt.toISOString() };
}

export function goalEntryFromJson(j: Json): GoalEntryRow {
  return {
    id: str(j.id),
    goalId: str(j.goalId),
    date: str(j.date),
    amount: num(j.amount),
    note: strOrNull(j.note),
    createdAt: date(j.createdAt),
  };
}

// ── Sleep (Phase 5) ─────────────────────────────────────────────────────────

export interface SleepLogRow {
  id: string;
  /** The date of waking. */
  date: string;
  bedtime: string;
  asleepTime: string | null;
  wakeTime: string;
  bedAt: Date;
  asleepAt: Date | null;
  wakeAt: Date;
  inBedMinutes: number;
  sleepMinutes: number;
  awakenings: number | null;
  awakeMinutes: number | null;
  napMinutes: number | null;
  quality: number | null;
  energy: number | null;
  notes: string | null;
  factors: SleepFactors | null;
  source: 'USER' | 'IMPORT';
  importId: string | null;
  remMinutes: number | null;
  deepMinutes: number | null;
  lightMinutes: number | null;
  createdAt: Date;
  updatedAt: Date;
}

const ROOM_VALUES = ['COMFORTABLE', 'TOO_HOT', 'TOO_COLD', 'NOISY', 'BRIGHT'] as const;
const boolOrNull = (value: unknown): boolean | null =>
  value === null || value === undefined ? null : Boolean(value);

function factorsFrom(f: unknown): SleepFactors | null {
  if (!f || typeof f !== 'object') return null;
  const j = f as Json;
  const room = Array.isArray(j.room)
    ? (j.room as unknown[]).filter((r): r is RoomCondition =>
        (ROOM_VALUES as readonly unknown[]).includes(r),
      )
    : null;
  return {
    caffeineCups: numOrNull(j.caffeineCups),
    exerciseMinutes: numOrNull(j.exerciseMinutes),
    stress: numOrNull(j.stress),
    screenMinutes: numOrNull(j.screenMinutes),
    lateMeal: boolOrNull(j.lateMeal),
    room: room && room.length > 0 ? room : null,
    alcoholDrinks: numOrNull(j.alcoholDrinks),
  };
}

export function sleepLogToJson(row: SleepLogRow): Json {
  return {
    ...row,
    bedAt: row.bedAt.toISOString(),
    asleepAt: iso(row.asleepAt),
    wakeAt: row.wakeAt.toISOString(),
    factors: row.factors ? { ...row.factors } : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function sleepLogFromJson(j: Json): SleepLogRow {
  return {
    id: str(j.id),
    date: str(j.date),
    bedtime: str(j.bedtime),
    asleepTime: strOrNull(j.asleepTime),
    wakeTime: str(j.wakeTime),
    bedAt: date(j.bedAt),
    asleepAt: dateOrNull(j.asleepAt),
    wakeAt: date(j.wakeAt),
    inBedMinutes: num(j.inBedMinutes),
    sleepMinutes: num(j.sleepMinutes),
    awakenings: numOrNull(j.awakenings),
    awakeMinutes: numOrNull(j.awakeMinutes),
    napMinutes: numOrNull(j.napMinutes),
    quality: numOrNull(j.quality),
    energy: numOrNull(j.energy),
    notes: strOrNull(j.notes),
    factors: factorsFrom(j.factors),
    source: oneOf(j.source ?? 'USER', ['USER', 'IMPORT'] as const),
    importId: strOrNull(j.importId),
    remMinutes: numOrNull(j.remMinutes),
    deepMinutes: numOrNull(j.deepMinutes),
    lightMinutes: numOrNull(j.lightMinutes),
    createdAt: date(j.createdAt),
    updatedAt: date(j.updatedAt),
  };
}

/** The one sleep goal; its id is always "goal". */
export interface SleepGoalRow {
  id: string;
  bedtime: string | null;
  wakeTime: string | null;
  durationMinutes: number | null;
  windDownRoutineId: string | null;
  wakeRoutineId: string | null;
}

export function sleepGoalToJson(row: SleepGoalRow): Json {
  return { ...row };
}

export function sleepGoalFromJson(j: Json): SleepGoalRow {
  return {
    id: str(j.id),
    bedtime: strOrNull(j.bedtime),
    wakeTime: strOrNull(j.wakeTime),
    durationMinutes: numOrNull(j.durationMinutes),
    windDownRoutineId: strOrNull(j.windDownRoutineId),
    wakeRoutineId: strOrNull(j.wakeRoutineId),
  };
}

export interface SleepReminderRow {
  id: string;
  kind: 'BEDTIME' | 'WIND_DOWN' | 'WAKE_UP';
  time: string;
  weekdays: number[];
  enabled: boolean;
  createdAt: Date;
}

export function sleepReminderToJson(row: SleepReminderRow): Json {
  return { ...row, createdAt: row.createdAt.toISOString() };
}

export function sleepReminderFromJson(j: Json): SleepReminderRow {
  return {
    id: str(j.id),
    kind: oneOf(j.kind, ['BEDTIME', 'WIND_DOWN', 'WAKE_UP'] as const),
    time: str(j.time),
    weekdays: Array.isArray(j.weekdays) ? (j.weekdays as unknown[]).map(num) : [],
    enabled: j.enabled !== false,
    createdAt: date(j.createdAt),
  };
}

export interface SleepImportRow {
  id: string;
  sourceName: string;
  fileName: string;
  records: number;
  skipped: number;
  createdAt: Date;
}

export function sleepImportToJson(row: SleepImportRow): Json {
  return { ...row, createdAt: row.createdAt.toISOString() };
}

export function sleepImportFromJson(j: Json): SleepImportRow {
  return {
    id: str(j.id),
    sourceName: str(j.sourceName),
    fileName: str(j.fileName),
    records: num(j.records),
    skipped: num(j.skipped),
    createdAt: date(j.createdAt),
  };
}

// ── Health (Phase 5) ────────────────────────────────────────────────────────

/** One health record of any kind; `data` is the record exactly as the API returns it. */
export interface HealthRecordRow {
  id: string;
  kind: 'conditions' | 'allergies' | 'medications' | 'readings' | 'symptoms' | 'appointments';
  source: 'USER' | 'IMPORT';
  /** Local date the record belongs to: when a reading was taken, otherwise when it was added. */
  date: string;
  data: Json;
  createdAt: Date;
  updatedAt: Date;
}

const HEALTH_KINDS = [
  'conditions',
  'allergies',
  'medications',
  'readings',
  'symptoms',
  'appointments',
] as const;

export function healthRecordToJson(row: HealthRecordRow): Json {
  return {
    ...row,
    data: { ...row.data },
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function healthRecordFromJson(j: Json): HealthRecordRow {
  return {
    id: str(j.id),
    kind: oneOf(j.kind, HEALTH_KINDS),
    source: oneOf(j.source ?? 'USER', ['USER', 'IMPORT'] as const),
    date: str(j.date),
    data: j.data && typeof j.data === 'object' ? (j.data as Json) : {},
    createdAt: date(j.createdAt),
    updatedAt: date(j.updatedAt),
  };
}

/** The profile notes and the AI choice; its id is always "profile". */
export interface HealthProfileRow {
  id: string;
  history: string | null;
  wellnessGoals: string | null;
  notes: string | null;
  updatedAt: Date | null;
  aiConsent: boolean;
  aiConsentAt: Date | null;
}

export function healthProfileToJson(row: HealthProfileRow): Json {
  return { ...row, updatedAt: iso(row.updatedAt), aiConsentAt: iso(row.aiConsentAt) };
}

export function healthProfileFromJson(j: Json): HealthProfileRow {
  return {
    id: str(j.id),
    history: strOrNull(j.history),
    wellnessGoals: strOrNull(j.wellnessGoals),
    notes: strOrNull(j.notes),
    updatedAt: dateOrNull(j.updatedAt),
    aiConsent: j.aiConsent === true,
    aiConsentAt: dateOrNull(j.aiConsentAt),
  };
}

/** One Health Checker conversation with its messages, as the API returns them. */
export interface HealthCheckRow {
  id: string;
  title: string;
  createdAt: Date;
  updatedAt: Date;
  messages: Json[];
}

export function healthCheckToJson(row: HealthCheckRow): Json {
  return { ...row, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() };
}

export function healthCheckFromJson(j: Json): HealthCheckRow {
  return {
    id: str(j.id),
    title: str(j.title),
    createdAt: date(j.createdAt),
    updatedAt: date(j.updatedAt),
    messages: Array.isArray(j.messages) ? (j.messages as Json[]) : [],
  };
}

// ── Phase 6 ─────────────────────────────────────────────────────────────────
// Stored as plain JSON (dates as ISO strings); read back with defaults for missing fields.

export interface AiStateRow {
  id: string;
  enabled: boolean;
  decidedAt: string | null;
}

export interface AutomationRuleRow {
  /** The automation kind */
  id: string;
  enabled: boolean;
  time: string | null;
  weekdays: number[] | null;
}

export interface AutomationLogRow {
  id: string;
  /** Local date of the run, for monthly storage */
  date: string;
  kind: string;
  runKey: string;
  status: 'SUCCEEDED' | 'SKIPPED' | 'FAILED';
  attempts: number;
  manual: boolean;
  late: boolean;
  scheduledFor: string | null;
  startedAt: string;
  finishedAt: string;
  message: string | null;
  error: string | null;
}

export interface WeeklyReportRow {
  /** The week's first day */
  id: string;
  report: Json;
  summary: Json | null;
  savedAt: string;
}

export interface AiConversationRow {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: Json[];
}

export interface PhotoAnalysisRow {
  id: string;
  meal: string;
  status: 'PENDING' | 'CONFIRMED' | 'DISCARDED';
  items: Json[];
  notes: string;
  createdAt: string;
  decidedAt: string | null;
  foodLogIds: string[];
}

/** A codec for rows that are already plain JSON. */
export function plainCodec<T extends { id: string }>(defaults: Omit<T, 'id'>) {
  return {
    to: (row: T): Json => ({ ...row }) as Json,
    from: (j: Json): T => ({ ...defaults, ...j, id: str(j.id) }) as T,
  };
}
