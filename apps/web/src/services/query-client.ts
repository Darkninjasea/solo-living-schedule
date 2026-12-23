import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { ApiError } from './api';
import { clearOfflineCache } from '../features/offline/persist';

export const queryKeys = {
  me: ['auth', 'me'] as const,
  setupStatus: ['auth', 'setup-status'] as const,
  profile: ['profile'] as const,
  dashboard: ['dashboard'] as const,
  settings: ['settings'] as const,
  sessions: ['auth', 'sessions'] as const,
  audit: (page: number, actor = 'all') => ['audit-logs', actor, page] as const,
  categories: ['task-categories'] as const,
  occurrencesAll: ['occurrences'] as const,
  occurrences: (start: string, end: string) => ['occurrences', start, end] as const,
  tasksAll: ['tasks'] as const,
  tasks: (status: 'open' | 'completed', page = 1) => ['tasks', status, page] as const,
  notificationsAll: ['notifications'] as const,
  notifications: (page: number, unreadOnly: boolean) =>
    ['notifications', 'list', page, unreadOnly] as const,
  unreadCount: ['notifications', 'unread-count'] as const,
  financeOptions: ['finance', 'options'] as const,
  financeAll: ['finance'] as const,
  financeSummary: (month: string) => ['finance', 'summary', month] as const,
  transactions: (filters: object) => ['finance', 'transactions', filters] as const,
  budgetsAll: ['budgets'] as const,
  budget: (month: string) => ['budgets', month] as const,
  billsAll: ['bills'] as const,
  bills: (status: string) => ['bills', 'list', status] as const,
  bill: (id: string) => ['bills', 'detail', id] as const,
  savingsAll: ['savings'] as const,
  savingsGoals: (archived: boolean) => ['savings', 'goals', archived] as const,
  savingsGoal: (id: string) => ['savings', 'goal', id] as const,
  recipesAll: ['recipes'] as const,
  recipes: (filters: object) => ['recipes', 'list', filters] as const,
  healthAll: ['health'] as const,
  healthRecords: (kind: string) => ['health', 'records', kind] as const,
  healthProfile: ['health', 'profile'] as const,
  healthStatus: ['health', 'status'] as const,
  healthHistory: ['health', 'history'] as const,
  healthConversation: (id: string) => ['health', 'history', id] as const,
  workspace: ['workspace'] as const,
  search: (q: string) => ['search', q] as const,
  commandCenter: ['command-center'] as const,
  togetherAll: ['together'] as const,
  together: ['together', 'overview'] as const,
  togetherTimeline: (start: string, end: string) => ['together', 'timeline', start, end] as const,
  togetherFeed: ['together', 'feed'] as const,
  backup: ['backup'] as const,
  notesAll: ['notes'] as const,
  notes: (status: 'open' | 'all') => ['notes', status] as const,
  threads: ['messages', 'threads'] as const,
  thread: (type: string, id: string | null) =>
    ['messages', 'thread', type, id ?? 'general'] as const,
  notificationPrefs: ['notifications', 'preferences'] as const,
  aiStatus: ['ai', 'status'] as const,
  aiConversations: ['ai', 'conversations'] as const,
  aiConversation: (id: string) => ['ai', 'conversations', id] as const,
  aiQuick: (id: string) => ['ai', 'quick', id] as const,
  reportsAll: ['reports'] as const,
  report: (kind: string, date: string) => ['reports', kind, date] as const,
  reportHistory: ['reports', 'history'] as const,
  recommendations: ['reports', 'recommendations'] as const,
  automations: ['automations'] as const,
  cookMatches: ['cooking', 'matches'] as const,
  sleepAll: ['sleep'] as const,
  sleepLogs: ['sleep', 'logs'] as const,
  sleepAnalytics: ['sleep', 'analytics'] as const,
  sleepReminders: ['sleep', 'reminders'] as const,
  sleepImports: ['sleep', 'imports'] as const,
  habitsAll: ['habits'] as const,
  habits: ['habits', 'list'] as const,
  habitCalendar: (id: string, month: string) => ['habits', 'calendar', id, month] as const,
  goalsAll: ['goals'] as const,
  goals: ['goals', 'list'] as const,
  goal: (id: string) => ['goals', 'detail', id] as const,
  householdAll: ['household'] as const,
  chores: ['household', 'chores'] as const,
  choreAgenda: (from: string, to: string) => ['household', 'agenda', from, to] as const,
  choreHistory: (id: string) => ['household', 'history', id] as const,
  groceriesAll: ['groceries'] as const,
  shoppingLists: ['groceries', 'lists'] as const,
  shoppingList: (id: string) => ['groceries', 'list', id] as const,
  inventoryAll: ['inventory'] as const,
  inventory: (filters: object) => ['inventory', 'list', filters] as const,
  inventoryUsage: (id: string) => ['inventory', 'usage', id] as const,
  mealPlansAll: ['meal-plans'] as const,
  mealPlans: (from: string, to: string) => ['meal-plans', 'range', from, to] as const,
  plannedGroceries: (from: string, to: string) => ['meal-plans', 'groceries', from, to] as const,
  nutritionAll: ['nutrition'] as const,
  nutritionDay: (date: string) => ['nutrition', 'day', date] as const,
  nutritionWeek: (date: string) => ['nutrition', 'week', date] as const,
  foods: (q: string) => ['nutrition', 'foods', q] as const,
};

function handleUnauthenticated(error: unknown) {
  // Session expired or revoked elsewhere: drop the user so the route guard sends them to sign in.
  if (error instanceof ApiError && error.status === 401) {
    // The session is over: the saved offline screens go with it.
    queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== 'auth' });
    queryClient.setQueryData(queryKeys.me, null);
    clearOfflineCache();
  }
}

export const queryClient = new QueryClient({
  queryCache: new QueryCache({ onError: handleUnauthenticated }),
  mutationCache: new MutationCache({ onError: handleUnauthenticated }),
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: (failureCount, error) => {
        if (error instanceof ApiError && error.status >= 400 && error.status < 500) return false;
        return failureCount < 2;
      },
    },
    mutations: { retry: false },
  },
});
