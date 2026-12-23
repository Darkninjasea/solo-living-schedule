import { useLayoutEffect, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router';
import { LogOut } from 'lucide-react';
import { MODULE_GROUP_LABELS, MODULES, type ModuleGroup } from '@sls/shared';
import { Button, cn } from '@sls/ui';
import { useMe } from '../hooks/useAuth';
import { useSignOut } from '../hooks/useSignOut';
import { IS_CLAUDE, IS_DEVICE } from '../services/platform';
import { BrandMark } from './BrandMark';
import { Avatar } from '../features/account/Avatar';
import { SpaceSwitcher } from '../features/account/SpaceSwitcher';
import { MODULE_ICONS } from './module-icons';
import { useUnreadCount } from '../features/notifications/useNotifications';
import { useAccess } from '../hooks/useAccess';
import { preloadPath } from '../pages/registry';
import {
  OWNER_SHARED_NAV,
  PARTNER_FINANCE_NAV,
  PARTNER_MODULE_NAV,
  PARTNER_NAV,
  SHARED_EXPENSES_NAV,
  TOGETHER_NAV,
  type NavEntry,
} from './partner-nav';

function UnreadBadge({ collapsed }: { collapsed: boolean }) {
  const unread = useUnreadCount();
  const count = unread.data ?? 0;
  if (count === 0) return null;
  return (
    <span
      data-testid="unread-badge"
      className={cn(
        'rounded-full bg-primary text-center font-semibold text-primary-foreground tabular',
        collapsed
          ? 'absolute top-1 right-2 size-2.5 text-[0px]'
          : 'ml-auto min-w-5 px-1.5 text-xs leading-5',
      )}
    >
      <span aria-hidden>{count > 99 ? '99+' : count}</span>
      <span className="sr-only">{count} unread</span>
    </span>
  );
}

const GROUP_ORDER: ModuleGroup[] = [
  'overview',
  'daily',
  'money',
  'wellbeing',
  'kitchen',
  'home',
  'insights',
  'system',
];

function NavItem({
  entry,
  collapsed,
  onNavigate,
}: {
  entry: NavEntry;
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  const { Icon, to, label } = entry;
  const preload = () => preloadPath(to);
  return (
    <li>
      <NavLink
        to={to}
        end={entry.end}
        onClick={onNavigate}
        onPointerEnter={preload}
        onFocus={preload}
        onTouchStart={preload}
        title={collapsed ? label : undefined}
        className={({ isActive }) =>
          cn(
            'group relative flex h-9 items-center gap-3 rounded-control px-3 text-sm transition-colors duration-(--duration-micro) pointer-coarse:h-11',
            collapsed && 'justify-center px-0',
            isActive
              ? 'font-medium text-foreground'
              : 'text-muted-foreground hover:bg-surface/50 hover:text-foreground',
          )
        }
      >
        {({ isActive }) => (
          <>
            <Icon
              aria-hidden
              className={cn(
                'size-[1.125rem] shrink-0 transition-[color,transform] duration-(--duration-base) ease-spring group-hover:scale-110',
                isActive && 'text-primary',
              )}
            />
            <span className={collapsed ? 'sr-only' : 'truncate'}>{label}</span>
            {entry.id === 'notifications' && <UnreadBadge collapsed={collapsed} />}
          </>
        )}
      </NavLink>
    </li>
  );
}

interface Group {
  title: string;
  entries: NavEntry[];
}

function useGroups(): Group[] {
  const { isPartner, ownerName, access, can } = useAccess();
  const me = useMe();
  if (isPartner) {
    return [
      { title: `Helping ${ownerName}`, entries: PARTNER_NAV.slice(0, 5) },
      {
        title: 'Shared with you',
        entries: [
          SHARED_EXPENSES_NAV,
          ...(can('finance.manage') ? [PARTNER_FINANCE_NAV] : []),
          ...PARTNER_MODULE_NAV.filter((e) => can(e.permission)),
        ],
      },
      { title: 'You', entries: PARTNER_NAV.slice(5) },
    ];
  }
  const connected = Boolean(access.partner || me.data?.partnerOf);
  return GROUP_ORDER.map((group) => ({
    title: MODULE_GROUP_LABELS[group],
    entries: [
      ...MODULES.filter((m) => m.group === group && !(IS_CLAUDE && m.serverOnly)).map((m) => ({
        id: m.id,
        to: m.path,
        label: m.label,
        short: m.label,
        Icon: MODULE_ICONS[m.id],
        end: m.path === '/',
      })),
      ...(group === 'overview' && connected ? [TOGETHER_NAV] : []),
      ...(group === 'daily' && access.partner ? [OWNER_SHARED_NAV] : []),
      ...(group === 'money' && connected ? [SHARED_EXPENSES_NAV] : []),
    ],
  }));
}

/** The lit marker behind the current page: one element that slides, not one per link. */
function useMarker(collapsed: boolean, layoutKey: string) {
  const nav = useRef<HTMLDivElement>(null);
  const { pathname } = useLocation();
  const [box, setBox] = useState<{ top: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const link = nav.current?.querySelector<HTMLElement>('a[aria-current="page"]');
    const next = link ? { top: link.offsetTop, height: link.offsetHeight } : null;
    link?.scrollIntoView({ block: 'nearest' });
    setBox((b) => (b?.top === next?.top && b?.height === next?.height ? b : next));
  }, [pathname, collapsed, layoutKey]);
  return { nav, box };
}

export function SidebarContent({
  onNavigate,
  collapsed = false,
}: {
  onNavigate?: () => void;
  collapsed?: boolean;
}) {
  const { isPartner, access } = useAccess();
  const me = useMe();
  const { signOut, pending } = useSignOut();
  const groups = useGroups();
  const { nav, box } = useMarker(
    collapsed,
    groups.map((g) => g.entries.map((e) => e.id).join()).join(),
  );

  return (
    <div className="flex h-full flex-col">
      <div className={cn('flex h-16 shrink-0 items-center', collapsed ? 'justify-center' : 'px-5')}>
        <BrandMark compact={collapsed} />
      </div>
      {!collapsed && <SpaceSwitcher className="mx-4 mb-2" />}

      <nav
        aria-label="Modules"
        className="flex-1 overflow-x-hidden overflow-y-auto px-3 pt-2 pb-4 [scrollbar-width:thin]"
      >
        {/* offsetTop is measured from here */}
        <div ref={nav} className="relative">
          {box && (
            <span
              aria-hidden
              className="absolute inset-x-0 top-0 rounded-control bg-[linear-gradient(90deg,rgb(101_217_255/0.17),rgb(126_162_255/0.05))] shadow-[inset_0_0_0_1px_rgb(101_217_255/0.2)] transition-transform duration-(--duration-panel) ease-out-soft before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-full before:bg-primary"
              style={{ height: box.height, transform: `translateY(${box.top}px)` }}
            />
          )}
          {groups.map((group) => (
            <div key={group.title} className={collapsed ? 'mt-2 first:mt-0' : 'mt-4 first:mt-0'}>
              {collapsed ? (
                <hr className="mx-3 mb-2 border-border first:hidden" />
              ) : (
                <p className="px-3 pb-1.5 text-xs font-medium text-muted-foreground">
                  {group.title}
                </p>
              )}
              <ul className="flex flex-col gap-0.5">
                {group.entries.map((entry) => (
                  <NavItem
                    key={entry.id}
                    entry={entry}
                    collapsed={collapsed}
                    onNavigate={onNavigate}
                  />
                ))}
              </ul>
            </div>
          ))}
        </div>
      </nav>

      <div className={cn('border-t border-border py-3', collapsed ? 'px-2' : 'px-4')}>
        <div className={cn('flex items-center gap-3', collapsed && 'flex-col gap-2')}>
          <Avatar name={me.data?.user.displayName ?? ''} url={me.data?.user.avatarUrl} />
          {!collapsed && (
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{me.data?.user.displayName}</p>
              <p className="truncate text-xs text-muted-foreground">
                {IS_DEVICE
                  ? 'Saved on this device'
                  : IS_CLAUDE
                    ? 'Saved in your Claude account'
                    : isPartner
                      ? `Helping ${access.ownerName}`
                      : me.data?.user.username
                        ? `@${me.data.user.username}`
                        : me.data?.user.email}
              </p>
            </div>
          )}
          {!IS_CLAUDE && (
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={signOut}
              disabled={pending}
              aria-label="Sign out"
              title="Sign out"
            >
              <LogOut aria-hidden />
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
