import type { ModuleId, PhaseNumber } from './modules.js';
import { CURRENT_PHASE } from './modules.js';

/**
 * Dashboard widget registry (specification §4).
 * A widget only reports data once its source module has shipped; until then the
 * API returns an explicit "not yet available" state — never placeholder numbers.
 */

export const DASHBOARD_WIDGET_IDS = [
  'daily-summary',
  'schedule-today',
  'tasks-progress',
  'weekly-productivity',
  'account-security',
  'daily-allowance',
  'monthly-budget',
  'upcoming-bills',
  'savings-progress',
  'planned-meals',
  'nutrition-today',
  'sleep-summary',
  'wellness-reminders',
  'habit-completion',
  'household-reminders',
  'smart-suggestions',
  'partner-activity',
  'shared-expenses',
  'wellness-week',
] as const;

export type DashboardWidgetId = (typeof DASHBOARD_WIDGET_IDS)[number];

export type DashboardWidgetSize = 'sm' | 'md' | 'lg';

export interface DashboardWidgetDefinition {
  id: DashboardWidgetId;
  title: string;
  description: string;
  sourceModule: ModuleId;
  phase: PhaseNumber;
  size: DashboardWidgetSize;
  /** Whether the widget is shown on a fresh layout. */
  defaultVisible: boolean;
  /** V2 widgets the Claude edition (single person, no server) doesn't have */
  serverOnly?: boolean;
}

export const DASHBOARD_WIDGETS: readonly DashboardWidgetDefinition[] = [
  {
    id: 'daily-summary',
    title: 'Your day',
    description: 'Today in a sentence or two, and the suggestions that would make it better.',
    sourceModule: 'schedule',
    phase: 8,
    size: 'lg',
    defaultVisible: true,
    serverOnly: true,
  },
  {
    id: 'schedule-today',
    title: "Today's schedule",
    description: 'Your schedule for today and upcoming activities.',
    sourceModule: 'schedule',
    phase: 2,
    size: 'md',
    defaultVisible: true,
  },
  {
    id: 'tasks-progress',
    title: 'Tasks',
    description: "Today's tasks and completion percentage.",
    sourceModule: 'tasks',
    phase: 2,
    size: 'md',
    defaultVisible: true,
  },
  {
    id: 'weekly-productivity',
    title: 'Weekly productivity',
    description: 'Tasks and routines completed this week.',
    sourceModule: 'tasks',
    phase: 2,
    size: 'md',
    defaultVisible: true,
  },
  {
    id: 'account-security',
    title: 'Account & security',
    description: 'Your sign-in activity and active sessions.',
    sourceModule: 'settings',
    phase: 1,
    size: 'md',
    defaultVisible: true,
  },
  {
    id: 'daily-allowance',
    title: 'Daily allowance',
    description: 'How much you can spend today within your living budget.',
    sourceModule: 'budget',
    phase: 3,
    size: 'md',
    defaultVisible: true,
  },
  {
    id: 'monthly-budget',
    title: 'Monthly budget',
    description: 'Expenses so far and the remaining monthly budget.',
    sourceModule: 'finance',
    phase: 3,
    size: 'md',
    defaultVisible: true,
  },
  {
    id: 'upcoming-bills',
    title: 'Upcoming bills',
    description: 'Bills due soon and anything overdue.',
    sourceModule: 'bills',
    phase: 3,
    size: 'md',
    defaultVisible: true,
  },
  {
    id: 'savings-progress',
    title: 'Savings',
    description: 'Progress toward your savings goals.',
    sourceModule: 'savings',
    phase: 3,
    size: 'md',
    defaultVisible: true,
  },
  {
    id: 'planned-meals',
    title: 'Planned meals',
    description: "Today's planned breakfast, lunch, dinner and snacks.",
    sourceModule: 'meals',
    phase: 4,
    size: 'md',
    defaultVisible: true,
  },
  {
    id: 'nutrition-today',
    title: 'Calories & protein',
    description: 'Calories and protein consumed today against your targets.',
    sourceModule: 'nutrition',
    phase: 4,
    size: 'sm',
    defaultVisible: true,
  },
  {
    id: 'sleep-summary',
    title: 'Sleep',
    description: "Last night's sleep duration and your sleep consistency.",
    sourceModule: 'sleep',
    phase: 5,
    size: 'sm',
    defaultVisible: true,
  },
  {
    id: 'wellness-reminders',
    title: 'Health & wellness',
    description: 'Health and wellness reminders you have set.',
    sourceModule: 'health',
    phase: 5,
    size: 'sm',
    defaultVisible: true,
  },
  {
    id: 'habit-completion',
    title: 'Habits',
    description: "Today's habit completion and streaks.",
    sourceModule: 'habits',
    phase: 4,
    size: 'sm',
    defaultVisible: true,
  },
  {
    id: 'household-reminders',
    title: 'Household',
    description: 'Chores, laundry and maintenance reminders.',
    sourceModule: 'household',
    phase: 4,
    size: 'sm',
    defaultVisible: true,
  },
  {
    id: 'smart-suggestions',
    title: 'Suggestions',
    description:
      'Suggestions from your records (bills, budget pace, food to use up), each with its reason.',
    sourceModule: 'reports',
    phase: 6,
    size: 'md',
    defaultVisible: true,
  },
  {
    id: 'partner-activity',
    title: 'Partner activity',
    description: 'What you and your partner did lately in the shared workspace.',
    sourceModule: 'dashboard',
    phase: 8,
    size: 'md',
    defaultVisible: true,
    serverOnly: true,
  },
  {
    id: 'shared-expenses',
    title: 'Shared expenses',
    description: 'Who owes whom, and what you spent together this month.',
    sourceModule: 'finance',
    phase: 8,
    size: 'sm',
    defaultVisible: true,
    serverOnly: true,
  },
  {
    id: 'wellness-week',
    title: 'Wellness this week',
    description: 'Active minutes against your goal, water today and your daily check-in.',
    sourceModule: 'wellness',
    phase: 8,
    size: 'md',
    defaultVisible: true,
    serverOnly: true,
  },
] as const;

