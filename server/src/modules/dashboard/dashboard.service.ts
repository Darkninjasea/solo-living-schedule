import {
  DASHBOARD_WIDGETS,
  PHASES,
  PRIORITY_RANK,
  addDays,
  isTaskOverdue,
  isWidgetImplemented,
  startOfLocalDay,
  startOfWeek,
  toLocalDate,
  todayLocal,
  type AccountSecurityWidgetData,
  type DashboardResponse,
  type DashboardWidgetDefinition,
  type DashboardWidgetPayload,
  type ScheduleTodayWidgetData,
  type TasksProgressWidgetData,
  type WeeklyProductivityWidgetData,
  type DailyAllowanceWidgetData,
  type MonthlyBudgetWidgetData,
} from '@sls/shared';
import type {
  DailySummaryWidgetData,
  PartnerActivityWidgetData,
  SharedExpensesWidgetData,
  SuggestionsWidgetData,
  WellnessWeekWidgetData,
} from '@sls/shared';
import type { AppContext } from '../../context.ts';
import { AUDIT_ACTIONS } from '../../services/audit.service.ts';
import type { ResolvedSession, SessionService } from '../../services/session.service.ts';
import { dbDateToLocal, localDateToDb } from '../schedules/schedule-mapping.ts';
import type { ScheduleService } from '../schedules/schedules.service.ts';
import type { SettingsService } from '../settings/settings.service.ts';
import { taskInclude, type TaskService } from '../tasks/tasks.service.ts';
import type { BillService } from '../finance/bills.service.ts';
import type { BudgetService } from '../finance/budgets.service.ts';
import type { SavingsService } from '../finance/savings.service.ts';
import type { TransactionService } from '../finance/transactions.service.ts';
import type { HabitService } from '../habits/habits.service.ts';
import type { HouseholdService } from '../household/household.service.ts';
import type { SleepService } from '../sleep/sleep.service.ts';
import type { HealthService } from '../health/health.service.ts';
import type { MealPlanService } from '../kitchen/meal-plans.service.ts';
import type { NutritionService } from '../kitchen/nutrition.service.ts';

export interface FinanceServices {
  budgets: BudgetService;
  bills: BillService;
  savings: SavingsService;
  transactions: TransactionService;
}

/** Phase 4 services; each is optional so narrow test set-ups can leave them out. */
export interface KitchenServices {
  nutrition?: NutritionService;
  mealPlans?: MealPlanService;
  household?: HouseholdService;
  habits?: HabitService;
  sleep?: SleepService;
  health?: HealthService;
}

/**
 * Builds the dashboard from real database records only. Widgets whose source module has
 * not shipped report `not_implemented` — they never carry placeholder figures.
 */
export interface DashboardExtras {
  dailySummary(userId: string, now: Date): Promise<DailySummaryWidgetData>;
  partnerActivity(userId: string): Promise<PartnerActivityWidgetData>;
  sharedExpenses(userId: string, now: Date): Promise<SharedExpensesWidgetData>;
  wellness(userId: string, now: Date): Promise<WellnessWeekWidgetData>;
}

export class DashboardService {
  private suggestions:
    ((userId: string, now: Date) => Promise<SuggestionsWidgetData['items']>) | null = null;

  private extras: DashboardExtras | null = null;

  /** V2 widgets whose services are built after this one (planning, Together, money, wellness). */
  setExtras(extras: DashboardExtras) {
    this.extras = extras;
  }

  /** Phase 6 recommendations, set once the report service exists. */
  setSuggestions(fn: (userId: string, now: Date) => Promise<SuggestionsWidgetData['items']>) {
    this.suggestions = fn;
  }

  constructor(
    private readonly ctx: AppContext,
    private readonly sessions: SessionService,
    private readonly settings: SettingsService,
    private readonly schedules: ScheduleService,
    private readonly tasks: TaskService,
    private readonly finance?: FinanceServices,
    private readonly kitchen: KitchenServices = {},
  ) {}

  private get timeZone(): string {
    return this.ctx.config.timezone;
  }

