import { Outlet, useLocation } from 'react-router';
import { Menu } from 'lucide-react';
import { Button, Sheet, SheetContent, SheetTrigger } from '@sls/ui';
import { BrandMark } from '../components/BrandMark';
import { BottomNav } from '../components/BottomNav';
import { SpaceSwitcher } from '../features/account/SpaceSwitcher';
import { VerifyEmailBanner } from '../features/account/VerifyEmailBanner';
import { SidebarContent } from '../components/Sidebar';
import { useUiStore } from '../stores/ui';
import {
  useDesktopNavigation,
  useNotificationWatcher,
} from '../features/notifications/useNotifications';
import { useLiveUpdates } from '../features/partner/useLiveUpdates';
import { useSpaceFromLink } from '../features/account/session';
import { OfflineStatus, useOutboxSync } from '../features/offline/useOffline';

export function AppLayout() {
  useNotificationWatcher();
  useDesktopNavigation();
  useLiveUpdates();
  useSpaceFromLink();
  useOutboxSync();
  const navOpen = useUiStore((s) => s.navOpen);
  const setNavOpen = useUiStore((s) => s.setNavOpen);
  const { pathname } = useLocation();

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[17rem_1fr]">
      <a
        href="#main"
        className="sr-only z-50 rounded-control bg-primary px-4 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>

      {/* Desktop sidebar */}
      <aside className="hidden lg:block">
        <div className="bezel sticky top-0 h-dvh overflow-hidden border-r border-border">
          <SidebarContent />
        </div>
      </aside>

      {/* Mobile top bar */}
      <header className="bezel sticky top-0 z-30 flex h-16 items-center justify-between border-b border-border px-4 lg:hidden">
        <BrandMark />
        <Sheet open={navOpen} onOpenChange={setNavOpen}>
          <SheetTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="Open menu">
              <Menu aria-hidden />
            </Button>
          </SheetTrigger>
          <SheetContent title="Main menu">
            <SidebarContent onNavigate={() => setNavOpen(false)} />
          </SheetContent>
        </Sheet>
      </header>

      <main
        id="main"
        tabIndex={-1}
        className="min-w-0 px-4 pt-6 pb-[calc(7rem+env(safe-area-inset-bottom))] outline-none sm:px-6 lg:px-8 lg:py-8"
      >
        {/* One quiet entrance per page; nothing else animates on its own. */}
        <div key={pathname} className="mx-auto w-full max-w-[84rem] animate-rise-in">
          <SpaceSwitcher compact className="mb-5 lg:hidden" />
          <VerifyEmailBanner />
          <OfflineStatus />
          <Outlet />
        </div>
      </main>

      <BottomNav />
    </div>
  );
}
