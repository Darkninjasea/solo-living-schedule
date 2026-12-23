import type { CSSProperties } from 'react';
import { Moon, Plus, Sunrise } from 'lucide-react';
import type { SleepLogDTO } from '@sls/shared';
import { Button } from '@sls/ui';
import { NightSky } from '../../components/NightSky';
import { dayLabel } from '../finance/finance-ui';
import { fromEvening, hourName, nightRange } from './night-scale';
import { clock, hm } from './sleep-ui';

const W = 480;
const H = 190;
const CX = W / 2;
const CY = 208;
const R = 184;

/** A point on the night's arc: 0 is 6 PM on the left, 1 is noon on the right. */
function on(share: number): [number, number] {
  const a = Math.PI * (1 - Math.max(0.03, Math.min(0.97, share)));
  return [CX + R * Math.cos(a), CY - R * Math.sin(a)];
}

function arc(from: number, to: number): string {
  const [x0, y0] = on(from);
  const [x1, y1] = on(to);
  return `M${x0.toFixed(1)} ${y0.toFixed(1)}A${R} ${R} 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`;
}

/** Last night under its own sky: how long, and where it sat between evening and noon. */
export function NightHero({
  night,
  isLastNight,
  log,
  goalMinutes,
  onLog,
}: {
  /** The night shown: the last one, or one picked from the week. */
  night: { date: string; sleepMinutes: number } | null;
  isLastNight: boolean;
  log: SleepLogDTO | null;
  goalMinutes: number | null;
  onLog: () => void;
}) {
  const start = log ? fromEvening(log.bedtime) / 1080 : 0;
  const end = log ? start + log.inBedMinutes / 1080 : 0;
  // A night that runs past noon (a day sleeper) has no place on this arc: the words still say it.
  const drawn = log !== null && end <= 1 && end - start > 0.02;
  const [mx, my] = on(start);
  const [sx, sy] = on(end);
  const share = night && goalMinutes ? Math.round((night.sleepMinutes / goalMinutes) * 100) : null;
  return (
    <section
      aria-label="Your last night"
      className="holo rounded-shell bg-[#070b24]/70! bg-[linear-gradient(180deg,rgb(72_74_210/0.32),rgb(18_28_92/0.35)_60%,rgb(49_139_255/0.12))]!"
    >
      <NightSky />
      <div className="relative grid items-center gap-4 p-5 sm:p-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <div className="min-w-0">
          {night ? (
            <>
              <div
                aria-live="polite"
                className="relative mx-auto grid size-56 place-content-center rounded-full bg-[radial-gradient(circle_at_36%_30%,#ffffff,#dbe7ff_45%,#a9bfee)] text-center text-[#0b1440] shadow-[0_0_80px_-6px_rgb(170_195_255/0.7),inset_-18px_-22px_44px_rgb(60_80_170/0.35)] lg:mx-0"
              >
                <span
                  aria-hidden
                  className="absolute top-7 left-12 size-5 rounded-full bg-[#8fa6dc]/45"
                />
                <span
                  aria-hidden
                  className="absolute top-10 right-12 size-9 rounded-full bg-[#8fa6dc]/35"
                />
                <span
                  aria-hidden
                  className="absolute bottom-7 left-16 size-10 rounded-full bg-[#8fa6dc]/35"
                />
                <span
                  aria-hidden
                  className="absolute right-14 bottom-12 size-4 rounded-full bg-[#8fa6dc]/45"
                />
                <p className="relative text-sm font-medium">Asleep for</p>
                <p className="relative font-display text-[2.75rem] leading-none font-semibold tracking-[-0.05em] tabular">
                  {hm(night.sleepMinutes)}
                </p>
                <p className="relative mt-1.5 text-sm font-medium">
                  {isLastNight ? 'last night' : dayLabel(night.date, { weekday: 'long' })}
                </p>
              </div>
              <p className="mx-auto mt-5 max-w-[42ch] text-center text-sm leading-relaxed text-foreground/85 lg:mx-0 lg:text-left">
                {log && `In bed at ${clock(log.bedtime)}, awake at ${clock(log.wakeTime)}. `}
                {share !== null &&
                  (share >= 100 ? 'Your goal was reached.' : `That is ${share}% of your goal.`)}
              </p>
            </>
          ) : (
            <>
              <p className="font-display text-2xl leading-tight font-semibold tracking-[-0.03em] sm:text-3xl">
                How did you sleep?
              </p>
              <p className="mt-2 max-w-[42ch] text-sm leading-relaxed text-foreground/85">
                Last night isn&apos;t recorded yet. It takes a bedtime and a time you woke up.
              </p>
              <Button variant="secondary" className="mt-5" onClick={onLog}>
                <Plus aria-hidden />
                Record last night
              </Button>
            </>
          )}
        </div>
        <svg viewBox={`0 0 ${W} ${H + 22}`} aria-hidden className="w-full overflow-visible">
          <defs>
            <linearGradient id="night-arc" x1="0" x2="1">
              <stop offset="0" stopColor="#8f8bff" />
              <stop offset="0.6" stopColor="#5aa2ff" />
              <stop offset="1" stopColor="#a6f4ff" />
            </linearGradient>
          </defs>
          <path
            d={arc(0, 1)}
            fill="none"
            stroke="rgb(166 190 255 / 0.28)"
            strokeWidth="2"
            strokeDasharray="2 7"
            strokeLinecap="round"
          />
          {[0, 0.333, 0.667, 1].map((s) => {
            const [x, y] = on(s);
            return (
              <text
                key={s}
                x={x}
                y={s === 0 || s === 1 ? y + 24 : y + 42}
                textAnchor="middle"
                className="fill-foreground/70 text-[14px]"
              >
                {hourName(Math.round(s * 18) * 60)}
              </text>
            );
          })}
          {drawn && (
            <>
              <path
                d={arc(start, end)}
                fill="none"
                stroke="url(#night-arc)"
                strokeWidth="10"
                strokeLinecap="round"
                pathLength={1}
                strokeDasharray="1 1"
                className="animate-ring drop-shadow-[0_0_10px_rgb(120_150_255/0.7)]"
                style={{ '--ring': 1 } as CSSProperties}
              />
              <circle cx={mx} cy={my} r="15" fill="#1a1f52" stroke="#a6b4ff" strokeWidth="1.5" />
              <Moon x={mx - 8} y={my - 8} size={16} color="#dfe5ff" />
              <circle cx={sx} cy={sy} r="15" fill="#123a5c" stroke="#a6f4ff" strokeWidth="1.5" />
              <Sunrise x={sx - 8} y={sy - 8} size={16} color="#e9fdff" />
            </>
          )}
        </svg>
      </div>
    </section>
  );
}

