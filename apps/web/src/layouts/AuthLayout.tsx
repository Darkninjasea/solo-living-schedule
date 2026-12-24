import { useEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import { APP_TAGLINE, APP_TIMEZONE, getZonedParts } from '@sls/shared';
import { cn } from '@sls/ui';
import { BrandMark, DayDial } from '../components/BrandMark';
import { NightSky } from '../components/NightSky';
import { SignInDial } from '../components/SignInDial';
import { can3D } from '../features/signin-scene/can-3d';
import {
  DialStage,
  SignInStage,
  type SignInPhase,
  type SignInStageHandle,
} from '../features/signin-scene/SignInStage';
import {
  deviceReducesMotion,
  isLowPower,
  prefersReducedMotion,
  setFullMotion,
} from '../lib/motion';
import { useParallax } from '../hooks/useParallax';
import { useUiStore } from '../stores/ui';
import { useNow } from '../hooks/useNow';

/** The opening animation plays once per visit, not again between sign-in, sign-up and reset. */
let introPlayed = false;

/** Two-column frame for first-run setup and sign-in: the day so far, then the form. */
export function AuthLayout({
  children,
  aside,
  scene = 'wide',
  phase = 'idle',
  stage,
}: {
  children: ReactNode;
  aside?: ReactNode;
  /**
   * The realistic 3D scene, where the device can draw it well; the drawn dial otherwise.
   * 'wide' keeps it to computers: on a phone a long form needs the room more.
   */
  scene?: 'always' | 'wide';
  /** Where signing in stands. A refusal moves the card a little, once. */
  phase?: SignInPhase;
  stage?: Ref<SignInStageHandle>;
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
  const [real, setReal] = useState(
    () =>
      (scene === 'always' || window.matchMedia('(min-width: 1024px)').matches) &&
      !isLowPower(navigator) &&
      can3D(),
  );
  // The scene covers the living background; drawing under it would only cost battery.
  const setCovered = useUiStore((s) => s.setCovered);
  useEffect(() => {
    setCovered(real);
    return () => setCovered(false);
  }, [real, setCovered]);
  const [ready, setReady] = useState(false);
  // The drawn dial holds the place while the scene is prepared, which can take a while on a PC.
  const drawn = !real || !ready;
  const [calm, setCalm] = useState(prefersReducedMotion);
  const [leaving, setLeaving] = useState(false);
  const clear = cn('transition-opacity duration-500 ease-out', leaving && 'opacity-0');
  const time = `${hour % 12 || 12}:${String(minute).padStart(2, '0')}`;
  const meridiem = hour < 12 ? 'AM' : 'PM';
  const waiting = phase === 'waiting';
  const rise = intro ? 'animate-auth-rise' : undefined;

  return (
    <main
      ref={root}
      className="relative isolate grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(26rem,36rem)]"
    >
      {drawn && <NightSky />}
      {real ? (
        <SignInStage
          // The scene is built for one kind of motion, so changing it starts a new one.
          key={calm ? 'calm' : 'full'}
          ref={stage}
          phase={phase}
          minutes={hour * 60 + minute}
          time={time}
          meridiem={meridiem}
          intro={intro}
          onFail={() => setReal(false)}
          onEnter={() => setLeaving(true)}
          onReady={() => window.setTimeout(() => setReady(true), 400)}
        />
      ) : (
        <DialStage ref={stage} phase={phase} />
      )}
      <section
        className={cn(
          clear,
          'relative hidden min-w-0 lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:p-12',
        )}
      >
        <BrandMark
          className={cn(
            'relative',
            real && '[&_span]:text-foreground [text-shadow:0_1px_12px_rgb(4_10_24/0.9)]',
          )}
        />
        {!drawn ? (
          <div className="flex-1" />
        ) : (
          <div className="relative grid flex-1 place-items-center py-8 before:absolute before:size-[min(70vh,46rem)] before:translate-x-[calc(var(--tilt-x,0)*16px)] before:translate-y-[calc(var(--tilt-y,0)*16px)] before:rounded-full before:bg-[radial-gradient(circle,rgb(86_160_255/0.16),transparent_66%)] before:transition-transform before:duration-(--duration-slow) before:ease-out-soft">
            <SignInDial
              hour={now}
              time={time}
              meridiem={meridiem}
              waiting={waiting}
              refused={phase === 'refused'}
              animate={intro}
              className="w-[min(100%,58vh,38rem)] translate-x-[calc(var(--tilt-x,0)*-10px)] translate-y-[calc(var(--tilt-y,0)*-10px)] transition-transform duration-(--duration-slow) ease-out-soft"
            />
          </div>
        )}
        {!drawn && (
          // A soft shade over the near water, so the words stay readable at any hour.
          <span
            aria-hidden
            className="absolute inset-x-0 bottom-0 h-64 bg-[linear-gradient(0deg,rgb(4_10_24/0.78),transparent)]"
          />
        )}
        <div className={cn('relative', rise)} style={{ animationDelay: '200ms' }}>
          <p className="font-display text-[clamp(2rem,3.2vw,3rem)] leading-[1.1] font-semibold tracking-[-0.035em]">
            {APP_TAGLINE}
          </p>
          {aside}
        </div>
      </section>

      {/* On a computer the form has a full-height panel of its own, not a box in empty space. */}
      <section
        className={cn(
          clear,
          !real && 'sm:justify-center',
          'relative flex flex-col items-center px-4 py-6 sm:px-8 lg:justify-center lg:overflow-hidden lg:border-l lg:border-[rgb(150_200_255/0.2)] lg:bg-[rgb(8_20_38/0.72)] lg:px-16 lg:shadow-[inset_1px_0_0_rgb(214_232_255/0.06)] lg:backdrop-blur-xl',
        )}
      >
        {/* A fine lit line down the panel's edge, brightest beside the form. */}
        <span
          aria-hidden
          className="absolute inset-y-0 left-0 hidden w-px bg-[linear-gradient(180deg,transparent,rgb(0_229_255/0.7)_45%,transparent)] lg:block"
        />
        {real ? (
          // The scene's ring shows through here on a phone; its size is set in scene.ts.
          <div className="mb-5 flex h-[calc(max(6.5rem,min(64vw,24rem,80lvh_-_24rem))+5.25rem)] w-full max-w-[26rem] shrink-0 flex-col lg:hidden">
            <BrandMark className="relative [&_span]:text-foreground [text-shadow:0_1px_12px_rgb(4_10_24/0.9)]" />
          </div>
        ) : (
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
        )}
        <div className={cn('w-full max-w-[26rem]', phase === 'refused' && 'animate-nudge')}>
          <div
            className={cn(
              'max-lg:glass max-lg:rounded-panel max-lg:p-6 max-lg:sm:p-8',
              real && 'max-lg:bg-[rgb(6_14_28/0.8)] max-lg:backdrop-blur-xl',
              rise,
              intro && 'auth-fields',
            )}
            style={{ animationDelay: '300ms' }}
          >
            {children}
          </div>
          {deviceReducesMotion() && (
            <button
              type="button"
              className="mx-auto mt-4 flex min-h-11 items-center rounded-md px-4 text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
              onClick={() => {
                setFullMotion(calm);
                setReady(false);
                setCalm(!calm);
              }}
            >
              {calm ? 'Play the full animation' : 'Use calmer animation'}
            </button>
          )}
        </div>
      </section>
    </main>
  );
}
