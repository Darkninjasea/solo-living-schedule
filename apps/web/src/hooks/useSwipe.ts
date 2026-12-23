import { useRef, type TouchEvent } from 'react';

/** Sideways swipes on touch screens; anything that scrolls sideways itself is left alone. */
export function useSwipe(onSwipe: (direction: 1 | -1) => void) {
  const start = useRef<{ x: number; y: number } | null>(null);
  return {
    onTouchStart: (e: TouchEvent<HTMLElement>) => {
      const t = e.touches[0];
      let el = e.target instanceof Element ? e.target : null;
      while (el && el !== e.currentTarget) {
        if (
          el.scrollWidth > el.clientWidth + 4 &&
          /auto|scroll/.test(getComputedStyle(el).overflowX)
        )
          break;
        el = el.parentElement;
      }
      const free = el === e.currentTarget || el === null;
      start.current = t && e.touches.length === 1 && free ? { x: t.clientX, y: t.clientY } : null;
    },
    onTouchEnd: (e: TouchEvent<HTMLElement>) => {
      const from = start.current;
      const t = e.changedTouches[0];
      start.current = null;
      if (!from || !t) return;
      const dx = t.clientX - from.x;
      if (Math.abs(dx) < 70 || Math.abs(t.clientY - from.y) > 45) return;
      onSwipe(dx < 0 ? 1 : -1);
    },
  };
}
