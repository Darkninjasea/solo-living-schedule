/**
 * The Claude edition's single in-page runtime: storage, the in-memory store, the services
 * and the reminders loop. Created once, on first use.
 */
import { createBrowserBackend, createClaudeBackend } from './backend';
import { createDeviceBackend } from './device-backend';
import {
  DashboardService,
  NotificationService,
  ReminderService,
  ScheduleService,
  SettingsService,
  TaskService,
} from './services';
import {
  LocalBillService,
  LocalBudgetService,
  LocalSavingsService,
  LocalTransactionService,
  type LocalFinance,
} from './finance';
import { LocalMealPlanService, LocalNutritionService, LocalRecipeService } from './kitchen';
import { LocalGroceryService } from './groceries';
import { LocalHabitService } from './habits';
import { LocalHouseholdService } from './household';
import { LocalSleepService } from './sleep';
import { LocalHealthService } from './health';
import { getClaudeAi, getClaudeHealthAi } from './claude-ai';
import { LocalIntelligence } from './intelligence';
import { LocalStore } from './store';
import { ON_DEVICE } from './edition';

export interface LocalRuntime {
  store: LocalStore;
  startedAt: Date;
  schedules: ScheduleService;
  tasks: TaskService;
  notifications: NotificationService;
  reminders: ReminderService;
  settings: SettingsService;
  dashboard: DashboardService;
  finance: LocalFinance;
  recipes: LocalRecipeService;
  nutrition: LocalNutritionService;
  mealPlans: LocalMealPlanService;
  groceries: LocalGroceryService;
  household: LocalHouseholdService;
  habits: LocalHabitService;
  sleep: LocalSleepService;
  health: LocalHealthService;
  intelligence: LocalIntelligence;
}

let runtime: LocalRuntime | null = null;

export function getRuntime(): LocalRuntime {
  if (runtime) return runtime;
  const backend =
    __SLS_STORAGE__ === 'browser'
      ? createBrowserBackend()
      : ON_DEVICE
        ? createDeviceBackend()
        : createClaudeBackend();
  const store = new LocalStore(backend);
  const schedules = new ScheduleService(store);
  const tasks = new TaskService(store);
  const notifications = new NotificationService(store);
  const settings = new SettingsService(store);
  const transactions = new LocalTransactionService(store);
  const bills = new LocalBillService(store, transactions);
  const finance: LocalFinance = {
    transactions,
    bills,
    budgets: new LocalBudgetService(store, transactions, bills),
    savings: new LocalSavingsService(store, notifications),
  };
  const nutrition = new LocalNutritionService(store);
  const mealPlans = new LocalMealPlanService(store, nutrition);
  const groceries = new LocalGroceryService(store, transactions, mealPlans, notifications);
  const household = new LocalHouseholdService(store);
  const habits = new LocalHabitService(store, settings);
  const sleep = new LocalSleepService(store);
  const health = new LocalHealthService(store, getClaudeHealthAi);
  const base = {
    finance,
    recipes: new LocalRecipeService(store),
    nutrition,
    mealPlans,
    groceries,
    household,
    habits,
    sleep,
    health,
    store,
    startedAt: new Date(),
    schedules,
    tasks,
    notifications,
    reminders: new ReminderService(store, notifications, finance, [
      groceries,
      household,
      sleep,
      health,
    ]),
    settings,
    dashboard: new DashboardService(settings, schedules, tasks, finance, {
      nutrition,
      mealPlans,
      household,
      habits,
      sleep,
      health,
    }),
  };
  const intelligence = new LocalIntelligence(base, getClaudeAi);
  base.reminders.setGate(() => intelligence.gate());
  base.dashboard.setSuggestions(async () => intelligence.recommendations());
  runtime = { ...base, intelligence };
  return runtime;
}

/** How far back reminders are looked for when the app opens (matches the server job). */
const LOOKBACK_MS = 24 * 60 * 60 * 1000;
const REMINDER_INTERVAL_MS = 60_000;

/**
 * Checks for due reminders now and every minute while the page is open. There is no server
 * in the Claude edition, so nothing runs while the app is closed; on opening, anything due in
 * the last 24 hours that hasn't ended is caught up.
 */
export function startReminders(onCreated: () => void): () => void {
  const { store, reminders, intelligence } = getRuntime();
  let stopped = false;
  let running = false;

  const tick = async () => {
    if (stopped || running) return;
    running = true;
    try {
      const now = new Date();
      const created = await reminders.dispatch(new Date(now.getTime() - LOOKBACK_MS), now);
      // The automation engine: briefings, reviews and weekly reports due while the page is open,
      // or missed in the last few hours.
      const ran = await intelligence.runDue(now);
      if (created > 0 || ran > 0) onCreated();
    } catch {
      // Storage not confirmed yet or briefly unreachable: the next tick tries again.
    } finally {
      running = false;
    }
  };

  void store.ready().then(() => {
    void tick();
  });
  const timer = setInterval(() => void tick(), REMINDER_INTERVAL_MS);
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}
