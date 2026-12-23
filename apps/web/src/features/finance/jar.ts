import { parseMoney } from '@sls/shared';

export interface JarItem {
  name: string;
  amount: string;
}
export interface JarLayer {
  name: string;
  amount: number;
  /** Of the whole jar, 0 to 1. */
  share: number;
  /** Its place in the category list, so the colour matches the bars. */
  index: number;
}

/**
 * What the jar holds, largest layer first (it sits at the bottom). The jar is the month's income;
 * when more went out than came in, it is the spending, and nothing is left on top.
 */
export function jarLayers(
  income: number,
  expenses: number,
  items: JarItem[],
): { left: number; layers: JarLayer[] } {
  const whole = Math.max(1, income, expenses);
  const named = items.map((x, index) => ({ name: x.name, amount: parseMoney(x.amount), index }));
  const shown = named.length > 6 ? named.slice(0, 5) : named;
  const rest = named.slice(shown.length).reduce((n, x) => n + x.amount, 0);
  if (rest > 0) shown.push({ name: 'Everything else', amount: rest, index: 5 });
  return {
    left: Math.max(0, income - expenses),
    layers: shown.filter((x) => x.amount > 0).map((x) => ({ ...x, share: x.amount / whole })),
  };
}
