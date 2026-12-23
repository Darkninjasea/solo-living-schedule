import { useEffect, useRef, useState } from 'react';

const BATCH = 30;

/** Long lists are drawn 30 at a time: more on scroll, or with the "Load more" button. */
export function useBatches<T>(items: readonly T[], size = BATCH) {
  const [limit, setLimit] = useState(size);
  const sentinel = useRef<HTMLDivElement>(null);
  const more = items.length > limit;
  useEffect(() => {
    const node = sentinel.current;
    if (!more || !node || !('IntersectionObserver' in window)) return;
    const observer = new IntersectionObserver(
      (entries) => entries.some((e) => e.isIntersecting) && setLimit((l) => l + size),
      { rootMargin: '200px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [more, limit, size]);
  return {
    shown: more ? items.slice(0, limit) : items,
    remaining: Math.max(0, items.length - limit),
    sentinel,
    loadMore: () => setLimit((l) => l + size),
  };
}
