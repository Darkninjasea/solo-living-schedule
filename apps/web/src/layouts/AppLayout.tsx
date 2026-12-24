import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { Outlet, useLocation } from 'react-router';
import { Sheet, SheetContent, cn } from '@sls/ui';
import { BottomNav } from '../components/BottomNav';
import { QuickCreate } from '../components/QuickCreate';
import { SidebarContent } from '../components/Sidebar';
import { TopBar } from '../components/TopBar';
import { SpaceSwitcher } from '../features/account/SpaceSwitcher';
import { useSpaceFromLink } from '../features/account/session';
import { VerifyEmailBanner } from '../features/account/VerifyEmailBanner';
import {
  useDesktopNavigation,
  useNotificationWatcher,
} from '../features/notifications/useNotifications';
import { usePushUpkeep } from '../features/notifications/push';
import { OfflineStatus, useOutboxSync } from '../features/offline/useOffline';
import { useLiveUpdates } from '../features/partner/useLiveUpdates';
import { useNavEntries } from '../components/useNavEntries';
import { useScrollMemory } from '../hooks/useScrollMemory';
import { useSpotlight } from '../hooks/useSpotlight';
import { DURATION, EASE_OUT, prefersReducedMotion } from '../lib/motion';
import { startScrollEngine } from '../lib/scroll-engine';
import { useUiStore } from '../stores/ui';

/** The opening light crosses the screen once per visit, over content that is already usable. */
let entrancePlayed = false;

export function AppLayout() {
  useNotificationWatcher();
  useDesktopNavigation();
  usePushUpkeep();
  useLiveUpdates();
  useSpaceFromLink();
  useOutboxSync();
  useSpotlight();
  useScrollMemory();
  const navOpen = useUiStore((s) => s.navOpen);
  const setNavOpen = useUiStore((s) => s.setNavOpen);
  const collapsed = useUiStore((s) => s.sidebarCollapsed);
  const { pathname } = useLocation();

  // Collapsing changes the page's width at once, then slides the content from where it was: one
  // layout, and a movement the graphics card does alone.
  const content = useRef<HTMLDivElement>(null);
  const before = useRef(collapsed);
  useLayoutEffect(() => {
    if (before.current === collapsed) return;
    before.current = collapsed;
    if (prefersReducedMotion() || !window.matchMedia('(min-width: 64rem)').matches) return;
    content.current?.animate(
      [{ transform: `translateX(${collapsed ? 196 : -196}px)` }, { transform: 'none' }],
      { duration: DURATION.panel, easing: EASE_OUT },
    );
  }, [collapsed]);

  // Pages come in from the side of the menu they are on.
  const order = useNavEntries().findIndex(
    (e) => e.to === pathname || (e.to !== '/' && pathname.startsWith(`${e.to}/`)),
  );
  const [visit, setVisit] = useState({ pathname, order, from: 0 });
  if (visit.pathname !== pathname) {
    const known = visit.order >= 0 && order >= 0;
    setVisit({ pathname, order, from: known ? Math.sign(order - visit.order) : 0 });
  }

  const main = useRef<HTMLElement>(null);
  useEffect(() => (main.current ? startScrollEngine(main.current) : undefined), []);

  // The frame slides into place the first time only.
  const [opening] = useState(() => !entrancePlayed);
  const sweep = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (entrancePlayed) sweep.current?.remove();
    entrancePlayed = true;
  }, []);

  return (
    <div className="min-h-dvh">
      <a
        href="#main"
        className="sr-only z-50 rounded-control bg-primary px-4 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>

      <aside
        className={cn(
          opening && 'animate-nav-in',
          'bezel fixed inset-y-0 left-0 z-40 hidden overflow-hidden border-r border-border transition-[width] duration-(--duration-panel) ease-out-soft lg:block',
          collapsed ? 'w-[4.75rem]' : 'w-[17rem]',
        )}
      >
        <SidebarContent collapsed={collapsed} />
      </aside>

      <Sheet open={navOpen} onOpenChange={setNavOpen}>
        <SheetContent title="Main menu">
          <SidebarContent onNavigate={() => setNavOpen(false)} />
        </SheetContent>
      </Sheet>

      <div className={collapsed ? 'lg:pl-[4.75rem]' : 'lg:pl-[17rem]'}>
        <TopBar opening={opening} />
        <main
          ref={main}
          id="main"
          tabIndex={-1}
          className="min-w-0 overflow-x-clip px-4 pt-6 pb-[calc(11rem+env(safe-area-inset-bottom))] outline-none sm:px-6 lg:px-8 lg:py-8"
        >
          <div ref={content} className="mx-auto w-full max-w-[84rem]">
            <SpaceSwitcher compact className="mb-5 lg:hidden" />
            <VerifyEmailBanner />
            <OfflineStatus />
            {/* Each page's sections arrive in order when it opens. */}
            <div
              key={pathname}
              className="page-enter"
              style={{ '--from': visit.from } as CSSProperties}
            >
              <Outlet />
            </div>
          </div>
        </main>
      </div>

      <BottomNav />
      <QuickCreate floating />
      <div
        ref={sweep}
        aria-hidden
        className="pointer-events-none fixed inset-0 z-40 overflow-hidden motion-reduce:hidden"
      >
        <div className="absolute inset-y-0 left-0 w-1/2 animate-light-sweep bg-[linear-gradient(90deg,transparent,rgb(0_229_255/0.09),transparent)]" />
      </div>
    </div>
  );
}
