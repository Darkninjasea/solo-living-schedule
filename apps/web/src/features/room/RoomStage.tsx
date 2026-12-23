import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import {
  ArrowUpRight,
  CalendarDays,
  Check,
  LayoutDashboard,
  ListChecks,
  Maximize2,
  Minimize2,
  Moon,
  PiggyBank,
  ReceiptText,
  Repeat,
  Shirt,
  Soup,
  Sun,
  X,
  type LucideIcon,
} from 'lucide-react';
import { formatLocalTime12 } from '@sls/shared';
import { Button, cn } from '@sls/ui';
import { prefersReducedMotion } from '../../lib/motion';
import { roomLight } from './light';
import { SPOTS, parolSeason, type RoomState, type SpotId } from './room-state';
import type { Room } from './scene';

const ICONS: Record<SpotId, LucideIcon> = {
  calendar: CalendarDays,
  tasks: ListChecks,
  money: PiggyBank,
  sleep: Moon,
  bills: ReceiptText,
  habits: Repeat,
  meals: Soup,
  chores: Shirt,
};
/** Kept while the figures load, so nothing below moves when the room arrives. */
export const STAGE_HEIGHT = 'h-[24rem] sm:h-[31rem] lg:h-[37rem]';
const hhmm = (m: number) =>
  `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/**
 * The dashboard's room: your day as a place. Objects take their shape from your records, and each
 * opens a card with the figures and the way to its page. Every object is also an ordinary button,
 * so the room works with a keyboard and a screen reader. The 3D part is its own download and only
 * comes when this is shown; if it cannot start, `onFail` puts the plain view back.
 */
export function RoomStage({
  state,
  date,
  minutes,
  children,
  onFail,
  onSimple,
}: {
  state: RoomState;
  /** Today, "2026-12-24". */
  date: string;
  /** Minutes since midnight, in the person's time zone. */
  minutes: number;
  /** What is next, laid over the room's corner. */
  children?: ReactNode;
  onFail: () => void;
  onSimple: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const pins = useRef(new Map<SpotId, HTMLButtonElement>());
  const room = useRef<Room | null>(null);
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState<SpotId | null>(null);
  /** A time chosen on the slider; null follows the clock. */
  const [preview, setPreview] = useState<number | null>(null);
  const [purr, setPurr] = useState(0);
  const [full, setFull] = useState(false);
  const at = preview ?? minutes;

  const pick = useCallback((id: SpotId | null) => {
    setOpen((was) => {
      // The keyboard goes back to where it came from.
      if (id === null && was) requestAnimationFrame(() => pins.current.get(was)?.focus());
      return id;
    });
  }, []);

  // The newest values, for the moment the scene finishes loading.
  const latest = useRef({ shape: state.shape, at, onFail });
  useLayoutEffect(() => {
    latest.current = { shape: state.shape, at, onFail };
  });

  useEffect(() => {
    let left = false;
    let watcher: IntersectionObserver | undefined;
    let onScreen = true;
    const run = () => room.current?.setRunning(onScreen && !document.hidden);
    void Promise.all([import('./scene'), document.fonts?.ready])
      .then(([m]) => {
        if (left || !canvas.current || !host.current) return;
        const r = m.createRoom({
          canvas: canvas.current,
          host: host.current,
          still: prefersReducedMotion(),
          touch: window.matchMedia('(pointer: coarse)').matches,
          parol: parolSeason(date),
          pin: (id) => pins.current.get(id) ?? null,
          onPick: (id) => {
            if (id === 'cat') setPurr((n) => n + 1);
            else setOpen(id);
          },
        });
        room.current = r;
        r.setShape(latest.current.shape);
        r.setTime(latest.current.at);
        setReady(true);
        watcher = new IntersectionObserver(([e]) => {
          onScreen = e?.isIntersecting ?? true;
          run();
        });
        watcher.observe(host.current);
        document.addEventListener('visibilitychange', run);
      })
      .catch(() => {
        if (!left) latest.current.onFail();
      });
    return () => {
      left = true;
      watcher?.disconnect();
      document.removeEventListener('visibilitychange', run);
      room.current?.dispose();
      room.current = null;
    };
    // One scene for as long as the room is shown.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const shapeKey = JSON.stringify(state.shape);
  useEffect(() => {
    room.current?.setShape(latest.current.shape);
  }, [shapeKey]);
  useEffect(() => {
    room.current?.setTime(at);
  }, [at]);
  useEffect(() => {
    room.current?.focus(open);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') pick(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, pick]);
  useEffect(() => {
    if (purr === 0) return;
    const t = setTimeout(() => setPurr(0), 2400);
    return () => clearTimeout(t);
  }, [purr]);
  useEffect(() => {
    const onChange = () => setFull(document.fullscreenElement === host.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const spot = open ? state.spots[open] : null;
  const DayIcon = roomLight(at).daylight ? Sun : Moon;

  return (
    <div data-testid="room" className="relative">
      <div
        ref={host}
        className={cn(
          'relative overflow-hidden select-none',
          full
            ? 'h-dvh w-screen bg-[radial-gradient(circle_at_70%_10%,#12376b,#050914_70%)]'
            : STAGE_HEIGHT,
        )}
      >
        <canvas
          ref={canvas}
          aria-hidden
          className={cn(
            'absolute inset-0 size-full touch-pan-y transition-opacity duration-700',
            ready ? 'opacity-100' : 'opacity-0',
          )}
        />
        {!ready && (
          <div
            role="status"
            className="absolute inset-0 grid place-content-center justify-items-center gap-3 text-sm text-muted-foreground"
          >
            <span className="size-10 animate-spin rounded-full border-2 border-primary/20 border-t-primary motion-reduce:animate-none" />
            Opening your room
          </div>
        )}

        <ul
          aria-label="Things in your room"
          className={cn(
            'pointer-events-none absolute inset-0 transition-opacity duration-(--duration-panel)',
            open || !ready ? 'opacity-0' : '[&_button]:pointer-events-auto',
          )}
          inert={open !== null || !ready}
        >
          {SPOTS.map((id) => {
            const s = state.spots[id];
            const Icon = ICONS[id];
            return (
              <li key={id}>
                <button
                  ref={(el) => {
                    if (el) pins.current.set(id, el);
                    else pins.current.delete(id);
                  }}
                  type="button"
                  aria-label={`${s.title}: ${s.short}`}
                  onClick={() => pick(id)}
                  className={cn(
                    'absolute top-0 left-0 flex cursor-pointer items-center gap-1.5 rounded-full border bg-[rgb(6_14_30/0.78)] text-xs font-medium whitespace-nowrap text-foreground shadow-[0_6px_20px_-6px_rgb(0_0_0/0.8)] transition-[background-color,border-color,box-shadow] duration-(--duration-base) before:absolute before:-inset-1.5 before:content-[""] hover:border-primary hover:bg-[rgb(8_30_54/0.95)] hover:shadow-glow',
                    'h-8 px-2 sm:h-9 sm:px-3',
                    s.attention ? 'border-warning/80' : 'border-ice/30',
                  )}
                >
                  <Icon
                    aria-hidden
                    className={cn('size-4', s.attention ? 'text-warning' : 'text-primary')}
                  />
                  <span className="max-sm:hidden">{s.short}</span>
                </button>
              </li>
            );
          })}
        </ul>

        {purr > 0 && (
          <p
            key={purr}
            role="status"
            className="glass-float absolute bottom-20 left-1/2 -translate-x-1/2 animate-rise-in rounded-full px-4 py-2 text-sm"
          >
            Purrrr. Muning is happy.
          </p>
        )}

        {spot && (
          <section
            aria-label={`${spot.title}, up close`}
            className="glass-float absolute inset-x-3 bottom-3 max-h-[62%] bg-[rgb(6_14_30/0.92)]! animate-rise-in overflow-y-auto rounded-panel p-4 sm:inset-x-auto sm:top-6 sm:right-6 sm:bottom-auto sm:max-h-[calc(100%-3rem)] sm:w-80 sm:p-6"
          >
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm text-muted-foreground">{spot.title}</h2>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Back to the room"
                autoFocus
                onClick={() => pick(null)}
              >
                <X aria-hidden />
              </Button>
            </div>
            <p className="font-display text-2xl leading-tight font-semibold tracking-[-0.03em] tabular sm:text-3xl">
              {spot.headline}
            </p>
            {spot.rows.length > 0 && (
              <ul className="mt-3 flex flex-col divide-y divide-border/70 text-sm max-sm:[&>li:nth-child(n+3)]:hidden sm:mt-4">
                {spot.rows.map((r, i) => (
                  <li key={i} className="flex items-baseline justify-between gap-4 py-2">
                    <span className="flex min-w-0 items-center gap-2">
                      {r.tone === 'done' && (
                        <Check aria-label="Done" className="size-3.5 shrink-0 text-success" />
                      )}
                      <span
                        className={cn('truncate', r.tone === 'done' && 'text-muted-foreground')}
                      >
                        {r.label}
                      </span>
                    </span>
                    {r.value && (
                      <span
                        className={cn(
                          'shrink-0 tabular',
                          r.tone === 'warning' ? 'text-warning' : 'text-muted-foreground',
                        )}
                      >
                        {r.value}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <Button asChild className="mt-3 w-full sm:mt-5">
              <Link to={spot.to}>
                {spot.open}
                <ArrowUpRight aria-hidden />
              </Link>
            </Button>
          </section>
        )}

        {!open && ready && (
          <div className="absolute inset-x-3 bottom-3 flex items-center gap-2 sm:inset-x-6 sm:bottom-5">
            <div className="flex h-11 min-w-0 flex-1 items-center gap-3 rounded-full border border-border bg-[rgb(6_14_30/0.78)] pr-2 pl-4 sm:max-w-md">
              <DayIcon aria-hidden className="size-4 shrink-0 text-warning" />
              <input
                type="range"
                min={0}
                max={1439}
                step={5}
                value={at}
                aria-label="See the room at another time"
                aria-valuetext={formatLocalTime12(hhmm(at))}
                onChange={(e) => setPreview(Number(e.target.value))}
                className="h-11 min-w-0 flex-1 cursor-pointer accent-primary"
              />
              <span className="w-[4.4rem] shrink-0 text-right text-xs tabular">
                {formatLocalTime12(hhmm(at))}
              </span>
              <Button
                variant={preview === null ? 'secondary' : 'default'}
                size="sm"
                aria-pressed={preview === null}
                className="h-8 rounded-full px-3 pointer-coarse:h-9"
                onClick={() => setPreview(null)}
              >
                Now
              </Button>
            </div>
            <span className="flex-1 max-sm:hidden" />
            {document.fullscreenEnabled && (
              <Button
                variant="outline"
                size="icon"
                className="shrink-0 rounded-full bg-[rgb(6_14_30/0.78)] max-sm:hidden"
                aria-label={full ? 'Leave full screen' : 'Full screen'}
                onClick={() => {
                  void (
                    full ? document.exitFullscreen() : host.current?.requestFullscreen()
                  )?.catch(() => undefined);
                }}
              >
                {full ? <Minimize2 aria-hidden /> : <Maximize2 aria-hidden />}
              </Button>
            )}
            {!full && (
              <Button
                variant="outline"
                size="icon"
                className="shrink-0 rounded-full bg-[rgb(6_14_30/0.78)]"
                aria-label="Use the simple view"
                onClick={onSimple}
              >
                <LayoutDashboard aria-hidden />
              </Button>
            )}
          </div>
        )}
      </div>
      {children && (
        <div
          className={cn(
            'transition-opacity duration-(--duration-panel) max-lg:border-t max-lg:border-border max-lg:p-4 max-lg:sm:px-8 max-lg:sm:py-6',
            'lg:pointer-events-none lg:absolute lg:top-8 lg:left-8 lg:max-w-56 lg:[&_a]:pointer-events-auto',
            open && 'lg:opacity-0',
          )}
        >
          {children}
        </div>
      )}
    </div>
  );
}
