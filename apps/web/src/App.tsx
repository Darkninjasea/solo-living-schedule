import { ErrorBoundary } from './components/ErrorBoundary';
import { lazy, Suspense, type ComponentType, type ReactNode } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import {
  CACHE_BUSTER,
  CACHE_MAX_AGE,
  persister,
  shouldKeepOffline,
} from './features/offline/persist';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router';
import { MODULES } from '@sls/shared';
import { Skeleton, Toaster } from '@sls/ui';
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

// Route-level code splitting: each page downloads when it is first visited.
const SetupPage = lazy(() => import('./pages/SetupPage').then((m) => ({ default: m.SetupPage })));
const LoginPage = lazy(() => import('./pages/LoginPage').then((m) => ({ default: m.LoginPage })));
const RegisterPage = lazy(() =>
  import('./pages/RegisterPage').then((m) => ({ default: m.RegisterPage })),
);
const OnboardingPage = lazy(() =>
  import('./pages/OnboardingPage').then((m) => ({ default: m.OnboardingPage })),
);
const WelcomePage = lazy(() =>
  import('./pages/AccountPages').then((m) => ({ default: m.WelcomePage })),
);
const ForgotPasswordPage = lazy(() =>
  import('./pages/AccountPages').then((m) => ({ default: m.ForgotPasswordPage })),
);
const ResetPasswordPage = lazy(() =>
  import('./pages/AccountPages').then((m) => ({ default: m.ResetPasswordPage })),
);
const VerifyEmailPage = lazy(() =>
  import('./pages/AccountPages').then((m) => ({ default: m.VerifyEmailPage })),
);
const DashboardPage = lazy(() =>
  import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })),
);
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);
const ModulePage = lazy(() =>
  import('./pages/ModulePage').then((m) => ({ default: m.ModulePage })),
);
const SchedulePage = lazy(() =>
  import('./pages/SchedulePage').then((m) => ({ default: m.SchedulePage })),
);
const TasksPage = lazy(() => import('./pages/TasksPage').then((m) => ({ default: m.TasksPage })));
const NotificationsPage = lazy(() =>
  import('./pages/NotificationsPage').then((m) => ({ default: m.NotificationsPage })),
);
const FinancePage = lazy(() =>
  import('./pages/FinancePage').then((m) => ({ default: m.FinancePage })),
);
const BudgetPage = lazy(() =>
  import('./pages/BudgetPage').then((m) => ({ default: m.BudgetPage })),
);
const BillsPage = lazy(() => import('./pages/BillsPage').then((m) => ({ default: m.BillsPage })));
const SavingsPage = lazy(() =>
  import('./pages/SavingsPage').then((m) => ({ default: m.SavingsPage })),
);
const HabitsPage = lazy(() =>
  import('./pages/HabitsPage').then((m) => ({ default: m.HabitsPage })),
);
const HealthPage = lazy(() =>
  import('./pages/HealthPage').then((m) => ({ default: m.HealthPage })),
);
const SleepPage = lazy(() => import('./pages/SleepPage').then((m) => ({ default: m.SleepPage })));
const WellnessPage = lazy(() =>
  import('./pages/WellnessPage').then((m) => ({ default: m.WellnessPage })),
);
const SharedExpensesPage = lazy(() =>
  import('./pages/SharedExpensesPage').then((m) => ({ default: m.SharedExpensesPage })),
);
const ReportsPage = lazy(() =>
  import('./pages/ReportsPage').then((m) => ({ default: m.ReportsPage })),
);
const AssistantPage = lazy(() =>
  import('./pages/AssistantPage').then((m) => ({ default: m.AssistantPage })),
);
const CookingPage = lazy(() =>
  import('./pages/CookingPage').then((m) => ({ default: m.CookingPage })),
);
const GoalsPage = lazy(() => import('./pages/GoalsPage').then((m) => ({ default: m.GoalsPage })));
const HouseholdPage = lazy(() =>
  import('./pages/HouseholdPage').then((m) => ({ default: m.HouseholdPage })),
);
const GroceriesPage = lazy(() =>
  import('./pages/GroceriesPage').then((m) => ({ default: m.GroceriesPage })),
);
const MealPlannerPage = lazy(() =>
  import('./pages/MealPlannerPage').then((m) => ({ default: m.MealPlannerPage })),
);
const NutritionPage = lazy(() =>
  import('./pages/NutritionPage').then((m) => ({ default: m.NutritionPage })),
);
const RecipesPage = lazy(() =>
  import('./pages/RecipesPage').then((m) => ({ default: m.RecipesPage })),
);
const JoinPage = lazy(() => import('./pages/JoinPage').then((m) => ({ default: m.JoinPage })));
const CommandCenterPage = lazy(() =>
  import('./pages/CommandCenterPage').then((m) => ({ default: m.CommandCenterPage })),
);
const BackupPage = lazy(() =>
  import('./pages/BackupPage').then((m) => ({ default: m.BackupPage })),
);
const NotesPage = lazy(() => import('./pages/NotesPage').then((m) => ({ default: m.NotesPage })));
const TogetherPage = lazy(() =>
  import('./pages/TogetherPage').then((m) => ({ default: m.TogetherPage })),
);
const PrivacyPage = lazy(() =>
  import('./pages/PrivacyPage').then((m) => ({ default: m.PrivacyPage })),
);
const NotFoundPage = lazy(() =>
  import('./pages/NotFoundPage').then((m) => ({ default: m.NotFoundPage })),
);

