import { useEffect, useRef, useState, type ReactNode } from 'react';
import { APP_TAGLINE, APP_TIMEZONE, getZonedParts } from '@sls/shared';
import { cn } from '@sls/ui';
import { BrandMark, DayDial } from '../components/BrandMark';
import { NightSky } from '../components/NightSky';
import { SignInDial } from '../components/SignInDial';
import { useParallax } from '../hooks/useParallax';
import { useNow } from '../hooks/useNow';

/** The opening animation plays once per visit, not again between sign-in, sign-up and reset. */
let introPlayed = false;

/** Two-column frame for first-run setup and sign-in: the day so far, then the form. */
export function AuthLayout({
  children,
  aside,
  refused = false,
}: {
  children: ReactNode;
  aside?: ReactNode;
  /** The last attempt failed: the card moves a little, once. */
  refused?: boolean;
}) {
  const [intro] = useState(!introPlayed);
  useEffect(() => {
    introPlayed = true;
  }, []);
  const root = useRef<HTMLElement>(null);
  useParallax(root);
  const at = useNow(60_000);
  const { hour, minute } = getZonedParts(at, APP_TIMEZONE);
  const now = hour + minute / 60;
  const rise = intro ? 'animate-auth-rise' : undefined;

  return (
    <main
      ref={root}
      className="relative isolate grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(26rem,36rem)]"
    >
      <NightSky />
      <section className="relative hidden min-w-0 lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:p-12">
        <BrandMark />
        <div className="relative grid flex-1 place-items-center py-8 before:absolute before:size-[min(70vh,46rem)] before:translate-x-[calc(var(--tilt-x,0)*16px)] before:translate-y-[calc(var(--tilt-y,0)*16px)] before:rounded-full before:bg-[radial-gradient(circle,rgb(86_160_255/0.16),transparent_66%)] before:transition-transform before:duration-(--duration-slow) before:ease-out-soft">
          <SignInDial
            hour={now}
            time={`${hour % 12 || 12}:${String(minute).padStart(2, '0')}`}
            meridiem={hour < 12 ? 'AM' : 'PM'}
            animate={intro}
            className="w-[min(100%,58vh,38rem)] translate-x-[calc(var(--tilt-x,0)*-10px)] translate-y-[calc(var(--tilt-y,0)*-10px)] transition-transform duration-(--duration-slow) ease-out-soft"
          />
        </div>
        <div className={rise} style={{ animationDelay: '200ms' }}>
          <p className="font-display text-[clamp(2rem,3.2vw,3rem)] leading-[1.1] font-semibold tracking-[-0.035em]">
            {APP_TAGLINE}
          </p>
          {aside}
        </div>
      </section>

      {/* On a computer the form has a full-height panel of its own, not a box in empty space. */}
      <section className="relative flex flex-col items-center px-4 py-6 sm:justify-center sm:px-8 lg:overflow-hidden lg:border-l lg:border-[rgb(148_184_236/0.2)] lg:bg-[rgb(14_25_45/0.72)] lg:px-16 lg:shadow-[inset_1px_0_0_rgb(214_232_255/0.06)] lg:backdrop-blur-xl">
        {/* A fine lit line down the panel's edge, brightest beside the form. */}
        <span
          aria-hidden
          className="absolute inset-y-0 left-0 hidden w-px bg-[linear-gradient(180deg,transparent,rgb(101_217_255/0.7)_45%,transparent)] lg:block"
        />
        <div className="mb-6 flex w-full max-w-[26rem] items-center gap-4 sm:mb-8 lg:hidden">
          <DayDial
            hour={now}
            tile={false}
            fine
            animate={intro}
            className="pointer-events-none size-[4.5rem] shrink-0 overflow-visible"
          />
          <p
            className={cn(
              'font-display text-xl leading-tight font-semibold tracking-[-0.025em]',
              rise,
            )}
            style={{ animationDelay: '200ms' }}
          >
            {APP_TAGLINE}
          </p>
        </div>
        <div className={cn('w-full max-w-[26rem]', refused && 'animate-nudge')}>
          <div
            className={cn(
              'max-lg:glass max-lg:rounded-panel max-lg:p-6 max-lg:sm:p-8',
              rise,
              intro && 'auth-fields',
            )}
            style={{ animationDelay: '300ms' }}
          >
            {children}
          </div>
        </div>
      </section>
    </main>
  );
}
