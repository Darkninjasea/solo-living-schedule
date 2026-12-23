import { useEffect } from 'react';

/** Degrees a `tilt` card leans at its edges. More would make its text hard to follow. */
const LEAN = 2.2;
const VARS = ['--spot-x', '--spot-y', '--lean-x', '--lean-y'];

/**
 * Moves the light on `.glass-spot` panels to follow the pointer, and leans those that also have
 * `tilt` towards it. One listener for the whole app, once per frame, and only where there is a
 * mouse or trackpad.
 */
export function useSpotlight() {
  useEffect(() => {
    if (!window.matchMedia?.('(hover: hover) and (pointer: fine)').matches) return;
    let frame = 0;
    let lit: HTMLElement | null = null;
    const clear = () => {
      for (const v of VARS) lit?.style.removeProperty(v);
      lit = null;
    };
    const onMove = (e: PointerEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const target = e.target instanceof Element ? e.target : null;
        const panel = target?.closest<HTMLElement>('.glass-spot') ?? null;
        if (panel !== lit) clear();
        if (!panel) return;
        const box = panel.getBoundingClientRect();
        const x = e.clientX - box.left;
        const y = e.clientY - box.top;
        panel.style.setProperty('--spot-x', `${x}px`);
        panel.style.setProperty('--spot-y', `${y}px`);
        if (panel.classList.contains('tilt')) {
          panel.style.setProperty('--lean-x', `${((0.5 - y / box.height) * LEAN).toFixed(2)}deg`);
          panel.style.setProperty('--lean-y', `${((x / box.width - 0.5) * LEAN).toFixed(2)}deg`);
        }
        lit = panel;
      });
    };
    document.addEventListener('pointermove', onMove, { passive: true });
    document.addEventListener('pointerleave', clear);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerleave', clear);
      clear();
    };
  }, []);
}
