import type { ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router';
import { LayoutGrid } from 'lucide-react';
import { cn } from '@sls/ui';
import { MODULE_ICONS } from './module-icons';
import { preloadPath } from '../pages/registry';
import { useUiStore } from '../stores/ui';
import { useAccess } from '../hooks/useAccess';
import { PARTNER_NAV } from './partner-nav';

const OWNER_TABS = (['dashboard', 'schedule', 'tasks', 'finance'] as const).map((id) => ({
  id,
  to: { dashboard: '/', schedule: '/schedule', tasks: '/tasks', finance: '/finance' }[id],
  label: { dashboard: 'Dashboard', schedule: 'Schedule', tasks: 'Tasks', finance: 'Finance' }[id],
  end: id === 'dashboard',
  Icon: MODULE_ICONS[id],
}));

const PARTNER_TABS = PARTNER_NAV.slice(0, 4).map((e) => ({
  id: e.id,
  to: e.to,
  label: e.short,
  end: Boolean(e.end),
  Icon: e.Icon,
}));

const tabClass = (active: boolean) =>
  cn(
    'relative flex min-h-12 flex-1 flex-col items-center justify-center gap-0.5 rounded-control text-xs tracking-[-0.015em] font-medium transition-colors duration-150',
    active ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
  );

function TabIcon({ active, children }: { active: boolean; children: ReactNode }) {
  return (
    <span
      className={cn(
        'grid h-7 w-12 place-items-center rounded-full transition-[background-color,transform] duration-(--duration-base) ease-spring [&_svg]:size-[18px]',
        active && 'scale-105 bg-primary/15 text-primary',
      )}
    >
      {children}
    </span>
  );
}

/**
 * The phone's main navigation: four places used most, and More for everything else (the full
 * menu). A floating bar above the home indicator; hidden on large screens, where the sidebar is.
 */
export function BottomNav() {
  const { pathname } = useLocation();
  const setNavOpen = useUiStore((s) => s.setNavOpen);
  const navOpen = useUiStore((s) => s.navOpen);
  const { isPartner } = useAccess();
  const TABS = isPartner ? PARTNER_TABS : OWNER_TABS;
  const onTab = TABS.some((t) => (t.end ? pathname === t.to : pathname.startsWith(t.to)));
  return (
    <nav
      aria-label="Quick navigation"
      className="dock fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-30 flex gap-1 rounded-panel p-1.5 lg:hidden"
    >
      {TABS.map((t) => {
        const { Icon } = t;
        return (
          <NavLink
            key={t.id}
            to={t.to}
            end={t.end}
            onTouchStart={() => preloadPath(t.to)}
            className={({ isActive }) => tabClass(isActive)}
          >
            {({ isActive }) => (
              <>
                <TabIcon active={isActive}>
                  <Icon aria-hidden />
                </TabIcon>
                {t.label}
              </>
            )}
          </NavLink>
        );
      })}
      <button
        type="button"
        className={cn(tabClass(!onTab || navOpen), 'cursor-pointer')}
        aria-haspopup="dialog"
        aria-expanded={navOpen}
        onClick={() => setNavOpen(true)}
      >
        <TabIcon active={!onTab || navOpen}>
          <LayoutGrid aria-hidden />
        </TabIcon>
        More
      </button>
    </nav>
  );
}
