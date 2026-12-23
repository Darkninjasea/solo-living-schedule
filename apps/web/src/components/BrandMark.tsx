import { useId } from 'react';
import { APP_NAME } from '@sls/shared';
import { cn } from '@sls/ui';

/** The hour the logo always shows: two-thirds of the day lit, the node at lower left. */
export const BRAND_HOUR = 16;

const CX = 32;
const CY = 32;
const R = 17.5;

/** A point on the dial; 0° is midnight at the top, clockwise. */
function point(deg: number, r = R): [number, number] {
  const a = (deg * Math.PI) / 180;
  return [CX + r * Math.sin(a), CY - r * Math.cos(a)];
}

function arc(from: number, to: number): string {
  const [x0, y0] = point(from);
  const [x1, y1] = point(to);
  return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${R} ${R} 0 ${to - from > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

/**
 * The Day Dial: 24 hour segments around a ring. The hours already passed are lit, brighter
 * toward "now", which is a glowing node. `segmented={false}` draws one continuous ring for
 * small sizes (under ~40px), where separate segments would blur together.
 */
export function DayDial({
  hour = BRAND_HOUR,
  segmented = true,
  tile = true,
  animate = false,
  fine = false,
  className,
}: {
  /** 0 to 24; fractions place the node between segments. */
  hour?: number;
  segmented?: boolean;
  /** Draw the rounded app tile behind the dial. */
  tile?: boolean;
  /** Light the passed hours one by one from midnight, then land the node (sign-in, once). */
  animate?: boolean;
  /** A smaller node and the ring filling the drawing, for the phone sign-in header. */
  fine?: boolean;
  className?: string;
}) {
  const id = useId().replace(/:/g, '');
  const now = Math.max(0, Math.min(24, hour)) * 15;
  const [nx, ny] = point(now);
  const lit = Math.floor(hour);
  return (
    <svg viewBox={fine ? '11 11 42 42' : '0 0 64 64'} fill="none" aria-hidden className={className}>
      <defs>
        <linearGradient id={`${id}t`} x1="10" y1="2" x2="54" y2="62" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#12263F" />
          <stop offset="1" stopColor="#050914" />
        </linearGradient>
        <linearGradient id={`${id}r`} x1="32" y1="2" x2="32" y2="62" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#00E5FF" stopOpacity="0.42" />
          <stop offset="0.5" stopColor="#00E5FF" stopOpacity="0.08" />
          <stop offset="1" stopColor="#00E5FF" stopOpacity="0.03" />
        </linearGradient>
        <radialGradient id={`${id}g`} cx={nx} cy={ny} r="12" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#00E5FF" stopOpacity="0.7" />
          <stop offset="1" stopColor="#00E5FF" stopOpacity="0" />
        </radialGradient>
      </defs>
      {tile && (
        <>
          <rect x="2" y="2" width="60" height="60" rx="18" fill={`url(#${id}t)`} />
          <rect x="2.5" y="2.5" width="59" height="59" rx="17.5" stroke={`url(#${id}r)`} />
        </>
      )}
      {segmented ? (
        Array.from({ length: 24 }, (_, i) => {
          const passed = i < lit;
          const d = arc(i * 15 + 2.1, (i + 1) * 15 - 2.1);
          return (
            <g key={i}>
              <path d={d} stroke="#F2F8FF" strokeOpacity="0.09" strokeWidth="4.6" />
              {passed && (
                <path
                  d={d}
                  stroke="#00E5FF"
                  strokeOpacity={0.34 + 0.66 * ((i + 1) / lit) ** 1.4}
                  strokeWidth="4.6"
                  className={animate ? 'animate-dial-segment' : undefined}
                  style={
                    animate ? { animationDelay: `${Math.round((i / lit) * 600)}ms` } : undefined
                  }
                />
              )}
            </g>
          );
        })
      ) : (
        <>
          <circle cx={CX} cy={CY} r={R} stroke="#F2F8FF" strokeOpacity="0.12" strokeWidth="6" />
          {now > 0 &&
            Array.from({ length: 12 }, (_, k) => (
              <path
                key={k}
                d={arc((now * k) / 12, Math.min(now, (now * (k + 1)) / 12 + 0.3))}
                stroke="#00E5FF"
                strokeOpacity={(0.22 + 0.78 * ((k + 1) / 12) ** 1.3).toFixed(2)}
                strokeWidth="6"
                strokeLinecap={k === 11 ? 'round' : 'butt'}
              />
            ))}
        </>
      )}
      {animate && (
        <circle
          cx={nx}
          cy={ny}
          r="5"
          stroke="#00E5FF"
          strokeWidth="0.8"
          className="origin-center animate-dial-pulse opacity-0 [transform-box:fill-box]"
          style={{ animationDelay: '700ms' }}
        />
      )}
      <g
        className={animate ? 'origin-center animate-dial-node [transform-box:fill-box]' : undefined}
        style={animate ? { animationDelay: '700ms' } : undefined}
      >
        <circle cx={nx} cy={ny} r="12" fill={`url(#${id}g)`} />
        <circle cx={nx} cy={ny} r={fine ? 3.4 : segmented ? 4.6 : 5.6} fill="#F2F8FF" />
      </g>
    </svg>
  );
}

/** The logo tile alone. Segments read cleanly from about 32px; the favicon uses the ring. */
export function BrandGlyph({ className }: { className?: string }) {
  return <DayDial className={cn('size-10', className)} />;
}

/** Logo and wordmark. */
export function BrandMark({
  className,
  compact = false,
}: {
  className?: string;
  compact?: boolean;
}) {
  return (
    <span className={cn('flex items-center gap-3', className)}>
      <BrandGlyph />
      {!compact && (
        <span aria-hidden className="flex flex-col font-display leading-none">
          <span className="text-[0.9375rem] font-semibold tracking-[-0.015em] text-foreground">
            Solo Living
          </span>
          <span className="mt-1 text-[0.8125rem] font-normal tracking-[-0.005em] text-muted-foreground">
            Schedule
          </span>
        </span>
      )}
      <span className="sr-only">{APP_NAME}</span>
    </span>
  );
}
