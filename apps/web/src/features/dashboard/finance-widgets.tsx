import { Link } from 'react-router';
import {
  parseMoney,
  type DailyAllowanceWidgetData,
  type MonthlyBudgetWidgetData,
  type SavingsProgressWidgetData,
  type UpcomingBillsWidgetData,
} from '@sls/shared';
import { cn } from '@sls/ui';
import { Meter, dayLabel, peso } from '../finance/finance-ui';

function Empty({ text, to, action }: { text: string; to: string; action: string }) {
  return (
    <div className="flex flex-col items-start gap-2 py-1">
      <p className="text-sm text-muted-foreground">{text}</p>
      <Link
        to={to}
        className="text-sm text-muted-foreground underline-offset-4 transition-colors duration-150 hover:text-foreground hover:underline"
      >
        {action}
      </Link>
    </div>
  );
}

export function DailyAllowanceContent({ data }: { data: DailyAllowanceWidgetData }) {
  if (!data.configured) {
    return (
      <Empty
        text="Plan this month's budget to see how much you can spend each day."
        to="/budget"
        action="Plan the month"
      />
    );
  }
  if (data.dailyAllowance === null)
    return <p className="text-sm text-muted-foreground">This month is over.</p>;
  const left = data.leftToday === null ? null : parseMoney(data.leftToday);
  return (
    <div className="flex flex-col gap-1">
      <p
        className={cn(
          'font-display text-3xl font-semibold tracking-[-0.03em] tabular',
          data.overspent && 'text-destructive',
        )}
      >
        {peso(data.dailyAllowance)}
      </p>
      <p className="text-sm text-muted-foreground">to spend today</p>
      {left !== null && (
        <p className="mt-2 text-sm">
          {left >= 0 ? (
            <>
              <span className="font-medium tabular">{peso(data.leftToday!)}</span> left after{' '}
              <span className="tabular">{peso(data.spentToday)}</span> spent
            </>
          ) : (
            <span className="text-destructive">
              <span className="font-medium tabular">{peso(data.leftToday!.replace('-', ''))}</span>{' '}
              over today
            </span>
          )}
        </p>
      )}
    </div>
  );
}

export function MonthlyBudgetContent({ data }: { data: MonthlyBudgetWidgetData }) {
  const remaining = parseMoney(data.remaining);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p>
          <span
            className={cn(
              'font-display text-2xl font-semibold tracking-[-0.03em] tabular',
              remaining < 0 && 'text-destructive',
            )}
          >
            {peso(remaining < 0 ? data.remaining.replace('-', '') : data.remaining)}
          </span>{' '}
          <span className="text-sm text-muted-foreground">
            {remaining < 0 ? 'over budget' : 'left to live on'}
          </span>
        </p>
        <p className="text-sm text-muted-foreground tabular">
          {peso(data.totalExpenses)} spent in all
        </p>
      </div>
      {data.configured ? (
        <Meter percent={data.percentUsed} label="Share of this month's living budget used" />
      ) : (
        <p className="text-sm text-muted-foreground">
          No plan for this month: figures use recorded income.{' '}
          <Link to="/budget" className="text-primary underline-offset-4 hover:underline">
            Plan it
          </Link>
        </p>
      )}
      {data.topCategories.length > 0 && (
        <ul className="flex flex-col gap-1 text-sm" aria-label="Top spending categories">
          {data.topCategories.map((c) => (
            <li key={c.category} className="flex justify-between gap-3">
              <span className="text-muted-foreground">{c.name}</span>
              <span className="tabular">{peso(c.amount)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function UpcomingBillsContent({ data }: { data: UpcomingBillsWidgetData }) {
  if (data.items.length === 0) {
    return <Empty text="No bills due in the next two weeks." to="/bills" action="Manage bills" />;
  }
  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-col" aria-label="Upcoming bills">
        {data.items.map((b) => (
          <li
            key={`${b.billId}-${b.date}`}
            className="flex items-baseline gap-3 border-b border-border/70 py-2.5 text-base last:border-b-0"
          >
            <span
              className={cn(
                'w-16 shrink-0 text-sm tabular',
                b.status === 'overdue' ? 'font-medium text-destructive' : 'text-muted-foreground',
              )}
            >
              {b.status === 'overdue'
                ? 'Overdue'
                : b.status === 'due-today'
                  ? 'Today'
                  : dayLabel(b.date)}
            </span>
            <span className="min-w-0 flex-1 truncate font-medium">{b.name}</span>
            <span className="tabular">{peso(b.amount)}</span>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">
        {peso(data.dueNext7Days)} due in the next 7 days
        {data.overdueCount > 0 && `, ${data.overdueCount} overdue`}
      </p>
    </div>
  );
}

export function SavingsProgressContent({ data }: { data: SavingsProgressWidgetData }) {
  if (data.goals.length === 0) {
    return <Empty text="No savings goals yet." to="/savings" action="Start a goal" />;
  }
  return (
    <div className="flex flex-col gap-3">
      <p>
        <span className="font-display text-2xl font-semibold tracking-[-0.03em] tabular">
          {peso(data.totalSaved)}
        </span>{' '}
        <span className="text-sm text-muted-foreground">saved</span>
      </p>
      <ul className="flex flex-col gap-3" aria-label="Savings goals">
        {data.goals.map((g) => (
          <li key={g.id} className="flex flex-col gap-1.5 text-sm">
            <div className="flex justify-between gap-3">
              <span className="truncate">{g.name}</span>
              <span className="tabular text-muted-foreground">
                {peso(g.balance)}
                {g.targetAmount && ` of ${peso(g.targetAmount)}`}
              </span>
            </div>
            {g.targetAmount && (
              <Meter
                percent={g.percent}
                label={`${g.name}: share of the target saved`}
                tone="gain"
              />
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
