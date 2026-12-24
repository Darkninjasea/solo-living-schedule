import type { AppContext } from '../context.ts';
import { AuthService } from '../modules/auth/auth.service.ts';
import { CategoryService } from '../modules/categories/categories.service.ts';
import { DashboardService } from '../modules/dashboard/dashboard.service.ts';
import { BillService } from '../modules/finance/bills.service.ts';
import { BudgetService } from '../modules/finance/budgets.service.ts';
import { PaymentMethodService } from '../modules/finance/payment-methods.service.ts';
import { SavingsService } from '../modules/finance/savings.service.ts';
import { HabitService } from '../modules/habits/habits.service.ts';
import { SleepService } from '../modules/sleep/sleep.service.ts';
import { createHealthAiProvider, type HealthAiProvider } from '../modules/health/health-ai.ts';
import { HealthService } from '../modules/health/health.service.ts';
import { HouseholdService } from '../modules/household/household.service.ts';
import { GroceryService } from '../modules/kitchen/groceries.service.ts';
import { MealPlanService } from '../modules/kitchen/meal-plans.service.ts';
import { NutritionService } from '../modules/kitchen/nutrition.service.ts';
import { RecipeService } from '../modules/kitchen/recipes.service.ts';
import { TransactionService } from '../modules/finance/transactions.service.ts';
import { NotificationService } from '../modules/notifications/notifications.service.ts';
import { PushService } from '../modules/notifications/push.service.ts';
import { BackupNotices } from '../modules/backup/backup-notices.ts';
import { ReminderService } from '../modules/notifications/reminders.service.ts';
import { ScheduleService } from '../modules/schedules/schedules.service.ts';
import { SettingsService } from '../modules/settings/settings.service.ts';
import { SearchService } from '../modules/search/search.service.ts';
import { TaskService } from '../modules/tasks/tasks.service.ts';
import { PartnerService } from '../modules/partner/partner.service.ts';
import { CollaborationService } from '../modules/partner/collab.service.ts';
import { LiveHub } from '../modules/partner/live.ts';
import { BackupService } from '../modules/backup/backup.service.ts';
import { CommunicationService } from '../modules/partner/communication.service.ts';
import { CommandCenterService } from '../modules/partner/command-center.service.ts';
import { TogetherService } from '../modules/partner/together.service.ts';
import { HistoryService } from '../modules/history/history.service.ts';
import { AchievementService } from '../modules/habits/achievements.service.ts';
import { ChallengeService } from '../modules/habits/challenges.service.ts';
import { SharedExpenseService } from '../modules/finance/shared-expenses.service.ts';
import { runWithScope } from '../lib/request-scope.ts';
import { WellnessService } from '../modules/wellness/wellness.service.ts';
import { PlanningService } from '../modules/planning/planning.service.ts';
import { createAiProvider, type AiProvider } from '../modules/intelligence/ai-provider.ts';
import { AssistantService } from '../modules/intelligence/assistant.service.ts';
import { CookingService } from '../modules/intelligence/cooking.service.ts';
import {
  AutomationService,
  IntelligenceCore,
  ReportService,
} from '../modules/intelligence/intelligence.service.ts';
import { AuditService } from './audit.service.ts';
import { CsrfService } from './csrf.service.ts';
import { JobRunner } from './job-runner.ts';
import { SessionService } from './session.service.ts';
import { createMailer, type Mailer } from './mail.service.ts';
import { AccountService } from '../modules/auth/account.service.ts';

export interface Services {
  mailer: Mailer;
  account: AccountService;
  audit: AuditService;
  csrf: CsrfService;
  sessions: SessionService;
  auth: AuthService;
  settings: SettingsService;
  dashboard: DashboardService;
  categories: CategoryService;
  schedules: ScheduleService;
  tasks: TaskService;
  search: SearchService;
  notifications: NotificationService;
  reminders: ReminderService;
  push: PushService;
  paymentMethods: PaymentMethodService;
  transactions: TransactionService;
  bills: BillService;
  budgets: BudgetService;
  savings: SavingsService;
  recipes: RecipeService;
  nutrition: NutritionService;
  mealPlans: MealPlanService;
  groceries: GroceryService;
  household: HouseholdService;
  habits: HabitService;
  sleep: SleepService;
  health: HealthService;
  jobs: JobRunner;
  backup: BackupService;
  partner: PartnerService;
  live: LiveHub;
  collab: CollaborationService;
  communication: CommunicationService;
  commandCenter: CommandCenterService;
  together: TogetherService;
  history: HistoryService;
  achievements: AchievementService;
  challenges: ChallengeService;
  sharedExpenses: SharedExpenseService;
  wellness: WellnessService;
  planning: PlanningService;
  intelligence: {
    core: IntelligenceCore;
    reports: ReportService;
    automations: AutomationService;
    assistant: AssistantService;
    cooking: CookingService;
  };
}

