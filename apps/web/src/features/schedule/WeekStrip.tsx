import { cn } from '@sls/ui';
import { dayLabel } from '../finance/finance-ui';

/** The week around the day you are looking at. The light slides to the day you choose. */
export function WeekStrip({
  days,
  selected,
  today,
  onSelect,
}: {
  days: string[];
  selected: string;
  today: string;
  onSelect: (day: string) => void;
}) {
  const index = days.indexOf(selected);
  return (
    <div
      role="group"
      aria-label="Days of this week"
      className="glass relative grid grid-cols-7 rounded-panel p-1.5"
    >
      {index >= 0 && (
        <span aria-hidden className="pointer-events-none absolute inset-1.5">
          <span
            className="block h-full w-[calc(100%/7)] rounded-[11px] bg-[linear-gradient(180deg,rgb(0_229_255/0.24),rgb(49_139_255/0.12))] shadow-[inset_0_0_0_1px_rgb(0_229_255/0.45),0_0_28px_-8px_rgb(0_229_255/0.7)] transition-transform duration-(--duration-panel) ease-out-soft"
            style={{ transform: `translateX(${index * 100}%)` }}
          />
        </span>
      )}
      {days.map((day) => (
        <button
          key={day}
          type="button"
          aria-pressed={day === selected}
          aria-label={dayLabel(day, { weekday: 'long', month: 'long', day: 'numeric' })}
          onClick={() => onSelect(day)}
          className="relative flex min-h-14 cursor-pointer flex-col items-center justify-center rounded-[11px] hover:bg-surface/40"
        >
          <span className="text-xs text-muted-foreground">
            {dayLabel(day, { weekday: 'short' })}
          </span>
          <span
            className={cn(
              'font-display text-lg font-semibold tabular',
              day === today && 'text-primary',
            )}
          >
            {Number(day.slice(8))}
          </span>
        </button>
      ))}
    </div>
  );
}
