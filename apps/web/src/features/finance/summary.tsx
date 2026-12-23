import { formatPeso, parseMoney, type TransactionTotals } from '@sls/shared';
import { cn } from '@sls/ui';
import { AnimatedNumber } from '../../components/AnimatedNumber';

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
            'mt-1 font-display text-[clamp(2.25rem,3.4vw,3rem)] leading-none whitespace-nowrap font-semibold tracking-[-0.045em] tabular',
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