export interface DashboardLayoutItem {
  id: DashboardWidgetId;
  visible: boolean;
  /** V2: the person's chosen size; the widget's own size when absent. */
  size?: DashboardWidgetSize;
}

const WIDGET_SIZES: readonly DashboardWidgetSize[] = ['sm', 'md', 'lg'];
/** The size a widget is shown at: the person's choice, or its default. */
export const widgetSize = (item: { id: DashboardWidgetId; size?: DashboardWidgetSize }) =>
  item.size ?? getWidgetDefinition(item.id).size;

export const MAX_DASHBOARD_LAYOUT_ITEMS = DASHBOARD_WIDGET_IDS.length;

export function isDashboardWidgetId(value: unknown): value is DashboardWidgetId {
  return typeof value === 'string' && (DASHBOARD_WIDGET_IDS as readonly string[]).includes(value);
}

export function getWidgetDefinition(id: DashboardWidgetId): DashboardWidgetDefinition {
  const def = DASHBOARD_WIDGETS.find((w) => w.id === id);
  if (!def) throw new Error(`Unknown dashboard widget: ${id}`);
  return def;
}

/** Whether a widget's source module has shipped in the current build. */
export function isWidgetImplemented(
  id: DashboardWidgetId,
  currentPhase: PhaseNumber = CURRENT_PHASE,
): boolean {
  return getWidgetDefinition(id).phase <= currentPhase;
}

export function getDefaultDashboardLayout(): DashboardLayoutItem[] {
  return DASHBOARD_WIDGETS.map((w) => ({ id: w.id, visible: w.defaultVisible }));
}

/**
 * Turns a stored (possibly stale or malformed) layout into a complete, valid layout:
 * keeps the stored order and visibility of known widgets, drops unknown and duplicate
 * entries, and appends widgets added in newer versions with their default visibility.
 */
export function normalizeDashboardLayout(stored: unknown): DashboardLayoutItem[] {
  const result: DashboardLayoutItem[] = [];
  const seen = new Set<DashboardWidgetId>();

  if (Array.isArray(stored)) {
    for (const entry of stored) {
      if (typeof entry !== 'object' || entry === null) continue;
      const { id, visible, size } = entry as { id?: unknown; visible?: unknown; size?: unknown };
      if (!isDashboardWidgetId(id) || seen.has(id)) continue;
      seen.add(id);
      result.push({
        id,
        visible: typeof visible === 'boolean' ? visible : getWidgetDefinition(id).defaultVisible,
        ...(WIDGET_SIZES.includes(size as DashboardWidgetSize)
          ? { size: size as DashboardWidgetSize }
          : {}),
      });
    }
  }

  for (const widget of DASHBOARD_WIDGETS) {
    if (!seen.has(widget.id)) result.push({ id: widget.id, visible: widget.defaultVisible });
  }

  return result;
}