export function createServices(
  ctx: AppContext,
  options: {
    healthAi?: HealthAiProvider | null;
    ai?: AiProvider | null;
    mailer?: Mailer;
    pushFetch?: typeof fetch;
  } = {},
): Services {
  const audit = new AuditService(ctx);
  const mailer = options.mailer ?? createMailer(ctx);
  const csrf = new CsrfService(ctx.config.session.secret);
  const sessions = new SessionService(ctx);
  const settings = new SettingsService(ctx, audit);
  const categories = new CategoryService(ctx);
  const schedules = new ScheduleService(ctx, categories);
  const tasks = new TaskService(ctx, categories);
  const notifications = new NotificationService(ctx);
  const paymentMethods = new PaymentMethodService(ctx);
  const transactions = new TransactionService(ctx, paymentMethods);
  const bills = new BillService(ctx, paymentMethods, transactions);
  const budgets = new BudgetService(ctx, transactions, bills);
  const savings = new SavingsService(ctx, notifications);
  const nutrition = new NutritionService(ctx);
  const mealPlans = new MealPlanService(ctx, nutrition);
  const groceries = new GroceryService(ctx, paymentMethods, transactions, mealPlans);
  const household = new HouseholdService(ctx);
  const recipes = new RecipeService(ctx);
  const habits = new HabitService(ctx, settings);
  const sleep = new SleepService(ctx);
  const health = new HealthService(
    ctx,
    options.healthAi !== undefined ? options.healthAi : createHealthAiProvider(ctx.config.ai),
  );
  const live = new LiveHub(ctx.logger);
  const partner = new PartnerService(ctx, sessions, audit, live, mailer, notifications);
  const together = new TogetherService(ctx, schedules, household);
  const achievements = new AchievementService(ctx, habits, notifications);
  const collab = new CollaborationService(ctx, audit, notifications, live);
  const wellness = new WellnessService(ctx, settings);
  const base = {
    live,
    collab,
    audit,
    csrf,
    sessions,
    settings,
    categories,
    schedules,
    tasks,
    search: new SearchService(ctx, schedules),
    notifications,
    reminders: new ReminderService(ctx, notifications, bills, budgets, [
      groceries,
      household,
      mealPlans,
      habits,
      sleep,
      health,
      wellness,
      new BackupNotices(ctx),
    ]),
    push: new PushService(ctx, options.pushFetch),
    paymentMethods,
    transactions,
    bills,
    budgets,
    savings,
    recipes,
    nutrition,
    mealPlans,
    groceries,
    household,
    habits,
    sleep,
    health,
    jobs: new JobRunner(ctx),
    backup: new BackupService(ctx, audit),
    auth: new AuthService(ctx, sessions, audit),
    partner,
    mailer,
    account: new AccountService(ctx, sessions, audit, mailer, partner),
    communication: new CommunicationService(ctx),
    commandCenter: new CommandCenterService(ctx, schedules, tasks),
    together,
    history: new HistoryService(ctx),
    achievements,
    challenges: new ChallengeService(ctx, together, achievements, collab, audit),
    sharedExpenses: new SharedExpenseService(ctx, together, audit, collab),
    wellness,
    planning: new PlanningService(ctx, schedules, tasks, {
      mealPlans,
      recipes,
      nutrition,
      groceries,
    }),
    dashboard: new DashboardService(
      ctx,
      sessions,
      settings,
      schedules,
      tasks,
      {
        budgets,
        bills,
        savings,
        transactions,
      },
      { nutrition, mealPlans, household, habits, sleep, health },
    ),
  };
  const core = new IntelligenceCore(
    ctx,
    base,
    options.ai !== undefined ? options.ai : createAiProvider(ctx.config.ai),
  );
  const reports = new ReportService(core);
  const automations = new AutomationService(core, reports);
  base.reminders.setGate((userId) => automations.gate(userId));
  base.dashboard.setSuggestions((userId, now) => reports.recommendations(userId, now));
  base.dashboard.setExtras({
    dailySummary: (userId, now) => base.planning.today(userId, now),
    async partnerActivity(userId) {
      // The person's own view of the pair, as on the Together page.
      return runWithScope(
        { role: 'OWNER', actorId: userId, ownerId: userId, isPartnerElsewhere: false },
        async () => {
          const pair = await together.pair(userId);
          if (!pair.other) return { connected: false, partnerName: null, items: [] };
          const feed = await together.feed(userId, null);
          return {
            connected: true,
            partnerName: pair.other.displayName,
            items: feed.items.slice(0, 5),
          };
        },
      );
    },
    async sharedExpenses(userId, now) {
      const r = await base.sharedExpenses.list(userId, undefined, now);
      return {
        connected: r.connected,
        balance: r.balance,
        balanceText: r.balanceText,
        monthTotal: r.monthTotals.total,
        monthMine: r.monthTotals.mine,
      };
    },
    async wellness(userId, now) {
      const [today, week] = await Promise.all([
        wellness.today(userId, now),
        wellness.week(userId, undefined, now),
      ]);
      return {
        activeMinutes: week.totals.activeMinutes,
        goal: week.goals.activeMinutesWeek,
        activeDays: week.totals.activeDays,
        waterMl: today.waterMl,
        waterGoal: today.goals.waterMl,
        checkedInToday: today.checkin !== null,
        mood: today.checkin?.mood ?? null,
      };
    },
  });
  return {
    ...base,
    intelligence: {
      core,
      reports,
      automations,
      assistant: new AssistantService(core),
      cooking: new CookingService(core),
    },
  };
}
