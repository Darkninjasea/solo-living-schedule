import type { MealEaterDTO, MealFor, MyPlannedNutrition } from './personal.js';
import type { FeedItem } from './together.js';
import type { ActivityStatus, WorkspaceAccessDTO } from './partner.js';
import type { DashboardLayoutItem, DashboardWidgetId } from './dashboard.js';
import type { PhaseNumber } from './modules.js';
import type { RecurrenceFrequency } from './recurrence.js';
import type { RoutinePeriod, ScheduleKind, TaskPriority } from './scheduling.js';
import type {
  BillCategory,
  BillDueStatus,
  BillFrequency,
  ExpenseCategory,
  SavingsEntryType,
  TransactionSource,
  TransactionType,
} from './finance.js';
import type {
  ExpiryState,
  FoodLogKind,
  FoodState,
  InventoryLocation,
  MealSlot,
  MealStatus,
  StockReason,
  NutritionDTO,
  NutritionSource,
  RecipeCategory,
  RecipeDifficulty,
} from './kitchen.js';
import type { ChoreAssignment, ChoreCategory, ChoreFrequency, ChoreTurn } from './household.js';
import type { DayState, GoalPeriod, HabitArea, HabitTarget } from './habits.js';
import type { SleepAnalytics, SleepFactors } from './sleep.js';

/**
 * Wire types for the REST API (/api/v1). All timestamps are ISO 8601 strings in UTC.
 */

export type ApiErrorCode =
  | 'BAD_REQUEST'
  | 'VALIDATION_ERROR'
  | 'UNAUTHENTICATED'
  | 'INVALID_CREDENTIALS'
  | 'ACCOUNT_LOCKED'
  | 'FORBIDDEN'
  | 'CSRF_INVALID'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'SETUP_COMPLETED'
  | 'SETUP_TOKEN_INVALID'
  | 'SCHEDULE_CONFLICT'
  | 'DUPLICATE_SCHEDULE'
  | 'BILL_ALREADY_PAID'
  | 'INSUFFICIENT_SAVINGS'
  | 'LINKED_RECORD'
  | 'PAYLOAD_TOO_LARGE'
  | 'RATE_LIMITED'
  | 'SERVICE_UNAVAILABLE'
  | 'INVITATION_INVALID'
  | 'CONFIRMATION_REQUIRED'
  | 'WORKSPACE_UNAVAILABLE'
  | 'REGISTRATION_CLOSED'
  | 'ACCOUNT_EXISTS'
  | 'LINK_INVALID'
  | 'EMAIL_NOT_CONFIGURED'
  | 'ALREADY_CONNECTED'
  | 'INTERNAL_ERROR';

export interface ApiErrorBody {
  error: {
    code: ApiErrorCode;
    message: string;
    /** Field-level validation issues, when code is VALIDATION_ERROR. */
    details?: Array<{ path: string; message: string }>;
    requestId?: string;
    /** SCHEDULE_CONFLICT: the existing occurrences that overlap (first few). */
    conflicts?: ScheduleConflictDTO[];
    /** SCHEDULE_CONFLICT: total number of overlaps found. */
    conflictCount?: number;
    /** SCHEDULE_CONFLICT (V2): free times of the same length that day */
    suggestions?: SuggestedSlotDTO[];
    /** DUPLICATE_SCHEDULE: id of the existing identical series. */
    duplicateOf?: string;
  };
}

export interface Paginated<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

// ── Auth ─────────────────────────────────────────────────────────────────────

