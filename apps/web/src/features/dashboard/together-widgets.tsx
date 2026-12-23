import { Link } from 'react-router';
import { Lock } from 'lucide-react';
import {
  formatPeso,
  parseMoney,
  type PartnerActivityWidgetData,
  type SharedExpensesWidgetData,
  type WellnessWeekWidgetData,
} from '@sls/shared';
import { cn } from '@sls/ui';

export function PartnerActivityContent({ data }: { data: PartnerActivityWidgetData }) {
  if (data.items.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Nothing new between you and {data.partnerName?.split(' ')[0] ?? 'your partner'} yet.
      </p>
    );
  }
  return (
    <ul className="flex flex-col gap-2.5 text-sm">
      {data.items.map((f) => (
        <li key={f.id} className="flex items-start gap-2.5">
          <span
            aria-hidden
            className={cn(
              'mt-1.5 size-2 shrink-0 rounded-full',
              f.actor === 'me' ? 'bg-primary' : 'bg-azure',
            )}
          />
          <span className="min-w-0">
            <span className="font-medium">{f.actor === 'me' ? 'You' : f.actorName}</span>{' '}
            {f.link ? (
              <Link to={f.link} className="hover:text-foreground">
                {f.text}
              </Link>
            ) : (
              f.text
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function SharedExpensesContent({ data }: { data: SharedExpensesWidgetData }) {
  const settled = parseMoney(data.balance.replace('-', '')) === 0;
  return (
    <div className="flex flex-col gap-1.5">
      <p
        className={cn(
          'font-display text-lg leading-snug font-semibold tracking-[-0.015em]',
          settled ? 'text-success' : data.balance.startsWith('-') ? 'text-warning' : undefined,
        )}
      >
        {data.balanceText}
      </p>
      <p className="text-xs text-muted-foreground">
        {formatPeso(parseMoney(data.monthTotal))} together this month, your share{' '}
        {formatPeso(parseMoney(data.monthMine))}.
      </p>
    </div>
  );
}

export function WellnessWeekContent({ data }: { data: WellnessWeekWidgetData }) {
  const percent = Math.min(100, Math.round((data.activeMinutes / data.goal) * 100));
  return (
    <div className="flex flex-col gap-3 text-sm">
      <div>
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-muted-foreground">Active minutes</span>
          <span className="font-medium tabular">
            {data.activeMinutes} / {data.goal}
          </span>
        </div>
        <div
          role="progressbar"
          aria-label="Weekly activity goal"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          className="mt-1.5 h-2 rounded-full bg-surface"
        >
          <div
            className="h-full origin-left animate-grow-x rounded-full bg-success"
            style={{ width: `${percent}%` }}
          />
        </div>
      </div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-muted-foreground">Water today</span>
        <span className="tabular">
          {(data.waterMl / 1000).toFixed(1)} L
          {data.waterGoal ? ` of ${(data.waterGoal / 1000).toFixed(1)} L` : ''}
        </span>
      </div>
      {data.checkedInToday ? (
        <p className="text-muted-foreground">
          Checked in today{data.mood ? ` · mood ${data.mood}/5` : ''}.
        </p>
      ) : (
        <Link
          to="/wellness#checkin"
          className="inline-flex items-center gap-1.5 text-foreground hover:underline"
        >
          <Lock aria-hidden className="size-3.5" />
          Check in for today
        </Link>
      )}
    </div>
  );
}
