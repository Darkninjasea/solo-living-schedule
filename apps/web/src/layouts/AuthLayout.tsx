import type { ReactNode } from 'react';
import { APP_TAGLINE, APP_TIMEZONE, getZonedParts } from '@sls/shared';
import { BrandMark, DayDial } from '../components/BrandMark';

/** Two-column frame for first-run setup and sign-in. */
export function AuthLayout({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  const { hour, minute } = getZonedParts(new Date(), APP_TIMEZONE);
  return (
    <main className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,32rem)]">
      <section className="relative hidden overflow-hidden lg:flex lg:flex-col lg:justify-between lg:p-12">
        <BrandMark />
        <div className="max-w-xl">
          <p className="font-display text-[clamp(2.75rem,4.6vw,4.5rem)] leading-[0.98] font-semibold tracking-[-0.045em] text-balance-safe">
            {APP_TAGLINE}
          </p>
          {aside}
        </div>
        {/* The day dial, large and quiet, lit up to this hour in Manila */}
        <DayDial
          hour={hour + minute / 60}
          tile={false}
          className="pointer-events-none absolute top-[45%] left-1/2 size-[min(32rem,56vh)] -translate-x-1/2 -translate-y-1/2 opacity-90"
        />
      </section>

      <section className="flex flex-col justify-center px-5 py-10 sm:px-10 lg:py-12 lg:pr-12 lg:pl-0">
        <div className="mb-8 lg:hidden">
          <BrandMark />
          <p className="mt-6 font-display text-3xl leading-tight font-semibold tracking-[-0.03em]">
            {APP_TAGLINE}
          </p>
        </div>
        <div className="glass-strong rounded-shell p-6 sm:p-9">{children}</div>
      </section>
    </main>
  );
}
