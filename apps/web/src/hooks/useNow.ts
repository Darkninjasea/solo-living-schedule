import { useEffect, useState } from 'react';

/**
 * The current time, updated on each boundary of `intervalMs` (aligned to the wall clock,
 * so a minute display flips exactly when the minute changes). Timers sleep with the phone, so it
 * is also read again the moment the page is back in view.
 */
export function useNow(intervalMs = 1000): Date {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      const delay = intervalMs - (Date.now() % intervalMs) + 5;
      timer = setTimeout(() => {
        setNow(new Date());
        schedule();
      }, delay);
    };
    schedule();
    const onVisible = () => {
      if (document.hidden) return;
      clearTimeout(timer);
      setNow(new Date());
      schedule();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [intervalMs]);

  return now;
}
