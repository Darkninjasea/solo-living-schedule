import { useEffect, type RefObject } from 'react';
import { prefersReducedMotion } from '../lib/motion';

/** Sets --tilt-x and --tilt-y (-1 to 1) on an element from the pointer. Mouse and trackpad only. */
export function useParallax(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (prefersReducedMotion()) return;
    if (!window.matchMedia?.('(hover: hover) and (pointer: fine)').matches) return;
    let frame = 0;
    const onMove = (e: PointerEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        ref.current?.style.setProperty('--tilt-x', String((e.clientX / innerWidth) * 2 - 1));
        ref.current?.style.setProperty('--tilt-y', String((e.clientY / innerHeight) * 2 - 1));
      });
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', onMove);
    };
  }, [ref]);
}
