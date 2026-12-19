import { useQuery } from '@tanstack/react-query';
import type { AiStatusDTO } from '@sls/shared';
import { aiApi } from '../../services/endpoints';
import { queryKeys } from '../../services/query-client';
import { useAccess } from '../../hooks/useAccess';

export function useAiStatus() {
  // V2: AI features are never shared with a partner, so don't ask.
  const { isPartner } = useAccess();
  return useQuery({
    queryKey: queryKeys.aiStatus,
    queryFn: async () => (await aiApi.status()).status,
    staleTime: 60_000,
    enabled: !isPartner,
  });
}

/** An AI is available here and the owner has turned AI features on. */
export const aiReady = (s: AiStatusDTO | undefined) => Boolean(s?.available && s.enabled);
