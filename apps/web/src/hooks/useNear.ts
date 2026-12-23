import { useEffect, useRef, useState } from 'react';

/**
 * True once an element is within 200px of the screen, or once the browser has been idle for a
 * moment after loading (so scrolling later never waits). It never turns back to false.
 */
export function useNear<T extends HTMLElement>(eager: boolean) {
  const ref = useRef<T>(null);
  const [near, setNear] = useState(eager);
  useEffect(() => {
    if (near) return;
    const show = () => setNear(true);
    const observer =
      'IntersectionObserver' in window
        ? new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && show(), {
            rootMargin: '200px',
          })
        : null;
    if (ref.current) observer?.observe(ref.current);
    const idle = window.requestIdleCallback
      ? window.requestIdleCallback(show, { timeout: 2_500 })
      : window.setTimeout(show, observer ? 1_500 : 0);
    return () => {
      observer?.disconnect();
      if (window.cancelIdleCallback) window.cancelIdleCallback(idle);
      else window.clearTimeout(idle);
    };
  }, [near]);
  return { ref, near };
}
