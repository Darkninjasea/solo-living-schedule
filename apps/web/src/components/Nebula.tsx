import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router';
import { cn } from '@sls/ui';
import { isLowPower, prefersReducedMotion } from '../lib/motion';

const light = (color: string) => `radial-gradient(closest-side, ${color}, transparent)`;

/**
 * The atmosphere behind every page: slow light fields, a fine grid that fades out, a rare pulse
 * and a few particles. The lights are plain gradients moved by the graphics card, at different
 * speeds as you scroll. Sleep turns it to night and the assistant to violet. Decoration only.
 */
export function Nebula() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { pathname } = useLocation();
  const mood = pathname === '/sleep' ? 'night' : pathname === '/assistant' ? 'ai' : 'day';

  useEffect(() => {
    const onVisibility = () => {
      document.documentElement.toggleAttribute('data-asleep', document.hidden);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  // The sign-in scene covers this page; drawing under it would only cost battery.
  const covered = pathname === '/login';
  useEffect(() => {
    const node = canvas.current;
    if (covered || !node || prefersReducedMotion() || isLowPower(navigator)) return;
    let stop: (() => void) | undefined;
    let left = false;
    // After the page itself: the first screen never waits for decoration.
    const timer = setTimeout(() => {
      void import('../lib/particles').then((m) => {
        if (!left) stop = m.runParticles(node);
      });
    }, 600);
    return () => {
      left = true;
      clearTimeout(timer);
      stop?.();
    };
  }, [covered]);

  return (
    <div
      aria-hidden
      data-testid="nebula"
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden"
    >
      <div className="absolute inset-0 bg-[linear-gradient(180deg,#081426,var(--color-background)_70%)]" />
      <div className="parallax absolute -inset-y-24 inset-x-0 [--depth:-70]">
        <div className="nebula-grid absolute inset-0" />
      </div>
      <div className="parallax absolute inset-0 [--depth:-190]">
        <div
          className="nebula-light -top-[30%] right-[-12%] h-[95vmax] w-[95vmax] opacity-70"
          style={{ background: light('rgb(49 139 255 / 0.26)') }}
        />
      </div>
      <div className="parallax absolute inset-0 [--depth:130]">
        <div
          className="nebula-light -left-[22%] top-[2%] h-[75vmax] w-[75vmax]"
          style={{
            background: light('rgb(0 229 255 / 0.12)'),
            animationDuration: '64s',
            animationDirection: 'alternate-reverse',
          }}
        />
        <div
          className="nebula-light bottom-[-45%] left-[28%] h-[80vmax] w-[80vmax]"
          style={{ background: light('rgb(46 84 220 / 0.2)'), animationDuration: '56s' }}
        />
      </div>
      <div
        className="nebula-pulse absolute top-[18%] left-[44%] h-[46vmax] w-[46vmax] rounded-full opacity-0"
        style={{ background: light('rgb(166 244 255 / 0.07)') }}
      />
      {(
        [
          ['night', 'rgb(64 70 210 / 0.42)', 'rgb(24 40 130 / 0.5)'],
          ['ai', 'rgb(139 104 250 / 0.26)', 'rgb(49 100 255 / 0.18)'],
        ] as const
      ).map(([name, a, b]) => (
        <div
          key={name}
          className={cn(
            'absolute inset-0 transition-opacity duration-1000',
            mood === name ? 'opacity-100' : 'opacity-0',
          )}
          style={{
            background: `radial-gradient(70vmax 50vmax at 78% -8%, ${a}, transparent 70%), radial-gradient(60vmax 50vmax at 10% 100%, ${b}, transparent 70%)`,
          }}
        />
      ))}
      <canvas ref={canvas} className="absolute inset-0 size-full" />
    </div>
  );
}
