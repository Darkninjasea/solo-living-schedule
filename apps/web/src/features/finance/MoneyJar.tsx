import { formatPeso, formatPesoShort, parseMoney, type TransactionTotals } from '@sls/shared';
import { cn } from '@sls/ui';
import { shareColor } from './colors';
import { jarLayers, type JarItem } from './jar';

/**
 * The month's money as a jar, to scale: each category is a layer, and what is left floats on top.
 * The exact amounts are written beside and below it, so the drawing is described in one sentence.
 */
export function MoneyJar({
  month,
  totals,
  items,
}: {
  month: string;
  totals: TransactionTotals;
  items: JarItem[];
}) {
  const income = parseMoney(totals.income);
  const expenses = parseMoney(totals.expenses);
  const { left, layers } = jarLayers(income, expenses, items);
  const empty = income === 0 && expenses === 0;
  const label = empty
    ? 'An empty jar: nothing recorded this month'
    : `The month as a jar. ${left > 0 ? `${formatPeso(left)} left on top of ` : ''}${layers
        .map((l) => `${l.name} ${formatPeso(l.amount)}`)
        .join(', ')}`;
  return (
    <div
      role="img"
      aria-label={label}
      data-testid="money-jar"
      className="mx-auto w-full max-w-60 select-none"
    >
      <div className="mx-auto h-5 w-[78%] rounded-t-lg rounded-b-[4px] bg-[linear-gradient(180deg,#5aa2ff,#2456b8)] shadow-[inset_0_1px_0_rgb(255_255_255/0.5)]" />
      <div className="relative h-72 overflow-hidden rounded-[2.6rem] border-[5px] border-ice/45 bg-[linear-gradient(100deg,rgb(166_244_255/0.12),rgb(49_139_255/0.05)_60%)] shadow-[0_0_44px_-12px_rgb(0_229_255/0.55),inset_0_0_26px_rgb(166_244_255/0.14)]">
        {empty && (
          <span className="absolute inset-0 grid place-content-center text-sm text-muted-foreground">
            Empty for now
          </span>
        )}
        <div
          key={month}
          className="absolute inset-0 flex origin-bottom animate-grow-y flex-col justify-end"
        >
          {left > 0 && (
            <div
              className="relative min-h-0 bg-[linear-gradient(180deg,#5df0bd,#1fb888)] px-5 text-primary-foreground transition-[height] duration-(--duration-slow) ease-out-soft"
              style={{ height: `${(left / Math.max(income, expenses)) * 96}%` }}
            >
              <svg
                viewBox="0 0 240 10"
                preserveAspectRatio="none"
                className="absolute inset-x-0 -top-2 h-2.5 w-full"
              >
                <path d="M0 10V6c30-8 60-8 90-2s60 6 90 0 45-4 60 0v6z" fill="#5df0bd" />
              </svg>
              {left / Math.max(income, expenses) > 0.12 && (
                <span className="flex items-baseline justify-between gap-2 pt-3 text-sm font-semibold">
                  Left
                  <span className="tabular">{formatPesoShort(left)}</span>
                </span>
              )}
            </div>
          )}
          {[...layers].reverse().map((l) => (
            <div
              key={l.name}
              className={cn(
                'flex min-h-[3px] items-center justify-between gap-2 overflow-hidden px-5 text-xs font-medium transition-[height] duration-(--duration-slow) ease-out-soft',
                l.index >= 5 ? 'text-foreground' : 'text-primary-foreground',
              )}
              style={{ height: `${l.share * 96}%`, background: shareColor(l.index) }}
            >
              {l.share > 0.08 && (
                <>
                  <span className="truncate">{l.name}</span>
                  <span className="tabular">{formatPesoShort(l.amount)}</span>
                </>
              )}
            </div>
          ))}
        </div>
        {/* The light on the glass, in front of what it holds. */}
        <span className="absolute top-6 bottom-10 left-1.5 w-1.5 rounded-full bg-white/40" />
      </div>
    </div>
  );
}
