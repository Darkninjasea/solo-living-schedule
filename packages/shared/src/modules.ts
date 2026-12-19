/**
 * The 22 application modules from the specification (§3) and the phase that delivers each.
 * `status` must reflect reality: never mark a module "available" before it is built and tested.
 */

export type PhaseNumber = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export const PHASES: Record<PhaseNumber, string> = {
  1: 'Foundation',
  2: 'Daily Management',
  3: 'Finance',
  4: 'Independent Living',
  5: 'Sleep and Health',
  6: 'Intelligence',
  7: 'Windows',
  8: 'Finalization',
};

/** The phase this codebase has completed. Update when a phase is finished and tested. */
export const CURRENT_PHASE: PhaseNumber = 8;

export type ModuleStatus = 'available' | 'partial' | 'planned';

export type ModuleGroup =
  'overview' | 'daily' | 'money' | 'wellbeing' | 'kitchen' | 'home' | 'insights' | 'system';

export const MODULE_GROUP_LABELS: Record<ModuleGroup, string> = {
  overview: 'Overview',
  daily: 'Daily',
  money: 'Money',
  wellbeing: 'Wellbeing',
  kitchen: 'Kitchen',
  home: 'Home',
  insights: 'Insights',
  system: 'System',
};

export type ModuleId =
  | 'dashboard'
  | 'schedule'
  | 'tasks'
  | 'finance'
  | 'budget'
  | 'bills'
  | 'savings'
  | 'sleep'
  | 'wellness'
  | 'health'
  | 'meals'
  | 'cooking'
  | 'nutrition'
  | 'recipes'
  | 'groceries'
  | 'household'
  | 'habits'
  | 'goals'
  | 'reports'
  | 'assistant'
  | 'notifications'
  | 'settings'
  | 'backup';

export interface AppModule {
  id: ModuleId;
  /** Navigation order: the specification's 22 modules, with V2's Wellness after Sleep. */
  order: number;
  label: string;
  path: string;
  group: ModuleGroup;
  phase: PhaseNumber;
  status: ModuleStatus;
  summary: string;
  /** V2 modules the Claude edition (in-browser, single person) doesn't have */
  serverOnly?: boolean;
}