  async getDashboard(auth: ResolvedSession, now: Date = new Date()): Promise<DashboardResponse> {
    const layout = await this.settings.getDashboardLayout(auth.user.id);
    const visible = new Set(layout.filter((item) => item.visible).map((item) => item.id));

    // Only visible widgets are computed; hidden ones cost nothing.
    const widgets = await Promise.all(
      DASHBOARD_WIDGETS.filter((def) => visible.has(def.id)).map((def) =>
        this.buildWidget(def, auth, now),
      ),
    );

    return {
      generatedAt: now.toISOString(),
      timezone: this.ctx.config.timezone,
      currency: this.ctx.config.currency,
      owner: { displayName: auth.user.displayName },
      layout,
      widgets,
    };
  }

  private async buildWidget(
    def: DashboardWidgetDefinition,
    auth: ResolvedSession,
    now: Date,
  ): Promise<DashboardWidgetPayload> {
    if (!isWidgetImplemented(def.id)) {
      return {
        id: def.id,
        status: 'not_implemented',
        availableInPhase: def.phase,
        phaseName: PHASES[def.phase],
      };
    }
    try {
      switch (def.id) {
        case 'account-security':
          return {
            id: 'account-security',
            status: 'ready',
            data: await this.accountSecurity(auth, now),
          };
        case 'schedule-today':
          return {
            id: 'schedule-today',
            status: 'ready',
            data: await this.scheduleToday(auth.user.id, now),
          };
        case 'tasks-progress':
          return {
            id: 'tasks-progress',
            status: 'ready',
            data: await this.tasksProgress(auth.user.id, now),
          };
        case 'weekly-productivity':
          return {
            id: 'weekly-productivity',
            status: 'ready',
            data: await this.weeklyProductivity(auth.user.id, now),
          };
        case 'daily-allowance':
          if (!this.finance) break;
          return {
            id: 'daily-allowance',
            status: 'ready',
            data: await this.dailyAllowance(auth.user.id, now),
          };
        case 'monthly-budget':
          if (!this.finance) break;
          return {
            id: 'monthly-budget',
            status: 'ready',
            data: await this.monthlyBudget(auth.user.id, now),
          };
        case 'upcoming-bills':
          if (!this.finance) break;
          return {
            id: 'upcoming-bills',
            status: 'ready',
            data: await this.finance.bills.upcoming(auth.user.id, now),
          };
        case 'savings-progress':
          if (!this.finance) break;
          return {
            id: 'savings-progress',
            status: 'ready',
            data: await this.finance.savings.progress(auth.user.id),
          };
        case 'daily-summary':
          if (!this.extras) break;
          return {
            id: 'daily-summary',
            status: 'ready',
            data: await this.extras.dailySummary(auth.user.id, now),
          };
        case 'partner-activity':
          if (!this.extras) break;
          return {
            id: 'partner-activity',
            status: 'ready',
            data: await this.extras.partnerActivity(auth.user.id),
          };
        case 'shared-expenses':
          if (!this.extras) break;
          return {
            id: 'shared-expenses',
            status: 'ready',
            data: await this.extras.sharedExpenses(auth.user.id, now),
          };
        case 'wellness-week':
          if (!this.extras) break;
          return {
            id: 'wellness-week',
            status: 'ready',
            data: await this.extras.wellness(auth.user.id, now),
          };
        case 'smart-suggestions': {
          if (!this.suggestions) break;
          const items = await this.suggestions(auth.user.id, now);
          return {
            id: 'smart-suggestions',
            status: 'ready',
            data: { items: items.slice(0, 4), total: items.length },
          };
        }
        case 'wellness-reminders':
          if (!this.kitchen.health) break;
          return {
            id: 'wellness-reminders',
            status: 'ready',
            data: await this.kitchen.health.widget(auth.user.id, now),
          };
        case 'sleep-summary':
          if (!this.kitchen.sleep) break;
          return {
            id: 'sleep-summary',
            status: 'ready',
            data: await this.kitchen.sleep.widget(auth.user.id, now),
          };
        case 'habit-completion':
          if (!this.kitchen.habits) break;
          return {
            id: 'habit-completion',
            status: 'ready',
            data: await this.kitchen.habits.widget(auth.user.id, now),
          };
        case 'household-reminders':
          if (!this.kitchen.household) break;
          return {
            id: 'household-reminders',
            status: 'ready',
            data: await this.kitchen.household.todayWidget(auth.user.id, now),
          };
        case 'planned-meals':
          if (!this.kitchen.mealPlans) break;
          return {
            id: 'planned-meals',
            status: 'ready',
            data: await this.kitchen.mealPlans.todayWidget(auth.user.id, now),
          };
        case 'nutrition-today':
          if (!this.kitchen.nutrition) break;
          return {
            id: 'nutrition-today',
            status: 'ready',
            data: await this.kitchen.nutrition.todayWidget(auth.user.id, now),
          };
        default:
          return {
            id: def.id,
            status: 'not_implemented',
            availableInPhase: def.phase,
            phaseName: PHASES[def.phase],
          };
      }
      // A module whose services aren't wired (only in narrow test set-ups) reports as not built.
      return {
        id: def.id,
        status: 'not_implemented',
        availableInPhase: def.phase,
        phaseName: PHASES[def.phase],
      };
    } catch (error) {
      this.ctx.logger.error({ err: error, widget: def.id }, 'Dashboard widget failed to load');
      return {
        id: def.id,
        status: 'error',
        message: 'This widget could not be loaded. Please try again.',
      };
    }
  }

