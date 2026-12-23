import { Navigate, Outlet, useLocation } from 'react-router';
import type { PartnerPermission } from '@sls/shared';
import { useMe, useSetupStatus } from '../hooks/useAuth';
import { errorMessage } from '../services/api';
import { postLoginPath } from '../services/navigation';
import { FullScreenLoader, ServerUnavailable } from './FullScreenStatus';
import { PARTNER_PAGE_PERMISSION } from './partner-nav';

function useGateState() {
  const setup = useSetupStatus();
  const me = useMe();
  const error = setup.error ?? me.error;
  const loading = setup.isPending || me.isPending;
  const retry = () => {
    void setup.refetch();
    void me.refetch();
  };
  return { setup, me, error, loading, retry };
}

/**
 * The app itself: a fresh server goes to sign-up (the first account), visitors to the welcome
 * page, and anyone who hasn't finished the setup wizard to it.
 */
export function RequireOwner() {
  const { setup, me, error, loading, retry } = useGateState();
  const location = useLocation();

  if (error) return <ServerUnavailable message={errorMessage(error)} onRetry={retry} />;
  if (loading) return <FullScreenLoader />;
  if (setup.data?.setupRequired) return <Navigate to="/register" replace />;
  if (!me.data) {
    return (
      <Navigate
        to={location.pathname === '/' ? '/welcome' : '/login'}
        replace
        state={{ from: `${location.pathname}${location.search}` }}
      />
    );
  }
  if (!me.data.user.setupCompleted && me.data.space === 'personal') {
    // Screens saved for offline use can be a moment old: ask the server before sending
    // someone back to the setup wizard they may have just finished.
    if (me.isFetching) return <FullScreenLoader />;
    return <Navigate to="/onboarding" replace />;
  }
  return <Outlet />;
}

/** The setup wizard: signed in, not finished yet. */
export function RequireSignedIn() {
  const { me, error, loading, retry } = useGateState();
  if (error) return <ServerUnavailable message={errorMessage(error)} onRetry={retry} />;
  if (loading) return <FullScreenLoader />;
  if (!me.data) return <Navigate to="/login" replace />;
  return <Outlet />;
}

/** The owner's own modules: a partner's account goes to her Command Center instead. */
export function OwnerOnly() {
  const me = useMe();
  if (me.data?.access.role === 'PARTNER') return <Navigate to="/" replace />;
  return <Outlet />;
}

/**
 * V2: the owner's module pages. A partner reaches one only with the permission it needs
 * (PARTNER_PAGE_PERMISSION); pages without one (health, backups, the AI) stay the owner's.
 */
export function OwnerOrShared() {
  const me = useMe();
  const { pathname } = useLocation();
  const access = me.data?.access;
  if (access?.role === 'PARTNER') {
    const needed = PARTNER_PAGE_PERMISSION[pathname];
    if (!needed || !access.permissions.includes(needed)) return <Navigate to="/" replace />;
  }
  return <Outlet />;
}

/** Owner-only, unless the owner gave the partner this permission. */
export function OwnerOr({ permission }: { permission: PartnerPermission }) {
  const me = useMe();
  const access = me.data?.access;
  if (access?.role === 'PARTNER' && !access.permissions.includes(permission)) {
    return <Navigate to="/" replace />;
  }
  return <Outlet />;
}

type PublicPage =
  'setup' | 'login' | 'register' | 'welcome' | 'forgot' | 'reset' | 'join' | 'verify';

/** Sign-up, sign-in and recovery pages: only reachable when they make sense. */
export function PublicOnly({ page }: { page: PublicPage }) {
  const { setup, me, error, loading, retry } = useGateState();
  const location = useLocation();

  if (error) return <ServerUnavailable message={errorMessage(error)} onRetry={retry} />;
  if (loading) return <FullScreenLoader />;
  // Invitations and email confirmations work signed in or not.
  if (page === 'join' || page === 'verify') return <Outlet />;
  // Signing in sets the user, which lands here: continue to the page originally requested.
  if (me.data) return <Navigate to={postLoginPath(location.state)} replace />;
  // The original first-run screen now leads to sign-up.
  if (page === 'setup') return <Navigate to="/register" replace />;
  if (setup.data?.setupRequired && page !== 'register') return <Navigate to="/register" replace />;
  return <Outlet />;
}
