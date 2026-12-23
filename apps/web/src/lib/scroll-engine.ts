/**
 * The scroll engine: things below the screen when they appear wait there, then enter as you reach
 * them. One observer for the whole app. It reads positions once, when elements are added, and
 * never listens to scrolling. The styles are in packages/ui/src/styles/theme.css.
 *
 * It only ever marks elements it has just seen below the screen, so if it does not run (reduced
 * motion, an old browser, an error) everything is simply in place.
 */
import { prefersReducedMotion } from './motion';

/** Cards and section titles; `data-reveal` opts in anything else. */
const ENTER = '.glass, .glass-spot, .holo, h2, [data-reveal]';
/** Charts, meters and rings that draw themselves. */
const DRAW = '.animate-grow-x, .animate-grow-y, .animate-ring, .animate-clip-in';
/** How close together two arrivals must be to count as one group, and the most that wait. */
const GROUP = 6;

/** True when something must wait: its top is under the bottom edge of the screen. */
export function isBelow(top: number, height: number, screen: number): boolean {
  return top > screen && (height > 0 || top > 0);
}

export function startScrollEngine(root: HTMLElement): () => void {
  if (prefersReducedMotion() || !('IntersectionObserver' in window)) return () => undefined;

  const drawings = new Map<Element, Element[]>();
  const observer = new IntersectionObserver(
    (entries) => {
      let order = 0;
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const el = entry.target as HTMLElement;
        observer.unobserve(el);
        if (el.dataset.motion === 'wait') {
          el.style.setProperty('--order', String(Math.min(order++, GROUP)));
          el.dataset.motion = 'in';
        }
        for (const part of drawings.get(el) ?? []) part.removeAttribute('data-draw');
        drawings.delete(el);
      }
    },
    { rootMargin: '0px 0px -24px 0px' },
  );

  const look = (added: Element[]) => {
    const screen = window.innerHeight;
    const enter = new Set<HTMLElement>();
    const draw = new Set<Element>();
    for (const el of added) {
      if (!el.isConnected) continue;
      if (el.matches(ENTER)) enter.add(el as HTMLElement);
      if (el.matches(DRAW)) draw.add(el);
      el.querySelectorAll<HTMLElement>(ENTER).forEach((e) => enter.add(e));
      el.querySelectorAll(DRAW).forEach((e) => draw.add(e));
    }
    // Read every position first, then write, so the browser lays the page out once.
    const waiting = [...enter].filter((el) => {
      if (el.dataset.motion || el.parentElement?.closest('[data-motion], .glass, .glass-spot'))
        return false;
      const box = el.getBoundingClientRect();
      return isBelow(box.top, box.height, screen);
    });
    const pending = [...draw].flatMap((el) => {
      // An empty bar has no area to watch, and a ring is a shape inside a drawing: watch the frame.
      const frame = (el instanceof SVGElement ? el.ownerSVGElement : el.parentElement) ?? el;
      const box = frame.getBoundingClientRect();
      return isBelow(box.top, box.height, screen) ? [{ el, frame }] : [];
    });
    for (const el of waiting) {
      el.dataset.motion = 'wait';
      observer.observe(el);
    }
    for (const { el, frame } of pending) {
      el.setAttribute('data-draw', 'wait');
      drawings.set(frame, [...(drawings.get(frame) ?? []), el]);
      observer.observe(frame);
    }
  };

  let queue: Element[] = [];
  let frame = 0;
  const enqueue = (el: Element) => {
    queue.push(el);
    frame ||= requestAnimationFrame(() => {
      frame = 0;
      const batch = queue;
      queue = [];
      look(batch);
    });
  };
  const mutations = new MutationObserver((records) => {
    for (const r of records)
      for (const node of r.addedNodes) if (node instanceof Element) enqueue(node);
    // Pages that were left: let go of their elements.
    for (const el of drawings.keys()) if (!el.isConnected) drawings.delete(el);
  });
  mutations.observe(root, { childList: true, subtree: true });
  enqueue(root);

  return () => {
    cancelAnimationFrame(frame);
    mutations.disconnect();
    observer.disconnect();
    drawings.clear();
    root.querySelectorAll('[data-motion]').forEach((el) => el.removeAttribute('data-motion'));
    root.querySelectorAll('[data-draw]').forEach((el) => el.removeAttribute('data-draw'));
  };
}
