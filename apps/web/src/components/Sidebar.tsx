import { NavLink, useNavigate } from 'react-router';
import { LogOut } from 'lucide-react';
import {
  MODULE_GROUP_LABELS,
  MODULES,
  PHASES,
  type AppModule,
  type ModuleGroup,
} from '@sls/shared';
import { Button, cn, toast } from '@sls/ui';
import { useLogout, useMe } from '../hooks/useAuth';
import { IS_CLAUDE, IS_DEVICE } from '../services/platform';
import { BrandMark } from './BrandMark';
import { Avatar } from '../features/account/Avatar';
import { SpaceSwitcher } from '../features/account/SpaceSwitcher';
import { MODULE_ICONS } from './module-icons';
import { useUnreadCount } from '../features/notifications/useNotifications';
import { useAccess } from '../hooks/useAccess';
import {
  OWNER_SHARED_NAV,
  PARTNER_FINANCE_NAV,
  PARTNER_MODULE_NAV,
  PARTNER_NAV,
  SHARED_EXPENSES_NAV,
  TOGETHER_NAV,
  type NavEntry,
} from './partner-nav';

function UnreadBadge() {
  const unread = useUnreadCount();
  const count = unread.data ?? 0;
  if (count === 0) return null;
  return (
    <span
      data-testid="unread-badge"
      className="ml-auto min-w-5 rounded-full bg-primary px-1.5 text-center text-xs leading-5 font-semibold text-primary-foreground tabular"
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

function NavItem({ module, onNavigate }: { module: AppModule; onNavigate?: () => void }) {
  const Icon = MODULE_ICONS[module.id];
  const planned = module.status === 'planned';
  return (
    <li>
      <NavLink
        to={module.path}
        end={module.path === '/'}
        onClick={onNavigate}
        aria-label={planned ? `${module.label}, planned for phase ${module.phase}` : undefined}
        className={({ isActive }) =>
          cn(
            'group relative flex h-9 items-center pointer-coarse:h-11 gap-3 rounded-control px-3 text-sm transition-[background-color,color,box-shadow] duration-150',
            isActive
              ? 'bg-surface font-medium text-foreground before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-full before:bg-primary'
              : planned
                ? 'text-muted-foreground/65 hover:bg-[rgb(243_247_252/0.04)] hover:text-muted-foreground'
                : 'text-muted-foreground hover:bg-surface/60 hover:text-foreground',
          )
        }
      >
        {({ isActive }) => (
          <>
            <Icon
              aria-hidden
              className={cn(
                'size-4 shrink-0 transition-colors',
                isActive ? 'text-primary' : 'group-hover:text-foreground',
              )}
            />
            <span className="truncate">{module.label}</span>
            {planned && (
              <span
                aria-hidden
                title={`Planned for Phase ${module.phase}: ${PHASES[module.phase]}`}
                className="ml-auto grid size-5 place-items-center rounded-full border border-border text-xs text-muted-foreground/80 tabular"
              >
                {module.phase}
              </span>
            )}
            {module.id === 'notifications' && <UnreadBadge />}
          </>
        )}
      </NavLink>
    </li>
  );
}

/** A navigation link that is not one of the specification's modules (partner areas). */
function EntryItem({ entry, onNavigate }: { entry: NavEntry; onNavigate?: () => void }) {
  const { Icon } = entry;
  return (
    <li>
      <NavLink
        to={entry.to}
        end={entry.end}
        onClick={onNavigate}
        className={({ isActive }) =>
          cn(
            'group relative flex h-9 items-center pointer-coarse:h-11 gap-3 rounded-control px-3 text-sm transition-[background-color,color,box-shadow] duration-150',
            isActive
              ? 'bg-surface font-medium text-foreground before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-full before:bg-primary'
              : 'text-muted-foreground hover:bg-surface/60 hover:text-foreground',
          )
        }
      >
        {({ isActive }) => (
          <>
            <Icon
              aria-hidden
              className={cn(
                'size-4 shrink-0 transition-colors',
                isActive ? 'text-primary' : 'group-hover:text-foreground',
              )}
            />
            <span className="truncate">{entry.label}</span>
            {entry.id === 'notifications' && <UnreadBadge />}
          </>
        )}
      </NavLink>
    </li>
  );
}

function PartnerModules({ onNavigate }: { onNavigate?: () => void }) {
  const { ownerName, can } = useAccess();
  const main = PARTNER_NAV.slice(0, 5);
  const tail = PARTNER_NAV.slice(5);
  const shared = [
    SHARED_EXPENSES_NAV,
    ...(can('finance.manage') ? [PARTNER_FINANCE_NAV] : []),
    ...PARTNER_MODULE_NAV.filter((e) => can(e.permission)),
  ];
  const group = (title: string, entries: readonly NavEntry[], first = false) => (
    <div className={first ? undefined : 'mt-4'}>
      <p className="px-3 pb-1.5 text-xs font-medium tracking-[0.01em] text-muted-foreground">
        {title}
      </p>
      <ul className="flex flex-col gap-0.5">
        {entries.map((entry) => (
          <EntryItem key={entry.id} entry={entry} onNavigate={onNavigate} />
        ))}
      </ul>
    </div>
  );
  return (
    <div>
      {group(`Helping ${ownerName}`, main, true)}
      {shared.length > 0 && group('Shared with you', shared)}
      {group('You', tail)}
    </div>
  );
}

export function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const { isPartner, access } = useAccess();
  const me = useMe();
  const logout = useLogout();
  const navigate = useNavigate();

  const handleSignOut = () => {
    logout.mutate(undefined, {
      onSuccess: () => toast.success('Signed out'),
      onSettled: () => navigate('/welcome', { replace: true }),
    });
  };

  return (
    <div className="flex h-full flex-col">
      <div className="px-5 pt-5 pb-4">
        <BrandMark />
        <SpaceSwitcher className="mt-4" />
      </div>

      <nav
        aria-label="Modules"
        className="flex-1 overflow-y-auto px-3 pt-4 pb-4 [scrollbar-width:thin]"
      >
        {isPartner ? (
          <PartnerModules onNavigate={onNavigate} />
        ) : (
          <>
            {GROUP_ORDER.map((group) => {
              const items = MODULES.filter(
                (m) => m.group === group && !(IS_CLAUDE && m.serverOnly),
              );
              return (
                <div key={group} className="mt-4 first:mt-0">
                  <p className="px-3 pb-1.5 text-xs font-medium tracking-[0.01em] text-muted-foreground">
                    {MODULE_GROUP_LABELS[group]}
                  </p>
                  <ul className="flex flex-col gap-0.5">
                    {items.map((module) => (
                      <NavItem key={module.id} module={module} onNavigate={onNavigate} />
                    ))}
                    {group === 'overview' && (access.partner || me.data?.partnerOf) && (
                      <EntryItem entry={TOGETHER_NAV} onNavigate={onNavigate} />
                    )}
                    {group === 'daily' && access.partner && (
                      <EntryItem entry={OWNER_SHARED_NAV} onNavigate={onNavigate} />
                    )}
                    {group === 'money' && (access.partner || me.data?.partnerOf) && (
                      <EntryItem entry={SHARED_EXPENSES_NAV} onNavigate={onNavigate} />
                    )}
                  </ul>
                </div>
              );
            })}
            <p className="mt-5 px-3 text-xs leading-relaxed text-muted-foreground">
              A number marks a module still being built, and the phase it arrives in.
            </p>
          </>
        )}
      </nav>

      <div className="border-t border-border px-4 py-4">
        <div className="flex items-center gap-3">
          <Avatar name={me.data?.user.displayName ?? ''} url={me.data?.user.avatarUrl} />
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
          {!IS_CLAUDE && (
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={handleSignOut}
              disabled={logout.isPending}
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