export const MODULES: readonly AppModule[] = [
  {
    id: 'dashboard',
    order: 1,
    label: 'Dashboard',
    path: '/',
    group: 'overview',
    phase: 1,
    status: 'partial',
    summary:
      'Personal command center. The widget framework, layout preferences and account widget are live; module widgets fill in as their phases ship.',
  },
  {
    id: 'schedule',
    order: 2,
    label: 'Daily Schedule',
    path: '/schedule',
    group: 'daily',
    phase: 2,
    status: 'available',
    summary:
      'Daily, weekly and monthly calendar views with recurring routines, drag-and-drop scheduling and conflict warnings.',
  },
  {
    id: 'tasks',
    order: 3,
    label: 'Tasks',
    path: '/tasks',
    group: 'daily',
    phase: 2,
    status: 'available',
    summary:
      'Tasks with categories, priorities, reminders, overdue detection and completion tracking.',
  },
  {
    id: 'finance',
    order: 4,
    label: 'Finance',
    path: '/finance',
    group: 'money',
    phase: 3,
    status: 'available',
    summary:
      'Income and expense tracking in Philippine Peso with exact decimal arithmetic, charts and CSV export.',
  },
  {
    id: 'budget',
    order: 5,
    label: 'Budget Planner',
    path: '/budget',
    group: 'money',
    phase: 3,
    status: 'available',
    summary:
      'Budgets, spending limits, daily allowance and 50% / 80% / 100% alerts without double counting.',
  },
  {
    id: 'bills',
    order: 6,
    label: 'Bills & Payments',
    path: '/bills',
    group: 'money',
    phase: 3,
    status: 'available',
    summary:
      'Recurring and one-time bills; paying a bill creates exactly one linked expense inside a transaction.',
  },
  {
    id: 'savings',
    order: 7,
    label: 'Savings',
    path: '/savings',
    group: 'money',
    phase: 3,
    status: 'available',
    summary: 'Savings goals and emergency funds backed by a contribution / withdrawal ledger.',
  },
  {
    id: 'sleep',
    order: 8,
    label: 'Sleep Tracker',
    path: '/sleep',
    group: 'wellbeing',
    phase: 5,
    status: 'available',
    summary:
      'Sleep logs that handle sessions crossing midnight, consistency analytics, goals and routines.',
  },
  {
    id: 'wellness',
    order: 9,
    label: 'Wellness',
    path: '/wellness',
    group: 'wellbeing',
    phase: 8,
    status: 'available',
    summary:
      'Exercise, water and a daily check-in with an optional private journal, with weekly statistics and general insights.',
    serverOnly: true,
  },
  {
    id: 'health',
    order: 10,
    label: 'Health Checker AI',
    path: '/health',
    group: 'wellbeing',
    phase: 5,
    status: 'available',
    summary:
      'Optional health records and an AI health-information assistant with strict safety rules. Not a doctor or an emergency service.',
  },
  {
    id: 'meals',
    order: 11,
    label: 'Meal Planner',
    path: '/meals',
    group: 'kitchen',
    phase: 4,
    status: 'available',
    summary:
      'Weekly and monthly meal plans linked to recipes, groceries, inventory, finance and nutrition.',
  },
  {
    id: 'cooking',
    order: 12,
    label: 'AI Cooking Guide',
    path: '/cooking',
    group: 'kitchen',
    phase: 6,
    status: 'available',
    summary:
      'Beginner-friendly cooking guidance, including Filipino dishes, with timers and food-safety notes.',
  },
  {
    id: 'nutrition',
    order: 13,
    label: 'Nutrition Tracker',
    path: '/nutrition',
    group: 'kitchen',
    phase: 4,
    status: 'available',
    summary:
      'Calories, protein, carbohydrates, fat, fiber and water with preserved historical snapshots.',
  },
  {
    id: 'recipes',
    order: 14,
    label: 'Recipe Library',
    path: '/recipes',
    group: 'kitchen',
    phase: 4,
    status: 'available',
    summary:
      'Searchable recipes with nutrition per serving, estimated cost and portion adjustment.',
  },
  {
    id: 'groceries',
    order: 15,
    label: 'Grocery Manager',
    path: '/groceries',
    group: 'kitchen',
    phase: 4,
    status: 'available',
    summary: 'Shopping lists, pantry and fridge inventory, expiry dates and low-stock warnings.',
  },
  {
    id: 'household',
    order: 16,
    label: 'Household',
    path: '/household',
    group: 'home',
    phase: 4,
    status: 'available',
    summary: 'Cleaning schedules, laundry reminders, chores, household inventory and maintenance.',
  },
  {
    id: 'habits',
    order: 17,
    label: 'Habit Tracker',
    path: '/habits',
    group: 'daily',
    phase: 4,
    status: 'available',
    summary: 'Custom habits with streaks, rest days, calendars and history.',
  },
  {
    id: 'goals',
    order: 18,
    label: 'Goals',
    path: '/goals',
    group: 'daily',
    phase: 4,
    status: 'available',
    summary: 'Personal goals with daily and weekly targets and progress tracking.',
  },
  {
    id: 'reports',
    order: 19,
    label: 'Reports & Analytics',
    path: '/reports',
    group: 'insights',
    phase: 6,
    status: 'available',
    summary:
      'Daily, weekly and monthly reports calculated from real records, kept separate from AI interpretation.',
  },
  {
    id: 'assistant',
    order: 20,
    label: 'AI Assistant',
    path: '/assistant',
    group: 'insights',
    phase: 6,
    status: 'available',
    summary:
      'An assistant that works with your actual records through permission-checked tools and confirms changes.',
  },
  {
    id: 'notifications',
    order: 21,
    label: 'Notifications',
    path: '/notifications',
    group: 'system',
    phase: 2,
    status: 'available',
    summary: 'Reminders and alerts from schedules, bills, budgets, habits and automations.',
  },
  {
    id: 'settings',
    order: 22,
    label: 'Settings',
    path: '/settings',
    group: 'system',
    phase: 1,
    status: 'partial',
    summary:
      'Profile, password, active sessions and security activity. More preferences arrive with later modules.',
  },
  {
    id: 'backup',
    order: 23,
    label: 'Backup & Restore',
    path: '/backup',
    group: 'system',
    phase: 8,
    status: 'available',
    summary:
      'Encrypted automatic and manual backups, CSV exports, integrity checks and confirmed restores.',
  },
] as const;

export function getModule(id: ModuleId): AppModule {
  const found = MODULES.find((m) => m.id === id);
  if (!found) throw new Error(`Unknown module: ${id}`);
  return found;
}

export function getModuleByPath(path: string): AppModule | undefined {
  return MODULES.find((m) => m.path === path);
}
