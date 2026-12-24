import { useEffect, type CSSProperties } from 'react';
import { APP_TIMEZONE, getZonedParts } from '@sls/shared';
import { useUiStore } from '../stores/ui';

const R = 46;
const LENGTH = 2 * Math.PI * R;

/**
 * Signing in worked: the day's ring closes over the page while the dashboard loads under it. It
 * sits outside the routes, so it neither delays the move nor blocks a click.
 */
export function ArrivalRing() {
  const arriving = useUiStore((s) => s.arriving);
  const setArriving = useUiStore((s) => s.setArriving);
  useEffect(() => {
    if (!arriving) return;
    const timer = setTimeout(() => setArriving(false), 720);
    return () => clearTimeout(timer);
  }, [arriving, setArriving]);
  if (!arriving) return null;
  if (arriving === 'light')
    return (
      <div
        aria-hidden
        data-testid="arrival"
        className="pointer-events-none fixed inset-0 z-50 animate-arrival-light bg-[radial-gradient(circle_at_50%_45%,#ffffff,#a6f4ff_38%,#2aa8e0_100%)] motion-reduce:hidden"
      />
    );
  const { hour, minute } = getZonedParts(new Date(), APP_TIMEZONE);
  const rest = LENGTH * (1 - (hour + minute / 60) / 24);
  return (
    <div
      aria-hidden
      data-testid="arrival"
      className="pointer-events-none fixed inset-0 z-50 grid animate-arrival-out place-items-center motion-reduce:hidden"
    >
      <svg viewBox="0 0 100 100" className="size-40 -rotate-90 overflow-visible">
        <circle cx="50" cy="50" r={R} fill="none" strokeWidth="3" className="stroke-surface" />
        <circle
          cx="50"
          cy="50"
          r={R}
          fill="none"
          strokeWidth="3"
          strokeLinecap="round"
          strokeDasharray={LENGTH}
          className="animate-arrival stroke-primary"
          style={{ '--ring': rest } as CSSProperties}
        />
      </svg>
    </div>
  );
}
