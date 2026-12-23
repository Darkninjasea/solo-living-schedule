import { Fragment, type ReactNode } from 'react';
import { Link } from 'react-router';
import {
  APP_LOCALE,
  formatPeso,
  formatLongDate,
  getGreeting,
  getZonedParts,
  minutesIntoLocalDay,
  toLocalDate,
  type ScheduleTodayItem,
  type ScheduleTodayWidgetData,
} from '@sls/shared';
import { Box } from 'lucide-react';
import { Button, cn } from '@sls/ui';
import { AnimatedNumber } from '../../components/AnimatedNumber';
import { CREATE_ENTRIES } from '../../components/quick-create';
import { useAccess } from '../../hooks/useAccess';
import type { HeroFigure } from './arrange';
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
    <div className="relative aspect-square w-[7.75rem] shrink-0 sm:w-[15.5rem]">
      {/* The light comes from the dial */}
      <div
        aria-hidden
        className="pointer-events-none absolute -inset-8 rounded-full bg-[radial-gradient(circle,rgb(0_229_255/0.08),transparent_64%)]"
      />
      <svg
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        role="img"
        aria-label={`${pct}% of the day has passed${timed.length ? `. ${timed.length} scheduled ${timed.length === 1 ? 'item' : 'items'} today` : ''}`}
        className="relative size-full overflow-visible"
      >
        <defs>
          <radialGradient id="dial-face" cx="50%" cy="38%" r="62%">
            <stop offset="0" stopColor="#12263F" stopOpacity="0.85" />
            <stop offset="1" stopColor="var(--color-background)" stopOpacity="0.9" />
          </radialGradient>
          <linearGradient
            id="dial-hand"
            x1={hx}
            y1={hy}
            x2={nx}
            y2={ny}
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0" stopColor="#00E5FF" stopOpacity="0" />
            <stop offset="1" stopColor="#00E5FF" stopOpacity="0.75" />
          </linearGradient>
          <radialGradient id="dial-glow" cx={nx} cy={ny} r="26" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#00E5FF" stopOpacity="0.75" />
            <stop offset="1" stopColor="#00E5FF" stopOpacity="0" />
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
                stroke="#F2F8FF"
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
                  stroke="#00E5FF"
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
            stroke={item.category?.color ?? '#00E5FF'}
            strokeOpacity={past ? 0.45 : 0.95}
            strokeWidth="6"
            strokeLinecap="round"
            fill="none"
          >
            <title>{`${item.title}, ${formatTimeRange(item, timeZone)}`}</title>
          </path>
        ))}

        {/* Quarter labels */}
        {LABELS.map((l) => {
          const [x, y] = point(l.deg, R_EVENTS - (l.deg % 180 ? 38 : 26));
          return (
            <text
              key={l.deg}
              x={x}
              y={y}
              textAnchor="middle"
              dominantBaseline="central"
              className="fill-muted-foreground text-[14px] tabular max-sm:hidden"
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
        <circle
          cx={nx}
          cy={ny}
          r="7"
          fill="#F2F8FF"
          stroke="var(--color-background)"
          strokeWidth="2.5"
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center">{clock}</div>
    </div>
  );
}

/** What's happening now or next, in the largest type on the page. */
function Upcoming({
  schedule,
  now,
  timeZone,
}: {
  schedule: ScheduleTodayWidgetData;
  now: Date;
  timeZone: string;
}) {
  const index = schedule.items.findIndex((i) => i.occurrenceId === schedule.nextUpId);
  const next = schedule.items[index];
  const calendar = `/schedule?view=day&date=${schedule.date}`;
  if (!next) {
    return (
      <div>
        <p className="font-display text-xl leading-tight font-semibold tracking-[-0.025em] sm:text-[2rem]">
          {schedule.items.length === 0 ? 'Nothing scheduled today' : "You're done for today"}
        </p>
        <p className="mt-2 text-base text-muted-foreground">
          {schedule.items.length > 0 && 'Nothing else is on your schedule. '}
          <Link
            to={calendar}
            className="text-foreground underline decoration-border underline-offset-4 hover:decoration-current"
          >
            Open your calendar
          </Link>
        </p>
      </div>
    );
  }
  const start = new Date(next.startAt).getTime();
  const end = new Date(next.endAt).getTime();
  const started = start <= now.getTime();
  const wait = Math.round((start - now.getTime()) / 60_000);
  const share = Math.max(0, Math.min(1, (now.getTime() - start) / Math.max(1, end - start)));
  const after = schedule.items.slice(index + 1).find((i) => !i.allDay);
  const color = next.category?.color ?? 'var(--color-primary)';
  return (
    <div className="min-w-0">
      <p className={cn('text-sm font-medium', started ? 'text-primary' : 'text-muted-foreground')}>
        {started ? 'Now' : 'Next'}
        {!started && !next.allDay && <span className="tabular"> {inWords(wait)}</span>}
      </p>
      <Link
        to={calendar}
        className="mt-1 line-clamp-2 font-display text-xl leading-tight font-semibold tracking-[-0.03em] underline-offset-8 hover:underline hover:decoration-border sm:text-[2.25rem]"
      >
        {next.title}
      </Link>
      <p className="mt-2 flex items-center gap-2 text-sm text-muted-foreground tabular sm:text-base">
        <span
          aria-hidden
          className="size-2.5 shrink-0 rounded-full"
          style={{ background: color }}
        />
        {formatTimeRange(next, timeZone)}
      </p>
      {started && !next.allDay && (
        <div aria-hidden className="mt-4 h-1 max-w-md overflow-hidden rounded-full bg-surface">
          <div
            className="h-full origin-left rounded-full"
            style={{ background: color, transform: `scaleX(${share.toFixed(3)})` }}
          />
        </div>
      )}
      {after && (
        <p className="mt-4 text-sm text-muted-foreground max-sm:hidden">
          Then <span className="text-foreground">{after.title}</span> at{' '}
          <span className="tabular">{timeOf(after.startAt, timeZone)}</span>
        </p>
      )}
    </div>
  );
}

function utcOffsetLabel(date: Date, timeZone: string): string {
  const part = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'shortOffset' })
    .formatToParts(date)
    .find((p) => p.type === 'timeZoneName');
  return part?.value ?? '';
}

