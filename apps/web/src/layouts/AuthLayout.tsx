import { useEffect, useState, type ReactNode } from 'react';
import { APP_TAGLINE, APP_TIMEZONE, getZonedParts } from '@sls/shared';
import { cn } from '@sls/ui';
import { BrandMark, DayDial } from '../components/BrandMark';
import { SignInDial } from '../components/SignInDial';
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
  const at = useNow(60_000);
  const { hour, minute } = getZonedParts(at, APP_TIMEZONE);
  const now = hour + minute / 60;
  const rise = intro ? 'animate-auth-rise' : undefined;

  return (
    <main className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(26rem,36rem)]">
      <section className="hidden min-w-0 lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:p-12">
        <BrandMark />
        <div className="grid flex-1 place-items-center py-8">
          <SignInDial
            hour={now}
            time={`${hour % 12 || 12}:${String(minute).padStart(2, '0')}`}
            meridiem={hour < 12 ? 'AM' : 'PM'}
            animate={intro}
            className="w-[min(100%,58vh,38rem)]"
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
      <section className="flex flex-col items-center px-4 py-6 sm:justify-center sm:px-8 lg:border-l lg:border-border lg:bg-card lg:px-16">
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
