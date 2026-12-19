import { useCallback, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import type { MeResponse } from '@sls/shared';
import { resetCsrfToken } from '../../services/api';
import { queryKeys } from '../../services/query-client';
import { onSpaceChange, setSpace } from '../../services/space';
import { useMe } from '../../hooks/useAuth';

/** After sign-up, sign-in or joining: start fresh in the person's own space. */
export function useApplySignIn() {
  const qc = useQueryClient();
  return useCallback(
    (data: MeResponse) => {
      setSpace('personal');
      resetCsrfToken();
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'auth' });
      qc.setQueryData(queryKeys.me, data);
    },
    [qc],
  );
}

/**
 * Keeps the screens in step with the chosen space: switching drops every cached screen (they
 * belong to the other life) and asks the server who the person is in the new space. If the
 * server says the partner workspace is gone, the app goes back to the person's own space.
 */
export function SpaceSync() {
  const qc = useQueryClient();

  useEffect(
    () =>
      onSpaceChange(() => {
        qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'auth' });
        void qc.invalidateQueries({ queryKey: queryKeys.me });
      }),
    [qc],
  );

  return null;
}

/**
 * Links from the Together page say which space they open (?space=workspace for the partner's
 * view of the owner's workspace). Switch to it, then drop the word from the address.
 */
export function useSpaceFromLink() {
  const location = useLocation();
  const navigate = useNavigate();
  const me = useMe();
  const partnerOf = Boolean(me.data?.partnerOf);
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const wanted = params.get('space');
    if (wanted !== 'workspace' && wanted !== 'personal') return;
    params.delete('space');
    if (wanted === 'personal' || partnerOf) setSpace(wanted);
    const search = params.toString();
    void navigate(
      { pathname: location.pathname, search: search ? `?${search}` : '', hash: location.hash },
      { replace: true },
    );
  }, [location.search, location.pathname, location.hash, navigate, partnerOf]);
}
