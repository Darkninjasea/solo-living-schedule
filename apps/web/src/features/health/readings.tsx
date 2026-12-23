import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import {
  READING_LABELS,
  READING_TYPES,
  formatDateTime,
  formatReading,
  screenReading,
  toLocalDate,
  type HealthRecordDTO,
  type HealthRecordKind,
  type ReadingType,
} from '@sls/shared';
import { Alert, Button, SegmentedControl, Skeleton } from '@sls/ui';
import { errorMessage } from '../../services/api';
import { healthApi } from '../../services/endpoints';
import { queryKeys } from '../../services/query-client';
import { dayLabel } from '../finance/finance-ui';

/** Categorical slots 1 and 2, validated against the app's dark surface. */
const SERIES = ['#338ced', '#e76624'] as const;

type Reading = HealthRecordDTO<'readings'>;

/**
 * Readings over time as a line with markers. No shaded "normal" bands or colours for high and
 * low: the chart shows what was measured, not what it means.
 */
export function ReadingChart({ type, items }: { type: ReadingType; items: Reading[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const points = [...items].sort((a, b) => (a.data.takenAt < b.data.takenAt ? -1 : 1));
  const W = 640;
  const H = 180;
  const pad = { l: 44, r: 16, t: 12, b: 24 };
  const times = points.map((p) => new Date(p.data.takenAt).getTime());
  const series: Array<{ name: string; values: number[] }> =
    type === 'BLOOD_PRESSURE'
      ? [
          { name: 'Upper (systolic)', values: points.map((p) => Number(p.data.value)) },
          { name: 'Lower (diastolic)', values: points.map((p) => Number(p.data.value2)) },
        ]
      : [{ name: READING_LABELS[type].name, values: points.map((p) => Number(p.data.value)) }];
  const all = series.flatMap((s) => s.values);
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const span = hi - lo || Math.max(1, hi * 0.05);
  const y0 = lo - span * 0.15;
  const y1 = hi + span * 0.15;
  const t0 = Math.min(...times);
  const t1 = Math.max(...times);
  const x = (t: number) =>
    t1 === t0 ? (pad.l + W - pad.r) / 2 : pad.l + ((t - t0) / (t1 - t0)) * (W - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - (v - y0) / (y1 - y0)) * (H - pad.t - pad.b);
  const fmt = (v: number) =>
    type === 'TEMPERATURE' || type === 'WEIGHT' ? v.toFixed(1) : String(Math.round(v));
  const h = hover !== null ? points[hover] : null;

  return (
    <figure className="flex flex-col gap-2">
      {series.length > 1 && (
        <ul className="flex gap-4 text-xs text-muted-foreground" aria-label="Legend">
          {series.map((s, i) => (
            <li key={s.name} className="flex items-center gap-1.5">
              <span aria-hidden className="h-0.5 w-3 rounded" style={{ background: SERIES[i] }} />
              {s.name}
            </li>
          ))}
        </ul>
      )}
      <div className="relative">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="w-full"
          role="img"
          aria-label={`${READING_LABELS[type].name} readings over time`}
          onMouseLeave={() => setHover(null)}
          onMouseMove={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            const mx = ((e.clientX - box.left) / box.width) * W;
            let best = 0;
            times.forEach((t, i) => {
              if (Math.abs(x(t) - mx) < Math.abs(x(times[best]!) - mx)) best = i;
            });
            setHover(best);
          }}
        >
          {[y0 + (y1 - y0) * 0.15, y1 - (y1 - y0) * 0.15].map((v) => (
            <g key={v}>
              <line
                x1={pad.l}
                x2={W - pad.r}
                y1={y(v)}
                y2={y(v)}
                className="stroke-border"
                strokeDasharray="2 4"
              />
              <text
                x={pad.l - 6}
                y={y(v) + 4}
                textAnchor="end"
                className="fill-muted-foreground text-[13px] tabular"
              >
                {fmt(v)}
              </text>
            </g>
          ))}
          {h && (
            <line
              x1={x(times[hover!]!)}
              x2={x(times[hover!]!)}
              y1={pad.t}
              y2={H - pad.b}
              className="stroke-muted-foreground/50"
            />
          )}
          {series.map((s, si) => (
            <g key={s.name}>
              {points.length > 1 && (
                <polyline
                  fill="none"
                  stroke={SERIES[si]}
                  strokeWidth={2}
                  strokeLinejoin="round"
                  points={s.values.map((v, i) => `${x(times[i]!)},${y(v)}`).join(' ')}
                />
              )}
              {s.values.map((v, i) => (
                <circle
                  key={i}
                  cx={x(times[i]!)}
                  cy={y(v)}
                  r={hover === i ? 5 : 4}
                  fill={SERIES[si]}
                  className="stroke-[var(--color-surface,#12263F)]"
                  strokeWidth={2}
                />
              ))}
            </g>
          ))}
          <text x={pad.l} y={H - 6} className="fill-muted-foreground text-[13px]">
            {dayLabel(toLocalDate(new Date(points[0]!.data.takenAt)), {
              month: 'short',
              day: 'numeric',
            })}
          </text>
          {points.length > 1 && (
            <text
              x={W - pad.r}
              y={H - 6}
              textAnchor="end"
              className="fill-muted-foreground text-[13px]"
            >
              {dayLabel(toLocalDate(new Date(points.at(-1)!.data.takenAt)), {
                month: 'short',
                day: 'numeric',
              })}
            </text>
          )}
        </svg>
        {h && (
          <div className="glass-strong pointer-events-none absolute top-0 right-0 rounded-control px-3 py-2 text-xs">
            <p className="font-medium tabular">{formatReading(h.data)}</p>
            <p className="text-muted-foreground">{formatDateTime(new Date(h.data.takenAt))}</p>
          </div>
        )}
      </div>
      <div className="sr-only">
        <table>
          <caption>{READING_LABELS[type].name} readings</caption>
          <thead>
            <tr>
              <th>When</th>
              <th>Reading</th>
            </tr>
          </thead>
          <tbody>
            {points.map((p) => (
              <tr key={p.id}>
                <td>{formatDateTime(new Date(p.data.takenAt))}</td>
                <td>{formatReading(p.data)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}

export function ReadingsPanel({
  onEdit,
}: {
  onEdit: (kind: HealthRecordKind, record: HealthRecordDTO | null) => void;
}) {
  const q = useQuery({
    queryKey: queryKeys.healthRecords('readings'),
    queryFn: () => healthApi.list('readings'),
  });
  const [type, setType] = useState<ReadingType>('TEMPERATURE');
  const items = (q.data?.items ?? []).filter((r) => r.data.type === type);
  const latest = [...items].sort((a, b) => (a.data.takenAt < b.data.takenAt ? 1 : -1))[0];
  const flags = latest
    ? screenReading(latest.data.type, latest.data.value, latest.data.value2)
    : [];
  return (
    <section className="glass flex flex-col gap-4 rounded-panel p-5" aria-label="Readings chart">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-lg font-semibold">Readings over time</h2>
        <Button variant="outline" size="sm" onClick={() => onEdit('readings', null)}>
          <Plus aria-hidden />
          Add reading
        </Button>
      </div>
      <SegmentedControl
        label="Reading"
        value={type}
        onValueChange={setType}
        size="sm"
        className="self-start"
        options={READING_TYPES.map((t) => ({ value: t, label: READING_LABELS[t].name }))}
      />
      {q.isPending && <Skeleton className="h-40" />}
      {q.isError && <p className="text-sm text-destructive">{errorMessage(q.error)}</p>}
      {q.data && items.length === 0 && (
        <p className="text-sm text-muted-foreground">
          No {READING_LABELS[type].name.toLowerCase()} readings yet.
        </p>
      )}
      {items.length > 0 && <ReadingChart type={type} items={items} />}
      {flags.length > 0 && (
        <Alert variant="warning" role="status">
          <p>
            About your latest reading: {flags.map((f) => f.reason).join(' ')} This follows general
            first-aid guidance and is not a diagnosis. If you feel unwell, use the Health Checker or
            contact a health professional.
          </p>
        </Alert>
      )}
      <p className="text-xs text-muted-foreground">
        The chart shows what you recorded. It doesn't mark readings as normal or abnormal.
      </p>
    </section>
  );
}