export interface AuthUser {
  id: string;
  email: string;
  /** Unique sign-in name (null only for accounts made before V2 that haven't chosen one). */
  username: string | null;
  /** The person's full name. */
  displayName: string;
  emailVerified: boolean;
  /** False until the person finishes the setup wizard (Solo or Partner mode). */
  setupCompleted: boolean;
  /** Address of the profile photo, or null. */
  avatarUrl: string | null;
  /** The installation's administrator (the first account): manages whole-server backups. */
  isAdmin: boolean;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface ProfileDTO {
  id: string;
  displayName: string;
  username: string | null;
  email: string;
  emailVerified: boolean;
  dateOfBirth: string | null;
  timezone: string;
  currency: string;
  avatarUrl: string | null;
  createdAt: string;
}

export interface ProfileResponse {
  profile: ProfileDTO;
}

/** Answer to forgot-password, resend-verification and similar: never says whether an account exists. */
export interface MessageResponse {
  message: string;
}

export interface CurrentSession {
  id: string;
  createdAt: string;
  expiresAt: string;
}

import type { Space } from './account.js';

export interface MeResponse {
  user: AuthUser;
  session: CurrentSession;
  /** The person's place in the space this request was made in (owner or partner). */
  access: WorkspaceAccessDTO;
  /** The space this answer was made for. */
  space: Space;
  /** Set when the person is an active partner in someone else's workspace, so they can switch. */
  partnerOf: { ownerId: string; ownerName: string } | null;
}

export interface SetupStatusResponse {
  /** True until the first account (the administrator) exists. */
  setupRequired: boolean;
  /** True when the server requires SETUP_TOKEN to create the first account. */
  setupTokenRequired: boolean;
  /** Who may create an account: anyone, or only people with a partner invitation. */
  registration: 'open' | 'invite-only';
  /** True when the server can send email (verification, password reset, invitations). */
  emailDelivery: boolean;
}

export interface CsrfResponse {
  csrfToken: string;
}

export interface SessionInfo {
  id: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  userAgent: string | null;
  ipAddress: string | null;
  current: boolean;
}

// ── Settings ────────────────────────────────────────────────────────────────

export interface SettingsResponse {
  profile: {
    displayName: string;
    email: string;
  };
  settings: {
    timezone: string;
    currency: string;
    locale: string;
    weekStartsOn: 0 | 1;
    dashboardLayout: DashboardLayoutItem[];
  };
}

export interface DashboardLayoutResponse {
  layout: DashboardLayoutItem[];
}

// ── Audit log ───────────────────────────────────────────────────────────────

export interface AuditLogEntry {
  id: string;
  action: string;
  entityType: string | null;
  entityId: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  metadata: Record<string, unknown> | null;
  /** Who did it (the owner or the partner); null for sign-in attempts with an unknown email. */
  actor: PersonRef | null;
  createdAt: string;
}

// ── Dashboard ───────────────────────────────────────────────────────────────

export interface AccountSecurityWidgetData {
  accountCreatedAt: string;
  passwordChangedAt: string;
  currentSessionStartedAt: string;
  /** The successful sign-in before the current one, if any. */
  previousSignInAt: string | null;
  /** Failed sign-in attempts recorded for this account since the previous successful sign-in. */
  failedSignInsSincePrevious: number;
  activeSessions: number;
}

export interface ScheduleTodayItem {
  occurrenceId: string;
  scheduleId: string;
  title: string;
  kind: ScheduleKind;
  routinePeriod: RoutinePeriod | null;
  startAt: string;
  endAt: string;
  allDay: boolean;
  category: TaskCategoryDTO | null;
  conflict: boolean;
  routineProgress: { completed: number; total: number } | null;
}

export interface ScheduleTodayWidgetData {
  date: string;
  items: ScheduleTodayItem[];
  /** The next item that has not ended yet, if any. */
  nextUpId: string | null;
}

export interface TasksProgressWidgetData {
  date: string;
  dueToday: number;
  completedToday: number;
  overdue: number;
  /** Completed share of today's tasks (due today, plus overdue still open); null when there are none. */
  percent: number | null;
  top: TaskDTO[];
}

export interface WeeklyProductivityDay {
  date: string;
  tasksCompleted: number;
  routineStepsCompleted: number;
  routineStepsPlanned: number;
}

export interface WeeklyProductivityWidgetData {
  weekStart: string;
  weekEnd: string;
  days: WeeklyProductivityDay[];
  tasksCompleted: number;
  /** Routine steps completed ÷ planned so far this week; null when no routine steps were planned. */
  routineCompletionRate: number | null;
}

export interface DashboardWidgetDataMap {
  'account-security': AccountSecurityWidgetData;
  'schedule-today': ScheduleTodayWidgetData;
  'tasks-progress': TasksProgressWidgetData;
  'weekly-productivity': WeeklyProductivityWidgetData;
  'daily-allowance': DailyAllowanceWidgetData;
  'monthly-budget': MonthlyBudgetWidgetData;
  'upcoming-bills': UpcomingBillsWidgetData;
  'savings-progress': SavingsProgressWidgetData;
  'nutrition-today': NutritionTodayWidgetData;
  'planned-meals': PlannedMealsWidgetData;
  'household-reminders': HouseholdWidgetData;
  'habit-completion': HabitWidgetData;
  'sleep-summary': SleepWidgetData;
  'wellness-reminders': WellnessWidgetData;
  'smart-suggestions': SuggestionsWidgetData;
  'daily-summary': DailySummaryWidgetData;
  'partner-activity': PartnerActivityWidgetData;
  'shared-expenses': SharedExpensesWidgetData;
  'wellness-week': WellnessWeekWidgetData;
}

/** V2: the day in a sentence, and what the schedule optimiser would change. */
export interface DailySummaryWidgetData {
  text: string;
  /** From the optimiser: overlaps and tasks waiting for a time */
  headline: string;
  suggestions: number;
  conflicts: number;
}

/** V2: the latest from the Together feed. */
export interface PartnerActivityWidgetData {
  connected: boolean;
  partnerName: string | null;
  items: FeedItem[];
}

export interface SharedExpensesWidgetData {
  connected: boolean;
  balance: string;
  balanceText: string;
  monthTotal: string;
  monthMine: string;
}

export interface WellnessWeekWidgetData {
  activeMinutes: number;
  goal: number;
  activeDays: number;
  waterMl: number;
  waterGoal: number | null;
  checkedInToday: boolean;
  mood: number | null;
}

export type ReadyWidgetId = keyof DashboardWidgetDataMap;

export type DashboardWidgetPayload =
  | {
      [K in ReadyWidgetId]: { id: K; status: 'ready'; data: DashboardWidgetDataMap[K] };
    }[ReadyWidgetId]
  | {
      id: DashboardWidgetId;
      /** The source module has not been built yet. No data is shown — never placeholder figures. */
      status: 'not_implemented';
      availableInPhase: PhaseNumber;
      phaseName: string;
    }
  | {
      id: DashboardWidgetId;
      status: 'error';
      message: string;
    };

export interface DashboardResponse {
  generatedAt: string;
  timezone: string;
  currency: string;
  owner: { displayName: string };
  layout: DashboardLayoutItem[];
  widgets: DashboardWidgetPayload[];
}

// ── System ──────────────────────────────────────────────────────────────────

export interface SystemHealthResponse {
  status: 'ok' | 'degraded';
  version: string;
  time: string;
  database: 'up' | 'down';
}

// ── Daily management (Phase 2) ──────────────────────────────────────────────

export interface TaskCategoryDTO {
  id: string;
  slug: string;
  name: string;
  color: string;
}

export interface RecurrenceDTO {
  frequency: RecurrenceFrequency;
  interval: number;
  weekdays: number[];
  until: string | null;
  count: number | null;
}

export interface RoutineStepDTO {
  id: string;
  title: string;
  durationMinutes: number | null;
  position: number;
}

export interface ScheduleDTO {
  id: string;
  kind: ScheduleKind;
  routinePeriod: RoutinePeriod | null;
  title: string;
  description: string | null;
  location: string | null;
  category: TaskCategoryDTO | null;
  allDay: boolean;
  startAt: string;
  endAt: string;
  /** Wall-clock fields in the owner's time zone. */
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  recurrence: RecurrenceDTO | null;
  recurrenceText: string;
  reminderMinutes: number | null;
  steps: RoutineStepDTO[];
  /** Progress of a one-time event (recurring series keep it per occurrence). */
  status: ActivityStatus;
  priority: TaskPriority;
  /** Who added it, who changed it last, and who it is for (null = the owner). */
  createdBy: PersonRef | null;
  updatedBy: PersonRef | null;
  assignee: PersonRef | null;
  /** V2: PRIVATE is hidden from the partner; SHARED shows in their view of this workspace. */
  visibility: 'PRIVATE' | 'SHARED';
  createdAt: string;
  updatedAt: string;
}

/** A person in the shared workspace, as shown next to records. */
export interface PersonRef {
  id: string;
  displayName: string;
}

export interface RoutineOccurrenceDTO {
  date: string;
  steps: Array<RoutineStepDTO & { completed: boolean }>;
  completedCount: number;
  totalCount: number;
}

export interface OccurrenceDTO {
  /** `${scheduleId}.${originalStart in ms}` */
  id: string;
  scheduleId: string;
  /** The rule-generated start (ms since epoch); stays the same if this occurrence is moved. */
  originalStart: number;
  startAt: string;
  endAt: string;
  allDay: boolean;
  title: string;
  description: string | null;
  location: string | null;
  kind: ScheduleKind;
  routinePeriod: RoutinePeriod | null;
  category: TaskCategoryDTO | null;
  recurring: boolean;
  moved: boolean;
  reminderMinutes: number | null;
  /** Ids of other occurrences in the same response that overlap this one. */
  conflictsWith: string[];
  routine: RoutineOccurrenceDTO | null;
  status: ActivityStatus;
  priority: TaskPriority;
  createdBy: PersonRef | null;
  updatedBy: PersonRef | null;
  assignee: PersonRef | null;
  /** V2: PRIVATE is hidden from the partner; SHARED shows in their view of this workspace. */
  visibility: 'PRIVATE' | 'SHARED';
  createdAt: string;
  updatedAt: string;
}

export interface OccurrencesResponse {
  start: string;
  end: string;
  timezone: string;
  occurrences: OccurrenceDTO[];
}

export interface ScheduleConflictDTO {
  /** The existing occurrence that overlaps. */
  occurrenceId: string;
  scheduleId: string;
  title: string;
  startAt: string;
  endAt: string;
  /** Start of the new or moved occurrence that overlaps it. */
  overlapsStartAt: string;
}

/** V2: a free time of the same length, offered when a change would overlap something. */
export interface SuggestedSlotDTO {
  startAt: string;
  endAt: string;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
}

export interface ScheduleMutationResponse {
  schedule: ScheduleDTO;
  /** Overlaps that were confirmed and saved anyway. */
  conflicts: ScheduleConflictDTO[];
}

export interface TaskDTO {
  id: string;
  title: string;
  notes: string | null;
  category: TaskCategoryDTO | null;
  priority: TaskPriority;
  dueAt: string | null;
  dueDate: string | null;
  dueTime: string | null;
  remindAt: string | null;
  completedAt: string | null;
  overdue: boolean;
  /** Who added it, changed it last, should do it (null = the owner) and completed it. */
  createdBy: PersonRef | null;
  updatedBy: PersonRef | null;
  assignee: PersonRef | null;
  /** V2: PRIVATE is hidden from the partner; SHARED shows in their view of this workspace. */
  visibility: 'PRIVATE' | 'SHARED';
  completedBy: PersonRef | null;
  /** V2: a repeating task; completing it creates the next one. */
  recurrence: RecurrenceDTO | null;
  recurrenceText: string | null;
  /** Its place in the series (1 = the first) */
  seriesIndex: number;
  createdAt: string;
  updatedAt: string;
}

/** V2: what completing a task did, besides completing it. */
export interface TaskCompleteResponse {
  task: TaskDTO;
  /** The next task of a repeating series, created by completing this one */
  next: TaskDTO | null;
}

/** V2: one change in a schedule's or task's history. Values are ready to show. */
export interface HistoryChange {
  field: string;
  label: string;
  from: string | null;
  to: string | null;
}

export interface HistoryEntryDTO {
  id: string;
  action: 'created' | 'updated' | 'moved' | 'completed' | 'reopened' | 'status' | 'deleted';
  actor: PersonRef | null;
  at: string;
  title: string;
  changes: HistoryChange[];
}

export interface HistoryResponse {
  items: HistoryEntryDTO[];
}

export type NotificationType =
  | 'EVENT_REMINDER'
  | 'ROUTINE_REMINDER'
  | 'TASK_REMINDER'
  | 'TASK_OVERDUE'
  | 'BUDGET_ALERT'
  | 'BILL_REMINDER'
  | 'BILL_OVERDUE'
  | 'SAVINGS_MILESTONE'
  | 'INVENTORY_ALERT'
  | 'CHORE_REMINDER'
  | 'SLEEP_REMINDER'
  | 'HEALTH_REMINDER'
  | 'AUTOMATION'
  | 'SCHEDULE_CHANGE'
  | 'TASK_UPDATE'
  | 'NOTE_POSTED'
  | 'MESSAGE_RECEIVED'
  | 'DEADLINE_SOON'
  | 'HABIT_REMINDER'
  | 'MEAL_REMINDER'
  | 'INVITATION'
  | 'SCHEDULE_CONFLICT'
  | 'ACHIEVEMENT'
  | 'CHALLENGE_UPDATE'
  | 'WELLNESS_REMINDER'
  | 'SHARED_EXPENSE';

export interface NotificationDTO {
  id: string;
  type: NotificationType;
  title: string;
  body: string | null;
  link: string | null;
  scheduledFor: string | null;
  readAt: string | null;
  /** The other person in the workspace, when they caused it. */
  actor: PersonRef | null;
  createdAt: string;
}

export interface NotificationsResponse extends Paginated<NotificationDTO> {
  unreadCount: number;
}

// ── Finance (Phase 3) ───────────────────────────────────────────────────────
// Money is a decimal string with two places ("1234.50"), never a JSON number.

export type MoneyString = string;

export interface PaymentMethodDTO {
  id: string;
  slug: string;
  name: string;
}

export interface FinanceCategoryDTO {
  slug: string;
  name: string;
}

export interface FinanceOptionsResponse {
  expenseCategories: FinanceCategoryDTO[];
  incomeCategories: FinanceCategoryDTO[];
  billCategories: FinanceCategoryDTO[];
  paymentMethods: PaymentMethodDTO[];
}

export interface TransactionDTO {
  id: string;
  type: TransactionType;
  amount: MoneyString;
  category: string;
  categoryName: string;
  /** Local date (YYYY-MM-DD). */
  date: string;
  description: string;
  notes: string | null;
  paymentMethod: PaymentMethodDTO | null;
  source: TransactionSource;
  /** Set when the expense was created by paying a bill; it is then edited from Bills. */
  bill: { id: string; name: string; paymentId: string } | null;
  /** V2: PRIVATE stays the owner's; SHARED is visible to a partner allowed to manage finances. */
  visibility: 'PRIVATE' | 'SHARED';
  /** V2: set when it is someone's share of a shared expense */
  sharedExpenseId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TransactionTotals {
  income: MoneyString;
  expenses: MoneyString;
  net: MoneyString;
}

export interface TransactionsResponse extends Paginated<TransactionDTO> {
  totals: TransactionTotals;
}

export interface FinanceSummaryResponse {
  month: string;
  totals: TransactionTotals;
  byCategory: Array<{ category: string; name: string; amount: MoneyString }>;
  byDay: Array<{ date: string; income: MoneyString; expenses: MoneyString }>;
}

export interface BudgetLineDTO {
  category: ExpenseCategory;
  name: string;
  limit: MoneyString | null;
  reserved: boolean;
  spent: MoneyString;
  percent: number | null;
}

export interface BudgetStatusDTO {
  income: MoneyString;
  incomeSource: 'planned' | 'actual';
  actualIncome: MoneyString;
  reservedBills: MoneyString;
  plannedSavings: MoneyString;
  reservedEssentials: MoneyString;
  availableLiving: MoneyString;
  spentLiving: MoneyString;
  remaining: MoneyString;
  totalExpenses: MoneyString;
  billPayments: MoneyString;
  savingsSetAside: MoneyString;
  percentUsed: number | null;
  daysLeft: number;
  dailyAllowance: MoneyString | null;
  spentToday: MoneyString;
  leftToday: MoneyString | null;
  overspent: boolean;
}

export interface BudgetResponse {
  month: string;
  /** False until a budget is saved for the month; the status then uses defaults (no plan). */
  configured: boolean;
  plannedIncome: MoneyString | null;
  plannedSavings: MoneyString;
  alertLevels: number[];
  lines: BudgetLineDTO[];
  status: BudgetStatusDTO;
  /** Alert levels reached so far this month. */
  alerts: Array<{ scope: string; name: string; level: number; percent: number }>;
}

export interface BillOccurrenceDTO {
  date: string;
  amount: MoneyString;
  status: BillDueStatus;
  paymentId: string | null;
}

export interface BillDTO {
  id: string;
  name: string;
  category: BillCategory;
  categoryName: string;
  amount: MoneyString;
  frequency: BillFrequency;
  firstDueDate: string;
  endDate: string | null;
  reminderDaysBefore: number;
  paymentMethod: PaymentMethodDTO | null;
  notes: string | null;
  active: boolean;
  /** The earliest unpaid due date (overdue or upcoming), or null when nothing is left to pay. */
  nextDue: BillOccurrenceDTO | null;
  /** Unpaid due dates in the past (at most the last 12). */
  overdue: BillOccurrenceDTO[];
  createdAt: string;
  updatedAt: string;
}

export interface BillPaymentDTO {
  id: string;
  billId: string;
  billName: string;
  dueDate: string;
  amount: MoneyString;
  paidOn: string;
  paymentMethod: PaymentMethodDTO | null;
  transactionId: string;
  note: string | null;
  createdAt: string;
}

export interface BillDetailResponse {
  bill: BillDTO;
  /** Due dates from three months back to six months ahead, with payment status. */
  schedule: BillOccurrenceDTO[];
  payments: BillPaymentDTO[];
}

export interface BillPayResponse {
  payment: BillPaymentDTO;
  transaction: TransactionDTO;
  bill: BillDTO;
}

export interface SavingsMilestoneDTO {
  percent: number;
  reachedOn: string | null;
}

export interface SavingsGoalDTO {
  id: string;
  name: string;
  targetAmount: MoneyString | null;
  targetDate: string | null;
  isEmergencyFund: boolean;
  balance: MoneyString;
  percent: number | null;
  milestones: SavingsMilestoneDTO[];
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SavingsEntryDTO {
  id: string;
  goalId: string;
  type: SavingsEntryType;
  amount: MoneyString;
  date: string;
  note: string | null;
  balanceAfter: MoneyString;
  createdAt: string;
}

export interface SavingsGoalsResponse {
  goals: SavingsGoalDTO[];
  totalSaved: MoneyString;
}

export interface SavingsGoalDetailResponse {
  goal: SavingsGoalDTO;
  entries: SavingsEntryDTO[];
}

export interface SavingsEntryResponse {
  entry: SavingsEntryDTO;
  goal: SavingsGoalDTO;
}

export interface DailyAllowanceWidgetData {
  month: string;
  configured: boolean;
  dailyAllowance: MoneyString | null;
  spentToday: MoneyString;
  leftToday: MoneyString | null;
  daysLeft: number;
  remaining: MoneyString;
  overspent: boolean;
}

export interface MonthlyBudgetWidgetData {
  month: string;
  configured: boolean;
  availableLiving: MoneyString;
  spentLiving: MoneyString;
  remaining: MoneyString;
  percentUsed: number | null;
  totalExpenses: MoneyString;
  income: MoneyString;
  topCategories: Array<{ category: string; name: string; amount: MoneyString }>;
}

export interface UpcomingBillsWidgetData {
  items: Array<{
    billId: string;
    name: string;
    date: string;
    amount: MoneyString;
    status: BillDueStatus;
  }>;
  overdueCount: number;
  dueNext7Days: MoneyString;
}

export interface SavingsProgressWidgetData {
  totalSaved: MoneyString;
  goals: Array<{
    id: string;
    name: string;
    balance: MoneyString;
    targetAmount: MoneyString | null;
    percent: number | null;
    isEmergencyFund: boolean;
  }>;
}

// ── Kitchen (Phase 4) ───────────────────────────────────────────────────────

export interface RecipeIngredientDTO {
  id: string;
  name: string;
  /** Decimal string with up to 3 places ("0.25"), or null for "to taste". */
  quantity: string | null;
  unit: string | null;
  note: string | null;
  /** Estimated cost of this ingredient for the whole recipe. Always an estimate. */
  estimatedCost: MoneyString | null;
  position: number;
}

export interface RecipeStepDTO {
  id: string;
  text: string;
  timerMinutes: number | null;
  position: number;
}

export interface RecipeDTO {
  id: string;
  name: string;
  description: string | null;
  category: RecipeCategory;
  categoryName: string;
  difficulty: RecipeDifficulty;
  servings: number;
  prepMinutes: number;
  cookMinutes: number;
  temperature: string | null;
  equipment: string[];
  safetyNotes: string | null;
  favorite: boolean;
  /** Per serving; null when unknown. */
  nutrition: NutritionDTO | null;
  nutritionSource: NutritionSource | null;
  /** Sum of the ingredients' estimated costs for the whole recipe; null when none are given. */
  estimatedCost: MoneyString | null;
  ingredients: RecipeIngredientDTO[];
  steps: RecipeStepDTO[];
  createdAt: string;
  updatedAt: string;
}

export interface FoodDTO {
  id: string;
  name: string;
  brand: string | null;
  state: FoodState;
  /** What one serving is, e.g. "1 cup cooked (160 g)". */
  servingLabel: string;
  nutrition: NutritionDTO;
  source: NutritionSource;
  createdAt: string;
  updatedAt: string;
}

/** Targets in display units: kcal, grams (one decimal) and ml. Null = no target. */
export interface NutritionTargetsDTO {
  kcal: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
  fiber: number | null;
  waterMl: number | null;
}

export interface FoodLogDTO {
  id: string;
  date: string;
  meal: MealSlot;
  kind: FoodLogKind;
  /** The food, recipe or planned meal it came from; may no longer exist. */
  sourceId: string | null;
  /** Snapshot taken when logged. */
  name: string;
  state: FoodState | null;
  servings: string;
  servingLabel: string | null;
  nutrition: NutritionDTO;
  nutritionSource: NutritionSource;
  /** V2: when the numbers were corrected by hand (they then show as corrected) */
  correctedAt: string | null;
  createdAt: string;
}

export interface WaterLogDTO {
  id: string;
  date: string;
  ml: number;
  createdAt: string;
}

export interface NutritionDayResponse {
  date: string;
  targets: NutritionTargetsDTO;
  totals: NutritionDTO;
  waterMl: number;
  remaining: NutritionTargetsDTO;
  /** True when any entry's numbers are estimates rather than from a label. */
  includesEstimates: boolean;
  entries: FoodLogDTO[];
  water: WaterLogDTO[];
}

export interface NutritionWeekResponse {
  start: string;
  end: string;
  targets: NutritionTargetsDTO;
  days: Array<{ date: string; totals: NutritionDTO; waterMl: number; logged: boolean }>;
  /** Averages over the days that have at least one entry. */
  averages: NutritionDTO & { waterMl: number };
  daysLogged: number;
}

export interface NutritionTodayWidgetData {
  date: string;
  totals: NutritionDTO;
  targets: NutritionTargetsDTO;
  waterMl: number;
  entries: number;
}

export interface MealPlanDTO {
  id: string;
  date: string;
  meal: MealSlot;
  /** Null for a free-text meal, or when the recipe was deleted. */
  recipeId: string | null;
  title: string;
  servings: string;
  notes: string | null;
  status: MealStatus;
  /** The nutrition entry made when it was confirmed as eaten, if any. */
  foodLogId: string | null;
  /** Planned servings × the recipe's per-serving numbers; null when unknown. */
  nutrition: NutritionDTO | null;
  nutritionSource: NutritionSource | null;
  /** Estimate from the recipe's ingredient costs; never an expense. */
  estimatedCost: string | null;
  /** V2: who it's for in a shared workspace, and each eater's own confirmation */
  forWhom: MealFor;
  eaters: MealEaterDTO[];
  /** The viewer is one of the eaters and hasn't marked it yet */
  mayMarkEaten: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MealPlanDaySummary {
  date: string;
  meals: number;
  /** Planned meals only (not skipped). */
  nutrition: NutritionDTO;
  estimatedCost: string;
  /** True when some planned meal has no nutrition or cost, so the sums are partial. */
  incomplete: boolean;
}

export interface MealPlanRangeResponse {
  from: string;
  to: string;
  items: MealPlanDTO[];
  days: MealPlanDaySummary[];
  totals: Omit<MealPlanDaySummary, 'date'>;
  /** V2: the viewer's own planned intake from the meals they eat, against their own targets */
  mine: MyPlannedNutrition;
}

export interface PlannedGroceryItemDTO {
  name: string;
  unit: string | null;
  quantity: string | null;
  estimatedCost: string | null;
  recipes: string[];
}

export interface PlannedGroceriesResponse {
  from: string;
  to: string;
  items: PlannedGroceryItemDTO[];
  /** Planned (not eaten or skipped) meals from recipes that were counted. */
  recipeMeals: number;
  /** Free-text meals, which have no ingredient list. */
  otherMeals: number;
  estimatedCost: string | null;
}

export interface MealEatenResponse {
  plan: MealPlanDTO;
  entry: FoodLogDTO | null;
}

export interface PlannedMealsWidgetData {
  date: string;
  meals: Array<{
    id: string;
    meal: MealSlot;
    title: string;
    status: MealStatus;
    kcal: number | null;
  }>;
}

export interface ShoppingItemDTO {
  id: string;
  listId: string;
  name: string;
  quantity: string | null;
  unit: string | null;
  /** The owner's guess before buying; never spending. */
  estimatedPrice: string | null;
  /** What the owner paid, entered after buying. */
  actualPrice: string | null;
  purchased: boolean;
  /** Where it goes when added to inventory. */
  location: InventoryLocation;
  note: string | null;
  position: number;
}

export interface ShoppingListDTO {
  id: string;
  name: string;
  notes: string | null;
  itemCount: number;
  purchasedCount: number;
  estimatedTotal: string;
  actualTotal: string;
  /** Set when the owner confirmed the purchase. */
  completedAt: string | null;
  /** The Finance expense recorded on confirmation, if the owner chose to record one. */
  transactionId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ShoppingListDetailResponse {
  list: ShoppingListDTO;
  items: ShoppingItemDTO[];
}

export interface CompleteListResponse {
  list: ShoppingListDTO;
  /** The expense recorded, if any. */
  transaction: TransactionDTO | null;
  /** Inventory items created or topped up. */
  inventoryUpdated: number;
}

export interface InventoryItemDTO {
  id: string;
  name: string;
  location: InventoryLocation;
  quantity: string;
  unit: string | null;
  lowStockAt: string | null;
  expiresOn: string | null;
  notes: string | null;
  lowStock: boolean;
  expiry: ExpiryState;
  daysToExpiry: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface InventoryListResponse {
  items: InventoryItemDTO[];
  counts: { lowStock: number; expiringSoon: number; expired: number };
}

export interface InventoryUsageDTO {
  id: string;
  itemId: string;
  /** Signed: "-0.5" used, "2" added. */
  change: string;
  reason: StockReason;
  note: string | null;
  date: string;
  createdAt: string;
}

export interface UseRecipeResponse {
  used: Array<{ itemId: string; name: string; unit: string | null; quantity: string }>;
  /** Ingredients with no stock, or not enough (short = how much was missing). */
  missing: Array<{ name: string; unit: string | null; short: string | null }>;
}

export interface ChoreDTO {
  id: string;
  title: string;
  category: ChoreCategory;
  categoryName: string;
  frequency: ChoreFrequency;
  every: number;
  weekdays: number[];
  dayOfMonth: number | null;
  startDate: string;
  /** "Every Monday and Thursday", "Monthly on the 1st"… */
  scheduleText: string;
  /** HH:mm Manila time for a reminder on due days, or null. */
  reminderTime: string | null;
  notes: string | null;
  active: boolean;
  nextDue: string | null;
  lastDone: string | null;
  /** The latest past due date that wasn't done (not for daily chores). */
  overdueSince: string | null;
  /** V2: who does it, and whose the next due date is */
  assignment: ChoreAssignment;
  nextTurn: ChoreTurn | null;
  createdAt: string;
  updatedAt: string;
}

export interface ChoreOccurrenceDTO {
  choreId: string;
  title: string;
  category: ChoreCategory;
  date: string;
  done: boolean;
  completedAt: string | null;
  overdue: boolean;
  /** V2: whose it is that day, and who ticked it off */
  turn: ChoreTurn;
  completedBy: PersonRef | null;
}

export interface ChoreAgendaResponse {
  from: string;
  to: string;
  /** Overdue occurrences before `from`, one per chore at most. */
  overdue: ChoreOccurrenceDTO[];
  items: ChoreOccurrenceDTO[];
}

export interface ChoreCompletionDTO {
  id: string;
  choreId: string;
  dueDate: string;
  completedAt: string;
  note: string | null;
  completedBy: PersonRef | null;
}

export interface HouseholdWidgetData {
  date: string;
  today: ChoreOccurrenceDTO[];
  overdue: number;
}

export interface HabitDTO {
  id: string;
  name: string;
  area: HabitArea;
  areaName: string;
  target: HabitTarget;
  timesPerWeek: number;
  restWeekdays: number[];
  startDate: string;
  /** "Every day, rest on Sun", "3 times a week" */
  ruleText: string;
  /** A routine in the Daily Schedule this habit goes with, if any. */
  routineId: string | null;
  routineTitle: string | null;
  notes: string | null;
  archived: boolean;
  today: DayState;
  streak: { current: number; best: number; unit: 'day' | 'week' };
  week: { done: number; target: number };
  /** V2: measured habits (minutes, pages…) */
  unit: string | null;
  dailyTarget: string | null;
  todayAmount: string | null;
  weekAmount: string | null;
  reminderTime: string | null;
  /** Done against due over the last 30 days, 0–100 (null: nothing to measure yet) */
  percent30: number | null;
  createdAt: string;
  updatedAt: string;
}

/** V2: totals of measured habits by area and unit, this week and this month. */
export interface HabitTrackerDTO {
  area: string;
  areaName: string;
  unit: string;
  week: string;
  month: string;
  habits: number;
}

export interface HabitCalendarResponse {
  habitId: string;
  month: string;
  days: Array<{ date: string; state: DayState }>;
  done: number;
  rest: number;
  missed: number;
}

export interface GoalDTO {
  id: string;
  title: string;
  unit: string;
  target: string;
  period: GoalPeriod;
  startDate: string;
  deadline: string | null;
  /** A habit whose done days also count, one each. */
  habitId: string | null;
  habitName: string | null;
  notes: string | null;
  archived: boolean;
  /** For the current period (today, this week, or overall). */
  progress: string;
  percent: number;
  reached: boolean;
  daysLeft: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface GoalEntryDTO {
  id: string;
  goalId: string;
  date: string;
  amount: string;
  note: string | null;
  createdAt: string;
}

export interface GoalDetailResponse {
  goal: GoalDTO;
  entries: GoalEntryDTO[];
  /** Recent periods (last 8 days or weeks) for daily and weekly goals. */
  history: Array<{ from: string; to: string; progress: string; reached: boolean }>;
}

export interface HabitWidgetData {
  date: string;
  habits: Array<{
    id: string;
    name: string;
    today: DayState;
    streak: number;
    unit: 'day' | 'week';
  }>;
  doneToday: number;
  dueToday: number;
}

export interface SleepLogDTO {
  id: string;
  /** The date you woke up. */
  date: string;
  bedtime: string;
  asleepTime: string | null;
  wakeTime: string;
  bedAt: string;
  wakeAt: string;
  /** Bedtime to waking. */
  inBedMinutes: number;
  /** Falling asleep (or bedtime) to waking, less minutes awake: an estimate. */
  sleepMinutes: number;
  awakenings: number | null;
  awakeMinutes: number | null;
  napMinutes: number | null;
  quality: number | null;
  energy: number | null;
  notes: string | null;
  factors: SleepFactors;
  source: 'USER' | 'IMPORT';
  importId: string | null;
  /** Only on imported nights whose file provided them; never estimated. */
  stages: {
    remMinutes: number | null;
    deepMinutes: number | null;
    lightMinutes: number | null;
  } | null;
  createdAt: string;
  updatedAt: string;
}

export interface SleepGoalDTO {
  bedtime: string | null;
  wakeTime: string | null;
  durationMinutes: number | null;
  windDownRoutineId: string | null;
  windDownRoutineTitle: string | null;
  wakeRoutineId: string | null;
  wakeRoutineTitle: string | null;
}

export type SleepReminderKind = 'BEDTIME' | 'WIND_DOWN' | 'WAKE_UP';

export interface SleepReminderDTO {
  id: string;
  kind: SleepReminderKind;
  time: string;
  /** Empty = every day. */
  weekdays: number[];
  enabled: boolean;
}

export interface SleepImportDTO {
  id: string;
  sourceName: string;
  fileName: string;
  records: number;
  skipped: number;
  createdAt: string;
}

export interface SleepImportResponse {
  import: SleepImportDTO;
  created: number;
  skipped: Array<{ row: number; reason: string }>;
}

export interface SleepAnalyticsResponse extends SleepAnalytics {
  goalSettings: SleepGoalDTO;
}

/** The top rule-based suggestions; see buildRecommendations. */
export interface SuggestionsWidgetData {
  items: Array<{ id: string; title: string; basis: string; link: string; priority: 1 | 2 | 3 }>;
  total: number;
}

export interface SleepWidgetData {
  date: string;
  lastNight: { sleepMinutes: number; inBedMinutes: number } | null;
  weekAvgSleepMinutes: number | null;
  nights: number;
  bedtimeSpreadMinutes: number | null;
  goalMinutes: number | null;
}

/** Upcoming health appointments and counts of what is being tracked. */
export interface WellnessWidgetData {
  date: string;
  appointments: Array<{ id: string; title: string; at: string }>;
  ongoingSymptoms: number;
  activeMedications: number;
}

// ── Search ───────────────────────────────────────────────────────────────

export type SearchKind =
  | 'task'
  | 'event'
  | 'transaction'
  | 'bill'
  | 'savings'
  | 'recipe'
  | 'habit'
  | 'goal'
  | 'chore';

export interface SearchResultDTO {
  kind: SearchKind;
  id: string;
  title: string;
  /** Local date it is about: due date, event date or transaction date */
  date: string | null;
  /** Negative for an expense */
  amount: MoneyString | null;
  /** A completed task, or a bill that is no longer active */
  done: boolean;
  /** The page that shows it */
  link: string;
}

export interface SearchResponse {
  query: string;
  items: SearchResultDTO[];
}
