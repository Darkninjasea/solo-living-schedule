import { useState } from 'react';
import { formatLocalTime12, formatSleepMinutes, type SleepAnalytics } from '@sls/shared';
import { cn } from '@sls/ui';
import { BAR_COLOR, dayLabel } from '../finance/finance-ui';

export const hm = (minutes: number | null | undefined) =>
  minutes === null || minutes === undefined ? 'Not recorded' : formatSleepMinutes(minutes);
export const clock = (t: string | null) => (t ? formatLocalTime12(t) : 'Not set');

/** A light tint of the bar colour, for time in bed behind estimated sleep. */
const IN_BED_COLOR = 'rgba(54, 188, 235, 0.28)';

/**
 * The last 30 nights: estimated sleep as the bar, time in bed as the lighter bar behind it,
 * and the duration goal as a line. Nights with nothing recorded are left empty, never filled.
 */
export function SleepBars({
  days,
  goalMinutes,
}: {
  days: SleepAnalytics['days'];
  goalMinutes: number | null;
}) {
  const [hover, setHover] = useState<string | null>(null);
  const max = Math.max(60, goalMinutes ?? 0, ...days.map((d) => d.inBedMinutes ?? 0));
  const height = 160;
  const scale = (m: number) => (m / max) * (height - 14);
  const hovered = days.find((d) => d.date === hover);
  return (
    <figure className="flex flex-col gap-2">
      <ul
        className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground"
        aria-label="Legend"
      >
        <li className="flex items-center gap-1.5">
          <span aria-hidden className="size-2.5 rounded-sm" style={{ background: BAR_COLOR }} />
          Estimated sleep
        </li>
        <li className="flex items-center gap-1.5">
          <span aria-hidden className="size-2.5 rounded-sm" style={{ background: IN_BED_COLOR }} />
          Time in bed
        </li>
        {goalMinutes !== null && (
          <li className="flex items-center gap-1.5">
            <span aria-hidden className="w-3 border-t border-dashed border-muted-foreground" />
            Your goal, {formatSleepMinutes(goalMinutes)}
          </li>
        )}
      </ul>
      <div className="relative">
        <div
          className="relative flex items-end gap-[2px] border-b border-border"
          style={{ height }}
          aria-hidden
        >
          {goalMinutes !== null && (
            <div
              className="pointer-events-none absolute inset-x-0 border-t border-dashed border-muted-foreground/60"
              style={{ bottom: scale(goalMinutes) }}
            />
          )}
          {days.map((d) => (
            <div
              key={d.date}
              className="relative flex h-full flex-1 items-end"
              onMouseEnter={() => setHover(d.date)}
              onMouseLeave={() => setHover(null)}
            >
              {d.inBedMinutes !== null && (
                <span
                  className="absolute inset-x-0 bottom-0 rounded-t-[3px]"
                  style={{ height: scale(d.inBedMinutes), background: IN_BED_COLOR }}
                />
              )}
              {d.sleepMinutes !== null && (
                <span
                  className={cn(
                    'relative w-full origin-bottom animate-grow-y rounded-t-[3px] transition-opacity',
                    hover && hover !== d.date && 'opacity-50',
                  )}
                  style={{ height: Math.max(2, scale(d.sleepMinutes)), background: BAR_COLOR }}
                />
              )}
            </div>
          ))}
        </div>
        <div className="mt-1 flex justify-between text-xs text-muted-foreground" aria-hidden>
          <span>{dayLabel(days[0]!.date, { month: 'short', day: 'numeric' })}</span>
          <span>{dayLabel(days.at(-1)!.date, { month: 'short', day: 'numeric' })}</span>
        </div>
        {hovered && (
          <div className="glass-strong pointer-events-none absolute -top-2 left-1/2 z-10 -translate-x-1/2 -translate-y-full rounded-control px-3 py-2 text-xs whitespace-nowrap">
            <p className="font-medium">
              {dayLabel(hovered.date, { weekday: 'short', month: 'short', day: 'numeric' })}
            </p>
            <p className="text-muted-foreground tabular">
              {hovered.sleepMinutes === null
                ? 'Nothing recorded'
                : `${hm(hovered.sleepMinutes)} asleep, ${hm(hovered.inBedMinutes)} in bed${hovered.quality ? `, quality ${hovered.quality}/5` : ''}`}
            </p>
          </div>
        )}
      </div>
      <div className="sr-only">
        <table>
          <caption>Sleep over the last 30 days</caption>
          <thead>
            <tr>
              <th>Date</th>
              <th>Estimated sleep</th>
              <th>Time in bed</th>
              <th>Quality</th>
            </tr>
          </thead>
          <tbody>
            {days.map((d) => (
              <tr key={d.date}>
                <td>{d.date}</td>
                <td>{d.sleepMinutes === null ? 'Not recorded' : hm(d.sleepMinutes)}</td>
                <td>{d.inBedMinutes === null ? 'Not recorded' : hm(d.inBedMinutes)}</td>
                <td>{d.quality ?? 'Not recorded'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}

/** Eight weekly averages as a row of small bars with their values written out. */
export function WeeklyAverages({ weeks }: { weeks: SleepAnalytics['weeks'] }) {
  const max = Math.max(60, ...weeks.map((w) => w.avgSleepMinutes ?? 0));
  return (
    <ol className="grid grid-cols-4 gap-3 sm:grid-cols-8" aria-label="Weekly average sleep">
      {weeks.map((w) => (
        <li key={w.start} className="flex flex-col items-center gap-1 text-center">
          <div className="flex h-16 w-full items-end justify-center" aria-hidden>
            {w.avgSleepMinutes !== null && (
              <span
                className="w-5 origin-bottom animate-grow-y rounded-t-[3px]"
                style={{ height: `${(w.avgSleepMinutes / max) * 100}%`, background: BAR_COLOR }}
              />
            )}
          </div>
          <span className="text-xs font-medium tabular">
            {w.avgSleepMinutes === null ? '–' : hm(w.avgSleepMinutes)}
          </span>
          <span className="text-xs text-muted-foreground">
            {dayLabel(w.start, { month: 'short', day: 'numeric' })}
          </span>
          <span className="sr-only">
            Week of {w.start}: {w.nights} nights recorded
          </span>
        </li>
      ))}
    </ol>
  );
}
