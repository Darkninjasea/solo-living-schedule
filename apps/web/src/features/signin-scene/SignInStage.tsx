import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react';
import { cn } from '@sls/ui';
import { prefersReducedMotion } from '../../lib/motion';
import type { SignInScene } from './scene';

export type SignInPhase = 'idle' | 'waiting' | 'refused';
export interface SignInStageHandle {
  /** The person typed: a ripple crosses the water. */
  touch: () => void;
  /** Flies through the ring. Resolves at once when the scene is not drawing. */
  enter: () => Promise<boolean>;
}

/** A quick server would end the wait before it could be seen. Only a success is held this long. */
export const SHOWN_FOR = 1100;
const DIAL_SHOWN_FOR = 700;

/**
 * The realistic sign-in scene, behind the form. Decoration: the form never waits for it to load,
 * and `onFail` brings back the drawn dial if it cannot start.
 */
export function SignInStage({
  phase,
  minutes,
  time,
  meridiem,
  intro,
  onFail,
  onEnter,
  onReady,
  ref,
}: {
  phase: SignInPhase;
  /** Minutes since midnight in Manila. */
  minutes: number;
  time: string;
  meridiem: string;
  intro: boolean;
  onFail: () => void;
  /** The flight has begun: everything in front of the scene should clear the view. */
  onEnter: () => void;
  /** The first moving frame is about to show. */
  onReady: () => void;
  ref?: Ref<SignInStageHandle>;
}) {
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const clock = useRef<HTMLDivElement>(null);
  const scene = useRef<SignInScene | null>(null);
  const waitingSince = useRef(0);
  const [ready, setReady] = useState(false);

  const latest = useRef({ phase, minutes, intro, onFail, onEnter, onReady });
  useLayoutEffect(() => {
    latest.current = { phase, minutes, intro, onFail, onEnter, onReady };
  });

  useImperativeHandle(
    ref,
    () => ({
      touch: () => scene.current?.touch(),
      enter: async () => {
        const s = scene.current;
        if (!s || document.hidden) return false;
        const left = SHOWN_FOR - (performance.now() - waitingSince.current);
        if (left > 0) await new Promise((done) => setTimeout(done, left));
        latest.current.onEnter();
        await s.enter();
        return true;
      },
    }),
    [],
  );

  useEffect(() => {
    let left = false;
    let abandon: (() => void) | undefined;
    const node = canvas.current;
    const run = () => scene.current?.setRunning(!document.hidden);
    // The graphics chip was taken away (a phone short of memory): the drawn dial takes over.
    const lost = (e: Event) => {
      e.preventDefault();
      if (!left) latest.current.onFail();
    };
    // The numerals on the bezel are drawn in the app's own type, so that has to be here first.
    const type = document.fonts.load('600 40px "Sora Variable", Sora').catch(() => undefined);
    void Promise.all([import('./scene'), type])
      .then(async ([m]) => {
        if (left || !node || !host.current) return;
        const s = m.createSignInScene({
          canvas: node,
          host: host.current,
          clock: clock.current,
          calm: prefersReducedMotion(),
          touchScreen: window.matchMedia('(pointer: coarse)').matches,
          intro: latest.current.intro && !prefersReducedMotion(),
          minutes: latest.current.minutes,
          onTooSlow: () => {
            if (!left) latest.current.onFail();
          },
        });
        node.addEventListener('webglcontextlost', lost);
        // Left while it was being prepared: nobody else will clear it away.
        abandon = () => s.dispose();
        await s.prepared;
        if (left) return;
        abandon = undefined;
        scene.current = s;
        document.addEventListener('visibilitychange', run);
        if (latest.current.phase === 'waiting') s.wait();
        run();
        setReady(true);
        latest.current.onReady();
      })
      .catch(() => {
        if (!left) latest.current.onFail();
      });
    return () => {
      left = true;
      node?.removeEventListener('webglcontextlost', lost);
      document.removeEventListener('visibilitychange', run);
      abandon?.();
      scene.current?.dispose();
      scene.current = null;
    };
  }, []);

  useEffect(() => {
    if (ready) scene.current?.setTime(minutes);
  }, [minutes, ready]);
  useEffect(() => {
    if (phase === 'waiting') {
      waitingSince.current = performance.now();
      scene.current?.wait();
    } else scene.current?.refuse();
  }, [phase]);

  return (
    <div
      ref={host}
      aria-hidden
      data-testid="signin-scene"
      data-ready={ready}
      data-phase={phase}
      className="pointer-events-none fixed inset-x-0 top-0 h-lvh overflow-hidden"
    >
      <canvas
        ref={canvas}
        className={cn(
          'block size-full transition-opacity duration-700 ease-out-soft',
          !ready && 'opacity-0',
        )}
      />
      {/* Shade under the name, so it stays readable against a midday sky. */}
      <span
        className={cn(
          !ready && 'hidden',
          'absolute top-0 left-0 h-36 w-72 bg-[radial-gradient(ellipse_at_0%_0%,rgb(4_10_24/0.8),transparent_70%)] lg:h-52 lg:w-96',
        )}
      />
      <div
        ref={clock}
        className={cn(
          'absolute flex size-[calc(var(--ring,120px)*1.19)] -translate-1/2 flex-col items-center justify-center rounded-full bg-[radial-gradient(circle,rgb(4_12_28/0.62),rgb(4_12_28/0.4))] text-foreground [text-shadow:0_1px_18px_rgb(4_10_24/0.55)]',
          !ready && 'opacity-0',
        )}
      >
        <p className="font-display text-[calc(var(--ring,120px)*0.4)] leading-none font-light tracking-[-0.055em] tabular">
          {time}
        </p>
        <p className="mt-[calc(var(--ring,120px)*0.08)] text-[max(0.8125rem,calc(var(--ring,120px)*0.075))]">
          {meridiem} in Manila
        </p>
      </div>
    </div>
  );
}

/**
 * The same handle for a device that gets the drawn dial: a very fast answer is still held long
 * enough for the light to be seen running round it.
 */
export function DialStage({ phase, ref }: { phase: SignInPhase; ref?: Ref<SignInStageHandle> }) {
  const since = useRef(0);
  useEffect(() => {
    if (phase === 'waiting') since.current = performance.now();
  }, [phase]);
  useImperativeHandle(
    ref,
    () => ({
      touch: () => undefined,
      enter: async () => {
        const left = DIAL_SHOWN_FOR - (performance.now() - since.current);
        if (left > 0) await new Promise((done) => setTimeout(done, left));
        return false;
      },
    }),
    [],
  );
  return null;
}
