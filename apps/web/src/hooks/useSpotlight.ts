import { useEffect } from 'react';

/**
 * Moves the light on `.glass-spot` panels to follow the pointer. One listener for the whole app,
 * once per frame, and only where there is a mouse or trackpad.
 */
export function useSpotlight() {
  useEffect(() => {
    if (!window.matchMedia?.('(hover: hover) and (pointer: fine)').matches) return;
    let frame = 0;
    let lit: HTMLElement | null = null;
    const clear = () => {
      lit?.style.removeProperty('--spot-x');
      lit?.style.removeProperty('--spot-y');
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
        panel.style.setProperty('--spot-x', `${e.clientX - box.left}px`);
        panel.style.setProperty('--spot-y', `${e.clientY - box.top}px`);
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
