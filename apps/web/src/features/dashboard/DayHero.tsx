import type { ReactNode } from 'react';
import { Link } from 'react-router';
import {
  APP_LOCALE,
  formatLongDate,
  getGreeting,
  getZonedParts,
  minutesIntoLocalDay,
  toLocalDate,
  type ScheduleTodayItem,
  type ScheduleTodayWidgetData,
} from '@sls/shared';
import { formatTimeRange } from '../schedule/calendar-utils';

const SIZE = 320;
const C = SIZE / 2;
const R_HOURS = 146;
const R_EVENTS = 128;

/** A point on the dial; 0° is midnight at the top, clockwise. */
function point(deg: number, r: number): [number, number] {
  const a = (deg * Math.PI) / 180;
  return [C + r * Math.sin(a), C - r * Math.cos(a)];
}

function arc(from: number, to: number, r: number): string {
  const [x0, y0] = point(from, r);
  const [x1, y1] = point(to, r);
  return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

const degOf = (minutes: number) => (minutes / 1440) * 360;

function timeOf(iso: string, timeZone: string) {
  return new Intl.DateTimeFormat('en-PH', { timeZone, hour: 'numeric', minute: '2-digit' }).format(
    new Date(iso),
  );
}

function inWords(minutes: number): string {
  if (minutes < 1) return 'now';
  if (minutes < 60) return `in ${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `in ${h} h${m ? ` ${m} min` : ''}`;
}

const LABELS = [
  { deg: 0, text: '12 AM' },
  { deg: 90, text: '6 AM' },
  { deg: 180, text: 'Noon' },
  { deg: 270, text: '6 PM' },
];

/**
 * Today as a 24-hour dial, the same Day Dial as the logo: the outer ring's hour segments are lit
 * up to now, the inner ring shows today's schedule, and a hand points at the current moment.
 */
export function TodayDial({
  now,
  timeZone,
  items = [],
  clock,
}: {
  now: Date;
  timeZone: string;
  items?: ScheduleTodayItem[];
  clock: ReactNode;
}) {
  const { hour, minute } = getZonedParts(now, timeZone);
  const minutes = hour * 60 + minute;
  const nowDeg = degOf(minutes);
  const pct = Math.round((minutes / 1440) * 100);
  const timed = items.filter((i) => !i.allDay);
  const arcs = timed.map((item) => {
    const start = minutesIntoLocalDay(new Date(item.startAt), timeZone);
    const endsToday =
      toLocalDate(new Date(item.endAt), timeZone) === toLocalDate(new Date(item.startAt), timeZone);
    const end = endsToday ? minutesIntoLocalDay(new Date(item.endAt), timeZone) : 1440;
    const from = degOf(start);
    const to = Math.min(359.5, Math.max(from + 2.5, degOf(end)));
    return { item, from, to, past: end <= minutes };
  });
  const [nx, ny] = point(nowDeg, R_HOURS);
  const [hx, hy] = point(nowDeg, R_EVENTS - 10);

  return (
    <div className="relative mx-auto aspect-square w-full max-w-[20rem] shrink-0 lg:mx-0">
      {/* The light comes from the dial */}
      <div
        aria-hidden
        className="pointer-events-none absolute -inset-16 rounded-full bg-[radial-gradient(circle,rgb(101_217_255/0.13),transparent_62%)]"
      />
      <svg
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        role="img"
        aria-label={`${pct}% of the day has passed${timed.length ? `. ${timed.length} scheduled ${timed.length === 1 ? 'item' : 'items'} today` : ''}`}
        className="relative size-full overflow-visible"
      >
        <defs>
          <radialGradient id="dial-face" cx="50%" cy="38%" r="62%">
            <stop offset="0" stopColor="#182A40" stopOpacity="0.85" />
            <stop offset="1" stopColor="#0B1220" stopOpacity="0.9" />
          </radialGradient>
          <linearGradient
            id="dial-hand"
            x1={hx}
            y1={hy}
            x2={nx}
            y2={ny}
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0" stopColor="#65D9FF" stopOpacity="0" />
            <stop offset="1" stopColor="#65D9FF" stopOpacity="0.75" />
          </linearGradient>
          <radialGradient id="dial-glow" cx={nx} cy={ny} r="26" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#65D9FF" stopOpacity="0.75" />
            <stop offset="1" stopColor="#65D9FF" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Face, with a lit rim at the top */}
        <circle cx={C} cy={C} r={R_EVENTS - 12} fill="url(#dial-face)" />
        <circle cx={C} cy={C} r={R_EVENTS - 12} stroke="rgb(243 247 252 / 0.07)" fill="none" />

        {/* Hour segments */}
        {Array.from({ length: 24 }, (_, h) => {
          const passed = h < hour;
          const current = h === hour;
          const night = h < 5 || h >= 22;
          return (
            <g key={h}>
              <path
                d={arc(h * 15 + 0.9, (h + 1) * 15 - 0.9, R_HOURS)}
                stroke="#F3F7FC"
                strokeOpacity={night ? 0.05 : 0.09}
                strokeWidth="10"
                fill="none"
              />
              {(passed || current) && (
                <path
                  d={arc(
                    h * 15 + 0.9,
                    current ? h * 15 + 0.9 + (minute / 60) * 13.2 : (h + 1) * 15 - 0.9,
                    R_HOURS,
                  )}
                  stroke="#65D9FF"
                  strokeOpacity={0.3 + 0.7 * ((h + 1) / (hour + 1)) ** 1.4}
                  strokeWidth="10"
                  fill="none"
                />
              )}
            </g>
          );
        })}

        {/* Today's schedule */}
        <circle
          cx={C}
          cy={C}
          r={R_EVENTS}
          stroke="rgb(243 247 252 / 0.04)"
          strokeWidth="6"
          fill="none"
        />
        {arcs.map(({ item, from, to, past }) => (
          <path
            key={item.occurrenceId}
            d={arc(from, to, R_EVENTS)}
            stroke={item.category?.color ?? '#65D9FF'}
            strokeOpacity={past ? 0.4 : 0.95}
            strokeWidth="6"
            strokeLinecap="round"
            fill="none"
          >
            <title>{`${item.title}, ${formatTimeRange(item, timeZone)}`}</title>
          </path>
        ))}

        {/* Quarter labels */}
        {LABELS.map((l) => {
          const [x, y] = point(l.deg, R_EVENTS - 22);
          return (
            <text
              key={l.deg}
              x={x}
              y={y}
              textAnchor="middle"
              dominantBaseline="central"
              className="fill-muted-foreground text-[10.5px] tabular"
            >
              {l.text}
            </text>
          );
        })}

        {/* Now */}
        <line
          x1={hx}
          y1={hy}
          x2={nx}
          y2={ny}
          stroke="url(#dial-hand)"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <circle cx={nx} cy={ny} r="26" fill="url(#dial-glow)" />
        <circle cx={nx} cy={ny} r="7" fill="#F3F7FC" stroke="#0B1220" strokeWidth="2.5" />
      </svg>
      <div className="absolute inset-0 grid place-items-center">{clock}</div>
    </div>
  );
}

function Upcoming({
  schedule,
  now,
  timeZone,
}: {
  schedule: ScheduleTodayWidgetData;
  now: Date;
  timeZone: string;
}) {
  const next = schedule.items.find((i) => i.occurrenceId === schedule.nextUpId);
  if (!next) {
    return (
      <p className="text-sm text-muted-foreground">
        {schedule.items.length === 0
          ? 'Nothing scheduled today. '
          : 'Nothing else scheduled today. '}
        <Link
          to={`/schedule?view=day&date=${schedule.date}`}
          className="text-primary underline-offset-4 hover:underline"
        >
          Open your calendar
        </Link>
      </p>
    );
  }
  const started = new Date(next.startAt).getTime() <= now.getTime();
  const wait = Math.round((new Date(next.startAt).getTime() - now.getTime()) / 60_000);
  return (
    <Link
      to={`/schedule?view=day&date=${schedule.date}`}
      className="group flex items-center gap-4 rounded-panel border border-primary/20 bg-[linear-gradient(90deg,rgb(101_217_255/0.12),rgb(101_217_255/0.02))] px-4 py-3 shadow-[inset_0_1px_0_rgb(243_247_252/0.06)] transition-colors hover:border-primary/40"
    >
      <span
        aria-hidden
        className="h-10 w-1 shrink-0 rounded-full"
        style={{ background: next.category?.color ?? '#65D9FF' }}
      />
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-medium text-primary">{started ? 'Now' : 'Next'}</span>
        <span className="block truncate text-[0.9375rem] font-medium text-foreground">
          {next.title}
        </span>
      </span>
      <span className="shrink-0 text-right text-sm tabular">
        <span className="block text-foreground">
          {started ? `until ${timeOf(next.endAt, timeZone)}` : timeOf(next.startAt, timeZone)}
        </span>
        {!started && <span className="block text-xs text-muted-foreground">{inWords(wait)}</span>}
      </span>
    </Link>
  );
}

function utcOffsetLabel(date: Date, timeZone: string): string {
  const part = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'shortOffset' })
    .formatToParts(date)
    .find((p) => p.type === 'timeZoneName');
  return part?.value ?? '';
}

export function DayHero({
  now,
  timeZone,
  displayName,
  actions,
  schedule,
}: {
  now: Date;
  timeZone: string;
  displayName: string;
  actions?: ReactNode;
  /** Today's schedule, when the schedule widget is visible. */
  schedule?: ScheduleTodayWidgetData | null;
}) {
  const time = new Intl.DateTimeFormat(APP_LOCALE, {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).formatToParts(now);
  const clock = time
    .filter((p) => p.type !== 'dayPeriod')
    .map((p) => p.value)
    .join('')
    .trim();
  const meridiem = time.find((p) => p.type === 'dayPeriod')?.value.toUpperCase() ?? '';
  const firstName = displayName.split(/\s+/)[0] ?? displayName;
  const { hour, minute } = getZonedParts(now, timeZone);
  const dayPct = Math.round(((hour * 60 + minute) / 1440) * 100);
  const left = schedule
    ? schedule.items.filter((i) => !i.allDay && new Date(i.endAt).getTime() > now.getTime()).length
    : null;

  return (
    <section aria-labelledby="greeting" className="overflow-x-clip pb-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <h1
          id="greeting"
          className="font-display text-xl font-medium tracking-[-0.01em] text-muted-foreground sm:text-2xl"
        >
          {getGreeting(now, timeZone)}, <span className="text-foreground">{firstName}</span>.
        </h1>
        {actions}
      </div>

      <div className="mt-6 flex flex-col items-center gap-8 lg:flex-row lg:items-center lg:gap-14">
        <TodayDial
          now={now}
          timeZone={timeZone}
          items={schedule?.items}
          clock={
            <p className="flex flex-col items-center font-display leading-none tabular">
              <time
                dateTime={now.toISOString()}
                className="bg-[linear-gradient(180deg,#F3F7FC_35%,#9CAFC4)] bg-clip-text text-[clamp(2.75rem,6vw,3.5rem)] font-extralight tracking-[-0.06em] text-transparent"
              >
                {clock}
              </time>
              <span className="mt-1.5 text-sm font-normal tracking-[0.02em] text-primary">
                {meridiem}
              </span>
            </p>
          }
        />

        <div className="flex w-full min-w-0 flex-1 flex-col gap-5">
          <div>
            <p className="font-display text-[clamp(1.5rem,2.6vw,2.25rem)] leading-tight font-semibold tracking-[-0.03em]">
              {formatLongDate(now, timeZone)}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              Manila time, {utcOffsetLabel(now, timeZone)}
            </p>
          </div>
          {schedule && <Upcoming schedule={schedule} now={now} timeZone={timeZone} />}
          <dl className="grid max-w-md grid-cols-2 gap-3">
            <div className="rounded-panel border border-[rgb(156_175_196/0.1)] bg-surface/30 px-4 py-3">
              <dt className="text-xs text-muted-foreground">Day passed</dt>
              <dd className="mt-0.5 font-display text-2xl font-semibold tracking-[-0.02em] tabular">
                {dayPct}%
              </dd>
            </div>
            {left !== null && (
              <div className="rounded-panel border border-[rgb(156_175_196/0.1)] bg-surface/30 px-4 py-3">
                <dt className="text-xs text-muted-foreground">Still on today's schedule</dt>
                <dd className="mt-0.5 font-display text-2xl font-semibold tracking-[-0.02em] tabular">
                  {left}
                </dd>
              </div>
            )}
          </dl>
        </div>
      </div>
    </section>
  );
}
