import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { MeResponse } from '@sls/shared';
import type { LoginInput, SetupOwnerInput } from '@sls/validation';
import { ApiError, resetCsrfToken } from '../services/api';
import { authApi } from '../services/endpoints';
import { queryKeys } from '../services/query-client';
import { clearOfflineCache } from '../features/offline/persist';
import { getSpace, setSpace } from '../services/space';

/** The signed-in owner, or null when signed out. */
export function useMe() {
  const qc = useQueryClient();
  return useQuery<MeResponse | null>({
    queryKey: queryKeys.me,
    queryFn: async () => {
      try {
        const asked = getSpace();
        const me = await authApi.me();
        // Asked for the partner's workspace but answered from their own space: the
        // partnership ended (or never existed on this device's account), so go home.
        if (asked === 'workspace' && me.space === 'personal') setSpace('personal');
        return me;
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          // Signed out: screens saved for offline use belonged to that session.
          qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'auth' });
          clearOfflineCache();
          return null;
        }
        throw error;
      }
    },
    staleTime: 5 * 60_000,
  });
}

export function useSetupStatus() {
  return useQuery({
    queryKey: queryKeys.setupStatus,
    queryFn: authApi.setupStatus,
    staleTime: 5 * 60_000,
  });
}

/**
 * `beforeEntering` runs once the server has said yes and before the app opens. It only decides
 * how the page leaves: a refusal never waits for it.
 */
export function useLogin(beforeEntering?: () => Promise<void>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: LoginInput) => {
      const me = await authApi.login(input);
      await beforeEntering?.();
      return me;
    },
    onSuccess: (data) => {
      setSpace('personal');
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'auth' });
      qc.setQueryData(queryKeys.me, data);
    },
  });
}

export function useSetupOwner() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: SetupOwnerInput) => authApi.setup(input),
    onSuccess: (data) => {
      void qc.invalidateQueries({ queryKey: queryKeys.setupStatus });
      qc.setQueryData(queryKeys.me, data);
    },
  });
}

export function useLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => authApi.logout(),
    onSettled: () => {
      resetCsrfToken();
      setSpace('personal');
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'auth' });
      qc.setQueryData(queryKeys.me, null);
      clearOfflineCache();
    },
  });
}
