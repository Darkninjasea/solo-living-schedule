import { cn } from '@sls/ui';

const SIZE = 640;
const C = SIZE / 2;
const R_HOURS = 292;
const R_TICKS = 262;

function point(deg: number, r: number): [number, number] {
  const a = (deg * Math.PI) / 180;
  return [C + r * Math.sin(a), C - r * Math.cos(a)];
}

function arc(from: number, to: number): string {
  const [x0, y0] = point(from, R_HOURS);
  const [x1, y1] = point(to, R_HOURS);
  return `M${x0.toFixed(1)} ${y0.toFixed(1)}A${R_HOURS} ${R_HOURS} 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`;
}

/** Quarter-hour marks as one path, longer on the hour. */
const TICKS = Array.from({ length: 96 }, (_, i) => {
  const [x0, y0] = point(i * 3.75, R_TICKS);
  const [x1, y1] = point(i * 3.75, R_TICKS - (i % 4 === 0 ? 12 : 5));
  return `M${x0.toFixed(1)} ${y0.toFixed(1)}L${x1.toFixed(1)} ${y1.toFixed(1)}`;
}).join('');

const LABELS = [
  { deg: 0, text: '12 AM' },
  { deg: 90, text: '6 AM' },
  { deg: 180, text: 'Noon' },
  { deg: 270, text: '6 PM' },
];

/**
 * The Day Dial at full size for sign-in: the hours passed so far in Manila, and the time.
 * `animate` lights the hours from midnight, then lands the "now" node with one pulse.
 */
export function SignInDial({
  hour,
  time,
  meridiem,
  animate = false,
  waiting = false,
  refused = false,
  className,
}: {
  /** 0 to 24, fractions included. */
  hour: number;
  time: string;
  meridiem: string;
  animate?: boolean;
  /** The server is answering: a light runs around the hours. */
  waiting?: boolean;
  /** The server said no: the whole ring turns red, then lets go. */
  refused?: boolean;
  className?: string;
}) {
  const lit = Math.floor(hour);
  const [nx, ny] = point(hour * 15, R_HOURS);
  return (
    <div
      aria-hidden
      className={cn('pointer-events-none relative aspect-square', className)}
      data-refused={refused || undefined}
    >
      <svg
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        fill="none"
        className={cn('size-full overflow-visible', refused && 'animate-dial-shake')}
      >
        <defs>
          <radialGradient id="signin-now" cx={nx} cy={ny} r="58" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="var(--color-primary)" stopOpacity="0.55" />
            <stop offset="1" stopColor="var(--color-primary)" stopOpacity="0" />
          </radialGradient>
        </defs>
        <path d={TICKS} stroke="var(--color-muted-foreground)" strokeOpacity="0.4" />
        {Array.from({ length: 24 }, (_, i) => {
          const end = (i + 1) * 15 - 0.7;
          const partial = i === lit ? i * 15 + 0.7 + (hour - lit) * 13.6 : end;
          return (
            <g key={i} strokeWidth="14">
              <path
                d={arc(i * 15 + 0.7, end)}
                stroke="var(--color-foreground)"
                strokeOpacity="0.07"
              />
              {i <= lit && (
                <path
                  d={arc(i * 15 + 0.7, partial)}
                  stroke="var(--color-primary)"
                  strokeOpacity={0.22 + 0.78 * ((i + 1) / (lit + 1)) ** 1.8}
                  className={animate ? 'animate-dial-segment' : undefined}
                  style={
                    animate
                      ? { animationDelay: `${Math.round((i / (lit + 1)) * 600)}ms` }
                      : undefined
                  }
                />
              )}
            </g>
          );
        })}
        {waiting && (
          <g fill="none">
            <path
              d={arc(0, 96)}
              stroke="var(--color-primary)"
              strokeOpacity="0.45"
              strokeWidth="30"
              className="origin-center animate-spin"
            />
            <path
              d={arc(44, 96)}
              stroke="var(--color-foreground)"
              strokeWidth="14"
              className="origin-center animate-spin"
            />
            <circle
              cx={C}
              cy={C}
              r="226"
              stroke="var(--color-primary)"
              strokeWidth="3"
              strokeDasharray="160 96"
              className="origin-center animate-spin [animation-direction:reverse] [animation-duration:2.2s]"
            />
          </g>
        )}
        {refused && (
          <circle
            cx={C}
            cy={C}
            r={R_HOURS}
            stroke="var(--color-destructive)"
            strokeWidth="18"
            className="motion-keep animate-dial-refused opacity-0"
          />
        )}
        {LABELS.map((l) => {
          const [x, y] = point(l.deg, R_TICKS - (l.deg % 180 ? 50 : 36));
          return (
            <text
              key={l.deg}
              x={x}
              y={y}
              textAnchor="middle"
              dominantBaseline="central"
              className="fill-muted-foreground text-[17px]"
            >
              {l.text}
            </text>
          );
        })}
        {animate && (
          <circle
            cx={nx}
            cy={ny}
            r="22"
            stroke="var(--color-primary)"
            strokeWidth="2"
            className="origin-center animate-dial-pulse opacity-0 [transform-box:fill-box]"
            style={{ animationDelay: '700ms' }}
          />
        )}
        <g
          className={
            animate ? 'origin-center animate-dial-node [transform-box:fill-box]' : undefined
          }
          style={animate ? { animationDelay: '700ms' } : undefined}
        >
          <circle cx={nx} cy={ny} r="58" fill="url(#signin-now)" />
          <circle
            cx={nx}
            cy={ny}
            r="13"
            fill="var(--color-foreground)"
            stroke="var(--color-background)"
            strokeWidth="5"
          />
        </g>
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <p className="font-display text-[clamp(3.5rem,6.4vw,6rem)] leading-none font-light tracking-[-0.055em] tabular">
          {time}
        </p>
        <p className="mt-3 text-base text-muted-foreground">{meridiem} in Manila</p>
      </div>
    </div>
  );
}
