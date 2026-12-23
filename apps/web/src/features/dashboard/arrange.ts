import {
  formatPeso,
  getWidgetDefinition,
  parseMoney,
  type DashboardWidgetId,
  type DashboardWidgetPayload,
  type DashboardWidgetSize,
} from '@sls/shared';

/** Partner widgets draw nothing without a partner, so they must not hold a place in the grid. */
export function isDrawn(payload: DashboardWidgetPayload): boolean {
  if (payload.status === 'error') return true;
  if (payload.status !== 'ready') return false;
  if (payload.id === 'partner-activity' || payload.id === 'shared-expenses') {
    return payload.data.connected;
  }
  return true;
}

const COLUMNS: Record<DashboardWidgetSize, { two: number; four: number }> = {
  sm: { two: 1, four: 1 },
  md: { two: 2, four: 2 },
  lg: { two: 2, four: 4 },
};

/** "1234.50" → "₱1,234.50" */
const peso = (amount: string) => formatPeso(parseMoney(amount));

export interface HeroFigure {
  label: string;
  value: string;
  /** The same figure as a whole number (centavos for money), when it can count up. */
  count?: { to: number; money: boolean };
  note?: string;
  to: string;
  tone?: 'warning' | 'destructive';
}

export interface WidgetSpan {
  two: number;
  four: number;
}

/**
 * Column spans that leave no holes: the order and sizes the person chose are kept, and the last
 * card in a short row widens to the edge.
 */
export function fillRows(
  widgets: Array<{ id: DashboardWidgetId; size?: DashboardWidgetSize }>,
): Map<DashboardWidgetId, WidgetSpan> {
  const spans = widgets.map((w) => ({ ...COLUMNS[w.size ?? getWidgetDefinition(w.id).size] }));
  for (const [key, columns] of [
    ['two', 2],
    ['four', 4],
  ] as const) {
    let used = 0;
    spans.forEach((span, i) => {
      if (used + span[key] > columns) {
        spans[i - 1]![key] += columns - used;
        used = 0;
      }
      used = (used + span[key]) % columns;
    });
    if (used > 0) spans[spans.length - 1]![key] += columns - used;
  }
  return new Map(widgets.map((w, i) => [w.id, spans[i]!]));
}

/** The dashboard's headline numbers. Only from widgets that are shown and have real records. */
export function heroFigures(payloads: DashboardWidgetPayload[]): HeroFigure[] {
  const figures: HeroFigure[] = [];
  for (const p of payloads) {
    if (p.status !== 'ready') continue;
    if (p.id === 'tasks-progress' && p.data.percent !== null) {
      // The server sends at most five open tasks, so a full list may not be all of them.
      const open = p.data.top.length;
      figures.push({
        label: 'Tasks left today',
        value: open < 5 ? String(open) : '5+',
        count: open < 5 ? { to: open, money: false } : undefined,
        note: p.data.overdue > 0 ? `${p.data.overdue} overdue` : `${p.data.completedToday} done`,
        to: '/tasks',
      });
    } else if (p.id === 'daily-allowance' && p.data.configured && p.data.leftToday !== null) {
      const over = parseMoney(p.data.leftToday) < 0;
      figures.push({
        label: over ? 'Over for today' : 'Left to spend today',
        value: peso(p.data.leftToday.replace('-', '')),
        count: { to: parseMoney(p.data.leftToday.replace('-', '')), money: true },
        note: `${peso(p.data.spentToday)} spent`,
        to: '/budget',
        tone: over ? 'destructive' : undefined,
      });
    } else if (p.id === 'upcoming-bills' && p.data.items.length > 0) {
      figures.push({
        label: 'Bills, next 7 days',
        value: peso(p.data.dueNext7Days),
        count: { to: parseMoney(p.data.dueNext7Days), money: true },
        note:
          p.data.overdueCount > 0
            ? `${p.data.overdueCount} overdue`
            : `First: ${p.data.items[0]!.name}`,
        to: '/bills',
        tone: p.data.overdueCount > 0 ? 'warning' : undefined,
      });
    } else if (p.id === 'monthly-budget' && p.data.configured) {
      const over = parseMoney(p.data.remaining) < 0;
      figures.push({
        label: over ? 'Over this month' : 'Left this month',
        value: peso(p.data.remaining.replace('-', '')),
        count: { to: parseMoney(p.data.remaining.replace('-', '')), money: true },
        note: p.data.percentUsed === null ? undefined : `${p.data.percentUsed}% used`,
        to: '/finance',
        tone: over ? 'destructive' : undefined,
      });
    }
  }
  return figures;
}
