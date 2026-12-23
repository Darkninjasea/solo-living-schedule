import { useEffect, useRef, useState } from 'react';
import { cn } from '@sls/ui';
import { prefersReducedMotion } from '../lib/motion';

/**
 * A floating bar for long pages: the section you are in is lit, and choosing one scrolls to it.
 * Sections are found by id. It follows with an observer, not a scroll listener.
 */
export function SectionNav({
  label,
  sections,
}: {
  label: string;
  sections: ReadonlyArray<{ id: string; title: string }>;
}) {
  const [active, setActive] = useState(sections[0]?.id);
  const bar = useRef<HTMLDivElement>(null);
  const ids = sections.map((s) => s.id).join(' ');

  useEffect(() => {
    if (!('IntersectionObserver' in window)) return;
    const seen = new Set<string>();
    const order = ids.split(' ');
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) seen.add(e.target.id);
          else seen.delete(e.target.id);
        }
        const first = order.find((id) => seen.has(id));
        if (first) setActive(first);
      },
      { rootMargin: '-140px 0px -50% 0px' },
    );
    for (const id of order) {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [ids]);

  // Keep the lit one in view inside the bar, without moving the page.
  useEffect(() => {
    const box = bar.current;
    const item = box?.querySelector<HTMLElement>('[aria-current]');
    if (!box || !item || box.scrollWidth <= box.clientWidth) return;
    box.scrollTo({
      left: item.offsetLeft - box.clientWidth / 2 + item.offsetWidth / 2,
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    });
  }, [active]);

  return (
    <nav aria-label={label} className="sticky top-[4.5rem] z-20 -mx-1">
      <div
        ref={bar}
        className="glass-float relative flex w-fit max-w-full gap-1 overflow-x-auto rounded-full p-1 [scrollbar-width:none]"
      >
        {sections.map((s) => (
          <button
            key={s.id}
            type="button"
            aria-current={active === s.id ? 'true' : undefined}
            onClick={() => {
              document.getElementById(s.id)?.scrollIntoView({
                behavior: prefersReducedMotion() ? 'auto' : 'smooth',
                block: 'start',
              });
            }}
            className={cn(
              'h-9 shrink-0 cursor-pointer rounded-full px-4 text-sm whitespace-nowrap transition-[background-color,color,box-shadow] duration-(--duration-base) pointer-coarse:h-11',
              active === s.id
                ? 'bg-primary/16 font-medium text-foreground shadow-[inset_0_0_0_1px_rgb(0_229_255/0.35)]'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {s.title}
          </button>
        ))}
      </div>
    </nav>
  );
}
