import { useEffect, useState, type ReactNode } from 'react';
import { APP_TAGLINE, APP_TIMEZONE, getZonedParts } from '@sls/shared';
import { cn } from '@sls/ui';
import { BrandMark, DayDial } from '../components/BrandMark';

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
  const { hour, minute } = getZonedParts(new Date(), APP_TIMEZONE);
  const now = hour + minute / 60;
  const rise = intro ? 'animate-auth-rise' : undefined;

  return (
    <main className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,34rem)]">
      <section className="relative hidden border-r border-border lg:flex lg:flex-col lg:p-12">
        <BrandMark />
        <div className="flex flex-1 flex-col items-center justify-center gap-10 text-center">
          <DayDial
            hour={now}
            tile={false}
            animate={intro}
            className="pointer-events-none size-[min(26rem,48vh)] overflow-visible"
          />
          <div className={rise} style={{ animationDelay: '200ms' }}>
            <p className="font-display text-[clamp(1.75rem,2.6vw,2.5rem)] leading-tight font-semibold tracking-[-0.03em] text-balance-safe">
              {APP_TAGLINE}
            </p>
            {aside}
          </div>
        </div>
      </section>

      <section className="flex flex-col items-center px-4 py-6 sm:justify-center sm:px-8 lg:px-12">
        <div className="mb-4 flex flex-col items-center gap-2 text-center sm:mb-8 lg:hidden">
          <DayDial
            hour={now}
            tile={false}
            animate={intro}
            className="pointer-events-none size-24 overflow-visible"
          />
          <p
            className={cn('font-display text-base font-semibold tracking-[-0.015em]', rise)}
            style={{ animationDelay: '200ms' }}
          >
            {APP_TAGLINE}
          </p>
        </div>
        <div className={cn('w-full max-w-[26rem]', refused && 'animate-nudge')}>
          <div
            className={cn('glass rounded-panel p-6 sm:p-8', rise, intro && 'auth-fields')}
            style={{ animationDelay: '300ms' }}
          >
            {children}
          </div>
        </div>
      </section>
    </main>
  );
}
