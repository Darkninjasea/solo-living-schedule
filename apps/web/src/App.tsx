import { ErrorBoundary } from './components/ErrorBoundary';
import { Suspense, type ComponentType, type ReactNode } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import {
  CACHE_BUSTER,
  CACHE_MAX_AGE,
  persister,
  shouldKeepOffline,
} from './features/offline/persist';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router';
import { Toaster } from '@sls/ui';
import { ArrivalRing } from './components/ArrivalRing';
import { PageSkeleton } from './components/PageSkeleton';
import { Nebula } from './components/Nebula';
import { PAGES } from './pages/registry';
import { FullScreenLoader } from './components/FullScreenStatus';
import { SpaceSync } from './features/account/session';
import {
  OwnerOr,
  OwnerOrShared,
  PublicOnly,
  RequireOwner,
  RequireSignedIn,
} from './components/RouteGuards';
import { useAccess } from './hooks/useAccess';
import { IS_CLAUDE } from './services/platform';
import { AppLayout } from './layouts/AppLayout';
import { queryClient } from './services/query-client';

/** The app's own pages, by who may open them (the server checks every request again). */
const OPEN_PAGES = [
  ['/notes', PAGES.Notes],
  ['/settings', PAGES.Settings],
  ['/schedule', PAGES.Schedule],
  ['/tasks', PAGES.Tasks],
  ['/notifications', PAGES.Notifications],
  ['/together', PAGES.Together],
  ['/shared-expenses', PAGES.SharedExpenses],
] as const;

/** The owner's modules: a partner needs that module's permission (OwnerOrShared). */
const MODULE_PAGES = [
  ['/backup', PAGES.Backup],
  ['/budget', PAGES.Budget],
  ['/bills', PAGES.Bills],
  ['/savings', PAGES.Savings],
  ['/habits', PAGES.Habits],
  ['/sleep', PAGES.Sleep],
  ['/wellness', PAGES.Wellness],
  ['/health', PAGES.Health],
  ['/goals', PAGES.Goals],
  ['/household', PAGES.Household],
  ['/groceries', PAGES.Groceries],
  ['/meals', PAGES.MealPlanner],
  ['/nutrition', PAGES.Nutrition],
  ['/recipes', PAGES.Recipes],
  ['/reports', PAGES.Reports],
  ['/assistant', PAGES.Assistant],
  ['/cooking', PAGES.Cooking],
] as const;

/** Before signing in. */
const PUBLIC_PAGES = [
  ['/setup', 'setup', PAGES.Setup],
  ['/login', 'login', PAGES.Login],
  ['/register', 'register', PAGES.Register],
  ['/welcome', 'welcome', PAGES.Welcome],
  ['/forgot-password', 'forgot', PAGES.ForgotPassword],
  ['/reset-password', 'reset', PAGES.ResetPassword],
  ['/verify-email', 'verify', PAGES.VerifyEmail],
  ['/join', 'join', PAGES.Join],
] as const;

function Page({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return (
    <ErrorBoundary resetKey={pathname}>
      <Suspense fallback={<PageSkeleton path={pathname} />}>{children}</Suspense>
    </ErrorBoundary>
  );
}

const inFrame = (Screen: ComponentType) => (
  <Page>
    <Screen />
  </Page>
);

/** The owner's home is his dashboard; the partner's is the Assistant Command Center. */
function Home() {
  const { isPartner } = useAccess();
  return <Page>{isPartner ? <PAGES.CommandCenter /> : <PAGES.Dashboard />}</Page>;
}

/** Pages outside the app's frame fill the screen while they load. */
function Standalone({ Screen }: { Screen: ComponentType }) {
  return (
    <Suspense fallback={<FullScreenLoader />}>
      <Screen />
    </Suspense>
  );
}

function Passthrough({ children }: { children?: ReactNode }) {
  return <>{children}</>;
}

interface AppProps {
  /** Router to use: the browser's address by default; the Claude edition keeps routes in memory. */
  Router?: ComponentType<{ children?: ReactNode }>;
  /** Wraps the routes, e.g. to wait for Claude's storage before anything renders. */
  Gate?: ComponentType<{ children?: ReactNode }>;
}

/** The server edition keeps the day-to-day screens on the device for offline viewing. */
function DataProvider({ children }: { children: ReactNode }) {
  if (IS_CLAUDE) return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  return (
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={{
        persister,
        maxAge: CACHE_MAX_AGE,
        buster: CACHE_BUSTER,
        dehydrateOptions: { shouldDehydrateQuery: shouldKeepOffline },
      }}
      // Saved screens are for offline use: once restored, anything on screen is checked again
      // with the server (when there is a connection), so nothing out of date lingers.
      onSuccess={() => void queryClient.invalidateQueries()}
    >
      {children}
    </PersistQueryClientProvider>
  );
}

export function App({ Router = BrowserRouter, Gate = Passthrough }: AppProps) {
  return (
    <DataProvider>
      <Gate>
        <Router>
          <Nebula />
          <Routes>
            {/* Open to everyone, signed in or not. */}
            <Route path="/privacy" element={<Standalone Screen={PAGES.Privacy} />} />
            {PUBLIC_PAGES.map(([path, page, Screen]) => (
              <Route key={path} element={<PublicOnly page={page} />}>
                <Route path={path} element={<Standalone Screen={Screen} />} />
              </Route>
            ))}
            <Route element={<RequireSignedIn />}>
              <Route path="/onboarding" element={<Standalone Screen={PAGES.Onboarding} />} />
            </Route>

            <Route element={<RequireOwner />}>
              <Route element={<AppLayout />}>
                <Route index element={<Home />} />
                {OPEN_PAGES.map(([path, Screen]) => (
                  <Route key={path} path={path} element={inFrame(Screen)} />
                ))}
                <Route element={<OwnerOr permission="finance.manage" />}>
                  <Route path="/finance" element={inFrame(PAGES.Finance)} />
                </Route>
                <Route element={<OwnerOrShared />}>
                  {MODULE_PAGES.map(([path, Screen]) => (
                    <Route key={path} path={path} element={inFrame(Screen)} />
                  ))}
                </Route>
                <Route path="*" element={inFrame(PAGES.NotFound)} />
              </Route>
            </Route>
          </Routes>
        </Router>
      </Gate>
      <ArrivalRing />
      <Toaster />
      <SpaceSync />
    </DataProvider>
  );
}
