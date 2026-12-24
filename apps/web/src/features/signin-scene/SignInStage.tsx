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
  ref?: Ref<SignInStageHandle>;
}) {
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const clock = useRef<HTMLDivElement>(null);
  const scene = useRef<SignInScene | null>(null);
  const waitingSince = useRef(0);
  const [ready, setReady] = useState(false);

  const latest = useRef({ phase, minutes, intro, onFail, onEnter });
  useLayoutEffect(() => {
    latest.current = { phase, minutes, intro, onFail, onEnter };
  });

  useImperativeHandle(
    ref,
    () => ({
      touch: () => scene.current?.touch(),
      enter: async () => {
        const s = scene.current;
        if (!s || prefersReducedMotion() || document.hidden) return false;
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
      .then(([m]) => {
        if (left || !node || !host.current) return;
        const s = m.createSignInScene({
          canvas: node,
          host: host.current,
          clock: clock.current,
          still: prefersReducedMotion(),
          touchScreen: window.matchMedia('(pointer: coarse)').matches,
          intro: latest.current.intro && !prefersReducedMotion(),
          minutes: latest.current.minutes,
          onTooSlow: () => {
            if (!left) latest.current.onFail();
          },
        });
        scene.current = s;
        node.addEventListener('webglcontextlost', lost);
        document.addEventListener('visibilitychange', run);
        if (latest.current.phase === 'waiting') s.wait();
        run();
        setReady(true);
      })
      .catch(() => {
        if (!left) latest.current.onFail();
      });
    return () => {
      left = true;
      node?.removeEventListener('webglcontextlost', lost);
      document.removeEventListener('visibilitychange', run);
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
      className="pointer-events-none fixed inset-x-0 top-0 h-lvh overflow-hidden bg-background"
    >
      <canvas
        ref={canvas}
        className={cn(
          'block size-full transition-opacity duration-700 ease-out-soft',
          !ready && 'opacity-0',
        )}
      />
      {/* Shade under the name, so it stays readable against a midday sky. */}
      <span className="absolute top-0 left-0 h-36 w-72 bg-[radial-gradient(ellipse_at_0%_0%,rgb(4_10_24/0.8),transparent_70%)] lg:h-52 lg:w-96" />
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
