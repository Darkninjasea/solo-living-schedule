import { lazy, type ComponentType } from 'react';

/**
 * Every page is its own download. `page()` also remembers how to fetch it early: the menus call
 * `preloadPath` when a link is hovered, focused or touched, so the code is usually there by the
 * time it is opened.
 */
type Loader<T> = () => Promise<T>;

const loaders = new Map<string, Loader<unknown>>();

function page<M, K extends keyof M>(load: Loader<M>, name: K, path?: string) {
  if (path) loaders.set(path, load);
  return lazy(async () => ({ default: (await load())[name] as ComponentType }));
}

export function preloadPath(to: string): void {
  // A failed early fetch is not an error: opening the page tries again and reports it.
  void loaders
    .get(to.split(/[?#]/)[0]!)?.()
    .catch(() => undefined);
}

const account = () => import('./AccountPages');

export const PAGES = {
  Setup: page(() => import('./SetupPage'), 'SetupPage'),
  Login: page(() => import('./LoginPage'), 'LoginPage', '/login'),
  Register: page(() => import('./RegisterPage'), 'RegisterPage', '/register'),
  Onboarding: page(() => import('./OnboardingPage'), 'OnboardingPage'),
  Welcome: page(account, 'WelcomePage'),
  ForgotPassword: page(account, 'ForgotPasswordPage', '/forgot-password'),
  ResetPassword: page(account, 'ResetPasswordPage'),
  VerifyEmail: page(account, 'VerifyEmailPage'),
  Join: page(() => import('./JoinPage'), 'JoinPage'),
  Privacy: page(() => import('./PrivacyPage'), 'PrivacyPage'),
  Dashboard: page(() => import('./DashboardPage'), 'DashboardPage', '/'),
  CommandCenter: page(() => import('./CommandCenterPage'), 'CommandCenterPage'),
  Schedule: page(() => import('./SchedulePage'), 'SchedulePage', '/schedule'),
  Tasks: page(() => import('./TasksPage'), 'TasksPage', '/tasks'),
  Notes: page(() => import('./NotesPage'), 'NotesPage', '/notes'),
  Notifications: page(() => import('./NotificationsPage'), 'NotificationsPage', '/notifications'),
  Settings: page(() => import('./SettingsPage'), 'SettingsPage', '/settings'),
  Finance: page(() => import('./FinancePage'), 'FinancePage', '/finance'),
  Budget: page(() => import('./BudgetPage'), 'BudgetPage', '/budget'),
  Bills: page(() => import('./BillsPage'), 'BillsPage', '/bills'),
  Savings: page(() => import('./SavingsPage'), 'SavingsPage', '/savings'),
  SharedExpenses: page(
    () => import('./SharedExpensesPage'),
    'SharedExpensesPage',
    '/shared-expenses',
  ),
  Together: page(() => import('./TogetherPage'), 'TogetherPage', '/together'),
  Habits: page(() => import('./HabitsPage'), 'HabitsPage', '/habits'),
  Goals: page(() => import('./GoalsPage'), 'GoalsPage', '/goals'),
  Sleep: page(() => import('./SleepPage'), 'SleepPage', '/sleep'),
  Wellness: page(() => import('./WellnessPage'), 'WellnessPage', '/wellness'),
  Health: page(() => import('./HealthPage'), 'HealthPage', '/health'),
  Household: page(() => import('./HouseholdPage'), 'HouseholdPage', '/household'),
  Groceries: page(() => import('./GroceriesPage'), 'GroceriesPage', '/groceries'),
  MealPlanner: page(() => import('./MealPlannerPage'), 'MealPlannerPage', '/meals'),
  Nutrition: page(() => import('./NutritionPage'), 'NutritionPage', '/nutrition'),
  Recipes: page(() => import('./RecipesPage'), 'RecipesPage', '/recipes'),
  Reports: page(() => import('./ReportsPage'), 'ReportsPage', '/reports'),
  Assistant: page(() => import('./AssistantPage'), 'AssistantPage', '/assistant'),
  Cooking: page(() => import('./CookingPage'), 'CookingPage', '/cooking'),
  Backup: page(() => import('./BackupPage'), 'BackupPage', '/backup'),
  NotFound: page(() => import('./NotFoundPage'), 'NotFoundPage'),
} as const;
