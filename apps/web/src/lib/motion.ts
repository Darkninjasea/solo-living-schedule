/**
 * The motion system's script side. Everything that can be CSS is CSS (packages/ui/src/styles/
 * theme.css: durations, curves, keyframes); this covers what CSS cannot do: numbers that count,
 * and knowing when to hold still. No animation library is used. See docs/MOTION.md.
 */
import { useLayoutEffect, useRef } from 'react';

export const DURATION = { micro: 140, base: 220, panel: 320, slow: 700 } as const;
export const EASE_OUT = 'cubic-bezier(0.22, 1, 0.36, 1)';

/** What the device itself asks for. On Windows this is the "Animation effects" switch. */
export function deviceReducesMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
  );
}

const FULL_MOTION = 'sls-full-motion';

/** The person chose full motion for this app, whatever the device asks for everywhere else. */
export function wantsFullMotion(): boolean {
  try {
    return localStorage.getItem(FULL_MOTION) === '1';
  } catch {
    return false;
  }
}

export function setFullMotion(on: boolean): void {
  try {
    if (on) localStorage.setItem(FULL_MOTION, '1');
    else localStorage.removeItem(FULL_MOTION);
  } catch {
    // Private windows may refuse: the choice then lasts for this visit only.
  }
  document.documentElement.classList.toggle('full-motion', on);
}

export function prefersReducedMotion(): boolean {
  return deviceReducesMotion() && !document.documentElement.classList.contains('full-motion');
}

interface DeviceHints extends Navigator {
  deviceMemory?: number;
  connection?: { saveData?: boolean };
}

/** Two or fewer processor cores, 2 GB of memory or less, or the browser's data saver. */
export function isLowPower(nav: Pick<DeviceHints, 'hardwareConcurrency'> & Partial<DeviceHints>) {
  return (
    (nav.hardwareConcurrency > 0 && nav.hardwareConcurrency <= 2) ||
    (nav.deviceMemory !== undefined && nav.deviceMemory <= 2) ||
    nav.connection?.saveData === true
  );
}

/** Marks the page once at start, so theme.css can drop live blur and repeating motion. */
export function applyMotionProfile(): void {
  document.documentElement.classList.toggle('full-motion', wantsFullMotion());
  document.documentElement.classList.toggle('low-power', isLowPower(navigator as DeviceHints));
}

/** The value each counter last showed, so coming back to a page does not count again. */
const shown = new Map<string, number>();

/**
 * Counts to `value` when it first appears and when it changes, and never on other renders.
 * React always renders the final text; the count only writes over it while it runs, so tests,
 * screen readers and copied text get the real number.
 */
export function useCountUp(id: string, value: number, format: (n: number) => string) {
  const ref = useRef<HTMLSpanElement>(null);
  const formatRef = useRef(format);
  useLayoutEffect(() => {
    formatRef.current = format;
  });
  useLayoutEffect(() => {
    const node = ref.current;
    const from = shown.get(id) ?? 0;
    shown.set(id, value);
    if (!node || from === value || prefersReducedMotion() || document.hidden) return;
    let start = 0;
    let frame = 0;
    const tick = (now: number) => {
      start ||= now;
      const t = Math.min(1, (now - start) / DURATION.slow);
      const eased = 1 - (1 - t) ** 4;
      node.textContent = formatRef.current(
        t === 1 ? value : Math.round(from + (value - from) * eased),
      );
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    const begin = () => {
      frame = requestAnimationFrame(tick);
    };
    // A number further down the page counts when you reach it.
    let seen: IntersectionObserver | undefined;
    if ('IntersectionObserver' in window) {
      seen = new IntersectionObserver((entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        seen?.disconnect();
        begin();
      });
      seen.observe(node);
    } else begin();
    return () => {
      seen?.disconnect();
      cancelAnimationFrame(frame);
      node.textContent = formatRef.current(value);
    };
  }, [id, value]);
  return ref;
}