  private async accountSecurity(
    auth: ResolvedSession,
    now: Date,
  ): Promise<AccountSecurityWidgetData> {
    const { prisma } = this.ctx;
    const userId = auth.user.id;

    const [previousSignIn, activeSessions] = await Promise.all([
      prisma.auditLog.findFirst({
        where: {
          userId,
          action: AUDIT_ACTIONS.loginSuccess,
          createdAt: { lt: auth.session.createdAt },
        },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true },
      }),
      prisma.session.count({ where: this.sessions.activeSessionsWhere(userId, now) }),
    ]);

    const failedSignInsSincePrevious = await prisma.auditLog.count({
      where: {
        userId,
        action: AUDIT_ACTIONS.loginFailure,
        ...(previousSignIn ? { createdAt: { gt: previousSignIn.createdAt } } : {}),
      },
    });

    return {
      accountCreatedAt: auth.user.createdAt.toISOString(),
      passwordChangedAt: auth.user.passwordChangedAt.toISOString(),
      currentSessionStartedAt: auth.session.createdAt.toISOString(),
      previousSignInAt: previousSignIn?.createdAt.toISOString() ?? null,
      failedSignInsSincePrevious,
      activeSessions,
    };
  }

  /** Today's events and routines (local day), with overlaps and routine progress. */
  async scheduleToday(userId: string, now: Date): Promise<ScheduleTodayWidgetData> {
    const date = todayLocal(now, this.timeZone);
    const { occurrences } = await this.schedules.listOccurrences(userId, date, addDays(date, 1));
    const items = occurrences.map((o) => ({
      occurrenceId: o.id,
      scheduleId: o.scheduleId,
      title: o.title,
      kind: o.kind,
      routinePeriod: o.routinePeriod,
      startAt: o.startAt,
      endAt: o.endAt,
      allDay: o.allDay,
      category: o.category,
      conflict: o.conflictsWith.length > 0,
      routineProgress: o.routine
        ? { completed: o.routine.completedCount, total: o.routine.totalCount }
        : null,
    }));
    const next = items.find((i) => !i.allDay && new Date(i.endAt).getTime() > now.getTime());
    return { date, items, nextUpId: next?.occurrenceId ?? null };
  }

  /**
   * Progress through today's to-dos: tasks due today, open overdue tasks, and anything completed
   * today. Percent = completed today ÷ (completed today + still open from that list).
   */
  async tasksProgress(userId: string, now: Date): Promise<TasksProgressWidgetData> {
    const date = todayLocal(now, this.timeZone);
    const dayStart = startOfLocalDay(date, this.timeZone);
    const dayEnd = startOfLocalDay(addDays(date, 1), this.timeZone);
    const { prisma } = this.ctx;

    const [dueToday, completedToday, openCandidates] = await Promise.all([
      prisma.task.count({ where: { userId, dueAt: { gte: dayStart, lt: dayEnd } } }),
      prisma.task.count({ where: { userId, completedAt: { gte: dayStart, lt: dayEnd } } }),
      prisma.task.findMany({
        where: { userId, completedAt: null, dueAt: { lt: dayEnd } },
        include: taskInclude,
        take: 500,
      }),
    ]);

    const overdue = openCandidates.filter((t) => isTaskOverdue(t, now, this.timeZone));
    const remaining = openCandidates.length;
    const total = completedToday + remaining;
    const top = [...openCandidates]
      .sort((a, b) => {
        const ao = isTaskOverdue(a, now, this.timeZone) ? 0 : 1;
        const bo = isTaskOverdue(b, now, this.timeZone) ? 0 : 1;
        if (ao !== bo) return ao - bo;
        const pr = PRIORITY_RANK[b.priority] - PRIORITY_RANK[a.priority];
        if (pr !== 0) return pr;
        return (a.dueAt?.getTime() ?? 0) - (b.dueAt?.getTime() ?? 0);
      })
      .slice(0, 5)
      .map((t) => this.tasks.toDTO(t, now));

    return {
      date,
      dueToday,
      completedToday,
      overdue: overdue.length,
      percent: total === 0 ? null : Math.round((completedToday / total) * 100),
      top,
    };
  }

  /** Tasks completed and routine steps checked off per day of the current week. */
  async weeklyProductivity(userId: string, now: Date): Promise<WeeklyProductivityWidgetData> {
    const settings = await this.ctx.prisma.userSettings.findUnique({
      where: { userId },
      select: { weekStartsOn: true },
    });
    const weekStartsOn = settings?.weekStartsOn === 0 ? 0 : 1;
    const today = todayLocal(now, this.timeZone);
    const weekStart = startOfWeek(today, weekStartsOn);
    const weekEnd = addDays(weekStart, 7);
    const dates = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));

    const [completedTasks, stepLogs, occurrences] = await Promise.all([
      this.ctx.prisma.task.findMany({
        where: {
          userId,
          completedAt: {
            gte: startOfLocalDay(weekStart, this.timeZone),
            lt: startOfLocalDay(weekEnd, this.timeZone),
          },
        },
        select: { completedAt: true },
      }),
      this.ctx.prisma.routineStepLog.findMany({
        where: {
          userId,
          occurrenceDate: { gte: localDateToDb(weekStart), lt: localDateToDb(weekEnd) },
        },
        select: { occurrenceDate: true },
      }),
      this.schedules.listOccurrences(userId, weekStart, weekEnd),
    ]);

    const days = dates.map((date) => ({
      date,
      tasksCompleted: completedTasks.filter(
        (t) => toLocalDate(t.completedAt!, this.timeZone) === date,
      ).length,
      routineStepsCompleted: stepLogs.filter((l) => dbDateToLocal(l.occurrenceDate) === date)
        .length,
      routineStepsPlanned: occurrences.occurrences
        .filter((o) => o.routine && o.routine.date === date)
        .reduce((sum, o) => sum + (o.routine?.totalCount ?? 0), 0),
    }));

    const soFar = days.filter((d) => d.date <= today);
    const planned = soFar.reduce((sum, d) => sum + d.routineStepsPlanned, 0);
    const done = soFar.reduce((sum, d) => sum + d.routineStepsCompleted, 0);

    return {
      weekStart,
      weekEnd: addDays(weekStart, 6),
      days,
      tasksCompleted: days.reduce((sum, d) => sum + d.tasksCompleted, 0),
      routineCompletionRate: planned === 0 ? null : Math.min(1, done / planned),
    };
  }

  /** Today's spending allowance from the month's budget (real records only). */
  async dailyAllowance(userId: string, now: Date): Promise<DailyAllowanceWidgetData> {
    const month = this.finance!.budgets.currentMonth(now);
    const budget = await this.finance!.budgets.get(userId, month, now);
    return {
      month,
      configured: budget.configured,
      dailyAllowance: budget.status.dailyAllowance,
      spentToday: budget.status.spentToday,
      leftToday: budget.status.leftToday,
      daysLeft: budget.status.daysLeft,
      remaining: budget.status.remaining,
      overspent: budget.status.overspent,
    };
  }

  async monthlyBudget(userId: string, now: Date): Promise<MonthlyBudgetWidgetData> {
    const month = this.finance!.budgets.currentMonth(now);
    const [budget, summary] = await Promise.all([
      this.finance!.budgets.get(userId, month, now),
      this.finance!.transactions.summary(userId, month),
    ]);
    return {
      month,
      configured: budget.configured,
      availableLiving: budget.status.availableLiving,
      spentLiving: budget.status.spentLiving,
      remaining: budget.status.remaining,
      percentUsed: budget.status.percentUsed,
      totalExpenses: budget.status.totalExpenses,
      income: budget.status.income,
      topCategories: summary.byCategory.slice(0, 3),
    };
  }
}
