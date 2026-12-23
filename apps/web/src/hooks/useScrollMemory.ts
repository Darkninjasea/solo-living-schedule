import { useEffect, useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router';

/** Where each visited page was, by its place in the browser's history. */
const places = new Map<string, number>();

/**
 * A page you open starts at its top; going back returns to where you were. The browser cannot do
 * this for pages that load their contents after they open, so the wanted place is tried again
 * until the page is tall enough, and dropped as soon as you scroll yourself.
 */
export function useScrollMemory() {
  const { key, pathname, hash } = useLocation();
  const type = useNavigationType();
  const last = useRef(pathname);

  useEffect(() => {
    if (!('scrollRestoration' in history)) return;
    history.scrollRestoration = 'manual';
    return () => {
      history.scrollRestoration = 'auto';
    };
  }, []);

  useEffect(() => {
    let timer = 0;
    const save = () => {
      timer ||= window.setTimeout(() => {
        timer = 0;
        places.set(key, window.scrollY);
      }, 120);
    };
    window.addEventListener('scroll', save, { passive: true });
    return () => {
      clearTimeout(timer);
      window.removeEventListener('scroll', save);
    };
  }, [key]);

  useLayoutEffect(() => {
    const changed = last.current !== pathname;
    last.current = pathname;
    if (!changed || hash) return;
    const target = type === 'POP' ? (places.get(key) ?? 0) : 0;
    window.scrollTo(0, target);
    if (target === 0) return;
    const until = performance.now() + 1500;
    let frame = 0;
    const stop = () => cancelAnimationFrame(frame);
    const retry = () => {
      if (Math.abs(window.scrollY - target) < 2 || performance.now() > until) return;
      window.scrollTo(0, target);
      frame = requestAnimationFrame(retry);
    };
    frame = requestAnimationFrame(retry);
    window.addEventListener('wheel', stop, { passive: true, once: true });
    window.addEventListener('touchstart', stop, { passive: true, once: true });
    return () => {
      stop();
      window.removeEventListener('wheel', stop);
      window.removeEventListener('touchstart', stop);
    };
  }, [key, pathname, hash, type]);
}
