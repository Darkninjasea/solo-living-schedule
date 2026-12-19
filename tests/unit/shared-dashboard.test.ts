import { describe, expect, it } from 'vitest';
import {
  CURRENT_PHASE,
  DASHBOARD_WIDGET_IDS,
  DASHBOARD_WIDGETS,
  MODULES,
  getDefaultDashboardLayout,
  isWidgetImplemented,
  normalizeDashboardLayout,
} from '@sls/shared';

describe('dashboard layout normalisation', () => {
  it('returns the full default layout for missing or malformed input', () => {
    const defaults = getDefaultDashboardLayout();
    expect(defaults.map((w) => w.id)).toEqual([...DASHBOARD_WIDGET_IDS]);
    for (const input of [null, undefined, 'x', 42, {}, [null, 1, 'a']]) {
      expect(normalizeDashboardLayout(input)).toEqual(defaults);
    }
  });

  it('keeps stored order and visibility, then appends missing widgets', () => {
    const result = normalizeDashboardLayout([
      { id: 'account-security', visible: true },
      { id: 'tasks-progress', visible: false },
    ]);
    expect(result).toHaveLength(DASHBOARD_WIDGET_IDS.length);
    expect(result.slice(0, 2)).toEqual([
      { id: 'account-security', visible: true },
      { id: 'tasks-progress', visible: false },
    ]);
    expect(new Set(result.map((w) => w.id)).size).toBe(DASHBOARD_WIDGET_IDS.length);
  });

  it('drops unknown and duplicate entries and repairs bad visibility values', () => {
    const result = normalizeDashboardLayout([
      { id: 'retired-widget', visible: true },
      { id: 'sleep-summary', visible: false },
      { id: 'sleep-summary', visible: true },
      { id: 'savings-progress', visible: 'yes' },
    ]);
    expect(result[0]).toEqual({ id: 'sleep-summary', visible: false });
    expect(result[1]).toEqual({ id: 'savings-progress', visible: true });
    expect(result.filter((w) => w.id === 'sleep-summary')).toHaveLength(1);
    expect(result.some((w) => (w.id as string) === 'retired-widget')).toBe(false);
  });
});

describe('module and widget registry', () => {
  it('lists the 22 modules from the specification, plus V2 Wellness, in order, with unique ids and paths', () => {
    expect(MODULES).toHaveLength(23);
    expect(MODULES.map((m) => m.order)).toEqual(Array.from({ length: 23 }, (_, i) => i + 1));
    expect(new Set(MODULES.map((m) => m.id)).size).toBe(23);
    expect(new Set(MODULES.map((m) => m.path)).size).toBe(23);
  });

  it('never marks a module from a later phase as available', () => {
    for (const module of MODULES) {
      if (module.phase > CURRENT_PHASE) expect(module.status, module.id).toBe('planned');
      else expect(module.status, module.id).not.toBe('planned');
    }
  });

  it('only implements widgets whose phase has shipped', () => {
    const implemented = DASHBOARD_WIDGETS.filter((w) => isWidgetImplemented(w.id)).map((w) => w.id);
    expect(implemented).toEqual([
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
    ]);
    expect(isWidgetImplemented('smart-suggestions', 5)).toBe(false);
    expect(isWidgetImplemented('monthly-budget', 2)).toBe(false);
    expect(isWidgetImplemented('planned-meals', 3)).toBe(false);
    expect(isWidgetImplemented('sleep-summary', 4)).toBe(false);
  });

  it('points every widget at a real module', () => {
    const moduleIds = new Set(MODULES.map((m) => m.id));
    for (const widget of DASHBOARD_WIDGETS) expect(moduleIds.has(widget.sourceModule)).toBe(true);
  });
});