/** Each night as a bar from bedtime to waking, so drifting hours show at a glance. */
export function SleepTimeline({ logs }: { logs: SleepLogDTO[] }) {
  const nights = logs
    .slice(0, 14)
    .reverse()
    .map((l) => {
      const start = fromEvening(l.bedtime);
      return { log: l, start, end: start + l.inBedMinutes };
    });
  const [from, to] = nightRange(nights);
  const span = to - from;
  const at = (m: number) => ((m - from) / span) * 100;
  const marks = Array.from({ length: span / 180 + 1 }, (_, i) => from + i * 180);
  return (
    <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-3">
      <span />
      <div aria-hidden className="relative h-6 text-xs text-muted-foreground tabular">
        {marks.map((m, i) => (
          <span
            key={m}
            className="absolute whitespace-nowrap"
            style={{
              left: `${at(m)}%`,
              translate: i === 0 ? '0' : i === marks.length - 1 ? '-100%' : '-50%',
            }}
          >
            {hourName(m)}
          </span>
        ))}
      </div>
      <ul className="col-span-2 grid grid-cols-subgrid gap-y-2" aria-label="Nights">
        {nights.map(({ log, start, end }, i) => (
          <li key={log.id} className="col-span-2 grid grid-cols-subgrid items-center">
            <span className="text-xs text-muted-foreground">
              {dayLabel(log.date, { weekday: 'short', day: 'numeric' })}
            </span>
            <span
              role="img"
              aria-label={`${clock(log.bedtime)} to ${clock(log.wakeTime)}`}
              className="relative block h-4 rounded-full bg-surface/50"
            >
              <span
                className="absolute inset-y-0 origin-left animate-grow-x rounded-full bg-[linear-gradient(90deg,#8f8bff,#5aa2ff_60%,#a6f4ff)] shadow-[0_0_14px_-2px_rgb(110_140_255/0.7)]"
                style={{
                  left: `${at(start)}%`,
                  width: `${at(end) - at(start)}%`,
                  animationDelay: `${i * 45}ms`,
                }}
              />
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
