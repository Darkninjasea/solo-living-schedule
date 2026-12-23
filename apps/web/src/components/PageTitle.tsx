import type { ReactNode } from 'react';
import { useLocation } from 'react-router';
import type { LucideIcon } from 'lucide-react';
import { MODULES } from '@sls/shared';
import { MODULE_ICONS } from './module-icons';

/** A page's title: the module's icon on a lit tile, then the title in the clock's silver finish. */
export function PageTitle({ children, icon }: { children: ReactNode; icon?: LucideIcon }) {
  const { pathname } = useLocation();
  const module = MODULES.find(
    (m) => m.path !== '/' && (pathname === m.path || pathname.startsWith(`${m.path}/`)),
  );
  const Icon = icon ?? (module ? MODULE_ICONS[module.id] : null);
  return (
    <div className="flex items-center gap-4">
      {Icon && (
        <span
          aria-hidden
          className="icon-chip grid size-12 shrink-0 place-items-center rounded-[14px]"
        >
          <Icon className="size-[22px]" strokeWidth={1.75} />
        </span>
      )}
      <h1 className="bg-[linear-gradient(180deg,var(--color-foreground)_40%,#8FB4E6_130%)] bg-clip-text font-display text-[clamp(1.875rem,3vw,2.5rem)] leading-tight font-semibold tracking-[-0.035em] text-transparent">
        {children}
      </h1>
    </div>
  );
}