function Page({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return (
    <ErrorBoundary resetKey={pathname}>
      <Suspense fallback={<Skeleton className="h-40" />}>{children}</Suspense>
    </ErrorBoundary>
  );
}

/** The owner's home is his dashboard; the partner's is the Assistant Command Center. */
function Home() {
  const { isPartner } = useAccess();
  return <Page>{isPartner ? <CommandCenterPage /> : <DashboardPage />}</Page>;
}

const plannedModules = MODULES.filter((m) => m.status === 'planned');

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
          <Routes>
            {/* Open to everyone, signed in or not. */}
            <Route
              path="/privacy"
              element={
                <Suspense fallback={<FullScreenLoader />}>
                  <PrivacyPage />
                </Suspense>
              }
            />
            <Route element={<PublicOnly page="setup" />}>
              <Route
                path="/setup"
                element={
                  <Suspense fallback={<FullScreenLoader />}>
                    <SetupPage />
                  </Suspense>
                }
              />
            </Route>
            <Route element={<PublicOnly page="login" />}>
              <Route
                path="/login"
                element={
                  <Suspense fallback={<FullScreenLoader />}>
                    <LoginPage />
                  </Suspense>
                }
              />
            </Route>
            <Route element={<PublicOnly page="register" />}>
              <Route
                path="/register"
                element={
                  <Suspense fallback={<FullScreenLoader />}>
                    <RegisterPage />
                  </Suspense>
                }
              />
            </Route>
            <Route element={<PublicOnly page="welcome" />}>
              <Route
                path="/welcome"
                element={
                  <Suspense fallback={<FullScreenLoader />}>
                    <WelcomePage />
                  </Suspense>
                }
              />
            </Route>
            <Route element={<PublicOnly page="forgot" />}>
              <Route
                path="/forgot-password"
                element={
                  <Suspense fallback={<FullScreenLoader />}>
                    <ForgotPasswordPage />
                  </Suspense>
                }
              />
            </Route>
            <Route element={<PublicOnly page="reset" />}>
              <Route
                path="/reset-password"
                element={
                  <Suspense fallback={<FullScreenLoader />}>
                    <ResetPasswordPage />
                  </Suspense>
                }
              />
            </Route>
            <Route element={<PublicOnly page="verify" />}>
              <Route
                path="/verify-email"
                element={
                  <Suspense fallback={<FullScreenLoader />}>
                    <VerifyEmailPage />
                  </Suspense>
                }
              />
            </Route>
            <Route element={<PublicOnly page="join" />}>
              <Route
                path="/join"
                element={
                  <Suspense fallback={<FullScreenLoader />}>
                    <JoinPage />
                  </Suspense>
                }
              />
            </Route>
            <Route element={<RequireSignedIn />}>
              <Route
                path="/onboarding"
                element={
                  <Suspense fallback={<FullScreenLoader />}>
                    <OnboardingPage />
                  </Suspense>
                }
              />
            </Route>

            <Route element={<RequireOwner />}>
              <Route element={<AppLayout />}>
                <Route index element={<Home />} />
                <Route
                  path="/notes"
                  element={
                    <Page>
                      <NotesPage />
                    </Page>
                  }
                />
                <Route
                  path="/settings"
                  element={
                    <Page>
                      <SettingsPage />
                    </Page>
                  }
                />
                <Route
                  path="/schedule"
                  element={
                    <Page>
                      <SchedulePage />
                    </Page>
                  }
                />
                <Route
                  path="/tasks"
                  element={
                    <Page>
                      <TasksPage />
                    </Page>
                  }
                />
                <Route
                  path="/notifications"
                  element={
                    <Page>
                      <NotificationsPage />
                    </Page>
                  }
                />
                <Route element={<OwnerOr permission="finance.manage" />}>
                  <Route
                    path="/finance"
                    element={
                      <Page>
                        <FinancePage />
                      </Page>
                    }
                  />
                </Route>
                <Route
                  path="/together"
                  element={
                    <Page>
                      <TogetherPage />
                    </Page>
                  }
                />
                <Route
                  path="/shared-expenses"
                  element={
                    <Page>
                      <SharedExpensesPage />
                    </Page>
                  }
                />
                <Route element={<OwnerOrShared />}>
                  <Route
                    path="/backup"
                    element={
                      <Page>
                        <BackupPage />
                      </Page>
                    }
                  />
                  <Route
                    path="/budget"
                    element={
                      <Page>
                        <BudgetPage />
                      </Page>
                    }
                  />
                  <Route
                    path="/bills"
                    element={
                      <Page>
                        <BillsPage />
                      </Page>
                    }
                  />
                  <Route
                    path="/savings"
                    element={
                      <Page>
                        <SavingsPage />
                      </Page>
                    }
                  />
                  <Route
                    path="/habits"
                    element={
                      <Page>
                        <HabitsPage />
                      </Page>
                    }
                  />
                  <Route
                    path="/sleep"
                    element={
                      <Page>
                        <SleepPage />
                      </Page>
                    }
                  />
                  <Route
                    path="/wellness"
                    element={
                      <Page>
                        <WellnessPage />
                      </Page>
                    }
                  />
                  <Route
                    path="/health"
                    element={
                      <Page>
                        <HealthPage />
                      </Page>
                    }
                  />
                  <Route
                    path="/goals"
                    element={
                      <Page>
                        <GoalsPage />
                      </Page>
                    }
                  />
                  <Route
                    path="/household"
                    element={
                      <Page>
                        <HouseholdPage />
                      </Page>
                    }
                  />
                  <Route
                    path="/groceries"
                    element={
                      <Page>
                        <GroceriesPage />
                      </Page>
                    }
                  />
                  <Route
                    path="/meals"
                    element={
                      <Page>
                        <MealPlannerPage />
                      </Page>
                    }
                  />
                  <Route
                    path="/nutrition"
                    element={
                      <Page>
                        <NutritionPage />
                      </Page>
                    }
                  />
                  <Route
                    path="/recipes"
                    element={
                      <Page>
                        <RecipesPage />
                      </Page>
                    }
                  />
                  <Route
                    path="/reports"
                    element={
                      <Page>
                        <ReportsPage />
                      </Page>
                    }
                  />
                  <Route
                    path="/assistant"
                    element={
                      <Page>
                        <AssistantPage />
                      </Page>
                    }
                  />
                  <Route
                    path="/cooking"
                    element={
                      <Page>
                        <CookingPage />
                      </Page>
                    }
                  />
                  {plannedModules.map((m) => (
                    <Route
                      key={m.id}
                      path={m.path}
                      element={
                        <Page>
                          <ModulePage moduleId={m.id} />
                        </Page>
                      }
                    />
                  ))}
                </Route>
                <Route
                  path="*"
                  element={
                    <Page>
                      <NotFoundPage />
                    </Page>
                  }
                />
              </Route>
            </Route>
          </Routes>
        </Router>
      </Gate>
      <Toaster />
      <SpaceSync />
    </DataProvider>
  );
}
