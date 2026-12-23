import { useState } from 'react';
import { formatLocalTime12, formatSleepMinutes, type SleepAnalytics } from '@sls/shared';
import { Input, Label, cn } from '@sls/ui';
import { dayLabel } from '../finance/finance-ui';
import { lightsOut, toFive } from './night-scale';

/** A pillow for each of the last seven nights: the longer you slept, the wider it is. */
export function PillowStack({
  days,
  selected,
  onSelect,
}: {
  days: SleepAnalytics['days'];
  selected: string | null;
  onSelect: (date: string) => void;
}) {
  const longest = Math.max(1, ...days.map((d) => d.sleepMinutes ?? 0));
  return (
    <ol aria-label="Last seven nights" className="flex flex-col gap-1">
      {days.map((d, i) => (
        <li key={d.date} className="grid min-h-11 grid-cols-[2.75rem_minmax(0,1fr)] items-center">
          <span className="text-sm text-muted-foreground">
            {dayLabel(d.date, { weekday: 'short' })}
          </span>
          {d.sleepMinutes === null ? (
            <span className="text-sm text-muted-foreground">Not recorded</span>
          ) : (
            <button
              type="button"
              aria-pressed={d.date === selected}
              onClick={() => onSelect(d.date)}
              className={cn(
                'h-11 min-w-24 origin-left animate-grow-x cursor-pointer rounded-[1.4rem_1rem_1.5rem_0.95rem] px-4 text-left text-sm font-semibold tabular transition-[filter] duration-(--duration-base) hover:brightness-110',
                d.date === selected
                  ? 'bg-[linear-gradient(180deg,#f4f8ff,#b9cdf5)] text-[#0b1440] shadow-[0_0_30px_-6px_rgb(185_205_245/0.8)]'
                  : 'bg-[linear-gradient(180deg,#4a55c9,#2b3590)] text-foreground shadow-[inset_0_1px_0_rgb(214_232_255/0.25)]',
              )}
              style={{
                width: `${(d.sleepMinutes / longest) * 100}%`,
                animationDelay: `${i * 45}ms`,
              }}
            >
              {formatSleepMinutes(d.sleepMinutes)}
            </button>
          )}
        </li>
      ))}
    </ol>
  );
}

/** When to turn the lights out for the sleep you want. Nothing here is saved. */
export function LightsOut({
  goalMinutes,
  usualWake,
}: {
  goalMinutes: number | null;
  usualWake: string | null;
}) {
  const [wake, setWake] = useState(() => toFive(usualWake ?? '06:30'));
  const minutes = goalMinutes ?? 420;
  const out = lightsOut(wake, minutes);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex max-w-44 flex-col gap-2">
        <Label htmlFor="tomorrow-wake">Wake up at</Label>
        <Input
          id="tomorrow-wake"
          type="time"
          value={wake}
          onChange={(e) => setWake(e.target.value)}
        />
      </div>
      <p aria-live="polite">
        <span className="block text-sm text-muted-foreground">Lights out by</span>
        <span className="mt-1 block font-display text-4xl font-semibold tracking-[-0.04em] tabular">
          {out ? formatLocalTime12(out) : 'Pick a time'}
        </span>
      </p>
      <p className="text-sm text-muted-foreground">
        {goalMinutes
          ? `That gives you your goal of ${formatSleepMinutes(minutes)}.`
          : `That gives you ${formatSleepMinutes(minutes)}. Set a sleep goal below to use yours.`}
      </p>
    </div>
  );
}
