import { describe, expect, it } from 'vitest';
import type { DashboardWidgetPayload } from '@sls/shared';
import { fillRows, heroFigures, isDrawn } from '../../apps/web/src/features/dashboard/arrange';

const total = (
  spans: Map<string, { two: number; four: number }>,
  key: 'two' | 'four',
  columns: number,
) => {
  let used = 0;
  for (const s of spans.values()) {
    used += s[key];
    expect(used).toBeLessThanOrEqual(columns);
    if (used === columns) used = 0;
  }
  return used;
};

describe('dashboard rows', () => {
  it('leaves no holes for any mix of sizes', () => {
    const sizes = ['sm', 'md', 'lg'] as const;
    const ids = ['sleep-summary', 'habit-completion', 'planned-meals', 'tasks-progress'] as const;
    for (let n = 0; n < 81; n++) {
      const widgets = ids.map((id, i) => ({ id, size: sizes[Math.floor(n / 3 ** i) % 3]! }));
      const spans = fillRows(widgets);
      expect([...spans.keys()]).toEqual([...ids]);
      expect(total(spans, 'two', 2)).toBe(0);
      expect(total(spans, 'four', 4)).toBe(0);
    }
  });

  it('handles an empty dashboard', () => {
    expect(fillRows([]).size).toBe(0);
  });

  it('gives no place to partner widgets without a partner', () => {
    const payload = {
      id: 'partner-activity',
      status: 'ready',
      data: { connected: false, partnerName: null, items: [] },
    } as DashboardWidgetPayload;
    expect(isDrawn(payload)).toBe(false);
  });
});

describe('headline numbers', () => {
  const tasks = (open: number, overdue = 0) =>
    ({
      id: 'tasks-progress',
      status: 'ready',
      data: {
        date: '2026-12-23',
        dueToday: 9,
        completedToday: 1,
        overdue,
        percent: 20,
        top: Array.from({ length: open }, () => ({})),
      },
    }) as unknown as DashboardWidgetPayload;

  it('counts open tasks, not finished ones, and says when there may be more', () => {
    expect(heroFigures([tasks(2)])[0]).toMatchObject({ value: '2', note: '1 done' });
    expect(heroFigures([tasks(5, 3)])[0]).toMatchObject({ value: '5+', note: '3 overdue' });
  });

  it('shows overspending as an amount over, and nothing without a budget', () => {
    const allowance = (configured: boolean) =>
      ({
        id: 'daily-allowance',
        status: 'ready',
        data: { configured, leftToday: configured ? '-120.50' : null, spentToday: '500.00' },
      }) as unknown as DashboardWidgetPayload;
    expect(heroFigures([allowance(true)])[0]).toMatchObject({
      label: 'Over for today',
      value: '₱120.50',
      tone: 'destructive',
    });
    expect(heroFigures([allowance(false)])).toEqual([]);
  });
});
