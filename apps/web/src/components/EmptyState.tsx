import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

/** A page or section with nothing in it yet: what belongs here, and the way to start. */
export function EmptyState({
  Icon,
  title,
  children,
  action,
}: {
  Icon: LucideIcon;
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state flex flex-col items-center gap-2 rounded-panel px-6 py-12 text-center">
      <span aria-hidden className="icon-chip mb-2 grid size-14 place-items-center rounded-shell">
        <Icon className="size-6" strokeWidth={1.75} />
      </span>
      <p className="font-display text-lg font-semibold tracking-[-0.02em]">{title}</p>
      <p className="max-w-[52ch] text-sm leading-relaxed text-muted-foreground">{children}</p>
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}