/** What people add most, one tap from the top of the dashboard. */
const QUICK = ['event', 'task', 'expense', 'habit', 'night'];

export function DayHero({
  now,
  timeZone,
  displayName,
  actions,
  schedule,
  figures = [],
  progress = null,
  room,
  onRoom,
}: {
  now: Date;
  timeZone: string;
  displayName: string;
  actions?: ReactNode;
  /** Today's schedule, when the schedule widget is visible. */
  schedule?: ScheduleTodayWidgetData | null;
  /** Today's few numbers, from the widgets that are visible. */
  figures?: HeroFigure[];
  /** Tasks finished today, when the tasks widget is visible and there are any. */
  progress?: { percent: number; done: number } | null;
  /** The 3D room, when it is shown: it takes the dial's place and holds what is next. */
  room?: (next: ReactNode) => ReactNode;
  /** Offers the room from the simple view. */
  onRoom?: () => void;
}) {
  const { can } = useAccess();
  const quick = CREATE_ENTRIES.filter((e) => QUICK.includes(e.id) && can(e.permission));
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

  return (
    <section aria-labelledby="greeting" className="overflow-x-clip">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h1
            id="greeting"
            className="font-display text-[1.75rem] leading-tight font-semibold tracking-[-0.03em] sm:text-4xl"
          >
            {`${getGreeting(now, timeZone)}, ${firstName}.`.split(' ').map((word, i) => (
              <Fragment key={i}>
                {i > 0 && ' '}
                <span
                  className="inline-block animate-word"
                  style={{ animationDelay: `${120 + i * 90}ms` }}
                >
                  {word}
                </span>
              </Fragment>
            ))}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground sm:text-base">
            <span className="whitespace-nowrap">{formatLongDate(now, timeZone)}</span>
            <span aria-hidden className="mx-2 max-sm:hidden">
              ·
            </span>
            <span className="max-sm:block max-sm:text-sm">
              Manila time, {utcOffsetLabel(now, timeZone)}
            </span>
          </p>
        </div>
        {actions}
      </div>

      <div className="holo mt-6 rounded-shell">
        {room?.(schedule ? <Upcoming schedule={schedule} now={now} timeZone={timeZone} /> : null)}
        {!room && (
          <div className="flex items-center justify-between gap-4 p-4 sm:gap-8 sm:p-8">
            <div className="min-w-0 flex-1">
              {schedule ? (
                <Upcoming schedule={schedule} now={now} timeZone={timeZone} />
              ) : (
                <p className="font-display text-xl font-semibold tracking-[-0.025em] sm:text-[2rem]">
                  Your day so far
                </p>
              )}
              {progress && (
                <div className="mt-5 max-w-md">
                  <p className="flex justify-between gap-3 text-sm text-muted-foreground tabular">
                    <span>Today&apos;s tasks</span>
                    <span>
                      {progress.done} done, {progress.percent}%
                    </span>
                  </p>
                  <div aria-hidden className="mt-2 h-1.5 rounded-full bg-surface">
                    <div
                      className="h-full origin-left animate-grow-x rounded-full bg-[linear-gradient(90deg,var(--color-neon),var(--color-primary))] shadow-[0_0_14px_rgb(0_229_255/0.45)] transition-[width] duration-(--duration-slow) ease-out-soft"
                      style={{ width: `${progress.percent}%` }}
                    />
                  </div>
                </div>
              )}
              {onRoom && (
                <Button variant="secondary" size="sm" className="mt-5" onClick={onRoom}>
                  <Box aria-hidden />
                  Open your 3D room
                </Button>
              )}
            </div>
            <TodayDial
              now={now}
              timeZone={timeZone}
              items={schedule?.items}
              clock={
                <p className="flex flex-col items-center font-display leading-none tabular">
                  <time
                    dateTime={now.toISOString()}
                    className="text-[1.375rem] font-light tracking-[-0.05em] sm:text-[2.125rem]"
                  >
                    {clock}
                  </time>
                  <span className="mt-1 text-xs font-normal text-muted-foreground sm:text-sm">
                    {meridiem}
                  </span>
                </p>
              }
            />
          </div>
        )}

        {figures.length > 0 && (
          <ul
            aria-label="Today in numbers"
            className="grid grid-cols-2 gap-px border-t border-border bg-border lg:auto-cols-fr lg:grid-flow-col lg:grid-cols-none"
          >
            {figures.map((f) => (
              <li key={f.label} className="flex bg-[rgb(8_20_38/0.86)] max-lg:last:odd:col-span-2">
                <Link
                  to={f.to}
                  className="flex min-w-0 flex-1 flex-col px-4 py-3 transition-colors duration-150 -outline-offset-2 hover:bg-surface/60 sm:px-8 sm:py-5"
                >
                  <span className="text-sm text-muted-foreground">{f.label}</span>
                  <span
                    className={cn(
                      'mt-1 truncate font-display text-xl font-semibold tracking-[-0.03em] tabular sm:text-2xl',
                      f.tone === 'destructive' && 'text-destructive',
                      f.tone === 'warning' && 'text-warning',
                    )}
                  >
                    {f.count ? (
                      <AnimatedNumber
                        id={`hero-${f.to}`}
                        value={f.count.to}
                        format={f.count.money ? formatPeso : String}
                      />
                    ) : (
                      f.value
                    )}
                  </span>
                  {f.note && (
                    <span className="mt-0.5 truncate text-xs text-muted-foreground tabular">
                      {f.note}
                    </span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>

      {quick.length > 0 && (
        <ul
          aria-label="Quick actions"
          className="stagger mt-4 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] sm:flex-wrap"
        >
          {quick.map(({ id, label, to, Icon }) => (
            <li key={id} className="shrink-0">
              <Link
                to={to}
                className="group glass-spot flex h-11 items-center gap-2.5 rounded-full pr-5 pl-3.5 text-sm font-medium whitespace-nowrap active:scale-[0.97]"
              >
                <Icon
                  aria-hidden
                  className="size-[1.125rem] text-primary transition-transform duration-(--duration-base) ease-spring group-hover:-translate-y-0.5 group-hover:scale-110"
                />
                Add {label.toLowerCase()}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
