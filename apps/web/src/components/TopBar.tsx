import { lazy, Suspense, useEffect, useState } from 'react';
import {
  Bell,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useLocation, useNavigate } from 'react-router';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  cn,
} from '@sls/ui';
import { Avatar } from '../features/account/Avatar';
import { useUnreadCount } from '../features/notifications/useNotifications';
import { useMe } from '../hooks/useAuth';
import { useSignOut } from '../hooks/useSignOut';
import { IS_CLAUDE } from '../services/platform';
import { useUiStore } from '../stores/ui';
import { BrandMark } from './BrandMark';
import { useNavEntries } from './useNavEntries';
import { QuickCreate } from './QuickCreate';

// Neither is needed until it is opened.
const CommandPalette = lazy(() => import('./CommandPalette'));
const AssistantPanel = lazy(() => import('./AssistantPanel'));
const NotificationPanel = lazy(() => import('../features/notifications/NotificationPanel'));

const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent);

function AlertsButton() {
  const unread = useUnreadCount();
  const setOpen = useUiStore((s) => s.setAlertsOpen);
  const count = unread.data ?? 0;
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={count > 0 ? `Latest alerts, ${count} unread` : 'Latest alerts'}
      onClick={() => setOpen(true)}
      className="relative"
    >
      <Bell aria-hidden className="size-[1.125rem]!" />
      {count > 0 && (
        <span
          // A new key replays the arrival when the number goes up.
          key={count}
          aria-hidden
          className="absolute top-1 right-1 grid h-4 min-w-4 animate-check-in place-items-center rounded-full bg-primary px-1 text-[0.6875rem] leading-none font-semibold text-primary-foreground tabular"
        >
          {count > 9 ? '9+' : count}
        </span>
      )}
    </Button>
  );
}

function ProfileMenu() {
  const me = useMe();
  const navigate = useNavigate();
  const { signOut, pending } = useSignOut();
  const user = me.data?.user;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="Your account"
          className="cursor-pointer rounded-full transition-transform duration-(--duration-micro) active:scale-95 pointer-coarse:grid pointer-coarse:size-11 pointer-coarse:place-items-center"
        >
          <Avatar name={user?.displayName ?? ''} url={user?.avatarUrl} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-60">
        <DropdownMenuLabel>
          <span className="block truncate text-sm font-medium text-foreground">
            {user?.displayName}
          </span>
          {!IS_CLAUDE && <span className="block truncate">{user?.email}</span>}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => navigate('/settings')}>
          <Settings aria-hidden />
          Settings
        </DropdownMenuItem>
        {!IS_CLAUDE && (
          <>
            <DropdownMenuItem onSelect={() => navigate('/settings#sessions')}>
              <ShieldCheck aria-hidden />
              Signed-in devices
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem disabled={pending} onSelect={signOut}>
              <LogOut aria-hidden />
              Sign out
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Search, create, alerts and account, on every page and every screen size. */
export function TopBar({ opening = false }: { opening?: boolean }) {
  const { searchOpen, setSearchOpen, alertsOpen, setAlertsOpen, setNavOpen } = useUiStore();
  const collapsed = useUiStore((s) => s.sidebarCollapsed);
  const toggleSidebar = useUiStore((s) => s.toggleSidebar);
  const { pathname } = useLocation();
  const assistantOpen = useUiStore((s) => s.assistantOpen);
  const setAssistantOpen = useUiStore((s) => s.setAssistantOpen);
  const hasAssistant = useNavEntries().some((e) => e.to === '/assistant');
  const [assistantUsed, setAssistantUsed] = useState(false);
  if (assistantOpen && !assistantUsed) setAssistantUsed(true);
  // Loaded on first use and kept, so closing has its own motion.
  const [searchUsed, setSearchUsed] = useState(false);
  const [alertsUsed, setAlertsUsed] = useState(false);
  if (searchOpen && !searchUsed) setSearchUsed(true);
  if (alertsOpen && !alertsUsed) setAlertsUsed(true);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(!useUiStore.getState().searchOpen);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setSearchOpen]);
  useEffect(() => {
    setAlertsOpen(false);
    setAssistantOpen(false);
  }, [pathname, setAlertsOpen, setAssistantOpen]);

  return (
    <header
      className={cn(
        'bezel sticky top-0 z-30 flex h-16 items-center gap-1 border-b border-border px-4 sm:gap-2 sm:px-6 lg:px-8',
        opening && 'animate-fade-down',
      )}
    >
      <span
        aria-hidden
        className="scroll-progress absolute inset-x-0 -bottom-px h-0.5 bg-[linear-gradient(90deg,var(--color-neon),var(--color-primary),var(--color-ice))]"
      />
      <div className="mr-auto lg:hidden">
        <BrandMark />
      </div>

      <Button
        variant="ghost"
        size="icon"
        aria-label={collapsed ? 'Expand the sidebar' : 'Collapse the sidebar'}
        aria-pressed={collapsed}
        onClick={toggleSidebar}
        className="-ml-2 max-lg:hidden"
      >
        {collapsed ? <PanelLeftOpen aria-hidden /> : <PanelLeftClose aria-hidden />}
      </Button>
      <button
        type="button"
        aria-label="Find anything"
        aria-keyshortcuts="Control+K Meta+K"
        onClick={() => setSearchOpen(true)}
        className="flex h-10 w-full max-w-md cursor-pointer items-center gap-3 rounded-control border border-input bg-background/50 px-3 text-sm text-muted-foreground transition-[border-color,color] duration-(--duration-micro) hover:border-primary/45 hover:text-foreground max-lg:hidden"
      >
        <Search aria-hidden className="size-4 shrink-0" />
        <span className="truncate">Find a task, event, expense or page</span>
        <kbd className="ml-auto shrink-0 rounded-[6px] border border-border bg-surface/70 px-1.5 py-0.5 font-sans text-xs">
          {IS_MAC ? '⌘ K' : 'Ctrl K'}
        </kbd>
      </button>
      <Button
        variant="ghost"
        size="icon"
        aria-label="Find anything"
        onClick={() => setSearchOpen(true)}
        className="lg:hidden"
      >
        <Search aria-hidden className="size-[1.125rem]!" />
      </Button>

      <div className="flex items-center gap-1 sm:gap-2 lg:ml-auto">
        {hasAssistant && pathname !== '/assistant' && (
          <Button
            variant="ghost"
            size="icon"
            aria-label="Open SOLO AI"
            aria-haspopup="dialog"
            onClick={() => setAssistantOpen(true)}
            className="text-ai hover:text-ai"
          >
            <Sparkles aria-hidden className="size-[1.125rem]!" />
          </Button>
        )}
        <AlertsButton />
        <div className="max-lg:hidden">
          <QuickCreate />
        </div>
        <div className="max-lg:hidden">
          <ProfileMenu />
        </div>
      </div>
      <Button
        variant="ghost"
        size="icon"
        aria-label="Open menu"
        aria-haspopup="dialog"
        onClick={() => setNavOpen(true)}
        className="lg:hidden"
      >
        <Menu aria-hidden className="size-5!" />
      </Button>

      <Suspense fallback={null}>
        {searchUsed && <CommandPalette />}
        {assistantUsed && <AssistantPanel />}
        {alertsUsed && <NotificationPanel />}
      </Suspense>
    </header>
  );
}
