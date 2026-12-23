import { useState } from 'react';
import { macroSplit, type NutritionDTO, type NutritionWeekResponse } from '@sls/shared';
import { cn } from '@sls/ui';
import { BAR_COLOR, dayLabel } from '../finance/finance-ui';

/**
 * Energy-share colours: categorical slots 1–3 of the reference palette, stepped for the dark
 * card surface (#101b2d). Checked with the palette validator: CVD ΔE ≥ 12.8, contrast ≥ 3:1.
 * Each one is always shown with its name and percentage, never by colour alone.
 */
export const MACRO_COLORS = { protein: '#338ced', carbs: '#e76624', fat: '#00a888' } as const;
export const MACRO_LABELS = { protein: 'Protein', carbs: 'Carbohydrates', fat: 'Fat' } as const;
const MACROS = ['protein', 'carbs', 'fat'] as const;

export const grams = (g: number) => `${g.toLocaleString('en-PH', { maximumFractionDigits: 1 })} g`;
export const kcal = (n: number) => `${n.toLocaleString('en-PH')} kcal`;
export const ml = (n: number) => `${n.toLocaleString('en-PH')} ml`;

/** One horizontal bar: the share of energy from protein, carbohydrates and fat. */
export function MacroSplitBar({ totals }: { totals: NutritionDTO }) {
  const split = macroSplit(totals);
  if (!split) {
    return (
      <p className="text-sm text-muted-foreground">
        Log food to see where the day's energy comes from.
      </p>
    );
  }
  const parts = MACROS.filter((k) => split[k] > 0);
  return (
    <figure>
      <figcaption className="mb-2 text-sm text-muted-foreground">
        Share of energy from each macronutrient
      </figcaption>
      <div className="flex h-3 gap-[2px]" aria-hidden>
        {parts.map((k, i) => (
          <span
            key={k}
            className={cn(
              'h-full',
              i === 0 && 'rounded-l-[4px]',
              i === parts.length - 1 && 'rounded-r-[4px]',
            )}
            style={{ width: `${split[k]}%`, background: MACRO_COLORS[k] }}
          />
        ))}
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm" aria-label="Energy share">
        {MACROS.map((k) => (
          <li key={k} className="flex items-center gap-1.5">
            <span
              aria-hidden
              className="size-2.5 rounded-full"
              style={{ background: MACRO_COLORS[k] }}
            />
            {MACRO_LABELS[k]}
            <span className="tabular text-muted-foreground">{split[k]}%</span>
          </li>
        ))}
      </ul>
    </figure>
  );
}

/**
 * Consumed against a target. Going over is shown as plain fact, not as an error: a target is
 * the owner's own guide, and being over on protein or fiber is often fine.
 */
export function NutrientRow({
  label,
  value,
  target,
  format,
}: {
  label: string;
  value: number;
  target: number | null;
  format: (n: number) => string;
}) {
  const percent = target ? Math.min(100, (value / target) * 100) : 0;
  const over = target !== null && value > target;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span>{label}</span>
        <span className="tabular text-muted-foreground">
          <span className="text-foreground">{format(value)}</span>
          {target !== null && <> of {format(target)}</>}
        </span>
      </div>
      {target !== null && (
        <div
          role="progressbar"
          aria-label={`${label}: ${format(value)} of ${format(target)}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(percent)}
          className="h-2 rounded-full bg-surface"
        >
          <div
            className="h-full origin-left animate-grow-x rounded-full"
            style={{ width: `${percent}%`, background: BAR_COLOR }}
          />
        </div>
      )}
      {over && target !== null && (
        <p className="text-xs text-muted-foreground tabular">
          {format(Math.round((value - target) * 10) / 10)} above your target
        </p>
      )}
    </div>
  );
}

/** Calories for each day of the week, with the owner's target as a line. Click a day to open it. */
export function WeekBars({
  week,
  selected,
  onSelect,
}: {
  week: NutritionWeekResponse;
  selected: string;
  onSelect: (date: string) => void;
}) {
  const [hover, setHover] = useState<string | null>(null);
  const target = week.targets.kcal;
  const max = Math.max(1, target ?? 0, ...week.days.map((d) => d.totals.kcal));
  const height = 140;
  const scale = (v: number) => (v / max) * (height - 12);
  const hovered = week.days.find((d) => d.date === hover);
  return (
    <div>
      <div className="relative">
        <div className="relative flex items-end gap-2 border-b border-border" style={{ height }}>
          {target !== null && (
            <div
              aria-hidden
              className="pointer-events-none absolute inset-x-0 border-t border-dashed border-muted-foreground/60"
              style={{ bottom: scale(target) }}
            >
              <span className="absolute -top-4 right-0 text-xs text-muted-foreground">
                Target {kcal(target)}
              </span>
            </div>
          )}
          {week.days.map((d) => (
            <button
              key={d.date}
              type="button"
              className="group flex h-full flex-1 items-end rounded-t-[4px] focus-visible:outline-2 focus-visible:outline-ring"
              aria-label={`${dayLabel(d.date, { weekday: 'long', month: 'short', day: 'numeric' })}: ${d.logged ? kcal(d.totals.kcal) : 'nothing logged'}`}
              aria-pressed={d.date === selected}
              onClick={() => onSelect(d.date)}
              onMouseEnter={() => setHover(d.date)}
              onMouseLeave={() => setHover(null)}
            >
              <span
                className={cn(
                  'w-full origin-bottom animate-grow-y rounded-t-[4px] transition-opacity',
                  hover && hover !== d.date && 'opacity-50',
                  d.date === selected && 'ring-2 ring-foreground/70',
                )}
                style={{
                  height: d.totals.kcal === 0 ? 0 : Math.max(3, scale(d.totals.kcal)),
                  background: BAR_COLOR,
                }}
              />
            </button>
          ))}
        </div>
        <div className="mt-1.5 flex gap-2 text-center text-xs text-muted-foreground">
          {week.days.map((d) => (
            <span
              key={d.date}
              className={cn('flex-1', d.date === selected && 'font-medium text-foreground')}
            >
              {dayLabel(d.date, { weekday: 'short' })}
            </span>
          ))}
        </div>
        {hovered && (
          <div className="glass-strong pointer-events-none absolute -top-2 left-1/2 z-10 -translate-x-1/2 -translate-y-full rounded-control px-3 py-2 text-xs whitespace-nowrap">
            <p className="font-medium">
              {dayLabel(hovered.date, { weekday: 'short', month: 'short', day: 'numeric' })}
            </p>
            <p className="text-muted-foreground tabular">
              {hovered.logged
                ? `${kcal(hovered.totals.kcal)}, ${grams(hovered.totals.protein)} protein, ${ml(hovered.waterMl)} water`
                : 'Nothing logged'}
            </p>
          </div>
        )}
      </div>
      <div className="sr-only">
        <table>
          <caption>Calories, protein and water per day</caption>
          <thead>
            <tr>
              <th>Date</th>
              <th>Calories</th>
              <th>Protein</th>
              <th>Water</th>
            </tr>
          </thead>
          <tbody>
            {week.days.map((d) => (
              <tr key={d.date}>
                <td>{d.date}</td>
                <td>{d.logged ? kcal(d.totals.kcal) : 'Nothing logged'}</td>
                <td>{grams(d.totals.protein)}</td>
                <td>{ml(d.waterMl)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
