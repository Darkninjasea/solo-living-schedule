import type { CSSProperties } from 'react';
import { formatPeso, formatPesoShort, parseMoney, type TransactionTotals } from '@sls/shared';
import { cn } from '@sls/ui';
import { AnimatedNumber } from '../../components/AnimatedNumber';
import { shareColor } from './colors';

/** The month in one look: what came in, what went out, and what is left of it. */
export function MoneyFlow({ month, totals }: { month: string; totals: TransactionTotals }) {
  const income = parseMoney(totals.income);
  const expenses = parseMoney(totals.expenses);
  const net = parseMoney(totals.net);
  const most = Math.max(1, income, expenses);
  const kept = income > 0 ? Math.round((net / income) * 100) : null;
  return (
    <div className="flex min-w-0 flex-col">
      <dl className="flex flex-1 flex-col">
        <dt className="text-sm text-muted-foreground">Net</dt>
        <dd
          className={cn(
            'mt-1 font-display text-[clamp(2.25rem,5vw,3.5rem)] leading-none font-semibold tracking-[-0.045em] tabular',
            net < 0 && 'text-destructive',
          )}
        >
          <AnimatedNumber
            id={`finance-net-${month}`}
            value={net}
            format={(n) => formatPeso(n, { signed: true })}
          />
        </dd>
        <dd className="mt-3 text-sm text-muted-foreground">
          {income === 0 && expenses === 0
            ? 'Nothing recorded this month yet.'
            : kept === null
              ? 'No income recorded this month yet.'
              : kept >= 0
                ? `You kept ${kept}% of your income.`
                : 'You spent more than you earned.'}
        </dd>
        {(
          [
            ['Income', income, 'bg-success shadow-[0_0_16px_rgb(52_217_160/0.4)]', 'mt-7'],
            ['Expenses', expenses, 'bg-azure shadow-[0_0_16px_rgb(90_162_255/0.45)]', 'mt-4'],
          ] as const
        ).map(([label, value, bar, gap]) => (
          <div key={label} className={gap}>
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-sm text-muted-foreground">{label}</dt>
              <dd className="font-display text-lg font-semibold tracking-[-0.02em] tabular">
                {formatPeso(value)}
              </dd>
            </div>
            <div aria-hidden className="mt-2 h-2 rounded-full bg-surface/80">
              <div
                key={month}
                className={cn(
                  'h-full origin-left animate-grow-x rounded-full transition-[width] duration-(--duration-slow) ease-out-soft',
                  bar,
                )}
                style={{ width: `${(value / most) * 100}%` }}
              />
            </div>
          </div>
        ))}
      </dl>
    </div>
  );
}

const R = 41;
const ROUND = 2 * Math.PI * R;
/** The gap between slices, in the drawing's units. */
const GAP = 1.6;

/** Each category's share as a ring. The bars beside it carry the names and exact amounts. */
export function SpendingRing({
  items,
  total,
}: {
  items: Array<{ category: string; name: string; amount: string }>;
  total: string;
}) {
  const sum = Math.max(1, parseMoney(total));
  const slices = items.map((item, i) => {
    const before = items.slice(0, i).reduce((n, x) => n + parseMoney(x.amount), 0);
    return { ...item, from: before / sum, share: parseMoney(item.amount) / sum };
  });
  return (
    <div className="relative mx-auto aspect-square w-52" aria-hidden>
      <svg viewBox="0 0 100 100" className="size-full -rotate-90 overflow-visible">
        <circle cx="50" cy="50" r={R} fill="none" strokeWidth="9" className="stroke-surface/70" />
        {slices.map((s, i) => {
          const length = Math.max(0.5, s.share * ROUND - (items.length > 1 ? GAP : 0));
          return (
            <circle
              key={s.category}
              cx="50"
              cy="50"
              r={R}
              fill="none"
              strokeWidth="9"
              strokeDasharray={`${length} ${ROUND}`}
              className="animate-ring"
              style={
                {
                  stroke: shareColor(i),
                  '--ring': length,
                  animationDelay: `${i * 80}ms`,
                  rotate: `${s.from * 360}deg`,
                  transformOrigin: '50px 50px',
                } as CSSProperties
              }
            />
          );
        })}
      </svg>
      <div className="absolute inset-0 grid place-content-center text-center">
        <span className="font-display text-xl font-semibold tracking-[-0.03em] tabular">
          {formatPesoShort(parseMoney(total))}
        </span>
        <span className="text-xs text-muted-foreground">spent</span>
      </div>
    </div>
  );
}
