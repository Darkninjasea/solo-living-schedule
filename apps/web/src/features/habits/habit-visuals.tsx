import { useQuery } from '@tanstack/react-query';
import { Flame } from 'lucide-react';
import type { DayState, HabitDTO } from '@sls/shared';
import { cn } from '@sls/ui';
import { ProgressRing } from '../../components/ProgressRing';
import { useNear } from '../../hooks/useNear';
import { habitsApi } from '../../services/endpoints';
import { queryKeys } from '../../services/query-client';
import { dayLabel, monthLabel } from '../finance/finance-ui';

/** Today across every habit, with the longest run going now. */
export function HabitsToday({ habits }: { habits: HabitDTO[] }) {
  const due = habits.filter((h) => h.today !== 'REST');
  const done = due.filter((h) => h.today === 'DONE').length;
  const percent = due.length ? Math.round((done / due.length) * 100) : 0;
  const longest = habits.reduce((a, b) => (b.streak.current > a.streak.current ? b : a));
  return (
    <section
      aria-label="Habits today"
      className="holo flex flex-wrap items-center gap-6 rounded-shell p-5 sm:gap-10 sm:p-8"
    >
      <ProgressRing
        percent={percent}
        label={`Habits done today: ${done} of ${due.length}`}
        tone={percent === 100 ? 'success' : 'primary'}
        className="w-28 shrink-0 sm:w-36"
      >
        <span className="font-display text-2xl font-semibold tracking-[-0.03em] tabular sm:text-3xl">
          {percent}%
        </span>
      </ProgressRing>
      <div className="min-w-0 flex-1">
        <p className="font-display text-xl leading-tight font-semibold tracking-[-0.03em] sm:text-3xl">
          {due.length === 0
            ? 'A rest day'
            : done === due.length
              ? 'All done for today'
              : done === 0
                ? `${due.length} to do today`
                : `${done} done, ${due.length - done} to go`}
        </p>
        {longest.streak.current > 0 && (
          <p className="mt-3 flex items-center gap-2 text-sm text-muted-foreground sm:text-base">
            <Flame
              aria-hidden
              className="size-5 shrink-0 text-warning drop-shadow-[0_0_10px_rgb(255_184_77/0.8)]"
            />
            <span>
              Longest run now: <span className="text-foreground">{longest.name}</span>,{' '}
              {longest.streak.current} {longest.streak.unit}
              {longest.streak.current === 1 ? '' : 's'}
            </span>
          </p>
        )}
      </div>
    </section>
  );
}

const CELL: Record<DayState, string> = {
  DONE: 'bg-primary shadow-[0_0_8px_rgb(0_229_255/0.5)]',
  REST: 'bg-azure/45',
  MISSED: 'bg-surface ring-1 ring-muted-foreground/35 ring-inset',
  OPEN: 'bg-surface ring-1 ring-primary/50 ring-inset',
  NOT_STARTED: 'bg-surface/40',
  FUTURE: 'bg-surface/40',
};

/** This month, a square a day. Loaded when the card comes near; the full month is a tap away. */
export function HabitHeat({ habitId, month }: { habitId: string; month: string }) {
  const { ref, near } = useNear<HTMLDivElement>(false);
  const cal = useQuery({
    queryKey: queryKeys.habitCalendar(habitId, month),
    queryFn: () => habitsApi.calendar(habitId, month),
    enabled: near,
  });
  const days = cal.data?.days;
  return (
    <div
      ref={ref}
      role="img"
      aria-label={
        cal.data
          ? `${monthLabel(month)}: ${cal.data.done} days done, ${cal.data.rest} rest`
          : `${monthLabel(month)}, loading`
      }
      className="grid flex-1 grid-cols-[repeat(11,minmax(0,1fr))] gap-1"
    >
      {Array.from({ length: days?.length ?? 31 }, (_, i) => {
        const day = days?.[i];
        return (
          <span
            key={i}
            title={day && dayLabel(day.date)}
            className={cn(
              'aspect-square max-h-5 rounded-[4px] transition-[background-color,box-shadow] duration-(--duration-slow)',
              day ? CELL[day.state] : 'bg-surface/40',
            )}
            style={{ transitionDelay: `${i * 12}ms` }}
          />
        );
      })}
    </div>
  );
}
